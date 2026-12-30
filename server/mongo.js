import { MongoClient, GridFSBucket, ObjectId } from 'mongodb';
import { Readable } from 'stream';
import crypto from 'crypto';
import {
  alipayHkConfigured,
  buildAlipayHkCheckoutUrl,
  verifyAlipayHkNotifyId,
  verifyAlipayHkParams,
} from './alipayhk.js';

const DB_NAME = process.env.MONGODB_DB || 'store_employee';
const SESSION_DAYS = 30;
let client = null;
let db = null;
let bucket = null;

export function mongoConfigured() {
  return !!process.env.MONGODB_URI;
}

export async function connectMongo() {
  if (db) return db;
  if (!process.env.MONGODB_URI) {
    throw new Error('Missing MONGODB_URI');
  }
  client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  db = client.db(DB_NAME);
  bucket = new GridFSBucket(db, { bucketName: 'uploads' });
  await dailyCol().createIndex({ _id: 1 });
  await projectsCol().createIndex({ _id: 1 });
  await replenishmentProjectsCol().createIndex({ _id: 1 });
  await notificationsCol().createIndex({ _id: 1 });
  await usersCol().createIndex({ login: 1 }, { unique: true });
  await sessionsCol().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await metaCol().createIndex({ _id: 1 });
  await moduleLogsCol().createIndex({ module: 1, createdAt: -1 });
  try {
    const indexes = await transferProductsCol().indexes();
    const uniqueId = indexes.find((i) => i.unique && i.key && i.key.id === 1);
    if (uniqueId) await transferProductsCol().dropIndex(uniqueId.name);
  } catch (e) {
    console.warn('drop transferProducts unique id index:', e.message || e);
  }
  await transferProductsCol().createIndex({ id: 1 });
  await transferInventoryCol().createIndex({ productId: 1, size: 1, store: 1 }, { unique: true });
  await transferOrdersCol().createIndex({ id: 1 }, { unique: true });
  await transferOrdersCol().createIndex({ createdAtMs: -1 });
  await transferStockAdjustmentsCol().createIndex({ createdAtMs: -1 });
  await transferProductChangesCol().createIndex({ createdAtMs: -1 });
  console.log('MongoDB connected:', DB_NAME);
  try {
    await migrateUsersV1();
    await migrateProjectsV1();
    await migrateSplitProjectsAndLogsV1();
    await ensureAdminInDb();
  } catch (e) {
    console.warn('Migration skipped/failed:', e.message || e);
  }
  try {
    await purgeSampleDataOnce();
  } catch (e) {
    console.warn('Sample purge skipped:', e.message || e);
  }
  return db;
}

const SAMPLE_PROJECT_IDS = new Set(['P001', 'P002', 'P003']);
const SAMPLE_PROJECT_CODES = new Set(['WS-999', 'WS-888', 'WS-777']);
const SAMPLE_PROJECT_NAMES = new Set(['成人日本光皮長短', '1mm兒童抓毛上衣', '兒童防曬套裝']);
const SAMPLE_DAILY_TITLES = new Set(['整理今日到貨箱單', '更新門市陳列清單', '逾期示範：昨夜未完成點貨']);
const SAMPLE_TPL_TITLES = new Set(['門市巡檢', '倉存點算']);
const LEGACY_DEMO_LOGINS = new Set(['manager', 'kt.staff', 'tm.staff', 'kwok', 'ann', 'coey', 'wh.staff']);
const LEGACY_DEMO_IDS = new Set(['mgr', 'kt', 'tm', 'kwok', 'ann', 'coey', 'wh']);
const SAMPLE_LOG_RE =
  /WS-999|WS-888|WS-777|逾期示範|門市巡檢|倉存點算|整理今日到貨|更新門市陳列|成人日本光皮|兒童抓毛上衣|兒童防曬套裝|每日結算/;

const SEED_ADMIN = {
  id: 'adm',
  login: 'admin',
  pw: 'admin',
  name: '系統管理員',
  dept: '管理層',
  role: 'system_admin',
  position: '系統管理員',
  unit: null,
  units: [],
  active: true,
};

function dailyCol() {
  return db.collection('daily');
}
function projectsCol() {
  return db.collection('projects'); // 僅開發及生產
}
function replenishmentProjectsCol() {
  return db.collection('replenishment_projects'); // 僅補貨
}
function secondsProjectsCol() {
  return db.collection('seconds_projects'); // 僅次貨處理
}
function reviewProjectsCol() {
  return db.collection('review_projects'); // 僅客戶評價
}
function moduleLogsCol() {
  return db.collection('module_logs'); // 全站操作流水（一則一筆）
}
function notificationsCol() {
  return db.collection('notifications');
}
function usersCol() {
  return db.collection('users');
}
function sessionsCol() {
  return db.collection('sessions');
}
function metaCol() {
  return db.collection('meta');
}
function transferProductsCol() {
  return db.collection('transfer_products');
}
function transferInventoryCol() {
  return db.collection('transfer_inventory');
}
function transferOrdersCol() {
  return db.collection('transfer_orders');
}
function transferStockAdjustmentsCol() {
  return db.collection('transfer_stock_adjustments');
}
function transferProductChangesCol() {
  return db.collection('transfer_product_changes');
}

const DEFAULT_TRANSFER_SIZE_OPTIONS = ['S', 'M', 'L', 'XL', 'XXL', '均碼'];

function normalizeOptionList(list, fallback = []) {
  const out = [];
  const seen = new Set();
  (Array.isArray(list) ? list : fallback).forEach((v) => {
    const s = String(v || '').trim();
    if (!s || seen.has(s)) return;
    seen.add(s);
    out.push(s);
  });
  return out;
}

export async function getTransferProductOptions() {
  await connectMongo();
  const doc = await metaCol().findOne({ _id: 'transfer_product_options' });
  const brands = normalizeOptionList(doc?.brands, []);
  const colors = normalizeOptionList(doc?.colors, []);
  const sizeOptions = normalizeOptionList(doc?.sizeOptions, DEFAULT_TRANSFER_SIZE_OPTIONS);
  const storedCategories = normalizeOptionList(doc?.categories, []);
  const categories = normalizeOptionList(
    [...TRANSFER_CATEGORIES, ...storedCategories],
    TRANSFER_CATEGORIES
  );
  const usedBrands = await transferProductsCol()
    .distinct('brand', { brand: { $exists: true, $nin: [null, ''] } })
    .catch(() => []);
  const mergedBrands = normalizeOptionList([...brands, ...usedBrands], []);
  const usedColors = await transferProductsCol()
    .distinct('color', { color: { $exists: true, $nin: [null, ''] } })
    .catch(() => []);
  const mergedColors = normalizeOptionList([...colors, ...usedColors], []);
  const usedSizes = await transferProductsCol()
    .distinct('sizes')
    .catch(() => []);
  const flatSizes = [];
  (usedSizes || []).forEach((s) => {
    if (Array.isArray(s)) flatSizes.push(...s);
    else if (s) flatSizes.push(s);
  });
  const mergedSizes = normalizeOptionList([...sizeOptions, ...flatSizes], DEFAULT_TRANSFER_SIZE_OPTIONS);
  const usedCategories = await transferProductsCol()
    .distinct('category', { category: { $exists: true, $nin: [null, ''] } })
    .catch(() => []);
  const mergedCategories = normalizeOptionList(
    [...categories, ...usedCategories],
    TRANSFER_CATEGORIES
  );
  return {
    brands: mergedBrands,
    colors: mergedColors,
    sizeOptions: mergedSizes,
    categories: mergedCategories,
  };
}

export async function saveTransferProductOptions(input) {
  await connectMongo();
  const current = await getTransferProductOptions();
  const brands =
    input?.brands != null ? normalizeOptionList(input.brands, []) : current.brands;
  const colors =
    input?.colors != null ? normalizeOptionList(input.colors, []) : current.colors;
  const sizeOptions =
    input?.sizeOptions != null
      ? normalizeOptionList(input.sizeOptions, DEFAULT_TRANSFER_SIZE_OPTIONS)
      : current.sizeOptions;
  const categories =
    input?.categories != null
      ? normalizeOptionList(input.categories, TRANSFER_CATEGORIES)
      : current.categories;
  if (!sizeOptions.length) throw new Error('請至少保留 1 個商品選項');
  if (!categories.length) throw new Error('請至少保留 1 個產品分類');
  await metaCol().replaceOne(
    { _id: 'transfer_product_options' },
    {
      _id: 'transfer_product_options',
      brands,
      colors,
      sizeOptions,
      categories,
      updatedAt: new Date(),
    },
    { upsert: true }
  );
  return { brands, colors, sizeOptions, categories };
}

export async function addTransferProductOption(type, value) {
  return addTransferProductOptionsBatch(type, [value]);
}

export async function addTransferProductOptionsBatch(type, values) {
  const items = normalizeOptionList(
    Array.isArray(values)
      ? values
      : String(values == null ? '' : values).split(/[,，、\n\r;；]+/),
    []
  );
  if (!items.length) throw new Error('請輸入至少 1 個選項');
  const current = await getTransferProductOptions();
  if (type === 'brand') {
    return saveTransferProductOptions({
      brands: [...current.brands, ...items],
      colors: current.colors,
      sizeOptions: current.sizeOptions,
      categories: current.categories,
    });
  }
  if (type === 'color') {
    return saveTransferProductOptions({
      brands: current.brands,
      colors: [...current.colors, ...items],
      sizeOptions: current.sizeOptions,
      categories: current.categories,
    });
  }
  if (type === 'size') {
    return saveTransferProductOptions({
      brands: current.brands,
      colors: current.colors,
      sizeOptions: [...current.sizeOptions, ...items],
      categories: current.categories,
    });
  }
  if (type === 'category') {
    return saveTransferProductOptions({
      brands: current.brands,
      colors: current.colors,
      sizeOptions: current.sizeOptions,
      categories: [...current.categories, ...items],
    });
  }
  throw new Error('type 須為 brand、color、size 或 category');
}

export async function removeTransferProductOption(type, value) {
  const v = String(value == null ? '' : value).trim();
  if (!v) throw new Error('請指定要刪除的選項');
  await connectMongo();
  if (type === 'brand') {
    const n = await transferProductsCol().countDocuments({ brand: v });
    if (n > 0) throw new Error('仍有產品使用此品牌，無法刪除');
  } else if (type === 'color') {
    const n = await transferProductsCol().countDocuments({ color: v });
    if (n > 0) throw new Error('仍有產品使用此顏色，無法刪除');
  } else if (type === 'size') {
    const n = await transferProductsCol().countDocuments({ sizes: v });
    if (n > 0) throw new Error('仍有產品使用此商品選項，無法刪除');
  } else if (type === 'category') {
    const n = await transferProductsCol().countDocuments({ category: v, active: { $ne: false } });
    if (n > 0) throw new Error('仍有產品使用此產品分類，無法刪除');
  } else {
    throw new Error('type 須為 brand、color、size 或 category');
  }
  const doc = await metaCol().findOne({ _id: 'transfer_product_options' });
  const storedBrands = normalizeOptionList(doc?.brands, []);
  const storedColors = normalizeOptionList(doc?.colors, []);
  const storedSizes = normalizeOptionList(doc?.sizeOptions, DEFAULT_TRANSFER_SIZE_OPTIONS);
  const storedCategories = normalizeOptionList(doc?.categories, TRANSFER_CATEGORIES);
  const current = await getTransferProductOptions();
  if (type === 'brand') {
    if (!current.brands.includes(v) && !storedBrands.includes(v)) throw new Error('找不到此品牌選項');
    return saveTransferProductOptions({
      brands: storedBrands.filter((x) => x !== v),
      colors: storedColors,
      sizeOptions: storedSizes,
      categories: storedCategories,
    });
  }
  if (type === 'color') {
    if (!current.colors.includes(v) && !storedColors.includes(v)) throw new Error('找不到此顏色選項');
    return saveTransferProductOptions({
      brands: storedBrands,
      colors: storedColors.filter((x) => x !== v),
      sizeOptions: storedSizes,
      categories: storedCategories,
    });
  }
  if (type === 'size') {
    if (!current.sizeOptions.includes(v) && !storedSizes.includes(v)) throw new Error('找不到此商品選項');
    const nextSizes = storedSizes.filter((x) => x !== v);
    if (!nextSizes.length) throw new Error('請至少保留 1 個商品選項');
    return saveTransferProductOptions({
      brands: storedBrands,
      colors: storedColors,
      sizeOptions: nextSizes,
      categories: storedCategories,
    });
  }
  // category
  if (!current.categories.includes(v) && !storedCategories.includes(v)) throw new Error('找不到此產品分類');
  const nextCategories = storedCategories.filter((x) => x !== v);
  if (!nextCategories.length) throw new Error('請至少保留 1 個產品分類');
  return saveTransferProductOptions({
    brands: storedBrands,
    colors: storedColors,
    sizeOptions: storedSizes,
    categories: nextCategories,
  });
}


/** 以香港時區拆年日時分秒（伺服器本機時區即使是 UTC 也不影響） */
function hkDateParts(d = new Date()) {
  const at = d instanceof Date && !Number.isNaN(d.getTime()) ? d : new Date();
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const pick = (type) => formatted.find((p) => p.type === type)?.value || '00';
  let hour = pick('hour');
  if (hour === '24') hour = '00';
  return {
    year: pick('year'),
    month: pick('month'),
    day: pick('day'),
    hour,
    minute: pick('minute'),
    second: pick('second'),
  };
}

function formatHkDateTime(d = new Date()) {
  const p = hkDateParts(d);
  return `${Number(p.year)}年${Number(p.month)}月${Number(p.day)}日 ${p.hour}:${p.minute}`;
}

async function nextTransferOrderId() {
  const result = await metaCol().findOneAndUpdate(
    { _id: 'transfer_seq' },
    { $inc: { seq: 1 }, $set: { updatedAt: new Date() } },
    { upsert: true, returnDocument: 'after' }
  );
  const doc = result?.value ?? result;
  const seq = typeof doc?.seq === 'number' ? doc.seq : 1;
  return 'TF' + String(seq).padStart(4, '0');
}

/** 貨品調動／庫存門市（含中轉倉與國內倉） */
export const TRANSFER_STORES = [
  '觀塘',
  '荔枝角',
  '灣仔',
  '屯門',
  '屯門中轉倉',
  '觀塘中轉倉',
  '國內倉(秋冬)',
  '國內倉(春夏)',
];
function isWarehouseStore(name) {
  return String(name || '').includes('倉');
}
function retailStoresFrom(list) {
  const src = Array.isArray(list) ? list : [];
  const out = src.filter((s) => s && !isWarehouseStore(s));
  return out.length ? out : ['觀塘', '荔枝角', '灣仔', '屯門'];
}
export const TRANSFER_CATEGORIES = [
  '男士及膝泳褲',
  '男士平腳泳褲',
  '男士三角泳褲',
  '男士沙灘褲',
  '女士比基尼｜坦基尼',
  '女士連體泳衣',
  '女士有袖泳衣',
  '女士泳褲',
  '成人防曬泳裝',
  '成人抓毛保暖泳裝',
  '成人潛水料防寒膠衣',
  '成人競賽泳裝',
  '男童泳褲',
  '女童泳衣',
  '兒童防曬泳裝',
  '兒童抓毛保暖泳裝',
  '兒童潛水料防寒膠衣',
  '兒童競賽泳裝',
  '上水褸',
  '嬰幼兒尿片褲',
  '嬰兒保暖泳裝',
  '嬰兒非充氣浮力泳圈',
  '兒童泳鏡 (0-6歲)',
  '中童泳鏡 (6-14歲)',
  '成人泳鏡',
  '近視泳鏡',
  '中童競賽訓練泳鏡',
  '成人競賽訓練泳鏡',
  '兒童泳帽',
  '成人泳帽',
  '防曬帽子',
  '防水袋｜防水背囊',
  '手機防水套',
  '吸水毛巾｜速乾巾',
  '洗髮水｜沐浴乳｜防曬乳',
  '充氣浮力用品',
  '輔助泳具',
  '戲水玩具',
  '鞋類',
  '其他配件',
  '兒童潛水裝備',
  '成人潛水裝備',
  '成人保暖衣',
  '兒童保暖衣',
  '成人抓毛',
  '兒童抓毛',
  '成人膠衣',
  '兒童膠衣',
  '防曬用品',
  '游水用品',
  '其他',
];

function stripProjectDoc(d) {
  const { _id, updatedAt, users: _u, ...rest } = d;
  return { ...rest, id: rest.id || String(_id) };
}

async function listDocsFromCol(col) {
  const docs = await col.find({ _id: { $ne: 'main' } }).toArray();
  return docs.map(stripProjectDoc);
}

async function replaceProjectCollection(col, list, forceType) {
  const items = (Array.isArray(list) ? list : []).filter((p) => p && p.id);
  // 只 upsert，永不依「沒出現在這次 payload」刪除。
  // 空列表／載入失敗後的整包 PUT 曾把所有項目清掉；關閉項目改走暫停／取消／封存。
  if (!items.length) return;
  for (const p of items) {
    const id = String(p.id);
    const { users: _u, _id, ...rest } = p;
    const doc = {
      ...rest,
      id,
      _id: id,
      type: forceType || rest.type || (forceType === 'rep' ? 'rep' : 'dev'),
      updatedAt: new Date(),
    };
    if (forceType) doc.type = forceType;
    await col.replaceOne({ _id: id }, doc, { upsert: true });
  }
  await col.deleteOne({ _id: 'main' });
}

function isSampleDailyWork(w) {
  if (!w) return true;
  if (SAMPLE_DAILY_TITLES.has(w.title)) return true;
  if (String(w.title || '').includes('逾期示範')) return true;
  if (w.kind === 'settlement' && /示範每日結算|每日結算示範/.test(String(w.title || ''))) return true;
  if (SAMPLE_TPL_TITLES.has(w.title)) return true;
  return false;
}
function isSampleDailyTemplate(t) {
  return !t || SAMPLE_TPL_TITLES.has(t.title);
}
function isSampleProject(p) {
  if (!p) return true;
  // 不可只憑 P001–P003：真實項目建立時也會用這些 id，否則會被清掉並寫回空列表
  if (SAMPLE_PROJECT_CODES.has(p.code)) return true;
  if (SAMPLE_PROJECT_NAMES.has(p.name)) return true;
  return false;
}

/** 香港 8 位電話；允許 +852／空格／橫線，存庫僅 8 位數字（員工登入） */
export function normalizePhone(input) {
  if (input == null) return null;
  let s = String(input).trim();
  if (!s) return null;
  s = s.replace(/[\s\-()]/g, '');
  if (s.startsWith('+852')) s = s.slice(4);
  else if (s.startsWith('852') && s.length === 11) s = s.slice(3);
  if (!/^\d{8}$/.test(s)) return null;
  return s;
}

/** 會員電話：至少 8 位，可長於 8 位（例如內地 11 位）。+852 後接 8 位仍存成 8 位。 */
export function normalizeMemberPhone(input) {
  if (input == null) return null;
  let s = String(input).trim();
  if (!s) return null;
  s = s.replace(/[\s\-()]/g, '');
  if (s.startsWith('+')) s = s.slice(1);
  if (s.startsWith('852') && s.length === 11) s = s.slice(3);
  if (!/^\d{8,20}$/.test(s)) return null;
  return s;
}

export function passwordFromPhone(phone) {
  const p = normalizePhone(phone);
  return p ? p.slice(-4) : '';
}

export function isAdminAccount(u) {
  if (!u) return false;
  return u.login === 'admin' || u.id === 'adm' || u._id === 'adm';
}

export function userNeedsPhoneBind(u) {
  if (!u || isAdminAccount(u)) return false;
  // 主鍵（id/_id）必須已是 8 位電話；僅 login 像電話仍算未完成遷移
  if (normalizePhone(u.id) || normalizePhone(u._id)) return false;
  return true;
}

export function publicUser(u) {
  if (!u) return null;
  const { pw, password, passwordHash, _id, ...rest } = u;
  const id = rest.id || (typeof _id === 'string' ? _id : String(_id || ''));
  const phone = normalizePhone(rest.phone) || normalizePhone(id) || normalizePhone(rest.login) || null;
  const fields = staffFields({ ...rest, id, _id });
  const admin = isAdminAccount({ ...rest, id, _id });
  return {
    ...rest,
    id,
    phone,
    identity: fields.identity,
    employment: fields.employment,
    position: fields.employment,
    role: admin ? 'system_admin' : fields.role,
    needsPhoneBind: userNeedsPhoneBind({ ...rest, id, _id, phone: rest.phone }),
  };
}

const STAFF_IDENTITIES = new Set(['經理', '主管', '員工', '系統管理員']);
const STAFF_EMPLOYMENT = new Set(['兼職', '全職']);
const STAFF_REGION_LIST = ['觀塘', '荔枝角', '灣仔', '屯門', '國內倉', '屯門中轉倉', '觀塘中轉倉', '國內倉(秋冬)', '國內倉(春夏)'];

/** 身份＝經理／主管／員工；職位（employment）＝兼職／全職。舊資料的 position 仍是身份。 */
export function staffFields(u) {
  const isAdmin = !!(u && (String(u.login || '').toLowerCase() === 'admin' || u.id === 'adm' || u._id === 'adm'));
  let identity = String(u?.identity || '').trim();
  let employment = String(u?.employment || '').trim();
  const position = String(u?.position || '').trim();
  if (!identity && STAFF_IDENTITIES.has(position)) identity = position;
  if (!employment && STAFF_EMPLOYMENT.has(position)) employment = position;
  if (!identity) {
    if (isAdmin) identity = '系統管理員';
    else if (u?.role === 'manager') identity = '主管';
    else if (u?.role === 'system_admin') identity = '經理';
    else identity = '員工';
  }
  if (isAdmin) identity = '系統管理員';
  if (!STAFF_IDENTITIES.has(identity)) identity = isAdmin ? '系統管理員' : '員工';
  if (!STAFF_EMPLOYMENT.has(employment)) employment = '全職';
  const role = identity === '員工' ? 'personal' : 'system_admin';
  return { identity, employment, role };
}

function normalizeUserDoc(u) {
  if (!u || typeof u !== 'object') return null;
  const isAdmin = String(u.login || '').toLowerCase() === 'admin' || u.id === 'adm' || u._id === 'adm';
  let phone = normalizePhone(u.phone || (!isAdmin ? u.id || u._id || u.login : null));
  let id;
  let login;
  if (isAdmin) {
    id = 'adm';
    login = 'admin';
    phone = null;
  } else {
    if (!phone) return null;
    id = phone;
    login = phone;
  }
  let units = Array.isArray(u.units) ? u.units.filter(Boolean) : [];
  if (!units.length && u.unit) units = [u.unit];
  const fields = staffFields({ ...u, login: isAdmin ? 'admin' : login, id });
  const identity = fields.identity;
  const position = fields.employment;
  const role = isAdmin ? 'system_admin' : fields.role;
  const pw =
    u.pw != null && String(u.pw) !== ''
      ? String(u.pw)
      : isAdmin
        ? 'admin'
        : passwordFromPhone(phone);
  return {
    _id: id,
    id,
    login,
    phone: phone || undefined,
    pw,
    name: String(u.name || (isAdmin ? '系統管理員' : phone)),
    dept: u.dept != null ? String(u.dept) : units.join('、') || (identity === '員工' ? '—' : '管理層'),
    role: role || 'personal',
    identity,
    position,
    unit: units[0] || null,
    units,
    active: u.active === false ? false : true,
    hiredOn: parseRosterDate(u.hiredOn) || '',
    annualLeaveDays: normalizeAnnualLeaveDays(u.annualLeaveDays),
    needsPhoneBind: false,
    legacyLogin: u.legacyLogin || (!isAdmin && u.login && !normalizePhone(u.login) ? String(u.login) : undefined),
  };
}

const USER_REF_KEYS = new Set([
  'handler',
  'handlers',
  'owner',
  'createdBy',
  'completedBy',
  'by',
  'fromUserId',
  'userId',
  'assignee',
]);

function rewriteIdsInValue(val, oldId, newId) {
  if (val === oldId) return newId;
  if (Array.isArray(val)) return val.map((x) => rewriteIdsInValue(x, oldId, newId));
  if (!val || typeof val !== 'object') return val;
  const out = Array.isArray(val) ? [] : { ...val };
  for (const k of Object.keys(val)) {
    if (USER_REF_KEYS.has(k) && val[k] === oldId) out[k] = newId;
    else if (k === 'removedBy' && val[k] === oldId) out[k] = newId;
    else if (val[k] && typeof val[k] === 'object') out[k] = rewriteIdsInValue(val[k], oldId, newId);
    else out[k] = val[k];
  }
  return out;
}

async function rewriteInCollection(col, oldId, newId) {
  let n = 0;
  const docs = await col.find({ _id: { $ne: 'main' } }).toArray();
  for (const doc of docs) {
    const next = rewriteIdsInValue(doc, oldId, newId);
    if (JSON.stringify(next) !== JSON.stringify(doc)) {
      next.updatedAt = new Date();
      await col.replaceOne({ _id: doc._id }, next);
      n++;
    }
  }
  return n;
}

/** 將各功能文件中的舊使用者 id 改成新電話 id */
export async function rewriteUserRefs(oldId, newId) {
  if (!oldId || !newId || oldId === newId) {
    return { projects: 0, replenishment: 0, daily: false, notifications: false, sessions: 0 };
  }
  await connectMongo();
  const projects = await rewriteInCollection(projectsCol(), oldId, newId);
  const replenishment = await rewriteInCollection(replenishmentProjectsCol(), oldId, newId);
  await rewriteInCollection(secondsProjectsCol(), oldId, newId);
  await rewriteInCollection(reviewProjectsCol(), oldId, newId);
  await moduleLogsCol().updateMany({ userId: String(oldId) }, { $set: { userId: String(newId) } });
  const dailyDoc = await dailyCol().findOne({ _id: 'main' });
  let daily = false;
  if (dailyDoc) {
    const next = rewriteIdsInValue(dailyDoc, oldId, newId);
    if (JSON.stringify(next) !== JSON.stringify(dailyDoc)) {
      next.updatedAt = new Date();
      await dailyCol().replaceOne({ _id: 'main' }, next);
      daily = true;
    }
  }
  const notifDoc = await notificationsCol().findOne({ _id: 'main' });
  let notifications = false;
  if (notifDoc) {
    const next = rewriteIdsInValue(notifDoc, oldId, newId);
    if (JSON.stringify(next) !== JSON.stringify(notifDoc)) {
      next.updatedAt = new Date();
      await notificationsCol().replaceOne({ _id: 'main' }, next);
      notifications = true;
    }
  }
  const sess = await sessionsCol().updateMany({ userId: String(oldId) }, { $set: { userId: String(newId) } });
  return { projects, replenishment, daily, notifications, sessions: sess.modifiedCount || 0 };
}

async function getMigrations() {
  const doc = await metaCol().findOne({ _id: 'migrations' });
  return doc || { _id: 'migrations' };
}
async function setMigrationFlag(key) {
  await metaCol().updateOne({ _id: 'migrations' }, { $set: { [key]: true, updatedAt: new Date() } }, { upsert: true });
}

function legacyUserDoc(u) {
  const phoneDoc = normalizeUserDoc(u);
  if (phoneDoc) return phoneDoc;
  if (!u || typeof u !== 'object') return null;
  const id = String(u.id || u._id || '').trim();
  const login = String(u.login || '').trim();
  if (!id || !login) return null;
  let units = Array.isArray(u.units) ? u.units.filter(Boolean) : [];
  if (!units.length && u.unit) units = [u.unit];
  const fields = staffFields(u);
  const identity = fields.identity;
  const position = fields.employment;
  const role = fields.role;
  return {
    _id: id,
    id,
    login,
    pw: u.pw != null ? String(u.pw) : '',
    name: String(u.name || login),
    dept: u.dept != null ? String(u.dept) : units.join('、') || '—',
    role,
    identity,
    position,
    unit: units[0] || null,
    units,
    active: u.active === false ? false : true,
    needsPhoneBind: true,
    legacyLogin: login,
  };
}

/** projects.main.users → users collection（一人一筆） */
async function migrateUsersV1() {
  const mig = await getMigrations();
  if (mig.usersV1) return;
  const main = await projectsCol().findOne({ _id: 'main' });
  const existingCount = await usersCol().countDocuments();
  let source = Array.isArray(main?.users) ? main.users : [];
  source = source.filter((u) => {
    if (!u) return false;
    if (u.login === 'admin' || u.id === 'adm') return true;
    if (LEGACY_DEMO_LOGINS.has(String(u.login || '').toLowerCase())) return false;
    if (LEGACY_DEMO_IDS.has(u.id)) return false;
    return true;
  });
  if (!source.some((u) => u.login === 'admin')) source.unshift({ ...SEED_ADMIN });

  if (existingCount === 0 && source.length) {
    for (const raw of source) {
      const doc = legacyUserDoc(raw);
      if (!doc) continue;
      await usersCol().updateOne({ _id: doc._id }, { $setOnInsert: doc }, { upsert: true });
    }
    console.log('Migrated users → users collection:', source.length);
  } else if (existingCount === 0) {
    const doc = normalizeUserDoc(SEED_ADMIN);
    await usersCol().insertOne(doc);
    console.log('Seeded admin into users collection');
  }

  if (main && Object.prototype.hasOwnProperty.call(main, 'users')) {
    await projectsCol().updateOne({ _id: 'main' }, { $unset: { users: '' }, $set: { updatedAt: new Date() } });
  }
  await setMigrationFlag('usersV1');
}

/** projects.main.projects[] → 一項目一筆；meta 存 projSeq / moduleLogs */
async function migrateProjectsV1() {
  const mig = await getMigrations();
  if (mig.projectsV1) return;
  const main = await projectsCol().findOne({ _id: 'main' });
  if (main && Array.isArray(main.projects)) {
    const list = main.projects.filter((p) => p && p.id && !isSampleProject(p));
    for (const p of list) {
      const id = String(p.id);
      const { users: _u, ...rest } = p;
      await projectsCol().replaceOne(
        { _id: id },
        { ...rest, id, _id: id, updatedAt: new Date() },
        { upsert: true }
      );
    }
    let projSeq = typeof main.projSeq === 'number' ? main.projSeq : 1;
    let maxN = 0;
    list.forEach((p) => {
      const m = String(p.id || '').match(/^P(\d+)$/);
      if (m) maxN = Math.max(maxN, parseInt(m[1], 10));
    });
    if (maxN >= projSeq) projSeq = maxN + 1;
    // moduleLogs 暫存 meta，下一階段 migrateSplitProjectsAndLogsV1 會拆到 module_logs
    const moduleLogs =
      main.moduleLogs && typeof main.moduleLogs === 'object' ? main.moduleLogs : null;
    const metaSet = { projSeq, repProjSeq: 1, updatedAt: new Date() };
    if (moduleLogs) metaSet.moduleLogs = moduleLogs;
    await metaCol().replaceOne({ _id: 'projects' }, { _id: 'projects', ...metaSet }, { upsert: true });
    await projectsCol().deleteOne({ _id: 'main' });
    console.log('Migrated projects → one doc each:', list.length);
  } else {
    const meta = await metaCol().findOne({ _id: 'projects' });
    if (!meta) {
      await metaCol().insertOne({
        _id: 'projects',
        projSeq: 1,
        repProjSeq: 1,
        updatedAt: new Date(),
      });
    }
  }
  await setMigrationFlag('projectsV1');
}

/** projects 只留開發；補貨搬到 replenishment_projects；moduleLogs → module_logs 一則一筆 */
async function migrateSplitProjectsAndLogsV1() {
  const mig = await getMigrations();
  if (mig.splitProjectsLogsV1) return;

  const mixed = await projectsCol().find({ _id: { $ne: 'main' } }).toArray();
  let moved = 0;
  for (const doc of mixed) {
    if (doc.type === 'rep') {
      const id = String(doc.id || doc._id);
      const { users: _u, ...rest } = doc;
      await replenishmentProjectsCol().replaceOne(
        { _id: id },
        { ...rest, id, type: 'rep', _id: id, updatedAt: new Date() },
        { upsert: true }
      );
      await projectsCol().deleteOne({ _id: doc._id });
      moved++;
    } else if (!doc.type) {
      await projectsCol().updateOne({ _id: doc._id }, { $set: { type: 'dev' } });
    }
  }

  const meta = (await metaCol().findOne({ _id: 'projects' })) || {};
  if (meta.moduleLogs && typeof meta.moduleLogs === 'object') {
    const docs = [];
    for (const mod of Object.keys(meta.moduleLogs)) {
      const arr = Array.isArray(meta.moduleLogs[mod]) ? meta.moduleLogs[mod] : [];
      arr.forEach((l, i) => {
        if (!l) return;
        docs.push({
          module: String(mod),
          time: l.time || '',
          user: l.user || '',
          userId: l.userId || '',
          userName: l.userName || '',
          userPhone: l.userPhone || null,
          action: l.action || '',
          detail: l.detail || '',
          createdAt: new Date(),
          seq: arr.length - i,
        });
      });
    }
    if (docs.length) {
      for (let i = 0; i < docs.length; i += 400) {
        await moduleLogsCol().insertMany(docs.slice(i, i + 400));
      }
      console.log('Migrated module_logs entries:', docs.length);
    }
  }

  let projSeq = typeof meta.projSeq === 'number' ? meta.projSeq : 1;
  let repProjSeq = typeof meta.repProjSeq === 'number' ? meta.repProjSeq : 1;
  const prodDocs = await listDocsFromCol(projectsCol());
  const repDocs = await listDocsFromCol(replenishmentProjectsCol());
  let maxP = 0;
  let maxR = 0;
  prodDocs.forEach((p) => {
    const m = String(p.id || '').match(/^P(\d+)$/i);
    if (m) maxP = Math.max(maxP, parseInt(m[1], 10));
  });
  repDocs.forEach((p) => {
    const m = String(p.id || '').match(/^[PR](\d+)$/i);
    if (m) maxR = Math.max(maxR, parseInt(m[1], 10));
  });
  if (maxP >= projSeq) projSeq = maxP + 1;
  if (maxR >= repProjSeq) repProjSeq = maxR + 1;

  await metaCol().updateOne(
    { _id: 'projects' },
    {
      $set: { projSeq, repProjSeq, updatedAt: new Date() },
      $unset: { moduleLogs: '' },
    },
    { upsert: true }
  );

  await setMigrationFlag('splitProjectsLogsV1');
  console.log('Split collections: moved replenishment projects:', moved);
}

async function ensureAdminInDb() {
  const admin = await usersCol().findOne({ login: 'admin' });
  if (!admin) {
    await usersCol().insertOne(normalizeUserDoc(SEED_ADMIN));
    return;
  }
  // keep existing admin; ensure active
  if (admin.active === false) {
    await usersCol().updateOne({ _id: admin._id }, { $set: { active: true } });
  }
}

/** 啟動時清掉示範種子（保留 admin 與真實資料）。 */
export async function purgeSampleDataOnce() {
  if (!db) throw new Error('Mongo not connected');
  let changed = false;

  for (const col of [projectsCol(), replenishmentProjectsCol()]) {
    const sampleProjIds = [];
    const cursor = col.find({ _id: { $ne: 'main' } });
    for await (const doc of cursor) {
      const p = { ...doc, id: doc.id || doc._id };
      if (isSampleProject(p)) sampleProjIds.push(doc._id);
    }
    if (sampleProjIds.length) {
      await col.deleteMany({ _id: { $in: sampleProjIds } });
      changed = true;
    }
  }

  const legacyUsers = await usersCol()
    .find({
      $or: [
        { login: { $in: [...LEGACY_DEMO_LOGINS] } },
        { id: { $in: [...LEGACY_DEMO_IDS] } },
        { _id: { $in: [...LEGACY_DEMO_IDS] } },
      ],
    })
    .toArray();
  const toRemove = legacyUsers.filter((u) => u.login !== 'admin' && u.id !== 'adm' && u._id !== 'adm');
  if (toRemove.length) {
    await usersCol().deleteMany({ _id: { $in: toRemove.map((u) => u._id) } });
    changed = true;
  }
  await ensureAdminInDb();

  try {
    const logDocs = await moduleLogsCol().find({}).limit(2000).toArray();
    const badIds = logDocs
      .filter((l) => SAMPLE_LOG_RE.test(`${(l && l.detail) || ''}|${(l && l.action) || ''}`))
      .map((l) => l._id);
    if (badIds.length) {
      await moduleLogsCol().deleteMany({ _id: { $in: badIds } });
      changed = true;
    }
  } catch (e) {
    /* ignore */
  }

  const dailyDoc = await dailyCol().findOne({ _id: 'main' });
  if (dailyDoc) {
    const works = Array.isArray(dailyDoc.works) ? dailyDoc.works : [];
    const tpls = Array.isArray(dailyDoc.recurringTemplates) ? dailyDoc.recurringTemplates : [];
    const opLogs = Array.isArray(dailyDoc.opLogs) ? dailyDoc.opLogs : [];
    const removedTplIds = new Set(tpls.filter(isSampleDailyTemplate).map((t) => t.id).filter(Boolean));
    const nextTpls = tpls.filter((t) => !isSampleDailyTemplate(t));
    const nextWorks = works.filter(
      (w) => !isSampleDailyWork(w) && !(w.templateId && removedTplIds.has(w.templateId))
    );
    const nextLogs = opLogs.filter((l) => {
      const blob = `${(l && l.detail) || ''}|${(l && l.action) || ''}`;
      return !SAMPLE_LOG_RE.test(blob);
    });
    if (nextWorks.length !== works.length || nextTpls.length !== tpls.length || nextLogs.length !== opLogs.length) {
      await saveDaily({
        version: dailyDoc.version || 2,
        works: nextWorks,
        recurringTemplates: nextTpls,
        opLogs: nextLogs,
      });
      changed = true;
    }
  }

  if (changed) console.log('Purged leftover sample/demo seed data from MongoDB.');
  return changed;
}

const EMPTY_DAILY = { version: 2, works: [], recurringTemplates: [], opLogs: [] };
const EMPTY_NOTIFICATIONS = { notifications: [], notifSeq: 1 };

function preferDailyWork(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a.status === 'done' && b.status !== 'done') return a;
  if (b.status === 'done' && a.status !== 'done') return b;
  const ta = String(a.updatedAt || a.completedAt || '');
  const tb = String(b.updatedAt || b.completedAt || '');
  return tb.localeCompare(ta) >= 0 ? b : a;
}

function parseDailyDueYmd(v) {
  if (v == null || v === '') return '';
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  m = s.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日/);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  return '';
}

function dedupeDailyWorksServer(works) {
  const byId = new Map();
  for (const w of works || []) {
    if (!w || w.id == null) continue;
    const id = String(w.id);
    byId.set(id, preferDailyWork(byId.get(id), w));
  }
  const bySem = new Map();
  for (const w of byId.values()) {
    const kind = String(w.kind || '');
    const unit = String(w.unit || '');
    const due = parseDailyDueYmd(w.dueDate) || String(w.dueDate || '');
    let key;
    if (kind === 'recurring') {
      key = `recTitle|${String(w.title || '').trim()}|${unit}|${due}`;
    } else if (kind === 'settlement') {
      key = `set|${unit}|${due}`;
    } else {
      key = `id|${String(w.id)}`;
    }
    bySem.set(key, preferDailyWork(bySem.get(key), w));
  }
  return Array.from(bySem.values());
}

function dedupeDailyTemplatesServer(templates) {
  const byId = new Map();
  for (const t of templates || []) {
    if (!t || t.id == null) continue;
    byId.set(String(t.id), t);
  }
  const bySem = new Map();
  const idMap = {};
  for (const t of byId.values()) {
    const units = (Array.isArray(t.units) ? t.units : []).map(String).slice().sort().join(',');
    const key = `${String(t.title || '').trim()}|${units}`;
    const prev = bySem.get(key);
    if (!prev) {
      bySem.set(key, t);
      continue;
    }
    let keep = prev;
    let drop = t;
    if ((!prev.active && t.active) || (prev.active === t.active && String(t.id).localeCompare(String(prev.id)) > 0)) {
      keep = t;
      drop = prev;
    }
    bySem.set(key, keep);
    idMap[String(drop.id)] = String(keep.id);
  }
  return { templates: Array.from(bySem.values()), idMap };
}

function normalizeDailyPayload(data) {
  const raw = data && typeof data === 'object' ? data : {};
  let works = Array.isArray(raw.works) ? raw.works.slice() : [];
  let recurringTemplates = Array.isArray(raw.recurringTemplates) ? raw.recurringTemplates.slice() : [];
  const opLogs = Array.isArray(raw.opLogs) ? raw.opLogs.slice() : [];
  const tpl = dedupeDailyTemplatesServer(recurringTemplates);
  recurringTemplates = tpl.templates;
  if (Object.keys(tpl.idMap).length) {
    works = works.map((w) => {
      if (!w || w.kind !== 'recurring') return w;
      const tid = String(w.templateId || '');
      if (tpl.idMap[tid]) return { ...w, templateId: tpl.idMap[tid] };
      return w;
    });
  }
  works = works.map((w) => {
    if (!w) return w;
    const due = parseDailyDueYmd(w.dueDate);
    return due ? { ...w, dueDate: due } : w;
  });
  works = dedupeDailyWorksServer(works);
  return {
    version: raw.version || 2,
    works,
    recurringTemplates,
    opLogs,
  };
}

function mergeDailyWorksById(existingArr, incomingArr) {
  const m = new Map();
  for (const x of existingArr || []) {
    if (!x || x.id == null) continue;
    const id = String(x.id);
    m.set(id, preferDailyWork(m.get(id), x));
  }
  for (const x of incomingArr || []) {
    if (!x || x.id == null) continue;
    const id = String(x.id);
    m.set(id, preferDailyWork(m.get(id), x));
  }
  return Array.from(m.values());
}

function mergeDailyTemplatesById(existingArr, incomingArr) {
  const m = new Map();
  for (const x of existingArr || []) {
    if (!x || x.id == null) continue;
    m.set(String(x.id), x);
  }
  for (const x of incomingArr || []) {
    if (!x || x.id == null) continue;
    m.set(String(x.id), x);
  }
  return Array.from(m.values());
}

function dailyOpLogMergeKey(l) {
  return [l?.time || '', l?.userId || l?.user || '', l?.action || '', l?.detail || ''].join('|');
}

function mergeDailyOpLogs(existingArr, incomingArr) {
  const m = new Map();
  for (const l of existingArr || []) m.set(dailyOpLogMergeKey(l), l);
  for (const l of incomingArr || []) m.set(dailyOpLogMergeKey(l), l);
  return Array.from(m.values())
    .sort((a, b) => String(b?.time || '').localeCompare(String(a?.time || '')))
    .slice(0, 500);
}

export async function getDaily() {
  await connectMongo();
  const doc = await dailyCol().findOne({ _id: 'main' });
  if (!doc) return { ...EMPTY_DAILY };
  const { _id, updatedAt, ...rest } = doc;
  const normalized = normalizeDailyPayload(Object.keys(rest).length ? rest : { ...EMPTY_DAILY });
  return normalized;
}

export async function saveDaily(data) {
  await connectMongo();
  const prev = await getDaily();
  const incoming = data && typeof data === 'object' ? data : {};
  const merged = {
    version: incoming.version || prev.version || 2,
    works: mergeDailyWorksById(prev.works, incoming.works),
    recurringTemplates: mergeDailyTemplatesById(prev.recurringTemplates, incoming.recurringTemplates),
    opLogs: mergeDailyOpLogs(prev.opLogs, incoming.opLogs),
  };
  const normalized = normalizeDailyPayload(merged);
  const payload = { ...normalized, _id: 'main', updatedAt: new Date() };
  await dailyCol().replaceOne({ _id: 'main' }, payload, { upsert: true });
  return { ok: true };
}

async function getProjectsMeta() {
  let meta = await metaCol().findOne({ _id: 'projects' });
  if (!meta) {
    meta = {
      _id: 'projects',
      projSeq: 1,
      repProjSeq: 1,
      updatedAt: new Date(),
    };
    await metaCol().insertOne(meta);
  }
  if (typeof meta.repProjSeq !== 'number') {
    meta.repProjSeq = 1;
    await metaCol().updateOne({ _id: 'projects' }, { $set: { repProjSeq: 1 } });
  }
  if (typeof meta.secProjSeq !== 'number') {
    meta.secProjSeq = 1;
    await metaCol().updateOne({ _id: 'projects' }, { $set: { secProjSeq: 1 } });
  }
  if (typeof meta.revProjSeq !== 'number') {
    meta.revProjSeq = 1;
    await metaCol().updateOne({ _id: 'projects' }, { $set: { revProjSeq: 1 } });
  }
  return meta;
}

const MODULE_LOG_KEYS = ['daily', 'production', 'replenishment', 'seconds', 'reviews', 'push'];

async function getModuleLogsGrouped(limitPerModule = 400) {
  const out = { daily: [], production: [], replenishment: [], seconds: [], reviews: [], push: [] };
  for (const mod of MODULE_LOG_KEYS) {
    const rows = await moduleLogsCol()
      .find({ module: mod })
      .sort({ createdAt: -1, seq: -1 })
      .limit(limitPerModule)
      .toArray();
    out[mod] = rows.map((l) => ({
      time: l.time || '',
      user: l.user || '',
      userId: l.userId || '',
      userName: l.userName || '',
      userPhone: l.userPhone || null,
      action: l.action || '',
      detail: l.detail || '',
    }));
  }
  return out;
}

/** 過渡：用前端送來的 moduleLogs 陣列覆寫各模組流水 */
async function replaceModuleLogsFromBlob(moduleLogs) {
  if (!moduleLogs || typeof moduleLogs !== 'object') return;
  for (const mod of MODULE_LOG_KEYS) {
    const arr = Array.isArray(moduleLogs[mod]) ? moduleLogs[mod] : [];
    await moduleLogsCol().deleteMany({ module: mod });
    if (!arr.length) continue;
    const docs = arr.map((l, i) => ({
      module: mod,
      time: (l && l.time) || '',
      user: (l && l.user) || '',
      userId: (l && l.userId) || '',
      userName: (l && l.userName) || '',
      userPhone: (l && l.userPhone) || null,
      action: (l && l.action) || '',
      detail: (l && l.detail) || '',
      createdAt: new Date(),
      seq: arr.length - i,
    }));
    for (let i = 0; i < docs.length; i += 400) {
      await moduleLogsCol().insertMany(docs.slice(i, i + 400));
    }
  }
}

export async function appendModuleLog(entry) {
  await connectMongo();
  const module = String(entry?.module || 'daily');
  const doc = {
    module,
    time: entry?.time || '',
    user: entry?.user || '',
    userId: entry?.userId || '',
    userName: entry?.userName || '',
    userPhone: entry?.userPhone || null,
    action: entry?.action || '',
    detail: entry?.detail || '',
    projectId: entry?.projectId || null,
    createdAt: new Date(),
    seq: Date.now(),
  };
  await moduleLogsCol().insertOne(doc);
  return doc;
}

export async function listUsersPublic() {
  await connectMongo();
  const docs = await usersCol().find({}).sort({ login: 1 }).toArray();
  const ctx = await loadLeaveQuotaContext();
  return docs.map((doc) => attachLeaveQuota(publicUser(doc), doc, ctx.leaves, ctx.rosterDocs));
}

const ROSTER_VALUES = new Set(['觀塘', '荔枝角', '灣仔', '屯門', '休息', '請假', 'Off', 'AL']);
const ROSTER_DUTY_TYPES = new Set(['Do', 'Off', 'AL']);
const ROSTER_STORE_VALUES = new Set(['觀塘', '荔枝角', '灣仔', '屯門']);
const ROSTER_MAX_ENTRIES = 8;
const ROSTER_COLORS = new Set(['red', 'yellow', 'black', 'green', 'blue', 'orange']);

function rosterCol() {
  return db.collection('roster_cells');
}

function normalizeRosterColor(raw) {
  const color = String(raw || '').trim().toLowerCase();
  return ROSTER_COLORS.has(color) ? color : '';
}

function rosterDutyTypeOf(raw, value) {
  const typed = String(raw?.dutyType || '').trim();
  if (ROSTER_DUTY_TYPES.has(typed)) return typed;
  if (value === 'Off' || value === '休息') return 'Off';
  if (value === 'AL' || value === '請假') return 'AL';
  if (ROSTER_STORE_VALUES.has(value)) return 'Do';
  return '';
}

function normalizeRosterEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  let value = String(raw.value || '').trim();
  const dutyType = rosterDutyTypeOf(raw, value);
  if (dutyType === 'Off') value = value === '休息' ? '休息' : 'Off';
  if (dutyType === 'AL') value = value === '請假' ? '請假' : 'AL';
  if (dutyType === 'Do' && !ROSTER_STORE_VALUES.has(value)) return null;
  if (!ROSTER_VALUES.has(value)) return null;
  const shift = dutyType === 'Do' ? String(raw.shift || '').trim().slice(0, 40) : '';
  const period = (dutyType === 'AL' && value === 'AL') ? normalizeLeavePeriod(raw.period) : '';
  return {
    value,
    dutyType: dutyType || (ROSTER_STORE_VALUES.has(value) ? 'Do' : ''),
    shift,
    period,
    note: String(raw.note || '').trim().slice(0, 200),
    color: normalizeRosterColor(raw.color),
  };
}

function rosterEntriesFromDoc(doc) {
  if (Array.isArray(doc?.entries) && doc.entries.length) {
    const out = [];
    for (const item of doc.entries) {
      const entry = normalizeRosterEntry(item);
      if (entry) out.push(entry);
      if (out.length >= ROSTER_MAX_ENTRIES) break;
    }
    return out;
  }
  const value = String(doc?.value || '').trim();
  if (!ROSTER_VALUES.has(value)) return [];
  const entry = normalizeRosterEntry({
    value,
    dutyType: doc?.dutyType,
    shift: doc?.shift,
    period: doc?.period,
    note: doc?.note,
    color: doc?.color,
  });
  return entry ? [entry] : [];
}

function publicRosterCell(doc) {
  const entries = rosterEntriesFromDoc(doc);
  if (!entries.length) return null;
  const primary = entries[0];
  return {
    userId: String(doc.userId || ''),
    date: String(doc.date || ''),
    value: primary.value,
    dutyType: primary.dutyType || '',
    shift: primary.shift,
    period: primary.period || '',
    note: primary.note,
    entries,
  };
}

async function assertRosterShiftsAllowed(entries) {
  const needed = [...new Set(entries.map((e) => e.shift).filter(Boolean))];
  if (!needed.length) return;
  const settings = await getSystemSettingsInternal();
  const allowed = new Set((settings.shiftPeriods || []).map((item) => item.label));
  for (const label of needed) {
    if (!allowed.has(label)) throw new Error('請選擇已設定的時間段');
  }
}

function isPartTimeStaff(u) {
  if (!u || isAdminAccount(u)) return false;
  const fields = staffFields(u);
  return fields.employment === '兼職' || String(u.position || '') === '兼職';
}

export function canEditRoster(user) {
  if (!user || isPartTimeStaff(user)) return false;
  if (isAdminAccount(user)) return true;
  const identity = staffFields(user).identity;
  return identity === '經理' || identity === '主管' || identity === '系統管理員';
}

function hkMonthKey(date = new Date()) {
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  return formatted.slice(0, 7);
}

function parseRosterDate(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

export async function getRosterMonth(month) {
  await connectMongo();
  const key = String(month || '');
  if (!/^\d{4}-\d{2}$/.test(key)) throw new Error('請選擇月份');
  const docs = await rosterCol().find({ date: { $regex: `^${key}-` } }).toArray();
  return {
    month: key,
    cells: docs.map((doc) => publicRosterCell(doc)).filter((cell) => cell && cell.userId && cell.date),
  };
}

export async function setRosterCell(actor, body) {
  await connectMongo();
  if (!canEditRoster(actor)) throw new Error('沒有權限修改更表');
  const userId = String(body?.userId || '').trim();
  const date = parseRosterDate(body?.date);
  if (!userId || !date) throw new Error('請選擇員工和日期');
  let entries = [];
  if (Array.isArray(body?.entries)) {
    for (const item of body.entries) {
      const entry = normalizeRosterEntry(item);
      if (!entry) throw new Error('請選擇更類型：Do、Off 或 AL');
      entries.push(entry);
      if (entries.length > ROSTER_MAX_ENTRIES) throw new Error(`同一天最多 ${ROSTER_MAX_ENTRIES} 段`);
    }
  } else {
    const raw = body?.value == null ? '' : String(body.value).trim();
    if (raw) {
      const entry = normalizeRosterEntry({
        value: raw,
        shift: body?.shift,
        note: body?.note,
      });
      if (!entry) throw new Error('請選擇更類型：Do、Off 或 AL');
      entries = [entry];
    }
  }
  await assertRosterShiftsAllowed(entries);
  const target = await usersCol().findOne({ $or: [{ _id: userId }, { id: userId }, { phone: userId }] });
  if (!target || isAdminAccount(target)) throw new Error('找不到這位員工');
  const month = date.slice(0, 7);
  if (target.active === false && month >= hkMonthKey()) {
    throw new Error('已停用的員工只可以改過去月份的更表');
  }
  const uid = String(target.id || target._id);
  const _id = `${uid}|${date}`;
  const previous = await rosterCol().findOne({ _id });
  await assertAlQuotaForRosterChange(target, date, previous, entries);
  if (!entries.length) {
    await rosterCol().deleteOne({ _id });
    return {
      ok: true,
      userId: uid,
      date,
      value: null,
      dutyType: '',
      shift: '',
      period: '',
      note: '',
      entries: [],
      quota: await quotaForUserDoc(target),
    };
  }
  const primary = entries[0];
  await rosterCol().replaceOne(
    { _id },
    {
      _id,
      userId: uid,
      date,
      value: primary.value,
      dutyType: primary.dutyType || '',
      shift: primary.shift,
      period: primary.period || '',
      note: primary.note,
      entries,
      updatedBy: String(actor.id || actor._id || ''),
      updatedAt: new Date(),
    },
    { upsert: true }
  );
  return {
    ok: true,
    userId: uid,
    date,
    value: primary.value,
    dutyType: primary.dutyType || '',
    shift: primary.shift,
    period: primary.period || '',
    note: primary.note,
    entries,
    quota: await quotaForUserDoc(target),
  };
}

function leaveRequestsCol() {
  return db.collection('leave_requests');
}

const LEAVE_TYPES = new Set(['年假', '病假', '事假']);
const MAX_LEAVE_SPAN = 366;

function normalizeAnnualLeaveDays(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(366, Math.floor(n));
}

function ymdParts(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return { y, mo, d };
}

function ymdString(y, mo, d) {
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function addDaysYmd(value, days) {
  const p = ymdParts(value);
  if (!p) return null;
  const dt = new Date(Date.UTC(p.y, p.mo - 1, p.d + days));
  return ymdString(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function inclusiveLeaveDays(start, end) {
  const a = ymdParts(start);
  const b = ymdParts(end);
  if (!a || !b) return 0;
  const ms = Date.UTC(b.y, b.mo - 1, b.d) - Date.UTC(a.y, a.mo - 1, a.d);
  return Math.round(ms / 86400000) + 1;
}

function eachYmd(start, end) {
  const n = inclusiveLeaveDays(start, end);
  const out = [];
  for (let i = 0; i < n; i += 1) out.push(addDaysYmd(start, i));
  return out;
}

function clampYmd(y, mo, d) {
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return ymdString(y, mo, Math.min(d, last));
}

function leaveYearStart(hiredOn, today) {
  const hired = ymdParts(hiredOn);
  const now = ymdParts(today);
  if (!hired || !now) return null;
  if (today < hiredOn) return hiredOn;
  let start = clampYmd(now.y, hired.mo, hired.d);
  if (start > today) start = clampYmd(now.y - 1, hired.mo, hired.d);
  if (start < hiredOn) return hiredOn;
  return start;
}

function leaveYearEndExclusive(yearStart, hiredOn) {
  const hired = ymdParts(hiredOn);
  const start = ymdParts(yearStart);
  if (!hired || !start) return null;
  return clampYmd(start.y + 1, hired.mo, hired.d);
}

function normalizeLeavePeriod(raw) {
  const period = String(raw || '').trim();
  if (period === '上午' || period === 'AM' || period === 'am') return '上午';
  if (period === '下午' || period === 'PM' || period === 'pm') return '下午';
  return '全日';
}

function leavePeriodDays(period) {
  return normalizeLeavePeriod(period) === '全日' ? 1 : 0.5;
}

function leaveBounds(doc) {
  const start = parseRosterDate(doc?.startDate || doc?.date);
  const end = parseRosterDate(doc?.endDate || doc?.startDate || doc?.date);
  if (!start || !end || end < start) return null;
  const slots = leaveSlotsFromDoc(doc);
  return { start, end, days: slots.length ? leaveDaysFromSlots(slots) : inclusiveLeaveDays(start, end) };
}

function leaveSlotsFromDoc(doc) {
  if (Array.isArray(doc?.slots) && doc.slots.length) {
    const out = [];
    const seen = new Set();
    for (const item of doc.slots) {
      const date = parseRosterDate(item?.date);
      if (!date || seen.has(date)) continue;
      seen.add(date);
      out.push({ date, period: normalizeLeavePeriod(item?.period) });
    }
    out.sort((a, b) => a.date.localeCompare(b.date));
    if (out.length) return out;
  }
  const start = parseRosterDate(doc?.startDate || doc?.date);
  const end = parseRosterDate(doc?.endDate || doc?.startDate || doc?.date);
  if (!start || !end || end < start) return [];
  return eachYmd(start, end).map((date) => ({ date, period: '全日' }));
}

function leaveDaysFromSlots(slots) {
  return (slots || []).reduce((sum, slot) => sum + leavePeriodDays(slot?.period), 0);
}

function normalizeLeaveSlotsInput(body, startDate, endDate) {
  if (Array.isArray(body?.slots) && body.slots.length) {
    const slots = leaveSlotsFromDoc({ slots: body.slots, startDate, endDate });
    if (!slots.length) throw new Error('請選擇日期段');
    if (slots[0].date !== startDate || slots[slots.length - 1].date !== endDate) {
      throw new Error('請假日期與開始／結束日期不一致');
    }
    const expected = eachYmd(startDate, endDate);
    if (slots.length !== expected.length || slots.some((slot, idx) => slot.date !== expected[idx])) {
      throw new Error('請假日期須連續');
    }
    return slots;
  }
  return eachYmd(startDate, endDate).map((date) => ({ date, period: '全日' }));
}

function rosterAlPortion(doc) {
  const entries = rosterEntriesFromDoc(doc);
  let al = 0;
  let legacyLeave = false;
  for (const entry of entries) {
    if (entry.value === 'AL') al += leavePeriodDays(entry.period || '全日');
    else if (entry.value === '請假') legacyLeave = true;
  }
  return { al: Math.min(1, al), legacyLeave };
}

function countLeaveQuotaUsed(leaves, rosterDocs, userId, yearStart, yearEnd, ignoreDate) {
  const portions = new Map();
  const approvedAnnual = new Set();
  for (const doc of leaves || []) {
    if (userId && String(doc.userId) !== String(userId)) continue;
    if (String(doc.leaveType || '') !== '年假') continue;
    if (doc.status !== '待審' && doc.status !== '已同意') continue;
    for (const slot of leaveSlotsFromDoc(doc)) {
      if (slot.date < yearStart || slot.date >= yearEnd) continue;
      if (ignoreDate && slot.date === ignoreDate) continue;
      if (doc.status === '已同意') approvedAnnual.add(slot.date);
      const days = leavePeriodDays(slot.period);
      portions.set(slot.date, Math.max(portions.get(slot.date) || 0, days));
    }
  }
  for (const cell of rosterDocs || []) {
    if (userId && String(cell.userId) !== String(userId)) continue;
    const date = String(cell.date || '');
    if (!date || date < yearStart || date >= yearEnd) continue;
    if (ignoreDate && date === ignoreDate) continue;
    const info = rosterAlPortion(cell);
    let add = info.al;
    if (!add && info.legacyLeave && approvedAnnual.has(date)) add = 1;
    if (add) portions.set(date, Math.max(portions.get(date) || 0, add));
  }
  let used = 0;
  for (const days of portions.values()) used += days;
  return used;
}

async function loadLeaveQuotaContext(userId) {
  const leaveQuery = {
    leaveType: '年假',
    status: { $in: ['待審', '已同意'] },
  };
  if (userId) leaveQuery.userId = String(userId);
  const rosterQuery = {
    $or: [
      { value: { $in: ['AL', '請假'] } },
      { dutyType: 'AL' },
      { 'entries.value': { $in: ['AL', '請假'] } },
      { 'entries.dutyType': 'AL' },
    ],
  };
  if (userId) rosterQuery.userId = String(userId);
  const [leaves, rosterDocs] = await Promise.all([
    leaveRequestsCol().find(leaveQuery).toArray(),
    rosterCol().find(rosterQuery).toArray(),
  ]);
  return { leaves, rosterDocs };
}

async function quotaForUserDoc(userDoc) {
  const source = userDoc || {};
  const userId = String(source.id || source._id || '');
  const ctx = userId ? await loadLeaveQuotaContext(userId) : { leaves: [], rosterDocs: [] };
  return attachLeaveQuota(publicUser(source), source, ctx.leaves, ctx.rosterDocs);
}

async function assertAlQuotaForRosterChange(userDoc, date, previous, entries) {
  const nextPortion = rosterAlPortion({ entries, value: entries[0]?.value, dutyType: entries[0]?.dutyType, period: entries[0]?.period });
  const prevPortion = rosterAlPortion(previous);
  if (nextPortion.al <= prevPortion.al) return;
  const hiredOn = parseRosterDate(userDoc?.hiredOn) || '';
  if (!hiredOn) throw new Error('無法扣除假期額度：請先由主管在員工資料設定入職日期');
  const annualLeaveDays = normalizeAnnualLeaveDays(userDoc?.annualLeaveDays);
  const yearStart = leaveYearStart(hiredOn, date);
  const yearEnd = yearStart ? leaveYearEndExclusive(yearStart, hiredOn) : '';
  if (!yearStart || !yearEnd) throw new Error('無法扣除假期額度');
  const userId = String(userDoc.id || userDoc._id || '');
  const ctx = await loadLeaveQuotaContext(userId);
  const used = countLeaveQuotaUsed(ctx.leaves, ctx.rosterDocs, userId, yearStart, yearEnd, date);
  const remaining = annualLeaveDays - used;
  if (nextPortion.al > remaining) {
    throw new Error(`無法扣除假期額度，尚餘 ${Math.max(0, remaining)} 日`);
  }
}

function monthBounds(key) {
  const m = String(key || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  const start = ymdString(y, mo, 1);
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return { start, end: ymdString(y, mo, last) };
}

function rangesOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart <= bEnd && bStart <= aEnd;
}

function attachLeaveQuota(pub, userDoc, leaves, rosterDocs) {
  const hiredOn = parseRosterDate(userDoc?.hiredOn || pub?.hiredOn) || '';
  const annualLeaveDays = normalizeAnnualLeaveDays(
    userDoc?.annualLeaveDays != null ? userDoc.annualLeaveDays : pub?.annualLeaveDays
  );
  const today = hkTodayYmd();
  const yearStart = hiredOn ? leaveYearStart(hiredOn, today) : '';
  const yearEnd = yearStart ? leaveYearEndExclusive(yearStart, hiredOn) : '';
  const userId = String(userDoc?.id || userDoc?._id || pub?.id || '');
  const used = yearStart && yearEnd
    ? countLeaveQuotaUsed(leaves, rosterDocs, userId, yearStart, yearEnd)
    : 0;
  const remaining = hiredOn ? Math.max(0, Math.round((annualLeaveDays - used) * 2) / 2) : null;
  return {
    ...pub,
    hiredOn,
    annualLeaveDays,
    leaveRemaining: remaining,
    leaveYearStart: yearStart || '',
    leaveYearEnd: yearEnd || '',
  };
}

async function actorLeaveQuota(actor) {
  const user = await getUserById(actor?.id || actor?._id);
  return quotaForUserDoc(user || actor || {});
}

let leaveIndexReady = false;
async function ensureLeaveIndexes() {
  if (leaveIndexReady) return;
  await leaveRequestsCol().createIndex({ date: 1, createdAt: -1 });
  await leaveRequestsCol().createIndex({ userId: 1, date: 1, status: 1 });
  await leaveRequestsCol().createIndex({ startDate: 1, endDate: 1, createdAt: -1 });
  leaveIndexReady = true;
}

function canApplyLeaveAccount(user) {
  if (!user || user.active === false || isAdminAccount(user)) return false;
  return staffFields(user).identity !== '系統管理員';
}

function publicLeave(doc) {
  const at = doc.createdAt instanceof Date ? doc.createdAt : new Date(doc.createdAt);
  const bounds = leaveBounds(doc) || { start: String(doc.date || ''), end: String(doc.date || ''), days: 0 };
  return {
    id: String(doc._id),
    userId: String(doc.userId || ''),
    userName: String(doc.userName || ''),
    date: bounds.start,
    startDate: bounds.start,
    endDate: bounds.end,
    days: bounds.days,
    slots: leaveSlotsFromDoc(doc),
    leaveType: String(doc.leaveType || ''),
    note: String(doc.note || ''),
    status: String(doc.status || ''),
    at: at.toISOString(),
    atLabel: hkClockLabel(at),
  };
}

export async function listLeaveRequests(actor, month) {
  await connectMongo();
  await ensureLeaveIndexes();
  const bounds = monthBounds(String(month || ''));
  if (!bounds) throw new Error('請選擇月份');
  const quota = await actorLeaveQuota(actor);
  if (!canEditRoster(actor)) return { rows: [], canReview: false, quota };
  const docs = await leaveRequestsCol()
    .find({
      $or: [
        { startDate: { $lte: bounds.end }, endDate: { $gte: bounds.start } },
        { startDate: { $exists: false }, date: { $gte: bounds.start, $lte: bounds.end } },
      ],
    })
    .sort({ createdAt: -1 })
    .limit(200)
    .toArray();
  return { rows: docs.map(publicLeave), canReview: true, quota };
}

export async function createLeaveRequest(actor, body) {
  await connectMongo();
  await ensureLeaveIndexes();
  if (!canApplyLeaveAccount(actor)) throw new Error('這個賬號不能申請請假');
  const startDate = parseRosterDate(body?.startDate || body?.date);
  const endDate = parseRosterDate(body?.endDate || body?.startDate || body?.date);
  if (!startDate || !endDate) throw new Error('請選擇日期段');
  if (endDate < startDate) throw new Error('結束日期不能早於開始日期');
  const spanDays = inclusiveLeaveDays(startDate, endDate);
  if (spanDays < 1 || spanDays > MAX_LEAVE_SPAN) throw new Error('請假天數須在 1 至 366 日');
  const slots = normalizeLeaveSlotsInput(body, startDate, endDate);
  const days = leaveDaysFromSlots(slots);
  if (days < 0.5) throw new Error('請選擇請假日期');
  const leaveType = String(body?.leaveType || '').trim();
  if (!LEAVE_TYPES.has(leaveType)) throw new Error('請選擇假期類型');
  const userId = String(actor.id || actor._id || '');
  const existing = await leaveRequestsCol().find({
    userId,
    status: { $in: ['待審', '已同意'] },
  }).toArray();
  for (const doc of existing) {
    const span = leaveBounds(doc);
    if (span && rangesOverlap(startDate, endDate, span.start, span.end)) {
      throw new Error(doc.status === '待審' ? '這段日期已有待審的請假申請' : '這段日期已有同意的請假');
    }
  }
  if (leaveType === '年假') {
    const quota = await actorLeaveQuota(actor);
    if (!quota.hiredOn) throw new Error('無法扣除假期額度：請先由主管在員工資料設定入職日期');
    const ctx = await loadLeaveQuotaContext(userId);
    const groups = new Map();
    for (const slot of slots) {
      const yearStart = leaveYearStart(quota.hiredOn, slot.date);
      groups.set(yearStart, (groups.get(yearStart) || 0) + leavePeriodDays(slot.period));
    }
    for (const [yearStart, need] of groups) {
      const yearEnd = leaveYearEndExclusive(yearStart, quota.hiredOn);
      const used = countLeaveQuotaUsed(ctx.leaves, ctx.rosterDocs, userId, yearStart, yearEnd);
      const remaining = quota.annualLeaveDays - used;
      if (need > remaining) {
        throw new Error(`無法扣除假期額度，尚餘 ${Math.max(0, remaining)} 日`);
      }
    }
  }
  const doc = {
    userId,
    userName: String(actor.name || ''),
    date: startDate,
    startDate,
    endDate,
    days,
    slots,
    leaveType,
    note: String(body?.note || '').trim().slice(0, 200),
    status: '待審',
    createdAt: new Date(),
  };
  const inserted = await leaveRequestsCol().insertOne(doc);
  return {
    request: publicLeave({ ...doc, _id: inserted.insertedId }),
    quota: await actorLeaveQuota(actor),
  };
}

export async function decideLeaveRequest(actor, id, body) {
  await connectMongo();
  if (!canEditRoster(actor)) throw new Error('沒有權限審批請假');
  const decision = String(body?.decision || '');
  if (decision !== '同意' && decision !== '拒絕') throw new Error('請選擇同意或拒絕');
  let oid;
  try {
    oid = new ObjectId(String(id));
  } catch {
    throw new Error('找不到這筆申請');
  }
  const doc = await leaveRequestsCol().findOne({ _id: oid });
  if (!doc) throw new Error('找不到這筆申請');
  if (doc.status !== '待審') throw new Error('這筆申請已經處理過');
  const span = leaveBounds(doc);
  const slots = leaveSlotsFromDoc(doc);
  const dates = slots.map((slot) => slot.date);
  const written = [];
  if (decision === '同意') {
    if (!slots.length) throw new Error('這筆申請的日期無效');
    const annual = String(doc.leaveType || '') === '年假';
    for (const slot of slots) {
      const saved = await setRosterCell(actor, {
        userId: doc.userId,
        date: slot.date,
        entries: [annual
          ? { value: 'AL', dutyType: 'AL', period: slot.period, shift: '', note: String(doc.note || '') }
          : { value: '請假', shift: '', note: String(doc.note || '') }],
      });
      written.push(saved);
    }
  }
  await leaveRequestsCol().updateOne(
    { _id: oid },
    {
      $set: {
        status: decision === '同意' ? '已同意' : '已拒絕',
        decidedAt: new Date(),
        decidedBy: String(actor.id || actor._id || ''),
        decidedByName: String(actor.name || ''),
      },
    }
  );
  const next = await leaveRequestsCol().findOne({ _id: oid });
  const cells = written.map((cell) => publicRosterCell({
    userId: cell.userId,
    date: cell.date,
    value: cell.value,
    dutyType: cell.dutyType,
    shift: cell.shift,
    period: cell.period,
    note: cell.note,
    entries: cell.entries,
  })).filter(Boolean);
  const applicant = await getUserById(doc.userId);
  return {
    request: publicLeave(next),
    cells,
    cell: cells[0] || null,
    quota: applicant ? await quotaForUserDoc(applicant) : null,
  };
}

const CLOCK_STORES = [
  { name: '觀塘', lat: 22.3100929, lng: 114.2250637 },
  { name: '荔枝角', lat: 22.3366656, lng: 114.1475776 },
  { name: '灣仔', lat: 22.2770765, lng: 114.1775473 },
  { name: '屯門', lat: 22.394665, lng: 113.9689791 },
];
const CLOCK_RADIUS_M = 20;
const CLOCK_MAX_ACCURACY_M = 200;

function clockInsCol() {
  return db.collection('clock_ins');
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function hkClockLabel(date) {
  const parts = new Intl.DateTimeFormat('zh-HK', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  return `${get('year')}年${get('month')}月${get('day')}日 ${get('hour')}:${get('minute')}`;
}

function hkDayRange(now = new Date()) {
  const ymd = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const start = new Date(`${ymd}T00:00:00+08:00`);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

export function matchClockStore(lat, lng, accuracy) {
  const latitude = Number(lat);
  const longitude = Number(lng);
  const accuracyM = Number(accuracy);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { ok: false, error: '未能取得位置' };
  }
  if (!Number.isFinite(accuracyM) || accuracyM > CLOCK_MAX_ACCURACY_M) {
    return { ok: false, error: '定位不夠準確，請到較空曠的位置再試' };
  }
  let nearest = null;
  for (const store of CLOCK_STORES) {
    const distanceM = haversineMeters(latitude, longitude, store.lat, store.lng);
    if (!nearest || distanceM < nearest.distanceM) nearest = { store: store.name, distanceM };
  }
  if (!nearest || nearest.distanceM > CLOCK_RADIUS_M) {
    const distanceM = Math.round(nearest?.distanceM || 0);
    const remainM = Math.max(1, distanceM - CLOCK_RADIUS_M);
    const far = distanceM >= 1000
      ? `約 ${(distanceM / 1000).toFixed(1)} 公里`
      : `約 ${distanceM} 米`;
    const remain = remainM >= 1000
      ? `約 ${(remainM / 1000).toFixed(1)} 公里`
      : `約 ${remainM} 米`;
    return {
      ok: false,
      error: `你目前距離${nearest?.store || '最近'}門市${far}，進入 ${CLOCK_RADIUS_M} 米打卡範圍還差${remain}`,
      store: nearest?.store || '',
      distanceM,
      remainM,
    };
  }
  return { ok: true, store: nearest.store, distanceM: Math.round(nearest.distanceM) };
}

function publicClockIn(doc) {
  const at = doc.createdAt instanceof Date ? doc.createdAt : new Date(doc.createdAt);
  const lat = Number(doc.lat);
  const lng = Number(doc.lng);
  const accuracy = Number(doc.accuracy);
  const distanceM = Number(doc.distanceM);
  return {
    id: String(doc._id),
    userId: String(doc.userId || ''),
    userName: String(doc.userName || ''),
    store: String(doc.store || ''),
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
    accuracy: Number.isFinite(accuracy) ? Math.round(accuracy) : null,
    distanceM: Number.isFinite(distanceM) ? Math.round(distanceM) : null,
    at: at.toISOString(),
    atLabel: hkClockLabel(at),
  };
}

export async function listClockInsToday(actor) {
  await connectMongo();
  const { start, end } = hkDayRange();
  const query = { createdAt: { $gte: start, $lt: end } };
  if (!canEditRoster(actor)) query.userId = String(actor.id || actor._id || '');
  const docs = await clockInsCol().find(query).sort({ createdAt: -1 }).limit(200).toArray();
  return { rows: docs.map(publicClockIn), canManage: canEditRoster(actor) };
}

export async function createClockIn(actor, body) {
  await connectMongo();
  const matched = matchClockStore(body?.lat, body?.lng, body?.accuracy);
  if (!matched.ok) throw new Error(matched.error);
  const createdAt = new Date();
  const doc = {
    userId: String(actor.id || actor._id || ''),
    userName: String(actor.name || ''),
    store: matched.store,
    lat: Number(body.lat),
    lng: Number(body.lng),
    accuracy: Number(body.accuracy),
    distanceM: matched.distanceM,
    createdAt,
  };
  const inserted = await clockInsCol().insertOne(doc);
  return publicClockIn({ ...doc, _id: inserted.insertedId });
}

const HOLD_STORES = ['觀塘', '荔枝角', '灣仔', '屯門'];
const HOLD_STATUSES = ['留貨', '已付', '換貨'];
let holdIndexReady = false;

function holdsCol() {
  return db.collection('holds');
}

async function ensureHoldIndexes() {
  if (holdIndexReady) return;
  await holdsCol().createIndex({ createdAt: -1 });
  await holdsCol().createIndex({ phone: 1 });
  holdIndexReady = true;
}

function isHoldStaff(u) {
  if (!u || u.active === false || isAdminAccount(u)) return false;
  return staffFields(u).identity !== '系統管理員';
}

function canDeleteHold(actor, doc) {
  if (!actor || !doc) return false;
  if (String(actor.id || actor._id || '') === String(doc.handlerId || '')) return true;
  return canEditRoster(actor);
}

function publicHold(doc, actor) {
  const at = doc.createdAt instanceof Date ? doc.createdAt : new Date(doc.createdAt);
  return {
    id: String(doc._id),
    no: String(doc.no || doc._id),
    customerName: String(doc.customerName || ''),
    phone: String(doc.phone || ''),
    sku: String(doc.sku || ''),
    size: String(doc.size || ''),
    status: String(doc.status || ''),
    receiveStore: String(doc.receiveStore || ''),
    shipStore: String(doc.shipStore || ''),
    handlerId: String(doc.handlerId || ''),
    handlerName: String(doc.handlerName || ''),
    at: at.toISOString(),
    atLabel: formatHkDateTime(at),
    canDelete: canDeleteHold(actor, doc),
  };
}

async function nextHoldNo() {
  const result = await metaCol().findOneAndUpdate(
    { _id: 'hold_seq' },
    { $inc: { seq: 1 }, $set: { updatedAt: new Date() } },
    { upsert: true, returnDocument: 'after' },
  );
  const saved = result?.value ?? result;
  const seq = typeof saved?.seq === 'number' ? saved.seq : 1;
  return `L${String(seq).padStart(3, '0')}`;
}

export async function listHolds(actor, phoneQuery) {
  await connectMongo();
  await ensureHoldIndexes();
  const digits = String(phoneQuery || '').replace(/\D/g, '');
  const query = digits ? { phone: { $regex: digits } } : {};
  const docs = await holdsCol().find(query).sort({ createdAt: -1 }).limit(200).toArray();
  return { rows: docs.map((doc) => publicHold(doc, actor)), phone: digits };
}

export async function getHold(actor, id) {
  await connectMongo();
  const doc = await holdsCol().findOne({ _id: String(id || '') });
  if (!doc) throw new Error('找不到這張留貨');
  return publicHold(doc, actor);
}

export async function createHold(actor, body) {
  await connectMongo();
  await ensureHoldIndexes();
  const customerName = String(body?.customerName || '').trim();
  const phone = normalizePhone(body?.phone);
  const sku = String(body?.sku || '').trim();
  const size = String(body?.size || '').trim();
  const status = String(body?.status || '').trim();
  const receiveStore = String(body?.receiveStore || '').trim();
  const shipStore = String(body?.shipStore || '').trim();
  const handlerId = String(body?.handlerId || '').trim();
  if (!customerName) throw new Error('請填寫客人名稱');
  if (!phone) throw new Error('請輸入有效的香港 8 位電話號碼');
  if (!sku) throw new Error('請填寫貨號');
  if (!size) throw new Error('請填寫碼數');
  if (!HOLD_STATUSES.includes(status)) throw new Error('請選擇狀態');
  if (!HOLD_STORES.includes(receiveStore)) throw new Error('請選擇收貨門市');
  if (!HOLD_STORES.includes(shipStore)) throw new Error('請選擇出貨門市');
  const handler = await getUserById(handlerId);
  if (!handler || !isHoldStaff(handler)) throw new Error('請選擇經手同事');
  const no = await nextHoldNo();
  const doc = {
    _id: no,
    no,
    customerName,
    phone,
    sku,
    size,
    status,
    receiveStore,
    shipStore,
    handlerId: String(handler.id || handler._id),
    handlerName: String(handler.name || ''),
    createdAt: new Date(),
    createdBy: String(actor?.id || actor?._id || ''),
  };
  await holdsCol().insertOne(doc);
  return publicHold(doc, actor);
}

export async function updateHoldStatus(actor, id, status) {
  await connectMongo();
  const next = String(status || '').trim();
  if (!HOLD_STATUSES.includes(next)) throw new Error('請選擇狀態');
  const doc = await holdsCol().findOne({ _id: String(id || '') });
  if (!doc) throw new Error('找不到這張留貨');
  doc.status = next;
  await holdsCol().updateOne({ _id: doc._id }, { $set: { status: next, updatedAt: new Date() } });
  return publicHold(doc, actor);
}

export async function deleteHold(actor, id) {
  await connectMongo();
  const doc = await holdsCol().findOne({ _id: String(id || '') });
  if (!doc) throw new Error('找不到這張留貨');
  if (!canDeleteHold(actor, doc)) throw new Error('沒有權限刪除這張留貨');
  await holdsCol().deleteOne({ _id: doc._id });
  return { ok: true };
}

export async function getUserByLogin(login) {
  await connectMongo();
  const raw = String(login || '').trim();
  if (!raw) return null;
  if (raw.toLowerCase() === 'admin') {
    return usersCol().findOne({ $or: [{ login: 'admin' }, { _id: 'adm' }, { id: 'adm' }] });
  }
  const phone = normalizePhone(raw);
  if (phone) {
    const byPhone = await usersCol().findOne({
      $or: [{ _id: phone }, { id: phone }, { phone }, { login: phone }],
    });
    if (byPhone) return byPhone;
  }
  return usersCol().findOne({ login: raw });
}

export async function getUserById(id) {
  await connectMongo();
  const sid = String(id || '');
  const phone = normalizePhone(sid);
  if (phone) {
    return usersCol().findOne({ $or: [{ _id: phone }, { id: phone }, { phone }, { login: phone }] });
  }
  return usersCol().findOne({ $or: [{ _id: sid }, { id: sid }, { login: sid }] });
}

export async function createUser(input) {
  await connectMongo();
  const phone = normalizePhone(input?.phone || input?.login || input?.id);
  if (!phone) throw new Error('請輸入有效的香港 8 位電話號碼');
  if (phone === 'admin') throw new Error('不可建立系統帳 admin');
  const existing = await getUserById(phone);
  if (existing) throw new Error('此電話號碼已存在');
  const doc = normalizeUserDoc({
    ...input,
    id: phone,
    login: phone,
    phone,
    pw: input?.pw || passwordFromPhone(phone),
  });
  if (!doc) throw new Error('Invalid user');
  await usersCol().insertOne(doc);
  return quotaForUserDoc(doc);
}

/**
 * 將舊帳（無電話主鍵）改為電話主鍵，並改寫全庫關聯。
 * @param {{ actorIsAdmin?: boolean, allowSelf?: boolean, actorUserId?: string }} opts
 */
export async function assignPhoneToUser(oldUserId, phoneRaw, opts = {}) {
  await connectMongo();
  const old = await getUserById(oldUserId);
  if (!old) throw new Error('找不到該用戶');
  if (isAdminAccount(old)) throw new Error('系統帳 admin 不可改為電話主鍵');
  if (opts.allowSelf && String(opts.actorUserId) !== String(old.id || old._id)) {
    throw new Error('只能為自己綁定電話');
  }
  if (!opts.actorIsAdmin && !opts.allowSelf) throw new Error('沒有權限');
  const phone = normalizePhone(phoneRaw) || normalizePhone(old.phone) || normalizePhone(old.login);
  if (!phone) throw new Error('請輸入有效的香港 8 位電話號碼');
  if (!userNeedsPhoneBind(old) && !opts.forceChange) {
    if (normalizePhone(old.id || old._id) === phone) return publicUser(old);
    throw new Error('此帳號已有電話主鍵，請使用「更換電話」');
  }
  const clash = await usersCol().findOne({
    $or: [{ _id: phone }, { id: phone }, { phone }, { login: phone }],
  });
  if (clash && String(clash._id) !== String(old._id)) throw new Error('此電話號碼已被使用');

  const oldId = String(old.id || old._id);
  const legacyLogin = old.login && !normalizePhone(old.login) ? old.login : old.legacyLogin;
  const newDoc = normalizeUserDoc({
    ...old,
    id: phone,
    login: phone,
    phone,
    pw: passwordFromPhone(phone),
    legacyLogin,
    name: old.name,
  });
  if (String(old._id) !== phone) {
    // 先釋放 login 唯一索引，再插入新主鍵文件
    await usersCol().updateOne(
      { _id: old._id },
      { $set: { login: '__migrating_' + oldId, phone: undefined } }
    );
    await usersCol().insertOne(newDoc);
    await rewriteUserRefs(oldId, phone);
    await usersCol().deleteOne({ _id: old._id });
  } else {
    await usersCol().replaceOne({ _id: old._id }, newDoc);
  }
  return publicUser(newDoc);
}

/** 管理員：已有電話主鍵的帳號換號 */
export async function changeUserPhone(oldPhoneRaw, newPhoneRaw) {
  await connectMongo();
  const oldPhone = normalizePhone(oldPhoneRaw) || String(oldPhoneRaw || '').trim();
  const newPhone = normalizePhone(newPhoneRaw);
  if (!newPhone) throw new Error('請輸入有效的新電話（香港 8 位）');
  const old = await getUserById(oldPhone);
  if (!old) throw new Error('找不到該用戶');
  if (isAdminAccount(old)) throw new Error('系統帳不可更換電話');
  const oldId = String(old.id || old._id);
  if (oldId === newPhone) return publicUser(old);
  const clash = await getUserById(newPhone);
  if (clash) throw new Error('新電話號碼已被使用');

  const newDoc = normalizeUserDoc({
    ...old,
    id: newPhone,
    login: newPhone,
    phone: newPhone,
    pw: passwordFromPhone(newPhone),
    name: old.name,
    legacyLogin: old.legacyLogin,
  });
  await usersCol().updateOne(
    { _id: old._id },
    { $set: { login: '__migrating_' + oldId } }
  );
  await usersCol().insertOne(newDoc);
  await rewriteUserRefs(oldId, newPhone);
  await usersCol().deleteOne({ _id: old._id });
  return publicUser(newDoc);
}

/** 主管／經理／系統管理員修改員工姓名、電話與地區（地區可多選） */
export async function updateUserProfile(actor, id, input = {}) {
  await connectMongo();
  if (!canCreateEmployee(actor) && !isAdminAccount(actor)) throw new Error('沒有權限修改員工資料');
  const existing = await getUserById(id);
  if (!existing) throw new Error('找不到用戶');
  const name = input.name != null ? String(input.name).trim() : String(existing.name || '').trim();
  if (!name) throw new Error('請填寫姓名');
  let units = Array.isArray(existing.units) ? existing.units.filter(Boolean) : [];
  if (!units.length && existing.unit) units = [existing.unit];
  if (Array.isArray(input.units)) {
    units = [];
    for (const raw of input.units) {
      const v = String(raw || '').trim();
      if (STAFF_REGION_LIST.includes(v) && !units.includes(v)) units.push(v);
    }
  }
  const fields = staffFields(existing);
  if (fields.identity === '員工' && !units.length) throw new Error('員工必須至少選擇 1 個地區／單位');
  const dept = units.join('、') || (fields.identity === '員工' ? '—' : '管理層');
  await usersCol().updateOne(
    { _id: existing._id },
    {
      $set: {
        name,
        units,
        unit: units[0] || null,
        dept,
        identity: fields.identity,
        position: fields.employment,
        role: fields.identity === '員工' ? 'personal' : 'system_admin',
        hiredOn: input.hiredOn != null ? (parseRosterDate(input.hiredOn) || '') : (parseRosterDate(existing.hiredOn) || ''),
        annualLeaveDays: input.annualLeaveDays != null
          ? normalizeAnnualLeaveDays(input.annualLeaveDays)
          : normalizeAnnualLeaveDays(existing.annualLeaveDays),
      },
    }
  );
  const nextPhone = input.phone != null ? String(input.phone).trim() : '';
  const curPhone = normalizePhone(existing.phone) || normalizePhone(existing.id);
  if (nextPhone) {
    const normalized = normalizePhone(nextPhone);
    if (!normalized) throw new Error('請輸入有效的香港 8 位電話');
    if (!isAdminAccount(existing) && curPhone && normalized !== curPhone) {
      await changeUserPhone(curPhone, normalized);
      const moved = await getUserById(normalized);
      return quotaForUserDoc(moved);
    }
  }
  const updated = await getUserById(existing.id || existing._id);
  return quotaForUserDoc(updated);
}

export async function getProjectsState() {
  await connectMongo();
  const productionProjects = (await listDocsFromCol(projectsCol())).map((p) => ({ ...p, type: p.type || 'dev' }));
  const replenishmentProjects = (await listDocsFromCol(replenishmentProjectsCol())).map((p) => ({
    ...p,
    type: 'rep',
  }));
  const secondsProjects = (await listDocsFromCol(secondsProjectsCol())).map((p) => ({
    ...p,
    type: 'sec',
  }));
  const reviewProjects = (await listDocsFromCol(reviewProjectsCol())).map((p) => ({
    ...p,
    type: 'rev',
  }));
  const meta = await getProjectsMeta();
  const users = await listUsersPublic();
  const moduleLogs = await getModuleLogsGrouped();
  return {
    productionProjects,
    replenishmentProjects,
    secondsProjects,
    reviewProjects,
    // 過渡相容：舊前端仍讀 projects 混陣列
    projects: [...productionProjects, ...replenishmentProjects, ...secondsProjects, ...reviewProjects],
    projSeq: typeof meta.projSeq === 'number' ? meta.projSeq : 1,
    repProjSeq: typeof meta.repProjSeq === 'number' ? meta.repProjSeq : 1,
    secProjSeq: typeof meta.secProjSeq === 'number' ? meta.secProjSeq : 1,
    revProjSeq: typeof meta.revProjSeq === 'number' ? meta.revProjSeq : 1,
    moduleLogs,
    users,
  };
}

export async function saveProjectsState(data) {
  await connectMongo();
  // users 唯一真相在 users collection — 忽略 body.users
  const isDevProject = (p) => p && p.type !== 'rep' && p.type !== 'sec' && p.type !== 'rev';
  let productionProjects = Array.isArray(data?.productionProjects) ? data.productionProjects : null;
  let replenishmentProjects = Array.isArray(data?.replenishmentProjects) ? data.replenishmentProjects : null;
  let secondsProjects = Array.isArray(data?.secondsProjects) ? data.secondsProjects : null;
  let reviewProjects = Array.isArray(data?.reviewProjects) ? data.reviewProjects : null;
  if (!productionProjects && !replenishmentProjects && !secondsProjects && !reviewProjects && Array.isArray(data?.projects)) {
    productionProjects = data.projects.filter(isDevProject);
    replenishmentProjects = data.projects.filter((p) => p && p.type === 'rep');
    secondsProjects = data.projects.filter((p) => p && p.type === 'sec');
    reviewProjects = data.projects.filter((p) => p && p.type === 'rev');
  }
  if (productionProjects) productionProjects = productionProjects.filter(isDevProject);
  if (replenishmentProjects) replenishmentProjects = replenishmentProjects.filter((p) => p && p.type === 'rep');
  if (secondsProjects) secondsProjects = secondsProjects.filter((p) => p && p.type === 'sec');
  if (reviewProjects) reviewProjects = reviewProjects.filter((p) => p && p.type === 'rev');
  if (!productionProjects) productionProjects = [];
  if (!replenishmentProjects) replenishmentProjects = [];
  if (!secondsProjects) secondsProjects = [];
  if (!reviewProjects) reviewProjects = [];

  // 若拆欄位為空、但舊版混陣列仍有開發項目，以混陣列為準（避免誤寫空庫）
  if (
    productionProjects.length === 0 &&
    Array.isArray(data?.projects) &&
    data.projects.some(isDevProject)
  ) {
    productionProjects = data.projects.filter(isDevProject);
  }
  if (
    secondsProjects.length === 0 &&
    !Array.isArray(data?.secondsProjects) &&
    Array.isArray(data?.projects) &&
    data.projects.some((p) => p && p.type === 'sec')
  ) {
    secondsProjects = data.projects.filter((p) => p && p.type === 'sec');
  }
  if (
    reviewProjects.length === 0 &&
    !Array.isArray(data?.reviewProjects) &&
    Array.isArray(data?.projects) &&
    data.projects.some((p) => p && p.type === 'rev')
  ) {
    reviewProjects = data.projects.filter((p) => p && p.type === 'rev');
  }

  // 拒絕用空陣列覆蓋現有項目（登入／登出 flush 若載入失敗會把整庫清掉）
  const existingProdCount = await projectsCol().countDocuments({ _id: { $ne: 'main' } });
  const existingRepCount = await replenishmentProjectsCol().countDocuments({ _id: { $ne: 'main' } });
  const existingSecCount = await secondsProjectsCol().countDocuments({ _id: { $ne: 'main' } });
  const existingRevCount = await reviewProjectsCol().countDocuments({ _id: { $ne: 'main' } });
  const skipEmptyProd = productionProjects.length === 0 && existingProdCount > 0;
  const skipEmptyRep = replenishmentProjects.length === 0 && existingRepCount > 0;
  const skipEmptySec = secondsProjects.length === 0 && existingSecCount > 0;
  const skipEmptyRev = reviewProjects.length === 0 && existingRevCount > 0;
  if (skipEmptyProd) {
    console.warn('[projects] refused empty production overwrite; keeping', existingProdCount, 'docs');
  } else {
    await replaceProjectCollection(projectsCol(), productionProjects, 'dev');
  }
  if (skipEmptyRep) {
    console.warn('[projects] refused empty replenishment overwrite; keeping', existingRepCount, 'docs');
  } else {
    await replaceProjectCollection(replenishmentProjectsCol(), replenishmentProjects, 'rep');
  }
  if (skipEmptySec) {
    console.warn('[projects] refused empty seconds overwrite; keeping', existingSecCount, 'docs');
  } else {
    await replaceProjectCollection(secondsProjectsCol(), secondsProjects, 'sec');
  }
  if (skipEmptyRev) {
    console.warn('[projects] refused empty review overwrite; keeping', existingRevCount, 'docs');
  } else {
    await replaceProjectCollection(reviewProjectsCol(), reviewProjects, 'rev');
  }

  // 任一邊因空列表被拒時，不要把流水號重設成 1
  if (!(skipEmptyProd || skipEmptyRep || skipEmptySec || skipEmptyRev)) {
    const projSeq = typeof data?.projSeq === 'number' ? data.projSeq : 1;
    const repProjSeq = typeof data?.repProjSeq === 'number' ? data.repProjSeq : 1;
    const secProjSeq = typeof data?.secProjSeq === 'number' ? data.secProjSeq : 1;
    const revProjSeq = typeof data?.revProjSeq === 'number' ? data.revProjSeq : 1;
    await metaCol().updateOne(
      { _id: 'projects' },
      {
        $set: { projSeq, repProjSeq, secProjSeq, revProjSeq, updatedAt: new Date() },
        $unset: { moduleLogs: '' },
      },
      { upsert: true }
    );
  }

  if (data?.moduleLogs && typeof data.moduleLogs === 'object') {
    const incomingEmpty = MODULE_LOG_KEYS.every((mod) => {
      const arr = data.moduleLogs[mod];
      return !Array.isArray(arr) || arr.length === 0;
    });
    if (incomingEmpty) {
      const existingLogCount = await moduleLogsCol().countDocuments({});
      if (existingLogCount > 0) {
        console.warn('[projects] refused empty moduleLogs overwrite; keeping', existingLogCount, 'docs');
      } else {
        await replaceModuleLogsFromBlob(data.moduleLogs);
      }
    } else {
      await replaceModuleLogsFromBlob(data.moduleLogs);
    }
  }
  return { ok: true };
}

export const NOTICE_CATS = {
  restock: { name: '補貨', key: 'restock' },
  price: { name: '價錢更新', key: 'price' },
  urgent: { name: '緊急資訊', key: 'urgent' },
  general: { name: '一般資訊', key: 'general' },
  product: { name: '產品資訊', key: 'product' },
  transfer: { name: '貨品調動', key: 'transfer' },
};

function todayYmd() {
  const p = hkDateParts(new Date());
  return `${p.year}-${p.month}-${p.day}`;
}

function mapCategoryToCat(category) {
  const s = String(category || '');
  if (s.includes('調動') || s === 'transfer') return 'transfer';
  if (s.includes('產品') || s === 'product') return 'product';
  if (s.includes('補貨') || s === 'restock') return 'restock';
  if (s.includes('價錢') || s === 'price') return 'price';
  if (s.includes('緊急') || s.includes('突發') || s === 'urgent') return 'urgent';
  return 'general';
}

function categoryLabelFromCat(cat) {
  return NOTICE_CATS[cat]?.name || '一般資訊';
}

function recipientIdsOf(item) {
  if (!item) return [];
  if (Array.isArray(item.recipientIds) && item.recipientIds.length) {
    return [...new Set(item.recipientIds.map(String))];
  }
  return [...new Set((item.recipients || []).map((r) => String(r.userId || r)).filter(Boolean))];
}

function syncRecipientReadFlags(item) {
  const ids = recipientIdsOf(item);
  const readers = item.readers && typeof item.readers === 'object' ? item.readers : {};
  item.readers = readers;
  item.recipients = ids.map((userId) => {
    const prev = (item.recipients || []).find((r) => String(r.userId) === userId) || {};
    const st = readers[userId]?.status || (prev.read ? 'read' : 'unopen');
    const read = st === 'read';
    const readAt = read
      ? readers[userId]?.confirmTime || prev.readAt || null
      : null;
    return {
      userId,
      read,
      readAt,
      status: st,
      openTime: readers[userId]?.openTime || null,
      confirmTime: readers[userId]?.confirmTime || null,
      segmentTicks: Array.isArray(readers[userId]?.segmentTicks)
        ? readers[userId].segmentTicks
        : Array.isArray(prev.segmentTicks)
          ? prev.segmentTicks
          : [],
    };
  });
  return item;
}

/** 通知詳細內容段落；舊資料無 segments 時以整段 content 當作一段 */
export function contentSegmentsOf(item) {
  if (!item) return [];
  if (Array.isArray(item.contentSegments) && item.contentSegments.length) {
    return item.contentSegments.map((s) => String(s || '').trim()).filter(Boolean);
  }
  const c = String(item.content || '').trim();
  return c ? [c] : [];
}

/** 人工／系統導航 CTA：{ mod, view }，可選 projectId／unit／workId；調貨操作列不走此欄位 */
const NOTICE_CTA_BLOCKED_VIEWS = new Set(['pushCreate', 'posReset']);
function normalizeNoticeCta(raw) {
  const src = raw && typeof raw === 'object' ? raw : null;
  if (!src) return null;
  const mod = String(src.mod || '').trim();
  const view = String(src.view || '').trim();
  if (!mod || !view) return null;
  if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(mod) || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(view)) return null;
  if (NOTICE_CTA_BLOCKED_VIEWS.has(view)) return null;
  const out = { mod, view };
  if (src.projectId != null && String(src.projectId).trim()) out.projectId = String(src.projectId).trim();
  if (src.unit != null && String(src.unit).trim()) out.unit = String(src.unit).trim();
  if (src.workId != null && String(src.workId).trim()) out.workId = String(src.workId).trim();
  if (src.label != null && String(src.label).trim()) out.label = String(src.label).trim().slice(0, 40);
  return out;
}

function normalizeContentSegmentsInput(input, fallbackContent) {
  if (Array.isArray(input?.contentSegments)) {
    return input.contentSegments.map((s) => String(s || '').trim()).filter(Boolean);
  }
  const c = String(fallbackContent || input?.content || '').trim();
  return c ? [c] : [];
}

const POLL_OPTION_ID_RE = /^[a-zA-Z0-9_-]{1,20}$/;

function pollOptionIdAt(i) {
  return 'o' + String(i + 1);
}

/** 通知投票：問題 + 至少兩個選項；votes 為 userId → optionId[] */
export function normalizeNoticePoll(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const question = String(raw.question || '').trim().slice(0, 200);
  const src = Array.isArray(raw.options) ? raw.options : [];
  const options = [];
  const seenIds = new Set();
  for (const opt of src) {
    if (options.length >= 20) break;
    let text = '';
    let id = '';
    if (typeof opt === 'string') {
      text = opt.trim().slice(0, 80);
    } else if (opt && typeof opt === 'object') {
      text = String(opt.text || opt.label || '').trim().slice(0, 80);
      id = String(opt.id || '').trim();
    }
    if (!text) continue;
    if (!id || !POLL_OPTION_ID_RE.test(id) || seenIds.has(id)) {
      id = pollOptionIdAt(options.length);
      while (seenIds.has(id)) id = pollOptionIdAt(options.length + seenIds.size);
    }
    seenIds.add(id);
    options.push({ id, text });
  }
  if (!question || options.length < 2) return null;
  const validIds = new Set(options.map((o) => o.id));
  const multiple = !!raw.multiple;
  const votes = {};
  if (raw.votes && typeof raw.votes === 'object' && !Array.isArray(raw.votes)) {
    for (const [uid, ids] of Object.entries(raw.votes)) {
      const key = String(uid || '').trim();
      if (!key) continue;
      const picked = [...new Set((Array.isArray(ids) ? ids : [ids]).map(String).filter((oid) => validIds.has(oid)))];
      const next = multiple ? picked : picked.slice(0, 1);
      if (next.length) votes[key] = next;
    }
  }
  return { question, options, multiple, votes };
}

function filterPollForViewer(n, viewerId, full) {
  const poll = normalizeNoticePoll(n?.poll);
  if (!poll) return null;
  const vid = String(viewerId || '');
  const votes = poll.votes || {};
  const myOptionIds = Array.isArray(votes[vid]) ? votes[vid].slice() : [];
  const counts = poll.options.map((o) => {
    let c = 0;
    for (const ids of Object.values(votes)) {
      if (Array.isArray(ids) && ids.includes(o.id)) c += 1;
    }
    return c;
  });
  const totalVoters = Object.values(votes).filter((ids) => Array.isArray(ids) && ids.length).length;
  const ended = n.status && n.status !== '進行中';
  const out = {
    question: poll.question,
    options: poll.options.map((o) => ({ id: o.id, text: o.text })),
    multiple: !!poll.multiple,
    myOptionIds,
    voted: myOptionIds.length > 0,
  };
  if (full || out.voted || ended) {
    out.counts = counts;
    out.totalVoters = totalVoters;
  }
  if (full) {
    out.voteRoster = poll.options.map((o) => ({
      id: o.id,
      userIds: Object.keys(votes).filter((uid) => (votes[uid] || []).includes(o.id)),
    }));
  }
  return out;
}

function ensureReaderSegmentTicks(reader, segmentCount) {
  const prev = Array.isArray(reader?.segmentTicks) ? reader.segmentTicks.slice() : [];
  const ticks = [];
  for (let i = 0; i < segmentCount; i++) ticks.push(!!prev[i]);
  return ticks;
}

function allSegmentsTicked(ticks, segmentCount) {
  if (segmentCount <= 0) return true;
  if (!Array.isArray(ticks) || ticks.length < segmentCount) return false;
  for (let i = 0; i < segmentCount; i++) {
    if (!ticks[i]) return false;
  }
  return true;
}

/** 舊通知映射新模型；必要時自動到期完結 */
export function normalizeNotification(raw) {
  if (!raw || typeof raw !== 'object') return raw;
  const n = { ...raw };
  const cat = n.cat || mapCategoryToCat(n.category);
  n.cat = cat;
  n.category = n.category || categoryLabelFromCat(cat);
  n.summary = n.summary != null ? String(n.summary) : '';
  n.contentSegments = contentSegmentsOf(n);
  if (!String(n.content || '').trim() && n.contentSegments.length) {
    n.content = n.contentSegments.join('\n\n');
  }
  n.startDate = n.startDate || null;
  n.endDate = n.endDate || null;
  n.recipientDesc = n.recipientDesc || '';
  n.pinned = !!n.pinned || cat === 'urgent' || n.priority === '緊急';
  n.logs = Array.isArray(n.logs) ? n.logs : [];
  n.cta = normalizeNoticeCta(n.cta);
  n.systemSource = !!n.systemSource;
  n.whatsappNotified = !!n.whatsappNotified;
  n.attachments = Array.isArray(n.attachments) ? n.attachments : [];
  const poll = normalizeNoticePoll(n.poll);
  if (poll) n.poll = poll;
  else delete n.poll;
  if (!n.status) n.status = '進行中';
  const ids = recipientIdsOf(n);
  if (!n.readers || typeof n.readers !== 'object') n.readers = {};
  for (const uid of ids) {
    if (!n.readers[uid]) {
      const prev = (n.recipients || []).find((r) => String(r.userId) === uid);
      if (prev && prev.read) {
        n.readers[uid] = {
          status: 'read',
          openTime: prev.readAt || null,
          confirmTime: prev.readAt || null,
        };
      } else {
        n.readers[uid] = { status: 'unopen', openTime: null, confirmTime: null };
      }
    }
  }
  // 到期自動完結（非調動）
  if (n.cat !== 'transfer' && n.status === '進行中' && n.endDate && String(n.endDate) < todayYmd()) {
    n.status = '已完結';
    n.logs = [
      {
        time: formatHkDateTime(new Date()),
        user: '系統',
        userId: 'system',
        action: '自動完結',
        detail: '已到完結日期',
      },
      ...n.logs,
    ];
  }
  syncRecipientReadFlags(n);
  return n;
}

export async function getNotificationsState() {
  await connectMongo();
  const doc = await notificationsCol().findOne({ _id: 'main' });
  if (!doc) return { ...EMPTY_NOTIFICATIONS };
  const { _id, updatedAt, ...rest } = doc;
  let notifications = Array.isArray(rest.notifications) ? rest.notifications.map(normalizeNotification) : [];
  const notifSeq = typeof rest.notifSeq === 'number' ? rest.notifSeq : 1;
  // persist auto-ended / normalized shape when status changed
  let dirty = false;
  const orig = Array.isArray(rest.notifications) ? rest.notifications : [];
  if (orig.length === notifications.length) {
    for (let i = 0; i < notifications.length; i++) {
      if (orig[i]?.status !== notifications[i]?.status || !orig[i]?.readers) {
        dirty = true;
        break;
      }
    }
  }
  if (dirty) {
    await saveNotificationsState({ notifications, notifSeq });
  }
  return { notifications, notifSeq };
}

function viewerReaderSlice(item, viewerId, full) {
  const ids = recipientIdsOf(item);
  const readers = item.readers || {};
  if (full) {
    return ids.map((userId) => {
      const r = readers[userId] || { status: 'unopen' };
      return {
        userId,
        read: r.status === 'read',
        readAt: r.confirmTime || null,
        status: r.status || 'unopen',
        openTime: r.openTime || null,
        confirmTime: r.confirmTime || null,
        segmentTicks: Array.isArray(r.segmentTicks) ? r.segmentTicks : [],
      };
    });
  }
  const r = readers[viewerId] || { status: 'unopen' };
  return [
    {
      userId: viewerId,
      read: r.status === 'read',
      readAt: r.confirmTime || null,
      status: r.status || 'unopen',
      openTime: r.openTime || null,
      confirmTime: r.confirmTime || null,
      segmentTicks: Array.isArray(r.segmentTicks) ? r.segmentTicks : [],
    },
  ];
}

/** 依檢視者過濾：非發送人只能看到自己的 recipient；發送人可見完整已讀名單 */
export function filterNotificationForViewer(item, viewerId) {
  if (!item || !viewerId) return null;
  const n = normalizeNotification(item);
  const vid = String(viewerId);
  const isSender = String(n.fromUserId || '') === vid;
  const ids = recipientIdsOf(n);
  const isRecip = ids.includes(vid);
  const isAdmin = false; // admin still needs membership; elevated views handled by caller with full list if needed
  if (!isSender && !isRecip && !isAdmin) return null;
  const { recipients: _r, readers: _readers, poll: _poll, ...rest } = n;
  return {
    ...rest,
    poll: filterPollForViewer(n, vid, isSender),
    readers: isSender ? n.readers : { [vid]: n.readers?.[vid] || { status: 'unopen' } },
    recipients: viewerReaderSlice(n, vid, isSender),
  };
}

/** 管理層可見全部公告（含非收件）；調動仍僅收件／發送人 */
export function filterNotificationForViewerWithRole(item, user) {
  const me = publicUser(user);
  const vid = me?.id ? String(me.id) : '';
  if (!vid) return null;
  const n = normalizeNotification(item);
  const isSender = String(n.fromUserId || '') === vid;
  const ids = recipientIdsOf(n);
  const isRecip = ids.includes(vid);
  const isMgr = me.role === 'system_admin' || me.role === 'manager' || isAdminAccount(me);
  if (n.cat === 'transfer' || n.actionType === 'transfer_decide') {
    if (!isSender && !isRecip) return null;
    return filterNotificationForViewer(n, vid);
  }
  if (!isSender && !isRecip && !isMgr) return null;
  const full = isSender || isMgr;
  const { recipients: _r, poll: _poll, ...rest } = n;
  return {
    ...rest,
    poll: filterPollForViewer(n, vid, full),
    readers: full ? n.readers : { [vid]: n.readers?.[vid] || { status: 'unopen' } },
    recipients: viewerReaderSlice(n, vid, full),
  };
}

export async function getNotificationsStateForUser(user) {
  const state = await getNotificationsState();
  const me = publicUser(user);
  const viewerId = me?.id ? String(me.id) : '';
  if (!viewerId) {
    return { notifications: [], notifSeq: state.notifSeq };
  }
  const notifications = (state.notifications || [])
    .map((n) => filterNotificationForViewerWithRole(n, user))
    .filter(Boolean);
  return { notifications, notifSeq: state.notifSeq };
}

export async function saveNotificationsState(data) {
  await connectMongo();
  const payload = {
    notifications: Array.isArray(data?.notifications) ? data.notifications : [],
    notifSeq: typeof data?.notifSeq === 'number' ? data.notifSeq : 1,
    _id: 'main',
    updatedAt: new Date(),
  };
  await notificationsCol().replaceOne({ _id: 'main' }, payload, { upsert: true });
  return { ok: true };
}

export async function createNotification(input) {
  await connectMongo();
  const state = await getNotificationsState();
  const recipientIds = Array.isArray(input?.recipientIds)
    ? [...new Set(input.recipientIds.map(String).filter(Boolean))]
    : [];
  if (!recipientIds.length) throw new Error('recipientIds required');
  const attachments = Array.isArray(input?.attachments)
    ? input.attachments
        .filter((f) => f && (f.name || f.driveFileId || f.dataUrl))
        .map((f) => ({
          name: String(f.name || 'file'),
          driveFileId: f.driveFileId ? String(f.driveFileId) : undefined,
          dataUrl: f.dataUrl && !f.driveFileId ? String(f.dataUrl) : undefined,
          mimeType: f.mimeType ? String(f.mimeType) : undefined,
          by: f.by ? String(f.by) : undefined,
          time: f.time ? String(f.time) : undefined,
        }))
    : [];
  let content = String(input?.content || '').trim();
  const contentSegments = normalizeContentSegmentsInput(input, content);
  if (!contentSegments.length && !attachments.length) throw new Error('content or attachments required');
  if (!contentSegments.length && attachments.length) {
    content = '（見附件）';
  } else {
    content = contentSegments.join('\n\n');
  }
  const id = 'N' + String(state.notifSeq).padStart(3, '0');
  const now = new Date();
  const createdAt = input?.createdAt || formatHkDateTime(now);
  const cat = input?.cat || mapCategoryToCat(input?.category);
  const category = String(input?.category || categoryLabelFromCat(cat));
  const priority = String(input?.priority || '一般');
  const title = String(input?.title || '').trim();
  const summary = String(input?.summary || '').trim() || title || content.slice(0, 80);
  const readers = {};
  for (const userId of recipientIds) {
    readers[userId] = {
      status: 'unopen',
      openTime: null,
      confirmTime: null,
      segmentTicks: contentSegments.map(() => false),
    };
  }
  const item = normalizeNotification({
    id,
    cat,
    category,
    priority,
    title,
    summary,
    content,
    contentSegments,
    attachments,
    fromUserId: String(input?.fromUserId || ''),
    fromName: String(input?.fromName || ''),
    createdAt,
    createdAtMs: Number(input?.createdAtMs) || now.getTime(),
    startDate: input?.startDate || todayYmd(),
    endDate: input?.endDate || null,
    recipientDesc: String(input?.recipientDesc || ''),
    pinned: input?.pinned != null ? !!input.pinned : cat === 'urgent' || priority === '緊急',
    status: '進行中',
    readers,
    recipients: recipientIds.map((userId) => ({ userId, read: false, readAt: null })),
    logs: [
      {
        time: createdAt,
        user: String(input?.fromName || ''),
        userId: String(input?.fromUserId || ''),
        action: '發布通知',
        detail: `${category}｜接收 ${recipientIds.length} 人${input?.recipientDesc ? '｜' + input.recipientDesc : ''}`,
      },
    ],
  });
  const wantsPoll = !!(input?.poll && (input.poll.question || input.poll.options));
  if (wantsPoll) {
    const poll = normalizeNoticePoll(input.poll);
    if (!poll) throw new Error('投票須填寫問題，並至少兩個選項');
    item.poll = {
      question: poll.question,
      options: poll.options,
      multiple: poll.multiple,
      votes: {},
    };
    item.logs[0].detail += `｜投票：${poll.question}（${poll.options.length} 項${poll.multiple ? '，可複選' : ''}）`;
  }
  if (input?.actionType) item.actionType = String(input.actionType);
  if (input?.transferId) item.transferId = String(input.transferId);
  if (input?.transferResolved != null) item.transferResolved = !!input.transferResolved;
  const cta = normalizeNoticeCta(input?.cta);
  if (cta) item.cta = cta;
  else delete item.cta;
  if (input?.systemSource) item.systemSource = true;
  item.whatsappNotified = !!input?.whatsappNotified;
  if (item.whatsappNotified) item.logs[0].detail += '｜已whatsApp通知';
  state.notifications.unshift(item);
  state.notifSeq = (state.notifSeq || 1) + 1;
  await saveNotificationsState(state);
  return item;
}

function findNoticeInState(state, id) {
  const idx = state.notifications.findIndex((n) => n.id === id);
  if (idx < 0) return { idx: -1, item: null };
  const item = normalizeNotification(state.notifications[idx]);
  state.notifications[idx] = item;
  return { idx, item };
}

export async function setNotificationReadState(id, userId, read) {
  await connectMongo();
  const state = await getNotificationsState();
  const { item } = findNoticeInState(state, id);
  if (!item) throw new Error('Notification not found');
  const uid = String(userId);
  if (!recipientIdsOf(item).includes(uid)) throw new Error('Not a recipient');
  if (!item.readers) item.readers = {};
  const time = formatHkDateTime(new Date());
  if (read) {
    const prev = item.readers[uid] || {};
    item.readers[uid] = {
      status: 'read',
      openTime: prev.openTime || time,
      confirmTime: time,
    };
  } else {
    // 公告確認後不可自行改回未讀；調動仍允許切換
    if (item.cat !== 'transfer' && item.actionType !== 'transfer_decide') {
      throw new Error('已確認閱讀的公告不可改回未讀');
    }
    item.readers[uid] = { status: 'unopen', openTime: null, confirmTime: null };
  }
  syncRecipientReadFlags(item);
  await saveNotificationsState(state);
  return item;
}

export async function markNotificationRead(id, userId) {
  return setNotificationReadState(id, userId, true);
}

export async function markNotificationUnread(id, userId) {
  return setNotificationReadState(id, userId, false);
}

export async function openNotification(id, userId) {
  await connectMongo();
  const state = await getNotificationsState();
  const { item } = findNoticeInState(state, id);
  if (!item) throw new Error('Notification not found');
  const uid = String(userId);
  if (!recipientIdsOf(item).includes(uid)) return item;
  if (!item.readers) item.readers = {};
  const cur = item.readers[uid];
  if (!cur || cur.status === 'unopen') {
    const time = formatHkDateTime(new Date());
    item.readers[uid] = {
      status: 'opened',
      openTime: time,
      confirmTime: null,
      segmentTicks: ensureReaderSegmentTicks(cur || {}, contentSegmentsOf(item).length),
    };
    item.logs = [
      {
        time,
        user: uid,
        userId: uid,
        action: '開啟通知',
        detail: item.title || item.id,
      },
      ...(item.logs || []),
    ];
    syncRecipientReadFlags(item);
    await saveNotificationsState(state);
  }
  return item;
}

export async function tickNotificationSegment(id, user, { index, checked } = {}) {
  const me = publicUser(user);
  const uid = String(me?.id || '');
  if (!uid) throw new Error('未登入');
  await connectMongo();
  const state = await getNotificationsState();
  const { item } = findNoticeInState(state, id);
  if (!item) throw new Error('Notification not found');
  if (item.cat === 'transfer' || item.actionType === 'transfer_decide') {
    throw new Error('調動通知不支援段落勾選');
  }
  if (!recipientIdsOf(item).includes(uid)) throw new Error('Not a recipient');
  if (item.status !== '進行中') throw new Error('此通知已完結，無法再勾選');
  const segs = contentSegmentsOf(item);
  const idx = Number(index);
  if (!Number.isInteger(idx) || idx < 0 || idx >= segs.length) {
    throw new Error('段落編號無效');
  }
  if (!item.readers) item.readers = {};
  const prev = item.readers[uid] || { status: 'unopen', openTime: null, confirmTime: null };
  if (prev.status === 'read') throw new Error('已確認已讀，不可更改段落勾選');
  const ticks = ensureReaderSegmentTicks(prev, segs.length);
  ticks[idx] = !!checked;
  const time = formatHkDateTime(new Date());
  item.readers[uid] = {
    status: prev.status === 'unopen' ? 'opened' : prev.status || 'opened',
    openTime: prev.openTime || time,
    confirmTime: null,
    segmentTicks: ticks,
  };
  syncRecipientReadFlags(item);
  await saveNotificationsState(state);
  return item;
}

export async function voteNotificationPoll(id, user, { optionIds } = {}) {
  const me = publicUser(user);
  const uid = String(me?.id || '');
  if (!uid) throw new Error('未登入');
  await connectMongo();
  const state = await getNotificationsState();
  const { item } = findNoticeInState(state, id);
  if (!item) throw new Error('Notification not found');
  const poll = normalizeNoticePoll(item.poll);
  if (!poll) throw new Error('此通知沒有投票');
  if (item.status !== '進行中') throw new Error('此通知已完結，無法再投票');
  if (!recipientIdsOf(item).includes(uid)) throw new Error('僅收件人可投票');
  const valid = new Set(poll.options.map((o) => o.id));
  const picked = [
    ...new Set((Array.isArray(optionIds) ? optionIds : []).map(String).filter((oid) => valid.has(oid))),
  ];
  if (!picked.length) throw new Error('請至少選擇一個選項');
  if (!poll.multiple && picked.length !== 1) throw new Error('此投票只能選擇一個選項');
  const time = formatHkDateTime(new Date());
  const prev = poll.votes[uid] || [];
  poll.votes[uid] = picked;
  item.poll = poll;
  const labels = poll.options
    .filter((o) => picked.includes(o.id))
    .map((o) => o.text)
    .join('、');
  item.logs = [
    {
      time,
      user: String(me.name || me.login || uid),
      userId: uid,
      action: prev.length ? '更改投票' : '投票',
      detail: `${item.title || item.id}｜${poll.question}｜${labels}`,
    },
    ...(item.logs || []),
  ];
  await saveNotificationsState(state);
  return item;
}

export async function confirmNotificationRead(id, user, userLogin, opts = {}) {
  const me = publicUser(user);
  const uid = String(me?.id || '');
  if (!uid) throw new Error('未登入');
  await connectMongo();
  const state = await getNotificationsState();
  const { item } = findNoticeInState(state, id);
  if (!item) throw new Error('Notification not found');
  if (item.cat === 'transfer' || item.actionType === 'transfer_decide') {
    return markNotificationRead(id, uid);
  }
  if (!recipientIdsOf(item).includes(uid)) throw new Error('Not a recipient');
  if (item.status !== '進行中') throw new Error('此通知已完結，無法再確認');
  const segs = contentSegmentsOf(item);
  const prev = item.readers?.[uid] || {};
  let ticks = ensureReaderSegmentTicks(prev, segs.length);
  if (Array.isArray(opts.segmentTicks) && opts.segmentTicks.length) {
    ticks = ensureReaderSegmentTicks({ segmentTicks: opts.segmentTicks }, segs.length);
  }
  if (segs.length && !allSegmentsTicked(ticks, segs.length)) {
    throw new Error('請先勾選所有段落的已讀，才能確認整則通知');
  }
  const time = formatHkDateTime(new Date());
  item.readers[uid] = {
    status: 'read',
    openTime: prev.openTime || time,
    confirmTime: time,
    segmentTicks: segs.length ? ticks : [],
  };
  item.logs = [
    {
      time,
      user: me.name || me.login || uid,
      userId: uid,
      action: '確認已讀',
      detail: `${me.name || ''}（${userLogin || me.login || uid}）已確認`,
    },
    ...(item.logs || []),
  ];
  syncRecipientReadFlags(item);
  await saveNotificationsState(state);
  await appendModuleLog({
    module: 'push',
    time,
    action: '確認已讀',
    detail: `${item.id}｜${item.title || ''}`,
    userId: uid,
    userName: me.name || me.login || uid,
    user: me.name || me.login || uid,
  });
  return item;
}

export async function endNotification(id, actor, { mode, reason } = {}) {
  const me = publicUser(actor);
  const uid = String(me?.id || '');
  if (!uid) throw new Error('未登入');
  await connectMongo();
  const state = await getNotificationsState();
  const { item } = findNoticeInState(state, id);
  if (!item) throw new Error('Notification not found');
  if (item.cat === 'transfer' || item.actionType === 'transfer_decide') {
    throw new Error('調動通知不可由此完結');
  }
  const isMgr = me.role === 'system_admin' || me.role === 'manager' || isAdminAccount(me);
  if (String(item.fromUserId) !== uid && !isMgr) throw new Error('只有發布人或管理層可完結通知');
  if (item.status !== '進行中') throw new Error('通知已非進行中');
  const r = String(reason || '').trim();
  if (!r) throw new Error('請填寫原因');
  const ids = recipientIdsOf(item);
  let read = 0;
  for (const id2 of ids) {
    if (item.readers?.[id2]?.status === 'read') read++;
  }
  const time = formatHkDateTime(new Date());
  item.status = mode === '取消通知' ? '已取消' : '已提早完結';
  item.logs = [
    {
      time,
      user: me.name || me.login || uid,
      userId: uid,
      action: item.status === '已取消' ? '取消通知' : '提早完結',
      detail: `原因：${r}｜當時已讀 ${read}／${ids.length}`,
    },
    ...(item.logs || []),
  ];
  await saveNotificationsState(state);
  await appendModuleLog({
    module: 'push',
    time,
    action: item.status,
    detail: `${item.id}｜${r}`,
    userId: uid,
    userName: me.name || me.login || uid,
    user: me.name || me.login || uid,
  });
  return item;
}

export async function toggleNotificationPin(id, actor) {
  const me = publicUser(actor);
  const uid = String(me?.id || '');
  if (!uid) throw new Error('未登入');
  const isMgr = me.role === 'system_admin' || me.role === 'manager' || isAdminAccount(me);
  if (!isMgr) throw new Error('只有管理層可置頂');
  await connectMongo();
  const state = await getNotificationsState();
  const { item } = findNoticeInState(state, id);
  if (!item) throw new Error('Notification not found');
  item.pinned = !item.pinned;
  const time = formatHkDateTime(new Date());
  item.logs = [
    {
      time,
      user: me.name || me.login || uid,
      userId: uid,
      action: item.pinned ? '置頂通知' : '取消置頂',
      detail: '',
    },
    ...(item.logs || []),
  ];
  await saveNotificationsState(state);
  return item;
}

export async function uploadFile({ buffer, filename, mimeType }) {
  await connectMongo();
  const id = new ObjectId();
  const stream = bucket.openUploadStreamWithId(id, filename || 'upload.bin', {
    contentType: mimeType || 'application/octet-stream',
    metadata: { originalName: filename || 'upload.bin' },
  });
  await new Promise((resolve, reject) => {
    Readable.from(buffer)
      .pipe(stream)
      .on('error', reject)
      .on('finish', resolve);
  });
  return {
    id: String(id),
    name: filename || 'upload.bin',
    mimeType: mimeType || 'application/octet-stream',
    size: buffer.length,
  };
}

export async function downloadFile(fileId) {
  await connectMongo();
  let oid;
  try {
    oid = new ObjectId(fileId);
  } catch {
    throw new Error('Invalid file id');
  }
  const files = db.collection('uploads.files');
  const meta = await files.findOne({ _id: oid });
  if (!meta) throw new Error('File not found');
  const stream = bucket.openDownloadStream(oid);
  return {
    stream,
    name: meta.filename || 'file',
    mimeType: meta.contentType || 'application/octet-stream',
  };
}

export async function deleteFile(fileId) {
  await connectMongo();
  let oid;
  try {
    oid = new ObjectId(fileId);
  } catch {
    throw new Error('Invalid file id');
  }
  const files = db.collection('uploads.files');
  const meta = await files.findOne({ _id: oid });
  if (!meta) throw new Error('File not found');
  await bucket.delete(oid);
  return { ok: true, id: String(oid) };
}

/* ═══════════ Auth / sessions ═══════════ */
export async function createSession(userId) {
  await connectMongo();
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await sessionsCol().insertOne({
    _id: token,
    userId: String(userId),
    expiresAt,
    createdAt: new Date(),
  });
  return { token, expiresAt };
}

export async function getSessionUser(token) {
  if (!token) return null;
  await connectMongo();
  const session = await sessionsCol().findOne({ _id: String(token) });
  if (!session) return null;
  if (session.expiresAt && new Date(session.expiresAt).getTime() < Date.now()) {
    await sessionsCol().deleteOne({ _id: session._id });
    return null;
  }
  const user = await getUserById(session.userId);
  if (!user || user.active === false) return null;
  return user;
}

export async function destroySession(token) {
  if (!token) return;
  await connectMongo();
  await sessionsCol().deleteOne({ _id: String(token) });
}

export async function loginWithPassword(login, pw) {
  await connectMongo();
  const user = await getUserByLogin(String(login || '').trim());
  if (!user || user.active === false) throw new Error('登入名稱或密碼錯誤');
  if (String(user.pw) !== String(pw)) throw new Error('登入名稱或密碼錯誤');
  const { token, expiresAt } = await createSession(user.id || user._id);
  const pub = publicUser(user);
  return { token, expiresAt, user: pub, needsPhoneBind: !!pub.needsPhoneBind };
}

/** 登入者自行更改密碼（需驗證目前密碼） */
export async function changeOwnPassword(userId, currentPw, newPw) {
  await connectMongo();
  const user = await getUserById(userId);
  if (!user || user.active === false) throw new Error('找不到用戶');
  if (String(user.pw) !== String(currentPw ?? '')) throw new Error('目前密碼不正確');
  const next = String(newPw ?? '');
  if (next.length < 4) throw new Error('新密碼至少 4 個字元');
  if (next.length > 64) throw new Error('新密碼過長（最多 64 字元）');
  if (next === String(user.pw)) throw new Error('新密碼不可與目前密碼相同');
  await usersCol().updateOne({ _id: user._id }, { $set: { pw: next } });
  return publicUser({ ...user, pw: next });
}

export function canCreateEmployee(user) {
  if (!user) return false;
  if (isAdminAccount(user)) return true;
  const { identity } = staffFields(user);
  return identity === '系統管理員' || identity === '經理' || identity === '主管';
}

const TRANSFER_SEED_PRODUCTS = [
  { id: 'WS-S001', name: '成人 2mm 防寒膠衣', category: '成人膠衣', color: '黑', sizes: ['S', 'M', 'L', 'XL'], safetyStock: 4 },
  { id: 'WS-F001', name: '成人抓毛套裝', category: '成人抓毛', color: '灰', sizes: ['S', 'M', 'L', 'XL'], safetyStock: 5 },
  { id: 'WS-U001', name: '成人長袖防曬衣', category: '防曬用品', color: '白', sizes: ['S', 'M', 'L', 'XL', 'XXL'], safetyStock: 6 },
];

/** 種子庫存：每店每尺碼給定基準，部分故意低於安全存量以便預警示範 */
function seedQtyFor(productId, size, store, safetyStock, sizeIndex) {
  const storeBias = { 觀塘: 1.2, 荔枝角: 1.0, 灣仔: 0.7, 屯門: 0.9 };
  const base = Math.max(0, Math.round(safetyStock * (storeBias[store] || 1) + (sizeIndex % 3) - 1));
  // 灣仔部分尺碼刻意偏低，方便標紅演示
  if (store === '灣仔' && sizeIndex === 0) return Math.max(0, safetyStock - 2);
  if (productId === 'WS-U001' && store === '屯門' && sizeIndex === 0) return Math.max(0, safetyStock - 3);
  return base;
}

function buildSeedInventoryDocs(products, now) {
  const inv = [];
  for (const p of products) {
    (p.sizes || ['均碼']).forEach((size, sizeIndex) => {
      for (const store of TRANSFER_STORES) {
        const qty = seedQtyFor(p.id, size, store, p.safetyStock, sizeIndex);
        inv.push({
          _id: `${p.id}__${size}__${store}`,
          productId: p.id,
          size,
          store,
          quantity: qty,
          updatedAt: now,
        });
      }
    });
  }
  return inv;
}

/** 不再依 WS-* 前綴刪除商品，避免誤刪使用者新增的款號 */
async function trimTransferSeedProducts() {
  return 0;
}

export async function ensureTransferSeed() {
  await connectMongo();
  await trimTransferSeedProducts();
  const existing = await transferProductsCol()
    .find({ $or: [{ _id: { $in: TRANSFER_SEED_PRODUCTS.map((p) => p.id) } }, { id: { $in: TRANSFER_SEED_PRODUCTS.map((p) => p.id) } }] })
    .project({ _id: 1, id: 1 })
    .toArray();
  const have = new Set(existing.map((p) => String(p.id || p._id)));
  const missing = TRANSFER_SEED_PRODUCTS.filter((p) => !have.has(p.id));
  if (!missing.length) return { seeded: false, trimmed: true };
  const now = new Date();
  const products = missing.map((p) => ({
    ...p,
    _id: p.id,
    active: true,
    createdAt: now,
    updatedAt: now,
  }));
  await transferProductsCol().insertMany(products);
  const inv = buildSeedInventoryDocs(missing, now);
  if (inv.length) {
    for (const row of inv) {
      await transferInventoryCol().updateOne({ _id: row._id }, { $setOnInsert: row }, { upsert: true });
    }
  }
  console.log('Seeded transfer products/inventory:', products.length, 'products,', inv.length, 'inventory rows');
  return { seeded: true, products: products.length, inventory: inv.length };
}

/**
 * 庫存矩陣列：一列＝款號＋尺碼，含四店數量與是否低於安全存量。
 */
export async function listTransferInventory() {
  await connectMongo();
  await ensureTransferSeed();
  const products = await transferProductsCol().find({ active: { $ne: false } }).sort({ id: 1 }).toArray();
  const invDocs = await transferInventoryCol().find({}).toArray();
  const qtyMap = new Map();
  for (const d of invDocs) {
    qtyMap.set(`${d.productId}__${d.size}__${d.store}`, Number(d.quantity) || 0);
  }
  const rows = [];
  for (const p of products) {
    const sizes = Array.isArray(p.sizes) && p.sizes.length ? p.sizes : ['均碼'];
    const safetyStock = Number(p.safetyStock) || 0;
    for (const size of sizes) {
      const qty = {};
      const low = {};
      let total = 0;
      for (const store of TRANSFER_STORES) {
        const key = String(p._id || p.id);
        const q = qtyMap.has(`${key}__${size}__${store}`)
          ? qtyMap.get(`${key}__${size}__${store}`)
          : qtyMap.has(`${p.id}__${size}__${store}`)
            ? qtyMap.get(`${p.id}__${size}__${store}`)
            : 0;
        qty[store] = q;
        low[store] = q < safetyStock;
        total += q;
      }
      rows.push({
        productId: String(p._id || p.id),
        model: p.id || String(p._id || ''),
        name: p.name || '',
        category: p.category || '其他',
        color: p.color || '',
        size,
        safetyStock,
        qty,
        low,
        total,
      });
    }
  }
  const fromProducts = products.map((p) => String(p.category || '').trim()).filter(Boolean);
  const optionCats = (await getTransferProductOptions().catch(() => null))?.categories || [];
  const categories = [...new Set([...TRANSFER_CATEGORIES, ...optionCats, ...fromProducts])].sort((a, b) =>
    a.localeCompare(b, 'zh-Hant')
  );
  return {
    stores: TRANSFER_STORES.slice(),
    categories,
    rows,
  };
}

function normalizeProductId(raw) {
  return String(raw || '').trim();
}

function productDocKey(product) {
  if (!product) return '';
  return String(product._id || product.id || '');
}

async function findActiveTransferProduct(ref) {
  const key = normalizeProductId(ref);
  if (!key) return null;
  const byUid = await transferProductsCol().findOne({ _id: key, active: { $ne: false } });
  if (byUid) return byUid;
  return transferProductsCol().findOne({ id: key, active: { $ne: false } });
}

async function allocateUniqueProductDocId(modelId, color) {
  const model = normalizeProductId(modelId);
  async function taken(key) {
    return transferProductsCol().findOne({ _id: key });
  }
  if (!(await taken(model))) return model;
  const abbr = transferColorAbbr(color);
  const candidates = [];
  if (abbr) candidates.push(model + '__' + abbr);
  for (let i = 2; i < 200; i++) candidates.push(model + '__' + i);
  candidates.push(model + '__' + Date.now().toString(36));
  for (const c of candidates) {
    if (!(await taken(c))) return c;
  }
  return model + '__' + Date.now();
}

function normalizeSizeList(input) {
  const arr = Array.isArray(input) ? input : String(input || '').split(/[,，、\s]+/);
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    const s = String(item || '').trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

function parseNonNegInt(raw, label) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || Math.floor(n) !== n) {
    throw new Error(`${label}須為 ≥ 0 的整數`);
  }
  return n;
}

/**
 * 新增商品主檔；四店各尺碼庫存從 0。
 * 全員可操作（由 API requireAuth 把關）。
 */
export async function createTransferProduct(actor, input) {
  await connectMongo();
  await ensureTransferSeed();
  const me = publicUser(actor);
  if (!me?.id) throw new Error('未登入');

  const id = normalizeProductId(input?.id || input?.productId);
  if (!id) throw new Error('請填寫產品編號');
  if (id.length > 64) throw new Error('產品編號過長');
  if (/[\/\\]/.test(id)) throw new Error('產品編號含有不允許的字元');

  const name = String(input?.name || '').trim();
  if (!name) throw new Error('請填寫產品名稱');

  const category = String(input?.category || '').trim();
  if (!category) throw new Error('請選擇或填寫類別');

  const color = String(input?.color || '').trim();
  const sizes = normalizeSizeList(input?.sizes);
  if (!sizes.length) throw new Error('請至少選擇或新增 1 個尺碼');

  const safetyStock = parseNonNegInt(input?.safetyStock, '安全存量');
  const extras = normalizeTransferProductExtras(input, {});
  const resolvedSkus = resolveTransferSkus(id, color, sizes, extras.sku, input?.skus);
  const skus = resolvedSkus.skus;
  extras.sku = resolvedSkus.sku;
  const uid = await allocateUniqueProductDocId(id, color);
  const inputUpcs = { ...(input?.upcs && typeof input.upcs === 'object' ? input.upcs : {}) };
  if (extras.upc && sizes[0] && !inputUpcs[sizes[0]]) inputUpcs[sizes[0]] = extras.upc;
  const upcs = await allocateSizeUpcs(sizes, inputUpcs, uid);
  extras.upc = (sizes.length && upcs[sizes[0]]) || extras.upc || '';
  const upcList = Object.values(upcs).filter(Boolean);
  const images = normalizeImageList(input?.images, extras);
  if (images[0]) {
    extras.imageUrl = images[0].url || extras.imageUrl;
    extras.imageFileId = images[0].fileId || extras.imageFileId;
  }

  const existingUid = await transferProductsCol().findOne({ _id: uid });
  if (existingUid && existingUid.active === false) {
    await transferProductsCol().deleteOne({ _id: existingUid._id });
    await transferInventoryCol().deleteMany({ productId: String(existingUid._id) });
  }

  const now = new Date();
  const time = formatHkDateTime(now);
  const product = {
    _id: uid,
    id,
    name,
    category,
    color,
    sizes,
    safetyStock,
    skus,
    upcs,
    upcList,
    images,
    ...extras,
    active: true,
    createdAt: now,
    updatedAt: now,
    createdBy: String(me.id),
    createdByName: me.name || me.login || me.id,
  };
  await transferProductsCol().insertOne(product);

  for (const size of sizes) {
    for (const store of TRANSFER_STORES) {
      const _id = `${uid}__${size}__${store}`;
      await transferInventoryCol().updateOne(
        { _id },
        {
          $setOnInsert: {
            _id,
            productId: uid,
            size,
            store,
            quantity: 0,
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true }
      );
    }
  }

  const actorName = me.name || me.login || me.id;
  await appendModuleLog({
    module: 'transfer',
    time,
    action: '新增商品',
    detail: `${id}｜${name}｜${category}｜品牌 ${extras.brand || '—'}｜商品選項 ${sizes.join('、')}｜安全存量 ${safetyStock}`,
    userId: me.id,
    userName: actorName,
    user: actorName,
  });
  await syncPosSellablesForTransferProduct(product);
  await recordTransferProductChange({
    productId: uid,
    productName: name,
    action: '建立',
    changes: [
      { field: '型號', before: '', after: id },
      { field: '商品名', before: '', after: name },
      { field: '產品分類', before: '', after: category },
      { field: '品牌', before: '', after: extras.brand || '—' },
      { field: 'SKU', before: '', after: Object.values(skus).join('、') || '—' },
      { field: 'UPC', before: '', after: upcList.join('、') || extras.upc || '—' },
      { field: '原價', before: '', after: fmtAttrChange(extras.priceOriginal) },
      { field: '售價', before: '', after: fmtAttrChange(extras.priceRetail) },
      { field: '特價', before: '', after: fmtAttrChange(extras.priceSpecial) },
      { field: '折實價（新會員）', before: '', after: fmtAttrChange(extras.priceNetNew) },
      { field: '折實價（普通會員）', before: '', after: fmtAttrChange(extras.priceNetNormal) },
      { field: '折實價（尊貴）', before: '', after: fmtAttrChange(extras.priceNetVip) },
      { field: '折實價（教練）', before: '', after: fmtAttrChange(extras.priceNetCoach) },
      { field: '折實價（長者平日）', before: '', after: fmtAttrChange(extras.priceNetSenior) },
      { field: '折實價（長者紅日）', before: '', after: fmtAttrChange(extras.priceNetSeniorRed) },
      { field: '剔剔積分類', before: '', after: extras.tickieCategory || '—' },
      { field: '剔剔積分', before: '', after: fmtAttrChange(extras.tickiePoints) },
      { field: '英文', before: '', after: extras.nameEn || '—' },
      { field: '圖片', before: '', after: images.length ? String(images.length) + ' 張' : extras.imageUrl || '—' },
      { field: '顏色', before: '', after: color || '—' },
      { field: '商品選項', before: '', after: sizes.join('、') },
      { field: '安全存量', before: '', after: String(safetyStock) },
    ],
    actor: me,
    actorName,
    now,
    time,
  });

  invalidatePosCatalogCache();
  return stripTransferProduct(product);
}

/** Excel「18062026」商品屬性（不含門市存貨位置、產品資料） */
export const TRANSFER_PRODUCT_ATTR_DEFS = [
  { key: 'brand', label: '品牌', type: 'text', excel: '品牌' },
  { key: 'id', label: '型號', type: 'text', excel: '型號', core: true },
  { key: 'sku', label: 'SKU', type: 'text', excel: 'SKU' },
  { key: 'upc', label: 'UPC', type: 'text', excel: 'UPC' },
  { key: 'name', label: '商品名', type: 'text', excel: '商品名', core: true },
  { key: 'sizes', label: '商品選項', type: 'sizes', excel: '商品選項', core: true },
  { key: 'priceOriginal', label: '原價', type: 'number', excel: '原價' },
  { key: 'priceRetail', label: '售價', type: 'number', excel: '售價' },
  { key: 'priceSpecial', label: '特價', type: 'number', excel: '特價' },
  { key: 'priceNetNew', label: '折實價（新會員）', type: 'number', excel: '折實價新會員' },
  { key: 'priceNetNormal', label: '折實價（普通會員）', type: 'number', excel: '折實價普通會員' },
  { key: 'priceNetVip', label: '折實價（尊貴）', type: 'number', excel: '折實價尊貴' },
  { key: 'priceNetCoach', label: '折實價（教練）', type: 'number', excel: '折實價教練' },
  { key: 'priceNetSenior', label: '折實價（長者平日）', type: 'number', excel: '折實價長者平日' },
  { key: 'priceNetSeniorRed', label: '折實價（長者紅日）', type: 'number', excel: '折實價長者紅日' },
  { key: 'priceNet', label: '折實價', type: 'number', excel: '折實價' },
  { key: 'priceSale', label: '優惠價', type: 'number', excel: '優惠價' },
  { key: 'category', label: '產品分類', type: 'text', excel: '產品分類', core: true },
  { key: 'tickieCategory', label: '剔剔積分類', type: 'text', excel: '剔剔積分類' },
  { key: 'tickiePoints', label: '剔剔積分', type: 'number', excel: '剔剔積分' },
  { key: 'nameEn', label: '英文', type: 'text', excel: '英文' },
  { key: 'imageUrl', label: '圖片', type: 'text', excel: '圖片' },
];

/** 顏色中文／英文 → SKU 縮寫（例：粉色 PK、黑色 BK） */
export const TRANSFER_COLOR_ABBR = {
  黑: 'BK',
  黑色: 'BK',
  black: 'BK',
  白: 'WH',
  白色: 'WH',
  white: 'WH',
  粉: 'PK',
  粉色: 'PK',
  粉紅: 'PK',
  粉紅色: 'PK',
  pink: 'PK',
  紅: 'RD',
  紅色: 'RD',
  red: 'RD',
  藍: 'BU',
  藍色: 'BU',
  blue: 'BU',
  綠: 'GN',
  綠色: 'GN',
  green: 'GN',
  黃: 'YE',
  黃色: 'YE',
  yellow: 'YE',
  灰: 'GY',
  灰色: 'GY',
  gray: 'GY',
  grey: 'GY',
  橙: 'OG',
  橙色: 'OG',
  橘: 'OG',
  橘色: 'OG',
  orange: 'OG',
  紫: 'VT',
  紫色: 'VT',
  purple: 'VT',
  棕: 'BN',
  棕色: 'BN',
  褐: 'BN',
  褐色: 'BN',
  brown: 'BN',
  金: 'GD',
  金色: 'GD',
  gold: 'GD',
  銀: 'SR',
  銀色: 'SR',
  silver: 'SR',
  米: 'BE',
  米色: 'BE',
  beige: 'BE',
  藏青: 'NV',
  海軍藍: 'NV',
  navy: 'NV',
  透明: 'CL',
  clear: 'CL',
};

export function transferColorAbbr(color) {
  const c = String(color || '').trim();
  if (!c) return '';
  if (TRANSFER_COLOR_ABBR[c]) return TRANSFER_COLOR_ABBR[c];
  const lower = c.toLowerCase();
  if (TRANSFER_COLOR_ABBR[lower]) return TRANSFER_COLOR_ABBR[lower];
  const keys = Object.keys(TRANSFER_COLOR_ABBR).sort((a, b) => b.length - a.length);
  for (const k of keys) {
    if (c.includes(k) || lower.includes(String(k).toLowerCase())) return TRANSFER_COLOR_ABBR[k];
  }
  if (/^[A-Za-z]{2,4}$/.test(c)) return c.toUpperCase();
  const latin = c.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (latin.length >= 2) return latin.slice(0, 2);
  return 'XX';
}

export function transferSizeAbbr(size) {
  const s = String(size || '').trim();
  if (!s) return '';
  if (s === '均碼' || /^one\s*size$/i.test(s) || /^free$/i.test(s) || s.toUpperCase() === 'F') return 'OS';
  const compact = s.replace(/\s+/g, '');
  const num = compact.match(/^(\d+)(.*)$/);
  if (num) return num[1].padStart(2, '0') + String(num[2] || '').toUpperCase();
  return compact.toUpperCase();
}

function resolveTransferSkus(productId, color, sizes, inputSku, inputSkus) {
  const skus = buildTransferSkusMap(productId, color, sizes);
  if (inputSkus && typeof inputSkus === 'object') {
    (Array.isArray(sizes) ? sizes : []).forEach((sz) => {
      const v = String(inputSkus[sz] || '').trim();
      if (v) skus[sz] = v;
    });
  }
  const manual = String(inputSku || '').trim();
  if (manual && sizes.length) skus[sizes[0]] = manual;
  return {
    skus,
    sku: (sizes.length ? skus[sizes[0]] : '') || Object.values(skus)[0] || '',
  };
}

/** SKU＝型號＋顏色縮寫＋尺寸縮寫（例：WS-S002 + PK + L → WS-S002PKL） */
export function buildTransferSku(productId, color, size) {
  const id = String(productId || '').trim();
  if (!id) return '';
  return id + transferColorAbbr(color) + transferSizeAbbr(size);
}

export function buildTransferSkusMap(productId, color, sizes) {
  const out = {};
  (Array.isArray(sizes) ? sizes : []).forEach((sz) => {
    const s = String(sz || '').trim();
    if (!s) return;
    out[s] = buildTransferSku(productId, color, s);
  });
  return out;
}

function ean13CheckDigit(digits12) {
  const s = String(digits12 || '')
    .replace(/\D/g, '')
    .slice(0, 12)
    .padStart(12, '0');
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(s.charAt(i)) * (i % 2 === 0 ? 1 : 3);
  return String((10 - (sum % 10)) % 10);
}

/** 店內 UPC（EAN-13，2 開頭），與 SKU 規則獨立 */
export function buildTransferUpc() {
  const now = Date.now().toString();
  const rand = String(Math.floor(Math.random() * 1000)).padStart(3, '0');
  const body = ('2' + now.slice(-9) + rand).slice(0, 12);
  return body + ean13CheckDigit(body);
}

async function findProductByUpc(upc, excludeProductId) {
  const code = String(upc || '').trim();
  if (!code) return null;
  const exclude = String(excludeProductId || '').trim();
  return transferProductsCol().findOne({
    active: { $ne: false },
    ...(exclude ? { _id: { $ne: exclude } } : {}),
    $or: [{ upc: code }, { upcList: code }],
  });
}

async function allocateUniqueTransferUpc(preferred, excludeProductId) {
  const want = String(preferred || '').trim();
  if (want) {
    const hit = await findProductByUpc(want, excludeProductId);
    if (hit) throw new Error('UPC 已被使用：' + want);
    return want;
  }
  for (let i = 0; i < 24; i++) {
    const upc = buildTransferUpc();
    const hit = await findProductByUpc(upc, excludeProductId);
    if (!hit) return upc;
  }
  return buildTransferUpc() + String(Date.now()).slice(-4);
}

async function allocateSizeUpcs(sizes, inputUpcs, excludeProductId, existingUpcs) {
  const upcs = {};
  const used = new Set();
  const input = inputUpcs && typeof inputUpcs === 'object' ? inputUpcs : {};
  const existing = existingUpcs && typeof existingUpcs === 'object' ? existingUpcs : {};
  for (const size of sizes) {
    let preferred = String(input[size] || existing[size] || '').trim();
    if (preferred && used.has(preferred)) preferred = '';
    let upc = await allocateUniqueTransferUpc(preferred, excludeProductId);
    let guard = 0;
    while (used.has(upc) && guard < 12) {
      upc = await allocateUniqueTransferUpc('', excludeProductId);
      guard += 1;
    }
    used.add(upc);
    upcs[size] = upc;
  }
  return upcs;
}

function normalizeImageList(images, extras = {}) {
  const list = [];
  const seen = new Set();
  function push(img) {
    if (!img) return;
    const url = String(img.url || img.imageUrl || '').trim();
    const fileId = String(img.fileId || img.imageFileId || '').trim();
    const name = String(img.name || '').trim();
    if (!url && !fileId) return;
    const key = fileId || url;
    if (seen.has(key)) return;
    seen.add(key);
    list.push({ url, fileId, name });
  }
  if (Array.isArray(images)) images.forEach(push);
  if (!list.length) {
    push({
      url: extras.imageUrl || '',
      fileId: extras.imageFileId || '',
      name: extras.imageName || '',
    });
  }
  return list;
}

function normalizeUpcsMap(raw, sizes, fallbackUpc) {
  const upcs = {};
  const src = raw && typeof raw === 'object' ? raw : {};
  (Array.isArray(sizes) ? sizes : []).forEach((sz, idx) => {
    const v = String(src[sz] || '').trim();
    if (v) upcs[sz] = v;
    else if (idx === 0 && fallbackUpc) upcs[sz] = String(fallbackUpc).trim();
  });
  return upcs;
}

function parseOptionalNonNegNumber(v, label) {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error(label + '須為 ≥ 0 的數字');
  return n;
}

function normalizeTransferProductExtras(input, existing = {}) {
  const brand = String(input?.brand != null ? input.brand : existing.brand || '').trim();
  const sku = String(input?.sku != null ? input.sku : existing.sku || '').trim();
  const upc = String(input?.upc != null ? input.upc : existing.upc || '').trim();
  const nameEn = String(input?.nameEn != null ? input.nameEn : existing.nameEn || '').trim();
  const imageUrl = String(input?.imageUrl != null ? input.imageUrl : existing.imageUrl || '').trim();
  const imageFileId = String(
    input?.imageFileId != null ? input.imageFileId : existing.imageFileId || ''
  ).trim();
  const tickieCategory = String(
    input?.tickieCategory != null ? input.tickieCategory : existing.tickieCategory || ''
  ).trim();
  const priceOriginal = parseOptionalNonNegNumber(
    input?.priceOriginal != null ? input.priceOriginal : existing.priceOriginal,
    '原價'
  );
  const priceRetail = parseOptionalNonNegNumber(
    input?.priceRetail != null ? input.priceRetail : existing.priceRetail,
    '售價'
  );
  const priceSpecial = parseOptionalNonNegNumber(
    input?.priceSpecial != null ? input.priceSpecial : existing.priceSpecial,
    '特價'
  );
  const priceNetNew = parseOptionalNonNegNumber(
    input?.priceNetNew != null
      ? input.priceNetNew
      : input?.priceNet != null
        ? input.priceNet
        : existing.priceNetNew != null
          ? existing.priceNetNew
          : existing.priceNet,
    '折實價（新會員）'
  );
  const priceNetNormal = parseOptionalNonNegNumber(
    input?.priceNetNormal != null ? input.priceNetNormal : existing.priceNetNormal,
    '折實價（普通會員）'
  );
  const priceNetVip = parseOptionalNonNegNumber(
    input?.priceNetVip != null ? input.priceNetVip : existing.priceNetVip,
    '折實價（尊貴）'
  );
  const priceNetCoach = parseOptionalNonNegNumber(
    input?.priceNetCoach != null ? input.priceNetCoach : existing.priceNetCoach,
    '折實價（教練）'
  );
  const priceNetSenior = parseOptionalNonNegNumber(
    input?.priceNetSenior != null ? input.priceNetSenior : existing.priceNetSenior,
    '折實價（長者平日）'
  );
  const priceNetSeniorRed = parseOptionalNonNegNumber(
    input?.priceNetSeniorRed != null ? input.priceNetSeniorRed : existing.priceNetSeniorRed,
    '折實價（長者紅日）'
  );
  const priceNet = priceNetNew;
  const priceSale = parseOptionalNonNegNumber(
    input?.priceSale != null ? input.priceSale : existing.priceSale,
    '優惠價'
  );
  const tickiePoints = parseOptionalNonNegNumber(
    input?.tickiePoints != null ? input.tickiePoints : existing.tickiePoints,
    '剔剔積分'
  );
  return {
    brand,
    sku,
    upc,
    nameEn,
    imageUrl,
    imageFileId,
    tickieCategory,
    priceOriginal,
    priceRetail,
    priceSpecial,
    priceNet,
    priceNetNew,
    priceNetNormal,
    priceNetVip,
    priceNetCoach,
    priceNetSenior,
    priceNetSeniorRed,
    priceSale,
    tickiePoints,
  };
}

function fmtAttrChange(v) {
  if (v == null || v === '') return '—';
  return String(v);
}

function stripTransferProduct(doc) {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  const extras = normalizeTransferProductExtras(rest, rest);
  const sizes = Array.isArray(rest.sizes) && rest.sizes.length ? rest.sizes.slice() : ['均碼'];
  const id = rest.id || String(_id);
  const color = rest.color || '';
  const autoSkus = buildTransferSkusMap(id, color, sizes);
  const skus = { ...autoSkus };
  if (rest.skus && typeof rest.skus === 'object') {
    Object.keys(rest.skus).forEach((k) => {
      const v = String(rest.skus[k] || '').trim();
      if (v) skus[k] = v;
    });
  }
  if (extras.sku && sizes.length && !String(rest.skus?.[sizes[0]] || '').trim()) {
    skus[sizes[0]] = extras.sku;
  }
  extras.sku = extras.sku || (sizes.length ? skus[sizes[0]] : '') || Object.values(skus)[0] || '';
  const upcs = normalizeUpcsMap(rest.upcs, sizes, extras.upc);
  const upcList = Array.isArray(rest.upcList)
    ? rest.upcList.map((u) => String(u || '').trim()).filter(Boolean)
    : Object.values(upcs).filter(Boolean);
  if (!extras.upc && sizes.length && upcs[sizes[0]]) extras.upc = upcs[sizes[0]];
  const images = normalizeImageList(rest.images, extras);
  if (images[0]) {
    extras.imageUrl = images[0].url || extras.imageUrl;
    extras.imageFileId = images[0].fileId || extras.imageFileId;
  }
  return {
    uid: String(_id),
    id,
    name: rest.name || '',
    category: rest.category || '其他',
    color,
    sizes,
    safetyStock: Number(rest.safetyStock) || 0,
    skus,
    upcs,
    upcList,
    images,
    ...extras,
    active: rest.active !== false,
    createdAt: rest.createdAt || null,
    updatedAt: rest.updatedAt || null,
  };
}

async function recordTransferProductChange({ productId, productName, action, changes, actor, actorName, now, time }) {
  if (!Array.isArray(changes) || !changes.length) return null;
  const id = 'PC' + String((now || new Date()).getTime()) + '-' + crypto.randomBytes(2).toString('hex');
  const doc = {
    _id: id,
    id,
    productId,
    productName: productName || '',
    action: action || '編輯',
    changes,
    createdAt: time || formatHkDateTime(now || new Date()),
    createdAtMs: (now || new Date()).getTime(),
    createdBy: String(actor?.id || ''),
    createdByName: actorName || actor?.name || actor?.login || '',
  };
  await transferProductChangesCol().insertOne(doc);
  return doc;
}

export async function listTransferProducts() {
  await connectMongo();
  await ensureTransferSeed();
  const docs = await transferProductsCol().find({ active: { $ne: false } }).sort({ id: 1 }).toArray();
  return docs.map(stripTransferProduct);
}

const TRANSFER_PRODUCT_PAGE_SIZE = 20;

function transferProductSearchText(p) {
  const sizes = Array.isArray(p.sizes) ? p.sizes.join(' ') : '';
  const skuMap = p.skus && typeof p.skus === 'object' ? Object.values(p.skus).join(' ') : '';
  const upcMap = p.upcs && typeof p.upcs === 'object' ? Object.values(p.upcs).join(' ') : '';
  const upcList = Array.isArray(p.upcList) ? p.upcList.join(' ') : '';
  return [p.id, p.name, p.nameEn, p.brand, p.color, p.category, p.sku, p.upc, sizes, skuMap, upcMap, upcList]
    .join(' ')
    .toLowerCase();
}

function transferInventoryQty(qtyMap, product, size, store) {
  const key = String(product.uid || product._id || product.id || '');
  const model = String(product.id || '');
  if (qtyMap.has(`${key}__${size}__${store}`)) return qtyMap.get(`${key}__${size}__${store}`);
  if (model && qtyMap.has(`${model}__${size}__${store}`)) return qtyMap.get(`${model}__${size}__${store}`);
  return 0;
}

function transferInventoryRowsForProducts(products, qtyMap) {
  const rows = [];
  for (const p of products) {
    const sizes = Array.isArray(p.sizes) && p.sizes.length ? p.sizes : ['均碼'];
    const safetyStock = Number(p.safetyStock) || 0;
    for (const size of sizes) {
      const qty = {};
      const low = {};
      let total = 0;
      for (const store of TRANSFER_STORES) {
        const q = transferInventoryQty(qtyMap, p, size, store);
        qty[store] = q;
        low[store] = q < safetyStock;
        total += q;
      }
      rows.push({
        productId: String(p.uid || p._id || p.id),
        model: p.id || String(p.uid || p._id || ''),
        name: p.name || '',
        category: p.category || '其他',
        color: p.color || '',
        size,
        safetyStock,
        qty,
        low,
        total,
      });
    }
  }
  return rows;
}

function transferProductHasLowStock(p, qtyMap) {
  const sizes = Array.isArray(p.sizes) && p.sizes.length ? p.sizes : ['均碼'];
  const safetyStock = Number(p.safetyStock) || 0;
  for (const size of sizes) {
    for (const store of TRANSFER_STORES) {
      if (transferInventoryQty(qtyMap, p, size, store) < safetyStock) return true;
    }
  }
  return false;
}

export async function listTransferProductsPage(query = {}) {
  await connectMongo();
  await ensureTransferSeed();
  const q = String(query.q || '').trim().toLowerCase();
  const category = String(query.category || '').trim();
  const requestedPage = Math.max(1, Number(query.page) || 1);
  const all = await listTransferProducts();
  let products = all;
  if (category && category !== '全部') {
    products = products.filter((p) => String(p.category || '') === category);
  }
  if (q) {
    products = products.filter((p) => transferProductSearchText(p).indexOf(q) >= 0);
  }
  const invDocs = await transferInventoryCol().find({}).toArray();
  const qtyMap = new Map();
  for (const d of invDocs) {
    qtyMap.set(`${d.productId}__${d.size}__${d.store}`, Number(d.quantity) || 0);
  }
  const lowCount = products.filter((p) => transferProductHasLowStock(p, qtyMap)).length;
  const total = products.length;
  const pageCount = Math.max(1, Math.ceil(total / TRANSFER_PRODUCT_PAGE_SIZE) || 1);
  const page = Math.min(requestedPage, pageCount);
  const slice = products.slice((page - 1) * TRANSFER_PRODUCT_PAGE_SIZE, page * TRANSFER_PRODUCT_PAGE_SIZE);
  const fromProducts = all.map((p) => String(p.category || '').trim()).filter(Boolean);
  const optionCats = (await getTransferProductOptions().catch(() => null))?.categories || [];
  const categories = [...new Set([...TRANSFER_CATEGORIES, ...optionCats, ...fromProducts])].sort((a, b) =>
    a.localeCompare(b, 'zh-Hant')
  );
  return {
    products: slice,
    rows: transferInventoryRowsForProducts(slice, qtyMap),
    stores: TRANSFER_STORES.slice(),
    categories,
    total,
    lowCount,
    page,
    limit: TRANSFER_PRODUCT_PAGE_SIZE,
    pageCount,
  };
}

export async function listTransferProductChanges(limit = 200) {
  await connectMongo();
  const n = Math.min(Math.max(Number(limit) || 200, 1), 500);
  const docs = await transferProductChangesCol().find({}).sort({ createdAtMs: -1 }).limit(n).toArray();
  return docs.map((d) => {
    const { _id, ...rest } = d;
    return rest;
  });
}

async function renameTransferProductId(oldId, newId, now) {
  const invDocs = await transferInventoryCol().find({ productId: oldId }).toArray();
  for (const d of invDocs) {
    const nextId = `${newId}__${d.size}__${d.store}`;
    const exists = await transferInventoryCol().findOne({ _id: nextId });
    if (exists) {
      throw new Error('換號失敗：目標庫存列已存在（' + d.size + '／' + d.store + '）');
    }
    await transferInventoryCol().insertOne({
      _id: nextId,
      productId: newId,
      size: d.size,
      store: d.store,
      quantity: Number(d.quantity) || 0,
      createdAt: d.createdAt || now,
      updatedAt: now,
    });
    await transferInventoryCol().deleteOne({ _id: d._id });
  }
  await transferOrdersCol().updateMany({ productId: oldId }, { $set: { productId: newId, updatedAt: now } });
  await transferStockAdjustmentsCol().updateMany({ productId: oldId }, { $set: { productId: newId } });
  await transferProductChangesCol().updateMany({ productId: oldId }, { $set: { productId: newId } });
}

/**
 * 編輯商品主檔：可改名稱／類別／顏色／安全存量／型號／尺碼（增；有條件刪）。
 * 型號可重複；文件 _id 不變，庫存／調動仍用 uid。
 */
export async function updateTransferProduct(actor, oldProductId, input) {
  await connectMongo();
  await ensureTransferSeed();
  const me = publicUser(actor);
  if (!me?.id) throw new Error('未登入');

  const currentId = normalizeProductId(oldProductId);
  if (!currentId) throw new Error('缺少產品編號');

  const product = await findActiveTransferProduct(currentId);
  if (!product) throw new Error('找不到商品');
  const uid = productDocKey(product);

  const nextId = normalizeProductId(input?.id || product.id || uid);
  if (!nextId) throw new Error('請填寫產品編號');
  if (nextId.length > 64) throw new Error('產品編號過長');
  if (/[\/\\]/.test(nextId)) throw new Error('產品編號含有不允許的字元');

  const name = String(input?.name != null ? input.name : product.name || '').trim();
  if (!name) throw new Error('請填寫產品名稱');
  const category = String(input?.category != null ? input.category : product.category || '').trim();
  if (!category) throw new Error('請選擇或填寫類別');
  const color = String(input?.color != null ? input.color : product.color || '').trim();
  const safetyStock = parseNonNegInt(
    input?.safetyStock != null ? input.safetyStock : product.safetyStock,
    '安全存量'
  );
  const nextSizes = normalizeSizeList(input?.sizes != null ? input.sizes : product.sizes);
  if (!nextSizes.length) throw new Error('請至少保留 1 個尺碼');
  const extras = normalizeTransferProductExtras(input, product);
  const prevExtras = normalizeTransferProductExtras({}, product);
  const resolvedSkus = resolveTransferSkus(nextId, color, nextSizes, extras.sku, input?.skus);
  const skus = resolvedSkus.skus;
  extras.sku = resolvedSkus.sku;
  const prevSizes = Array.isArray(product.sizes) && product.sizes.length ? product.sizes.map(String) : ['均碼'];
  const inputUpcs = { ...(input?.upcs && typeof input.upcs === 'object' ? input.upcs : {}) };
  if (extras.upc && nextSizes[0] && !inputUpcs[nextSizes[0]]) inputUpcs[nextSizes[0]] = extras.upc;
  const upcs = await allocateSizeUpcs(nextSizes, inputUpcs, uid, product.upcs);
  extras.upc = (nextSizes.length && upcs[nextSizes[0]]) || extras.upc || '';
  const upcList = Object.values(upcs).filter(Boolean);
  const images = Array.isArray(input?.images)
    ? normalizeImageList(input.images, extras)
    : normalizeImageList(product.images, prevExtras);
  if (images[0]) {
    extras.imageUrl = images[0].url || extras.imageUrl;
    extras.imageFileId = images[0].fileId || extras.imageFileId;
  }
  const prevSkus =
    product.skus && typeof product.skus === 'object'
      ? product.skus
      : buildTransferSkusMap(
          currentId,
          product.color || '',
          prevSizes
        );
  const prevUpcs = normalizeUpcsMap(product.upcs, prevSizes, product.upc);
  const prevImages = normalizeImageList(product.images, prevExtras);
  const prevSet = new Set(prevSizes);
  const nextSet = new Set(nextSizes);
  const addedSizes = nextSizes.filter((s) => !prevSet.has(s));
  const removedSizes = prevSizes.filter((s) => !nextSet.has(s));

  for (const size of removedSizes) {
    for (const store of TRANSFER_STORES) {
      const q = await getInventoryQty(uid, size, store);
      if (q > 0) throw new Error('無法刪除尺碼「' + size + '」：' + store + '仍有庫存 ' + q);
    }
    const pending = await transferOrdersCol().countDocuments({
      productId: uid,
      size,
      status: 'pending',
    });
    if (pending > 0) throw new Error('無法刪除尺碼「' + size + '」：尚有待審批調動');
  }

  const now = new Date();
  const time = formatHkDateTime(now);
  const actorName = me.name || me.login || me.id;
  const changes = [];
  if (nextId !== String(product.id || '')) {
    changes.push({ field: '型號', before: String(product.id || '') || '—', after: nextId });
  }
  if (name !== String(product.name || '')) changes.push({ field: '商品名', before: String(product.name || ''), after: name });
  if (category !== String(product.category || '')) {
    changes.push({ field: '產品分類', before: String(product.category || ''), after: category });
  }
  if (color !== String(product.color || '')) {
    changes.push({ field: '顏色', before: String(product.color || '') || '—', after: color || '—' });
  }
  if (safetyStock !== (Number(product.safetyStock) || 0)) {
    changes.push({
      field: '安全存量',
      before: String(Number(product.safetyStock) || 0),
      after: String(safetyStock),
    });
  }
  if (addedSizes.length || removedSizes.length) {
    changes.push({
      field: '商品選項',
      before: prevSizes.join('、'),
      after: nextSizes.join('、'),
    });
  }
  const beforeSkuStr = Object.values(prevSkus).join('、') || '—';
  const afterSkuStr = Object.values(skus).join('、') || '—';
  if (beforeSkuStr !== afterSkuStr) {
    changes.push({ field: 'SKU', before: beforeSkuStr, after: afterSkuStr });
  }
  const beforeUpcStr = Object.values(prevUpcs).join('、') || prevExtras.upc || '—';
  const afterUpcStr = upcList.join('、') || extras.upc || '—';
  if (beforeUpcStr !== afterUpcStr) {
    changes.push({ field: 'UPC', before: beforeUpcStr, after: afterUpcStr });
  }
  const beforeImgStr = prevImages.map((img) => img.fileId || img.url).join('、') || '—';
  const afterImgStr = images.map((img) => img.fileId || img.url).join('、') || '—';
  if (beforeImgStr !== afterImgStr) {
    changes.push({
      field: '圖片',
      before: prevImages.length ? String(prevImages.length) + ' 張' : '—',
      after: images.length ? String(images.length) + ' 張' : '—',
    });
  }
  const extraLabels = {
    brand: '品牌',
    priceOriginal: '原價',
    priceRetail: '售價',
    priceSpecial: '特價',
    priceNet: '折實價',
    priceNetNew: '折實價（新會員）',
    priceNetNormal: '折實價（普通會員）',
    priceNetVip: '折實價（尊貴）',
    priceNetCoach: '折實價（教練）',
    priceNetSenior: '折實價（長者平日）',
    priceNetSeniorRed: '折實價（長者紅日）',
    priceSale: '優惠價',
    tickieCategory: '剔剔積分類',
    tickiePoints: '剔剔積分',
    nameEn: '英文',
  };
  Object.keys(extraLabels).forEach((key) => {
    const before = prevExtras[key];
    const after = extras[key];
    if (fmtAttrChange(before) !== fmtAttrChange(after)) {
      changes.push({ field: extraLabels[key], before: fmtAttrChange(before), after: fmtAttrChange(after) });
    }
  });
  if (!changes.length) throw new Error('沒有變更');

  // 先處理尺碼增刪（仍用舊款號），再換號
  for (const size of addedSizes) {
    for (const store of TRANSFER_STORES) {
      const _id = `${uid}__${size}__${store}`;
      await transferInventoryCol().updateOne(
        { _id },
        {
          $setOnInsert: {
            _id,
            productId: uid,
            size,
            store,
            quantity: 0,
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true }
      );
    }
  }
  for (const size of removedSizes) {
    await transferInventoryCol().deleteMany({ productId: uid, size });
  }

  await transferProductsCol().updateOne(
    { _id: product._id },
    {
      $set: {
        id: nextId,
        name,
        category,
        color,
        sizes: nextSizes,
        safetyStock,
        skus,
        upcs,
        upcList,
        images,
        ...extras,
        updatedAt: now,
      },
    }
  );
  await transferOrdersCol().updateMany({ productId: uid }, { $set: { productName: name } });

  await recordTransferProductChange({
    productId: uid,
    productName: name,
    action: '編輯',
    changes,
    actor: me,
    actorName,
    now,
    time,
  });
  await appendModuleLog({
    module: 'transfer',
    time,
    action: '編輯商品',
    detail: changes.map((c) => c.field + ' ' + c.before + '→' + c.after).join('｜'),
    userId: me.id,
    userName: actorName,
    user: actorName,
  });

  const updated = await transferProductsCol().findOne({ _id: product._id });
  await syncPosSellablesForTransferProduct(updated);
  invalidatePosCatalogCache();
  return stripTransferProduct(updated);
}

/**
 * 刪除貨品主檔：四店庫存皆須為 0，且無待審批調動。
 */
export async function deleteTransferProduct(actor, productId) {
  await connectMongo();
  await ensureTransferSeed();
  const me = publicUser(actor);
  if (!me?.id) throw new Error('未登入');

  const id = normalizeProductId(productId);
  if (!id) throw new Error('缺少產品編號');

  const product = await findActiveTransferProduct(id);
  if (!product) throw new Error('找不到商品');
  const uid = productDocKey(product);

  const invDocs = await transferInventoryCol().find({ productId: uid }).toArray();
  const stockHits = invDocs.filter((d) => (Number(d.quantity) || 0) > 0);
  if (stockHits.length) {
    const sample = stockHits
      .slice(0, 3)
      .map((d) => `${d.store} ${d.size}×${Number(d.quantity) || 0}`)
      .join('、');
    throw new Error('無法刪除：仍有庫存（' + sample + (stockHits.length > 3 ? '…' : '') + '）');
  }

  const pending = await transferOrdersCol().countDocuments({
    status: 'pending',
    $or: [{ productId: uid }, { 'items.productId': uid }],
  });
  if (pending > 0) throw new Error('無法刪除：尚有待審批調動');

  const now = new Date();
  const time = formatHkDateTime(now);
  const actorName = me.name || me.login || me.id;
  const name = String(product.name || '');

  await transferProductsCol().updateOne(
    { _id: product._id },
    {
      $set: {
        active: false,
        updatedAt: now,
        deletedAt: now,
        deletedBy: String(me.id),
        deletedByName: actorName,
      },
    }
  );
  await transferInventoryCol().deleteMany({ productId: uid });
  try {
    await posProductsCol().updateMany(
      { transferProductId: uid },
      { $set: { active: false, updatedAt: time } }
    );
  } catch (_e) {
    /* POS 目錄未就緒時略過 */
  }

  await appendModuleLog({
    module: 'transfer',
    time,
    action: '刪除商品',
    detail: `${product.id || uid}｜${name}`,
    userId: me.id,
    userName: actorName,
    user: actorName,
  });
  await recordTransferProductChange({
    productId: uid,
    productName: name,
    action: '刪除',
    changes: [{ field: '狀態', before: '啟用', after: '已刪除' }],
    actor: me,
    actorName,
    now,
    time,
  });

  invalidatePosCatalogCache();
  return { ok: true, id };
}

/**
 * 手改某一款號×尺碼的四店庫存（整數 ≥ 0），並寫入校正記錄。
 */
export async function setTransferInventoryQuantities(actor, input) {
  await connectMongo();
  await ensureTransferSeed();
  const me = publicUser(actor);
  if (!me?.id) throw new Error('未登入');

  const productId = normalizeProductId(input?.productId || input?.id);
  const size = String(input?.size || '').trim();
  if (!productId || !size) throw new Error('缺少產品編號或尺碼');

  const product = await findActiveTransferProduct(productId);
  if (!product) throw new Error('找不到商品');
  const uid = productDocKey(product);
  const sizes = Array.isArray(product.sizes) && product.sizes.length ? product.sizes : ['均碼'];
  if (!sizes.includes(size)) throw new Error('此商品沒有該尺碼');

  const qtyInput = input?.qty && typeof input.qty === 'object' ? input.qty : input?.quantities;
  if (!qtyInput || typeof qtyInput !== 'object') throw new Error('請提供四店庫存數量');

  const before = {};
  const after = {};
  for (const store of TRANSFER_STORES) {
    before[store] = await getInventoryQty(uid, size, store);
    if (qtyInput[store] === undefined || qtyInput[store] === null || qtyInput[store] === '') {
      after[store] = before[store];
    } else {
      after[store] = parseNonNegInt(qtyInput[store], store + '庫存');
    }
  }

  const changed = TRANSFER_STORES.some((s) => before[s] !== after[s]);

  const reason = String(input?.reason || '').trim();
  const allowedReasons = ['一般校正', '到貨入庫', '盤點調整'];
  if (!allowedReasons.includes(reason)) throw new Error('請選擇調整原因：一般校正、到貨入庫或盤點調整');

  let receipt = null;
  if (reason === '到貨入庫') {
    const poNo = String(input?.poNo || '').trim();
    const waybill = String(input?.waybill || '').trim();
    const declared = parseNonNegInt(input?.declared, '申報數量');
    const received = parseNonNegInt(input?.received, '實收數量');
    const good = parseNonNegInt(input?.good, '合格數量');
    const quarantine = parseNonNegInt(input?.quarantine, '隔離數量');
    if (!poNo || !waybill) throw new Error('到貨入庫須填寫採購單號與運單');
    if (good + quarantine !== received) throw new Error('合格與隔離的合計須等於實收');
    const receiptKey = `${uid}|${size}|${poNo}|${waybill}`;
    const dup = await transferStockAdjustmentsCol().findOne({ receiptKey });
    if (dup) throw new Error('此採購單與運單已入庫，不能重複入帳');
    receipt = { poNo, waybill, declared, received, good, quarantine, receiptKey };
  }
  if (!changed && !receipt) throw new Error('數量沒有變更');

  const now = new Date();
  const time = formatHkDateTime(now);
  for (const store of TRANSFER_STORES) {
    if (before[store] === after[store]) continue;
    const _id = `${uid}__${size}__${store}`;
    await transferInventoryCol().updateOne(
      { _id },
      {
        $set: { productId: uid, size, store, quantity: after[store], updatedAt: now },
        $setOnInsert: { _id, createdAt: now },
      },
      { upsert: true }
    );
  }

  const adjId = 'AD' + String(now.getTime()) + '-' + crypto.randomBytes(2).toString('hex');
  const actorName = me.name || me.login || me.id;
  const adjustment = {
    _id: adjId,
    id: adjId,
    productId: uid,
    productName: product.name || '',
    size,
    before,
    after,
    reason,
    ...(receipt || {}),
    createdAt: time,
    createdAtMs: now.getTime(),
    createdBy: String(me.id),
    createdByName: actorName,
  };
  await transferStockAdjustmentsCol().insertOne(adjustment);

  const detailParts = TRANSFER_STORES.filter((s) => before[s] !== after[s]).map(
    (s) => `${s} ${before[s]}→${after[s]}`
  );
  await appendModuleLog({
    module: 'transfer',
    time,
    action: '庫存校正',
    detail: `${product.id || uid}｜${size}｜${reason}${receipt ? `｜${receipt.poNo}｜${receipt.waybill}` : ''}｜${detailParts.join('、')}`,
    userId: me.id,
    userName: actorName,
    user: actorName,
  });

  const { _id, ...rest } = adjustment;
  invalidatePosCatalogCache();
  return rest;
}

export async function listTransferStockAdjustments(limit = 200) {
  await connectMongo();
  const n = Math.min(Math.max(Number(limit) || 200, 1), 500);
  const docs = await transferStockAdjustmentsCol().find({}).sort({ createdAtMs: -1 }).limit(n).toArray();
  return docs.map((d) => {
    const { _id, ...rest } = d;
    return rest;
  });
}

async function getInventoryQty(productId, size, store) {
  const doc = await transferInventoryCol().findOne({ productId, size, store });
  return doc ? Number(doc.quantity) || 0 : 0;
}

async function adjustInventoryQty(productId, size, store, delta) {
  const _id = `${productId}__${size}__${store}`;
  const existing = await transferInventoryCol().findOne({ _id });
  const cur = existing ? Number(existing.quantity) || 0 : 0;
  const next = cur + Number(delta);
  if (next < 0) throw new Error('庫存不足，無法完成調動');
  const now = new Date();
  await transferInventoryCol().updateOne(
    { _id },
    {
      $set: { productId, size, store, quantity: next, updatedAt: now },
      $setOnInsert: { _id, createdAt: now },
    },
    { upsert: true }
  );
  invalidatePosCatalogCache();
  return next;
}

function userBelongsToStore(u, store) {
  const units = Array.isArray(u?.units) ? u.units.filter(Boolean) : [];
  if (!units.length && u?.unit) units.push(u.unit);
  return units.includes(store);
}

function canDecideTransfer(actor, order) {
  if (!actor || !order) return false;
  if (String(actor.id) === String(order.createdBy)) return false;
  if (actor.role === 'system_admin' || actor.role === 'manager') return true;
  return userBelongsToStore(actor, order.fromStore);
}

async function resolveTransferRecipientIds(fromStore) {
  const docs = await usersCol().find({ active: { $ne: false } }).toArray();
  const ids = [];
  for (const raw of docs) {
    const u = publicUser(raw);
    if (!u?.id) continue;
    if (u.role === 'system_admin' || u.role === 'manager' || userBelongsToStore(u, fromStore)) {
      ids.push(String(u.id));
    }
  }
  return [...new Set(ids)];
}

async function markTransferNotificationsResolved(transferId, decisionLabel) {
  const state = await getNotificationsState();
  let changed = false;
  for (const n of state.notifications || []) {
    if (n.actionType === 'transfer_decide' && n.transferId === transferId && !n.transferResolved) {
      n.transferResolved = true;
      n.transferDecision = decisionLabel;
      n.content = `${n.content || ''}\n\n【已處理】${decisionLabel}`;
      changed = true;
    }
  }
  if (changed) await saveNotificationsState(state);
}

function stripTransferOrder(doc) {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return rest;
}

/** 正規化調動單明細（相容舊單：頂層 productId／size／quantity）。 */
function normalizeTransferOrderItems(order) {
  if (!order) return [];
  if (Array.isArray(order.items) && order.items.length) {
    return order.items.map((it) => ({
      productId: String(it.productId || '').trim(),
      productName: String(it.productName || ''),
      category: String(it.category || ''),
      color: String(it.color || ''),
      size: String(it.size || '').trim(),
      quantity: Math.floor(Number(it.quantity)),
    }));
  }
  if (order.productId && order.size) {
    return [
      {
        productId: String(order.productId).trim(),
        productName: String(order.productName || ''),
        category: String(order.category || ''),
        color: String(order.color || ''),
        size: String(order.size).trim(),
        quantity: Math.floor(Number(order.quantity)),
      },
    ];
  }
  return [];
}

function formatTransferItemsSummary(items) {
  if (!items.length) return '';
  if (items.length === 1) {
    const it = items[0];
    return `${it.model || it.productId} ${it.size} × ${it.quantity}`;
  }
  const totalQty = items.reduce((s, it) => s + (it.quantity || 0), 0);
  return `${items.length} 項｜共 ${totalQty} 件`;
}

/**
 * 申請調動：發起點＝調入店，調動點＝調出店；通知調出店相關人員信箱。
 * 支援 items[] 多明細；亦相容舊版單筆 productId／size／quantity。
 */
export async function applyTransferRequest(actor, input) {
  await connectMongo();
  await ensureTransferSeed();
  const me = publicUser(actor);
  if (!me?.id) throw new Error('未登入');
  const toStore = String(input?.toStore || '').trim(); // 發起點／調入
  const fromStore = String(input?.fromStore || '').trim(); // 調動點／調出
  const remark = String(input?.remark || '').trim();
  if (!TRANSFER_STORES.includes(toStore) || !TRANSFER_STORES.includes(fromStore)) {
    throw new Error('請選擇有效門市／倉庫');
  }
  if (toStore === fromStore) throw new Error('發起點與調動點不可相同');

  let rawItems = Array.isArray(input?.items) ? input.items : null;
  if (!rawItems || !rawItems.length) {
    if (input?.productId && input?.size) {
      rawItems = [{ productId: input.productId, size: input.size, quantity: input.quantity }];
    } else {
      throw new Error('請至少加入一項貨品');
    }
  }

  // 合併同款×尺碼
  const merged = new Map();
  for (const raw of rawItems) {
    const productId = String(raw?.productId || '').trim();
    const size = String(raw?.size || '').trim();
    const quantity = Math.floor(Number(raw?.quantity));
    if (!productId || !size) throw new Error('請指定商品與尺碼');
    if (!Number.isFinite(quantity) || quantity < 1) throw new Error('調動數量須為正整數');
    const key = productId + '\0' + size;
    const prev = merged.get(key);
    if (prev) prev.quantity += quantity;
    else merged.set(key, { productId, size, quantity });
  }

  const items = [];
  for (const draft of merged.values()) {
    const product = await findActiveTransferProduct(draft.productId);
    if (!product) throw new Error(`找不到商品 ${draft.productId}`);
    const uid = productDocKey(product);
    const model = String(product.id || uid);
    const sizes = Array.isArray(product.sizes) && product.sizes.length ? product.sizes : ['均碼'];
    if (!sizes.includes(draft.size)) throw new Error(`此商品沒有該尺碼（${model} ${draft.size}）`);
    const available = await getInventoryQty(uid, draft.size, fromStore);
    if (draft.quantity > available) {
      throw new Error(
        `調動點（${fromStore}）庫存不足：${model} ${draft.size} 現有 ${available}，申請 ${draft.quantity}`
      );
    }
    items.push({
      productId: uid,
      model,
      productName: product.name || '',
      category: product.category || '其他',
      color: product.color || '',
      size: draft.size,
      quantity: draft.quantity,
    });
  }

  const now = new Date();
  const id = await nextTransferOrderId();
  const createdAt = formatHkDateTime(now);
  const actorName = String(me.name || me.login || me.id);
  const summary = formatTransferItemsSummary(items);
  const first = items[0];
  const totalQty = items.reduce((s, it) => s + it.quantity, 0);
  const linesDetail = items.map((it) => `${it.model || it.productId} ${it.productName || ''}｜尺碼 ${it.size}｜數量 ${it.quantity}`).join('\n');
  const order = {
    _id: id,
    id,
    // 相容舊欄位（首項／彙總）
    productId: first.productId,
    model: first.model || first.productId,
    productName: items.length === 1 ? first.productName : `${items.length} 項貨品`,
    category: first.category || '其他',
    color: first.color || '',
    size: items.length === 1 ? first.size : '多項',
    quantity: totalQty,
    items,
    remark,
    toStore,
    fromStore,
    status: 'pending',
    createdBy: String(me.id),
    createdByName: actorName,
    createdAt,
    createdAtMs: now.getTime(),
    decidedBy: null,
    decidedByName: null,
    decidedAt: null,
    decidedAtMs: null,
    rejectReason: '',
    notificationIds: [],
    logs: [
      {
        time: createdAt,
        timeMs: now.getTime(),
        userId: String(me.id),
        userName: actorName,
        action: '申請調動',
        detail: `${summary}｜發起點（調入）${toStore} ← 調動點（調出）${fromStore}${remark ? '｜備註：' + remark : ''}`,
      },
    ],
  };

  const recipientIds = await resolveTransferRecipientIds(fromStore);
  if (!recipientIds.length) throw new Error('找不到可通知的調動點人員');

  const notif = await createNotification({
    category: '貨品調動',
    priority: '重要',
    title: `調動申請 ${id}｜${summary}`,
    content: [
      `${order.createdByName} 申請貨品調動，請審批。`,
      `單號：${id}`,
      `發起點（調入）：${toStore}`,
      `調動點（調出）：${fromStore}`,
      `明細（${items.length} 行）：`,
      linesDetail,
      remark ? `備註：${remark}` : null,
      '通過後會立即從調出店扣減並加入調入店（整單一次處理）。',
    ]
      .filter(Boolean)
      .join('\n'),
    fromUserId: String(me.id),
    fromName: actorName,
    recipientIds,
    actionType: 'transfer_decide',
    transferId: id,
    transferResolved: false,
  });
  order.notificationIds = [notif.id];
  await transferOrdersCol().insertOne(order);
  await appendModuleLog({
    module: 'transfer',
    time: createdAt,
    action: '申請調動',
    detail: `${id} ${summary} ${fromStore}→${toStore}`,
    userId: me.id,
    userName: order.createdByName,
    user: order.createdByName,
  });
  return stripTransferOrder(order);
}

export async function decideTransferRequest(actor, transferId, decision, reason) {
  await connectMongo();
  const me = publicUser(actor);
  if (!me?.id) throw new Error('未登入');
  const id = String(transferId || '').trim();
  const dec = String(decision || '').trim().toLowerCase();
  if (dec !== 'approve' && dec !== 'reject') throw new Error('decision 須為 approve 或 reject');

  const order = await transferOrdersCol().findOne({ id });
  if (!order) throw new Error('找不到調動單');
  if (order.status !== 'pending') throw new Error('此調動單已處理');

  if (String(me.id) === String(order.createdBy)) {
    throw new Error('不可審批自己的申請');
  }
  if (!canDecideTransfer(me, order)) {
    throw new Error('你沒有權限審批此調動（須為調動點門市人員或管理層）');
  }

  const now = new Date();
  const time = formatHkDateTime(now);
  const actorName = String(me.name || me.login || me.id);
  const items = normalizeTransferOrderItems(order);
  if (!items.length) throw new Error('調動單沒有明細');

  if (dec === 'approve') {
    for (const it of items) {
      const available = await getInventoryQty(it.productId, it.size, order.fromStore);
      if (it.quantity > available) {
        throw new Error(
          `庫存不足，無法通過（${order.fromStore}：${it.productId} ${it.size} 現有 ${available}，申請 ${it.quantity}）。單據仍維持待審批。`
        );
      }
    }
    for (const it of items) {
      await adjustInventoryQty(it.productId, it.size, order.fromStore, -it.quantity);
      await adjustInventoryQty(it.productId, it.size, order.toStore, it.quantity);
    }
    const summary = formatTransferItemsSummary(items);
    order.status = 'approved';
    order.decidedBy = String(me.id);
    order.decidedByName = actorName;
    order.decidedAt = time;
    order.decidedAtMs = now.getTime();
    order.logs.push({
      time,
      timeMs: now.getTime(),
      userId: String(me.id),
      userName: actorName,
      action: '通過',
      detail: `已從 ${order.fromStore} 扣出並加入 ${order.toStore}｜${summary}`,
    });
    await transferOrdersCol().replaceOne({ _id: order._id }, order);
    await markTransferNotificationsResolved(id, `已確認（${actorName}）`);
    await appendModuleLog({
      module: 'transfer',
      time,
      action: '通過調動',
      detail: `${id} ${summary} ${order.fromStore}→${order.toStore}`,
      userId: me.id,
      userName: actorName,
      user: actorName,
    });
    return stripTransferOrder(order);
  }

  const rejectReason = String(reason || '').trim();
  order.status = 'rejected';
  order.decidedBy = String(me.id);
  order.decidedByName = actorName;
  order.decidedAt = time;
  order.decidedAtMs = now.getTime();
  order.rejectReason = rejectReason;
  order.logs.push({
    time,
    timeMs: now.getTime(),
    userId: String(me.id),
    userName: actorName,
    action: '拒絕',
    detail: rejectReason || '（無理由）',
  });
  await transferOrdersCol().replaceOne({ _id: order._id }, order);
  await markTransferNotificationsResolved(id, `已拒絕（${actorName}）${rejectReason ? '：' + rejectReason : ''}`);
  await appendModuleLog({
    module: 'transfer',
    time,
    action: '拒絕調動',
    detail: `${id}${rejectReason ? '｜' + rejectReason : ''}`,
    userId: me.id,
    userName: actorName,
    user: actorName,
  });
  return stripTransferOrder(order);
}

export async function listTransferOrders() {
  await connectMongo();
  const docs = await transferOrdersCol().find({}).sort({ createdAtMs: -1 }).toArray();
  return docs.map(stripTransferOrder);
}

export async function getTransferOrder(id) {
  await connectMongo();
  const doc = await transferOrdersCol().findOne({ id: String(id || '') });
  return stripTransferOrder(doc);
}

/* ═══════════ POS（庫存以調動 transfer_inventory 為準） ═══════════ */
const POS_STORES = TRANSFER_STORES.slice();

function posProductsCol() {
  return db.collection('pos_products');
}
function posTransactionsCol() {
  return db.collection('pos_transactions');
}
function posMetaCol() {
  return db.collection('pos_meta');
}
function posDraftsCol() {
  return db.collection('pos_drafts');
}

async function getPosPointsSettingsInternal() {
  await posMetaCol().updateOne(
    { _id: 'points' },
    { $set: { pointsPerDollar: 1 }, $setOnInsert: { _id: 'points', redeemEnabled: true } },
    { upsert: true }
  );
  const doc = await posMetaCol().findOne({ _id: 'points' });
  return {
    pointsPerDollar: 1,
    redeemEnabled: doc?.redeemEnabled !== false,
  };
}

function posIsSystemAdmin(user) {
  const me = publicUser(user);
  return !!(me && (me.role === 'system_admin' || isAdminAccount(me)));
}
function posCanManageCatalog(user) {
  const me = publicUser(user);
  if (!me) return false;
  if (posIsSystemAdmin(me)) return true;
  const { identity } = staffFields(me);
  return identity === '經理' || identity === '主管' || me.role === 'manager';
}
function posUserStores(user) {
  const me = publicUser(user);
  let units = Array.isArray(me?.units) ? me.units.filter(Boolean) : [];
  if (!units.length && me?.unit) units = [me.unit];
  const list = units.filter((u) => POS_STORES.includes(u) && !isWarehouseStore(u));
  if (!list.length && posCanManageCatalog(me)) return retailStoresFrom(POS_STORES);
  return list;
}
function stripPosProduct(doc) {
  if (!doc) return null;
  const { _id, stock: _legacyStock, ...rest } = doc;
  return rest;
}
function stripPosTransaction(doc) {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return rest;
}

async function dropPosIndexQuiet(col, nameOrSpec) {
  try {
    await col.dropIndex(nameOrSpec);
  } catch (_) {
    /* index missing is fine */
  }
}

async function ensurePosIndexes() {
  const products = posProductsCol();
  await products.createIndex({ id: 1 }, { unique: true });
  // 舊版非 partial unique 會在 transferProductId 缺失／重複時建立失敗 → 整條 POS API 掛掉
  const existing = await products.indexes().catch(() => []);
  const names = new Set((existing || []).map((i) => i.name));
  if (names.has('transferProductId_1_size_1')) {
    await dropPosIndexQuiet(products, 'transferProductId_1_size_1');
  }
  const partialOk = (existing || []).some(
    (i) => i.name === 'transferProductId_size_unique' && i.unique && i.partialFilterExpression
  );
  if (!partialOk) {
    await dropPosIndexQuiet(products, 'transferProductId_size_unique');
    await products.createIndex(
      { transferProductId: 1, size: 1 },
      {
        unique: true,
        name: 'transferProductId_size_unique',
        partialFilterExpression: {
          transferProductId: { $exists: true, $type: 'string' },
          size: { $exists: true, $type: 'string' },
        },
      }
    );
  }
  await posTransactionsCol().createIndex({ id: 1 }, { unique: true });
  await posTransactionsCol().createIndex({ createdAtMs: -1 });
  await posTransactionsCol().createIndex({ store: 1, createdAtMs: -1 });
  await posDraftsCol().createIndex({ id: 1 }, { unique: true });
  await posDraftsCol().createIndex({ store: 1, updatedAtMs: -1 });
}

async function dedupePosSellablesByTransferSize() {
  const groups = await posProductsCol()
    .aggregate([
      {
        $match: {
          transferProductId: { $type: 'string', $ne: '' },
          size: { $type: 'string', $ne: '' },
        },
      },
      {
        $group: {
          _id: { transferProductId: '$transferProductId', size: '$size' },
          ids: { $push: '$_id' },
          n: { $sum: 1 },
        },
      },
      { $match: { n: { $gt: 1 } } },
    ])
    .toArray();
  for (const g of groups) {
    const drop = (g.ids || []).slice(1);
    if (drop.length) await posProductsCol().deleteMany({ _id: { $in: drop } });
  }
}

let posReadyPromise = null;

/** 清除舊版獨立庫存種子；可售目錄改為掛靠調動貨品 */
async function ensurePosReady() {
  if (posReadyPromise) return posReadyPromise;
  posReadyPromise = (async () => {
    await ensureTransferSeed();
    // 必須先清 orphan／重複，再建立 unique partial index
    await posProductsCol().deleteMany({
      $or: [
        { transferProductId: { $exists: false } },
        { transferProductId: null },
        { transferProductId: '' },
      ],
    });
    await dedupePosSellablesByTransferSize();
    await ensurePosIndexes();
    // 去掉殘留 stock 欄位
    await posProductsCol().updateMany({ stock: { $exists: true } }, { $unset: { stock: '' } });
    await posMetaCol().updateOne({ _id: 'main' }, { $setOnInsert: { _id: 'main', seq: 1000 } }, { upsert: true });
  })().catch((e) => {
    posReadyPromise = null;
    throw e;
  });
  return posReadyPromise;
}

async function buildTransferQtyMap() {
  const invDocs = await transferInventoryCol().find({}).toArray();
  const qtyMap = new Map();
  for (const d of invDocs) {
    qtyMap.set(`${d.productId}__${d.size}__${d.store}`, Number(d.quantity) || 0);
  }
  return qtyMap;
}

function stockFromMap(qtyMap, transferProductId, size) {
  const stock = {};
  for (const store of POS_STORES) {
    stock[store] = qtyMap.get(`${transferProductId}__${size}__${store}`) || 0;
  }
  return stock;
}

function firstMoney(...vals) {
  for (const raw of vals) {
    const n = Number(raw);
    if (raw != null && raw !== '' && Number.isFinite(n) && n >= 0) return Math.round(n * 100) / 100;
  }
  return null;
}

function transferListPrice(product) {
  return firstMoney(
    product?.priceSpecial,
    product?.priceRetail,
    product?.priceSale,
    product?.priceOriginal,
  ) || 0;
}

function defaultMemberNet(list, rate) {
  return Math.round(list * rate * 100) / 100;
}

export function transferPriceNets(product) {
  const list = transferListPrice(product);
  const walkIn = firstMoney(product?.priceNetNew, product?.priceNet, list) ?? 0;
  return {
    new: walkIn,
    normal: firstMoney(product?.priceNetNormal) ?? defaultMemberNet(list || walkIn, memberDiscountCache.normal),
    vip: firstMoney(product?.priceNetVip) ?? defaultMemberNet(list || walkIn, memberDiscountCache.vip),
    coach: firstMoney(product?.priceNetCoach) ?? firstMoney(product?.priceNetVip) ?? defaultMemberNet(list || walkIn, memberDiscountCache.coach),
    senior: firstMoney(product?.priceNetSenior) ?? defaultMemberNet(list || walkIn, memberDiscountCache.senior),
    seniorRed: firstMoney(product?.priceNetSeniorRed) ?? defaultMemberNet(list || walkIn, memberDiscountCache.seniorRed),
  };
}

function memberRateBase(product, list) {
  const shelf = firstMoney(product?.price);
  const candidates = [list, shelf].filter((n) => n != null && n > 0);
  if (!candidates.length) return 0;
  return Math.min(...candidates);
}

function discountFoldFromRate(rate) {
  if (rate >= 0.999) return '原價';
  const pct = Math.round(rate * 1000) / 10;
  if (Number.isInteger(pct) && pct % 10 === 0) return `${pct / 10}折`;
  return `${String(pct).replace(/\.0$/, '')}折`;
}

/** 收銀員手動折扣。8折傳 0.8，85折傳 0.85，原價傳 1。未傳代表沿用會員預設。 */
export function normalizeCheckoutDiscount(raw) {
  if (raw == null || raw === '') return null;
  const rate = Math.round(Number(raw) * 1000) / 1000;
  if (!Number.isFinite(rate) || rate < 0.1 || rate > 1) throw new Error('折扣須為 1 折至原價');
  return { rate, fold: discountFoldFromRate(rate), manualRate: true };
}

export function resolveMemberUnitPrice(product, pricing) {
  const list = transferListPrice(product) || Number(product?.price) || 0;
  if (pricing?.manualRate) {
    const base = memberRateBase(product, list) || list;
    const rate = Number(pricing.rate);
    if (!(base > 0) || !(rate > 0) || rate > 1) return Math.round((list || 0) * 100) / 100;
    return Math.round(base * rate * 100) / 100;
  }
  const nets = transferPriceNets(product);
  const lv = pricing?.level || '';
  let unit = nets.new;
  if (lv === '普通會員') unit = nets.normal;
  else if (lv === '尊貴會員') unit = nets.vip;
  else if (lv === '教練會員') unit = nets.coach;
  else if (lv === '長者會員') unit = pricing?.isRedDay ? nets.seniorRed : nets.senior;
  const base = memberRateBase(product, list);
  const rate = Number(pricing?.rate);
  if (base > 0 && rate > 0 && rate < 1) unit = Math.min(unit, defaultMemberNet(base, rate));
  else if (pricing?.isBirthday && base > 0) unit = Math.min(unit, defaultMemberNet(base, memberDiscountCache.birthday));
  return Math.round((Number.isFinite(unit) ? unit : 0) * 100) / 100;
}

function resolveTransferSellPrice(product) {
  return resolveMemberUnitPrice(product, null);
}

function promotionsCol() {
  return db.collection('promotions');
}

function stripPromotion(doc) {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return rest;
}

function normalizePromotionDates(startDate, endDate) {
  const start = String(startDate || '').trim().slice(0, 10);
  const end = String(endDate || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
    throw new Error('開始／結束日期格式須為 YYYY-MM-DD');
  }
  if (end < start) throw new Error('結束日期不可早於開始日期');
  return { startDate: start, endDate: end };
}

function normalizePromotionInput(input = {}, existing = null) {
  const name = String(input.name != null ? input.name : existing?.name || '').trim().slice(0, 120);
  if (!name) throw new Error('請填寫優惠活動名稱');
  const dates = normalizePromotionDates(
    input.startDate != null ? input.startDate : existing?.startDate,
    input.endDate != null ? input.endDate : existing?.endDate
  );
  const platforms = (Array.isArray(input.platforms) ? input.platforms : existing?.platforms || ['POS'])
    .map((p) => String(p || '').trim())
    .filter((p) => p === 'POS' || p === '網上商店');
  if (!platforms.length) throw new Error('請至少選擇一個適用平台');
  const memberLevels = (Array.isArray(input.memberLevels) ? input.memberLevels : existing?.memberLevels || [])
    .map((lv) => normalizeMemberLevel(lv))
    .filter((lv, i, arr) => MEMBER_LEVEL_IDS.has(lv) && arr.indexOf(lv) === i);
  const CONDITION_IDS = new Set(['product_group_qty', 'product_group_amount']);
  const TYPE_IDS = new Set([
    'deduct_amount',
    'percent_discount',
    'bundle_fixed',
    'gift_product',
    'per_item_deduct',
  ]);
  const condition = String(
    input.condition != null ? input.condition : existing?.condition || 'product_group_qty'
  ).trim();
  const type = String(input.type != null ? input.type : existing?.type || 'bundle_fixed').trim();
  if (!CONDITION_IDS.has(condition)) throw new Error('請選擇優惠條件');
  if (!TYPE_IDS.has(type)) throw new Error('請選擇優惠類型');
  // 目前結帳只實作：群組達數量 + 套裝固定價
  if (condition !== 'product_group_qty' || type !== 'bundle_fixed') {
    throw new Error('目前只支援「在商品群組購買達到指定數量」＋「以指定金額購買群組商品」');
  }
  const buyQty = Math.floor(Number(input.buyQty != null ? input.buyQty : existing?.buyQty));
  const minDistinct = Math.floor(Number(input.minDistinct != null ? input.minDistinct : existing?.minDistinct));
  const fixedTotal = Math.round(Number(input.fixedTotal != null ? input.fixedTotal : existing?.fixedTotal) * 100) / 100;
  const minAmount = Math.round(Number(input.minAmount != null ? input.minAmount : existing?.minAmount || 0) * 100) / 100;
  if (!Number.isInteger(buyQty) || buyQty < 1) throw new Error('購買數量須為 ≥ 1 的整數');
  if (!Number.isInteger(minDistinct) || minDistinct < 1) throw new Error('最少不同產品數量須為 ≥ 1 的整數');
  if (minDistinct > buyQty) throw new Error('最少不同產品數量不可大於購買數量');
  if (!Number.isFinite(fixedTotal) || fixedTotal < 0) throw new Error('套裝總金額無效');
  const productIds = (Array.isArray(input.productIds) ? input.productIds : existing?.productIds || [])
    .map((id) => String(id || '').trim())
    .filter((id, i, arr) => id && arr.indexOf(id) === i);
  if (!productIds.length) throw new Error('請指定至少一件商品');
  const productLabels = Array.isArray(input.productLabels)
    ? input.productLabels.map((x) => String(x || '').trim()).filter(Boolean).slice(0, productIds.length)
    : existing?.productLabels || [];
  return {
    name,
    stackable: !!(input.stackable != null ? input.stackable : existing?.stackable),
    platforms,
    memberLevels,
    ...dates,
    active: input.active != null ? !!input.active : existing?.active !== false,
    condition,
    type,
    autoIncrement: !!(input.autoIncrement != null ? input.autoIncrement : existing?.autoIncrement),
    buyQty,
    minDistinct,
    fixedTotal,
    minAmount: Number.isFinite(minAmount) ? minAmount : 0,
    productIds,
    productLabels,
  };
}

function promotionActiveOn(promo, ymd) {
  if (!promo || promo.active === false) return false;
  const start = String(promo.startDate || '');
  const end = String(promo.endDate || '');
  if (!start || !end) return false;
  return ymd >= start && ymd <= end;
}

function promotionMatchesMember(promo, memberLevel) {
  const levels = Array.isArray(promo.memberLevels) ? promo.memberLevels : [];
  if (!levels.length) return true;
  const lv = memberLevel ? normalizeMemberLevel(memberLevel) : '';
  if (!lv) return false;
  return levels.includes(lv);
}

function pickBundleUnits(units, buyQty, minDistinct) {
  if (!units.length || units.length < buyQty) return null;
  const byProduct = new Map();
  units.forEach((u) => {
    const key = String(u.productKey || '');
    if (!byProduct.has(key)) byProduct.set(key, []);
    byProduct.get(key).push(u);
  });
  if (byProduct.size < minDistinct) return null;
  const productOrder = [...byProduct.entries()]
    .map(([key, list]) => ({
      key,
      list: list.slice().sort((a, b) => b.unitPrice - a.unitPrice),
      maxPrice: Math.max(...list.map((x) => x.unitPrice)),
    }))
    .sort((a, b) => b.maxPrice - a.maxPrice);
  const picked = [];
  const used = new Set();
  for (let i = 0; i < minDistinct; i++) {
    const u = productOrder[i].list.find((x) => !used.has(x.uid));
    if (!u) return null;
    picked.push(u);
    used.add(u.uid);
  }
  const rest = units.filter((u) => !used.has(u.uid)).sort((a, b) => b.unitPrice - a.unitPrice);
  while (picked.length < buyQty && rest.length) {
    const u = rest.shift();
    picked.push(u);
    used.add(u.uid);
  }
  return picked.length === buyQty ? picked : null;
}

/** 將套裝固定價套到已算好會員／手動折扣的行項目。 */
export function applyBundleFixedPromotions(pricedItems, opts = {}) {
  const items = (pricedItems || []).map((it) => ({ ...it }));
  const platform = String(opts.platform || 'POS');
  const ymd = hkDateInfo(opts.at || new Date()).ymd;
  const memberLevel = opts.memberLevel || '';
  const hasManualDiscount = !!opts.hasManualDiscount;
  const promotions = (opts.promotions || [])
    .filter((p) => p && p.type === 'bundle_fixed')
    .filter((p) => promotionActiveOn(p, ymd))
    .filter((p) => (Array.isArray(p.platforms) ? p.platforms : []).includes(platform))
    .filter((p) => promotionMatchesMember(p, memberLevel))
    .filter((p) => !(hasManualDiscount && !p.stackable));
  if (!promotions.length || !items.length) {
    return { items, applied: null, promotionDiscount: 0 };
  }

  const candidates = [];
  for (const promo of promotions) {
    const pool = new Set((promo.productIds || []).map(String));
    if (!pool.size) continue;
    let working = items.map((it) => ({ ...it }));
    let sets = 0;
    let totalDiscount = 0;
    const maxSets = promo.autoIncrement ? 50 : 1;
    while (sets < maxSets) {
      const units = [];
      working.forEach((it, itemIndex) => {
        const key = String(it.transferProductId || '');
        if (!pool.has(key)) return;
        const unitPrice = Number(it.unitPrice) || 0;
        const qty = Math.max(0, Math.floor(Number(it.qty) || 0));
        for (let i = 0; i < qty; i++) {
          units.push({
            uid: `${itemIndex}:${i}:${sets}`,
            itemIndex,
            productKey: key,
            unitPrice,
          });
        }
      });
      const picked = pickBundleUnits(units, promo.buyQty, promo.minDistinct);
      if (!picked) break;
      const originalSum = picked.reduce((s, u) => s + u.unitPrice, 0);
      const fixed = Math.round(Number(promo.fixedTotal) * 100) / 100;
      if (!(originalSum > fixed + 0.009)) break;
      const discount = Math.round((originalSum - fixed) * 100) / 100;
      const perItemCount = new Map();
      picked.forEach((u) => {
        perItemCount.set(u.itemIndex, (perItemCount.get(u.itemIndex) || 0) + 1);
      });
      const weightSum = originalSum || 1;
      let allocated = 0;
      const shares = picked.map((u, idx) => {
        if (idx === picked.length - 1) return Math.round((fixed - allocated) * 100) / 100;
        const share = Math.round((fixed * (u.unitPrice / weightSum)) * 100) / 100;
        allocated += share;
        return share;
      });
      const shareByItem = new Map();
      picked.forEach((u, idx) => {
        shareByItem.set(u.itemIndex, (shareByItem.get(u.itemIndex) || 0) + shares[idx]);
      });
      for (const [itemIndex, count] of perItemCount.entries()) {
        const it = working[itemIndex];
        const qty = Math.max(0, Math.floor(Number(it.qty) || 0));
        const remainQty = qty - count;
        const oldUnit = Number(it.unitPrice) || 0;
        const remainTotal = Math.round(oldUnit * remainQty * 100) / 100;
        const bundlePart = Math.round((shareByItem.get(itemIndex) || 0) * 100) / 100;
        const lineTotal = Math.round((remainTotal + bundlePart) * 100) / 100;
        it.lineTotal = lineTotal;
        it.unitPrice = qty > 0 ? Math.round((lineTotal / qty) * 100) / 100 : 0;
        it.promotionId = promo.id;
        it.promotionName = promo.name;
      }
      totalDiscount += discount;
      sets += 1;
      if (!promo.autoIncrement) break;
    }
    if (sets > 0) {
      candidates.push({
        promo,
        items: working,
        sets,
        discount: Math.round(totalDiscount * 100) / 100,
      });
    }
  }
  if (!candidates.length) return { items, applied: null, promotionDiscount: 0 };
  candidates.sort((a, b) => b.discount - a.discount || String(b.promo.startDate).localeCompare(String(a.promo.startDate)));
  const best = candidates[0];
  return {
    items: best.items,
    applied: {
      id: best.promo.id,
      name: best.promo.name,
      type: 'bundle_fixed',
      fixedTotal: best.promo.fixedTotal,
      buyQty: best.promo.buyQty,
      minDistinct: best.promo.minDistinct,
      sets: best.sets,
      discount: best.discount,
    },
    promotionDiscount: best.discount,
  };
}

async function listPromotionDocs() {
  return promotionsCol().find({}).sort({ startDate: -1, name: 1 }).limit(500).toArray();
}

async function loadActivePromotionsForCheckout(platform = 'POS') {
  const ymd = hkDateInfo(new Date()).ymd;
  const docs = await listPromotionDocs();
  return docs
    .map(stripPromotion)
    .filter((p) => promotionActiveOn(p, ymd))
    .filter((p) => (Array.isArray(p.platforms) ? p.platforms : []).includes(platform));
}

export async function listPromotions(user) {
  await connectMongo();
  const me = publicUser(user);
  if (!me?.id) throw new Error('未登入');
  const docs = await listPromotionDocs();
  return {
    promotions: docs.map(stripPromotion),
    canEdit: posCanManageCatalog(me),
    levels: MEMBER_LEVELS,
  };
}

export async function listActivePromotions(user, { platform = 'POS' } = {}) {
  await connectMongo();
  const me = publicUser(user);
  if (!me?.id) throw new Error('未登入');
  const promotions = await loadActivePromotionsForCheckout(platform);
  return { promotions };
}

export async function createPromotion(user, input = {}) {
  await connectMongo();
  if (!posCanManageCatalog(user)) throw new Error('只有管理員／主管可管理優惠活動');
  const me = publicUser(user);
  const fields = normalizePromotionInput(input);
  const now = new Date();
  const time = formatHkDateTime(now);
  const id = `promo_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
  const doc = {
    _id: id,
    id,
    ...fields,
    createdAt: time,
    createdAtMs: now.getTime(),
    createdBy: String(me.id),
    createdByName: me.name || me.login || '',
    updatedAt: time,
    updatedAtMs: now.getTime(),
  };
  await promotionsCol().insertOne(doc);
  await appendModuleLog({
    module: 'settings',
    time,
    action: '新增優惠活動',
    detail: `${fields.name}｜bundle_fixed｜${fields.buyQty}件$${fields.fixedTotal}`,
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });
  return { promotion: stripPromotion(doc) };
}

export async function updatePromotion(user, id, input = {}) {
  await connectMongo();
  if (!posCanManageCatalog(user)) throw new Error('只有管理員／主管可管理優惠活動');
  const me = publicUser(user);
  const pid = String(id || '').trim();
  const existing = await promotionsCol().findOne({ id: pid });
  if (!existing) throw new Error('找不到優惠活動');
  const fields = normalizePromotionInput(input, stripPromotion(existing));
  const now = new Date();
  const time = formatHkDateTime(now);
  await promotionsCol().updateOne(
    { id: pid },
    {
      $set: {
        ...fields,
        updatedAt: time,
        updatedAtMs: now.getTime(),
        updatedBy: String(me.id),
      },
    }
  );
  await appendModuleLog({
    module: 'settings',
    time,
    action: '更新優惠活動',
    detail: `${fields.name}｜${fields.active ? '啟用' : '停用'}｜${fields.buyQty}件$${fields.fixedTotal}`,
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });
  const doc = await promotionsCol().findOne({ id: pid });
  return { promotion: stripPromotion(doc) };
}

export async function deletePromotion(user, id) {
  await connectMongo();
  if (!posCanManageCatalog(user)) throw new Error('只有管理員／主管可管理優惠活動');
  const me = publicUser(user);
  const pid = String(id || '').trim();
  const existing = await promotionsCol().findOne({ id: pid });
  if (!existing) throw new Error('找不到優惠活動');
  await promotionsCol().deleteOne({ id: pid });
  const time = formatHkDateTime();
  await appendModuleLog({
    module: 'settings',
    time,
    action: '刪除優惠活動',
    detail: `${existing.name || pid}`,
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });
  return { ok: true };
}

async function syncPosSellablesForTransferProduct(product) {
  if (!product || !product.id) return;
  const tpid = String(product._id || product.id);
  const sizes = Array.isArray(product.sizes) && product.sizes.length ? product.sizes : ['均碼'];
  const price = resolveTransferSellPrice(product);
  const now = formatHkDateTime();
  // 只按商品文件 _id 對應。同型號不同顏色是獨立商品，不可再用共用型號 id 併成一筆。
  const existing = await posProductsCol().find({ transferProductId: tpid }).toArray();
  const bySize = new Map(existing.map((d) => [String(d.size), d]));
  const keep = new Set(sizes.map((s) => String(s)));
  for (const size of sizes) {
    const sku =
      (product.skus && product.skus[size]) || buildTransferSku(product.id, product.color, size);
    const hit = bySize.get(String(size));
    if (hit) {
      const $set = {
        sku,
        upc: (product.upcs && product.upcs[size]) || product.upc || '',
        name: product.name || hit.name,
        category: product.category || '',
        color: product.color || '',
        active: true,
        updatedAt: now,
      };
      if (price > 0) $set.price = price;
      await posProductsCol().updateOne({ _id: hit._id }, { $set });
    } else {
      const id = `sell_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      await posProductsCol().insertOne({
        _id: id,
        id,
        transferProductId: tpid,
        size,
        name: product.name || '',
        sku,
        upc: (product.upcs && product.upcs[size]) || product.upc || '',
        price,
        active: true,
        category: product.category || '',
        color: product.color || '',
        updatedAt: now,
        createdAt: now,
      });
    }
  }
  for (const d of existing) {
    if (!keep.has(String(d.size)) && d.active !== false) {
      await posProductsCol().updateOne({ _id: d._id }, { $set: { active: false, updatedAt: now } });
    }
  }
}

async function ensureMissingTransferProductsInPosCatalog() {
  const products = await transferProductsCol().find({ active: { $ne: false } }).toArray();
  const linked = await posProductsCol()
    .find({})
    .project({ transferProductId: 1, size: 1, color: 1, sku: 1, active: 1 })
    .toArray();
  const byKey = new Map(linked.map((row) => [`${row.transferProductId}__${row.size}`, row]));
  for (const p of products) {
    const uid = String(p._id || p.id);
    const sizes = Array.isArray(p.sizes) && p.sizes.length ? p.sizes : ['均碼'];
    const stale = sizes.some((size) => {
      const hit = byKey.get(`${uid}__${size}`);
      if (!hit || hit.active === false) return true;
      if (String(hit.color || '') !== String(p.color || '')) return true;
      const expectSku = (p.skus && p.skus[size]) || buildTransferSku(p.id, p.color, size);
      if (expectSku && String(hit.sku || '') !== String(expectSku)) return true;
      return false;
    });
    if (stale) await syncPosSellablesForTransferProduct(p);
  }
}

let posCatalogProductsCache = null;
let posCatalogBuildPromise = null;
let posCatalogGen = 0;
let posCatalogSynced = false;
const POS_PRODUCT_PAGE_SIZE = 20;

export function invalidatePosCatalogCache() {
  posCatalogGen += 1;
  posCatalogProductsCache = null;
  posCatalogBuildPromise = null;
}

async function buildPosCatalogProducts(user) {
  try {
    const n = await posProductsCol().countDocuments({});
    if (n === 0) await seedPosSamples(user, { force: false });
  } catch (e) {
    console.warn('POS sample seed skipped:', e.message || e);
  }
  if (!posCatalogSynced) {
    try {
      await ensureMissingTransferProductsInPosCatalog();
    } catch (e) {
      console.warn('POS catalog sync skipped:', e.message || e);
    }
    posCatalogSynced = true;
  }
  const docs = await posProductsCol().find({ active: { $ne: false } }).sort({ sku: 1, name: 1 }).toArray();
  const qtyMap = await buildTransferQtyMap();
  const transferIds = [...new Set(docs.map((d) => String(d.transferProductId || '')).filter(Boolean))];
  const transferDocs = transferIds.length
    ? await transferProductsCol()
        .find({ $or: [{ _id: { $in: transferIds } }, { id: { $in: transferIds } }] })
        .toArray()
    : [];
  const transferById = new Map();
  transferDocs.forEach((p) => {
    transferById.set(String(p._id), p);
  });
  transferDocs.forEach((p) => {
    if (p.id && !transferById.has(String(p.id))) transferById.set(String(p.id), p);
  });
  const products = docs.map((d) => {
    const base = stripPosProduct(d);
    const tp = transferById.get(String(d.transferProductId || '')) || {};
    return {
      ...base,
      stock: stockFromMap(qtyMap, d.transferProductId, d.size),
      brand: tp.brand || '',
      nameEn: tp.nameEn || '',
      imageUrl: tp.imageUrl || '',
      imageFileId: tp.imageFileId || '',
      priceOriginal: tp.priceOriginal != null ? tp.priceOriginal : null,
      priceRetail: tp.priceRetail != null ? tp.priceRetail : null,
      priceSpecial: tp.priceSpecial != null ? tp.priceSpecial : null,
      priceSale: tp.priceSale != null ? tp.priceSale : null,
      priceNet: tp.priceNet != null ? tp.priceNet : null,
      priceNetNew: tp.priceNetNew != null ? tp.priceNetNew : null,
      priceNetNormal: tp.priceNetNormal != null ? tp.priceNetNormal : null,
      priceNetVip: tp.priceNetVip != null ? tp.priceNetVip : null,
      priceNetCoach: tp.priceNetCoach != null ? tp.priceNetCoach : null,
      priceNetSenior: tp.priceNetSenior != null ? tp.priceNetSenior : null,
      priceNetSeniorRed: tp.priceNetSeniorRed != null ? tp.priceNetSeniorRed : null,
      priceNets: transferPriceNets(tp),
      tickiePoints: tp.tickiePoints != null ? tp.tickiePoints : null,
      safetyStock: Number(tp.safetyStock) || 0,
      sizes: Array.isArray(tp.sizes) && tp.sizes.length ? tp.sizes.slice() : [d.size].filter(Boolean),
    };
  });
  return products;
}

async function getPosCatalogProducts(user) {
  if (posCatalogProductsCache) return posCatalogProductsCache;
  if (!posCatalogBuildPromise) {
    const gen = posCatalogGen;
    posCatalogBuildPromise = buildPosCatalogProducts(user)
      .then((products) => {
        if (gen === posCatalogGen) posCatalogProductsCache = products;
        return products;
      })
      .finally(() => {
        if (gen === posCatalogGen) posCatalogBuildPromise = null;
      });
  }
  return posCatalogBuildPromise;
}

function posCatalogMeta(user) {
  return {
    stores: posUserStores(user),
    canManage: posCanManageCatalog(user),
    canReset: posIsSystemAdmin(user),
    inventorySource: 'transfer',
  };
}

export async function getPosSession(user) {
  await connectMongo();
  await ensurePosReady();
  return posCatalogMeta(user);
}

export async function listPosProducts(user) {
  await connectMongo();
  await ensurePosReady();
  const products = await getPosCatalogProducts(user);
  return {
    products,
    ...posCatalogMeta(user),
  };
}

function posProductSearchText(p) {
  return [p.name, p.nameEn, p.sku, p.upc, p.size, p.color, p.brand, p.category, p.transferProductId]
    .join(' ')
    .toLowerCase();
}

function posProductGroupId(p) {
  return String(p.transferProductId || p.name || p.id);
}

export async function listPosProductPage(user, query = {}) {
  await connectMongo();
  await ensurePosReady();
  const products = await getPosCatalogProducts(user);
  const q = String(query.q || '').trim().toLowerCase();
  const matchedIds = new Set();
  for (const p of products) {
    if (p.active === false) continue;
    if (!q || posProductSearchText(p).includes(q)) matchedIds.add(posProductGroupId(p));
  }
  const groups = [];
  const groupMap = new Map();
  for (const p of products) {
    if (p.active === false) continue;
    const id = posProductGroupId(p);
    if (!matchedIds.has(id)) continue;
    let group = groupMap.get(id);
    if (!group) {
      group = {
        id,
        name: p.name,
        color: p.color || '',
        brand: p.brand || '',
        category: p.category || '',
        imageUrl: p.imageUrl || '',
        imageFileId: p.imageFileId || '',
        items: [],
      };
      groupMap.set(id, group);
      groups.push(group);
    }
    group.items.push(p);
  }
  const total = groups.length;
  const pageCount = Math.max(1, Math.ceil(total / POS_PRODUCT_PAGE_SIZE) || 1);
  const requested = Math.max(1, Number(query.page) || 1);
  const page = Math.min(requested, pageCount);
  const slice = groups.slice((page - 1) * POS_PRODUCT_PAGE_SIZE, page * POS_PRODUCT_PAGE_SIZE);
  return {
    groups: slice,
    products: slice.flatMap((group) => group.items),
    total,
    page,
    pageCount,
    limit: POS_PRODUCT_PAGE_SIZE,
    ...posCatalogMeta(user),
  };
}

export async function searchPosProducts(user, query, limit = 8) {
  await connectMongo();
  await ensurePosReady();
  const q = String(query || '').trim().toLowerCase();
  const n = Math.min(Math.max(Number(limit) || 8, 1), 20);
  if (!q) return { products: [], ...posCatalogMeta(user) };
  const products = await getPosCatalogProducts(user);
  const matched = [];
  for (const p of products) {
    if (p.active === false) continue;
    if (!posProductSearchText(p).includes(q)) continue;
    matched.push(p);
    if (matched.length >= n) break;
  }
  return { products: matched, ...posCatalogMeta(user) };
}

export async function lookupPosProduct(user, code) {
  await connectMongo();
  await ensurePosReady();
  const raw = String(code || '').trim();
  if (!raw) return { product: null, ...posCatalogMeta(user) };
  const q = raw.toLowerCase();
  const products = await getPosCatalogProducts(user);
  const active = products.filter((p) => p.active !== false);
  const hit =
    active.find((p) => String(p.sku || '').toLowerCase() === q) ||
    active.find((p) => String(p.upc || '').toLowerCase() === q) ||
    active.find((p) => String(p.sku || '').toLowerCase().includes(q)) ||
    active.find((p) => String(p.upc || '').toLowerCase().includes(q)) ||
    null;
  return { product: hit, ...posCatalogMeta(user) };
}

export async function listPosProductsByIds(user, ids) {
  await connectMongo();
  await ensurePosReady();
  const wanted = new Set(
    String(ids || '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean)
      .slice(0, 200)
  );
  const products = wanted.size
    ? (await getPosCatalogProducts(user)).filter((p) => wanted.has(String(p.id)))
    : [];
  return { products, ...posCatalogMeta(user) };
}

function shopDisplayPrice(row) {
  const sale = firstMoney(row.priceSale, row.priceSpecial, row.priceRetail, row.price);
  return Math.round((Number(sale) || 0) * 100) / 100;
}

export async function listShopCatalog() {
  await connectMongo();
  await ensurePosReady();
  const docs = await posProductsCol().find({ active: { $ne: false } }).sort({ category: 1, name: 1, sku: 1 }).toArray();
  const qtyMap = await buildTransferQtyMap();
  const transferIds = [...new Set(docs.map((d) => String(d.transferProductId || '')).filter(Boolean))];
  const transferDocs = transferIds.length
    ? await transferProductsCol()
        .find({ $or: [{ _id: { $in: transferIds } }, { id: { $in: transferIds } }] })
        .toArray()
    : [];
  const transferById = new Map();
  transferDocs.forEach((p) => {
    transferById.set(String(p._id), p);
    if (p.id) transferById.set(String(p.id), p);
  });
  const products = docs.map((d) => {
    const tp = transferById.get(String(d.transferProductId || '')) || {};
    const stock = stockFromMap(qtyMap, d.transferProductId, d.size);
    const stockTotal = Object.values(stock).reduce((s, n) => s + (Number(n) || 0), 0);
    const compare = firstMoney(tp.priceOriginal, tp.priceRetail);
    const price = shopDisplayPrice({ ...tp, price: d.price });
    const imageUrl = String(tp.imageUrl || '').startsWith('http') ? String(tp.imageUrl) : '';
    return {
      id: String(d.id),
      name: String(d.name || tp.name || ''),
      nameEn: String(tp.nameEn || ''),
      sku: String(d.sku || ''),
      category: String(d.category || tp.category || '其他'),
      brand: String(tp.brand || ''),
      color: String(d.color || tp.color || ''),
      size: String(d.size || ''),
      price,
      compareAt: compare > price ? compare : null,
      stock: stockTotal,
      imageUrl,
    };
  }).filter((p) => p.name && p.price > 0);
  const categories = [...new Set(products.map((p) => p.category))].sort();
  return { products, categories, freeShippingFrom: 300 };
}

export async function createShopOrder(payload = {}) {
  await connectMongo();
  const name = String(payload.name || '').trim();
  const phone = String(payload.phone || '').trim();
  const fulfillment = payload.fulfillment === 'delivery' ? 'delivery' : 'pickup';
  const address = String(payload.address || '').trim();
  const note = String(payload.note || '').trim().slice(0, 500);
  if (name.length < 2) throw new Error('請填寫姓名');
  if (!/^[0-9+\-\s]{8,20}$/.test(phone)) throw new Error('請填寫有效電話');
  if (fulfillment === 'delivery' && address.length < 6) throw new Error('送貨請填寫地址');
  const linesIn = Array.isArray(payload.items) ? payload.items : [];
  if (!linesIn.length) throw new Error('購物車是空的');
  const catalog = await listShopCatalog();
  const byId = new Map(catalog.products.map((p) => [p.id, p]));
  const lines = [];
  for (const raw of linesIn) {
    const product = byId.get(String(raw.productId || ''));
    const qty = Number(raw.qty);
    if (!product || !Number.isInteger(qty) || qty < 1 || qty > 99) throw new Error('商品數量無效');
    if (product.stock < qty) throw new Error(`${product.name}（${product.size}）庫存不足`);
    lines.push({
      productId: product.id,
      name: product.name,
      sku: product.sku,
      size: product.size,
      color: product.color,
      qty,
      unitPrice: product.price,
      lineTotal: Math.round(product.price * qty * 100) / 100,
    });
  }
  const subtotal = Math.round(lines.reduce((s, l) => s + l.lineTotal, 0) * 100) / 100;
  const shipping = fulfillment === 'delivery' && subtotal < catalog.freeShippingFrom ? 40 : 0;
  const total = Math.round((subtotal + shipping) * 100) / 100;
  const id = `web_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const doc = {
    _id: id,
    id,
    status: 'pending',
    name,
    phone,
    fulfillment,
    address: fulfillment === 'delivery' ? address : '',
    note,
    lines,
    subtotal,
    shipping,
    total,
    createdAt: new Date(),
  };
  await db.collection('shop_orders').insertOne(doc);
  return {
    id,
    status: doc.status,
    subtotal,
    shipping,
    total,
    fulfillment,
  };
}

function shopPagesCol() {
  return db.collection('shop_pages');
}

function clampNum(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function cleanShopLink(raw) {
  const link = String(raw || '').trim().slice(0, 500);
  if (!link) return '';
  if (/^https?:\/\//i.test(link) || link.startsWith('/')) return link;
  return '';
}

function cleanShopImage(raw) {
  const imageUrl = String(raw || '').trim().slice(0, 800);
  if (/^https?:\/\//i.test(imageUrl)) return imageUrl;
  if (/^\/api\/shop\/media\/file\/[a-zA-Z0-9_-]+$/.test(imageUrl)) return imageUrl;
  return '';
}

function sanitizeShopFrame(raw, index) {
  const kind = ['empty', 'text', 'image', 'products', 'carousel', 'picks', 'categories'].includes(raw?.kind) ? raw.kind : 'empty';
  const align = ['left', 'center', 'right'].includes(raw?.align) ? raw.align : 'left';
  const slides = (Array.isArray(raw?.slides) ? raw.slides : []).slice(0, 8).map((slide) => ({
    imageUrl: cleanShopImage(slide?.imageUrl),
    link: cleanShopLink(slide?.link),
  })).filter((slide) => slide.imageUrl);
  const productIds = (Array.isArray(raw?.productIds) ? raw.productIds : [])
    .map((id) => String(id || '').trim())
    .filter(Boolean)
    .slice(0, 24);
  return {
    id: String(raw?.id || `f${index + 1}`).slice(0, 40),
    x: clampNum(raw?.x, 0, 92, 8),
    y: clampNum(raw?.y, 0, 4000, 24),
    w: clampNum(raw?.w, 8, 100, 30),
    h: clampNum(raw?.h, 48, 1400, 180),
    kind,
    link: cleanShopLink(raw?.link),
    text: String(raw?.text || '').slice(0, 4000),
    bold: !!raw?.bold,
    align,
    fontSize: clampNum(raw?.fontSize, 12, 64, 18),
    imageUrl: cleanShopImage(raw?.imageUrl),
    slides,
    productIds,
  };
}

function publicShopPage(doc) {
  if (!doc) return null;
  return {
    id: String(doc.id),
    slug: String(doc.slug || ''),
    title: String(doc.title || '未命名頁面'),
    notice: String(doc.notice || ''),
    isHome: !!doc.isHome,
    canvas: doc.published || null,
    updatedAt: doc.updatedAt || null,
  };
}

function cleanColor(raw, fallback) {
  const value = String(raw || '').trim();
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value) ? value : fallback;
}

function sanitizeCanvasBox(raw, fallback) {
  return {
    x: clampNum(raw?.x, -200, 4000, fallback.x),
    y: clampNum(raw?.y, -200, 8000, fallback.y),
    width: clampNum(raw?.width, 24, 2400, fallback.width),
    height: clampNum(raw?.height, 24, 2400, fallback.height),
  };
}

function sanitizeCanvasAction(raw = {}, props = {}) {
  const type = ['none', 'link', 'page', 'carousel', 'scrollTo', 'modal', 'addToCart'].includes(raw.type)
    ? raw.type
    : (cleanShopLink(props.href) ? 'link' : 'none');
  return {
    type,
    href: cleanShopLink(raw.href || props.href),
    pageSlug: String(raw.pageSlug || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40),
    targetId: String(raw.targetId || '').trim().slice(0, 40),
    modalTitle: String(raw.modalTitle || '').slice(0, 80),
    modalBody: String(raw.modalBody || '').slice(0, 2000),
    productId: String(raw.productId || props.sku || '').slice(0, 80),
  };
}

function sanitizeCanvasBlock(raw, index) {
  if (raw?.type === 'carousel') raw = { ...raw, type: 'image', action: { ...(raw.action || {}), type: 'carousel' } };
  const type = ['text', 'image', 'button', 'productCard', 'card', 'search', 'module'].includes(raw?.type) ? raw.type : 'text';
  const defaults = {
    text: { w: 280, h: 80 },
    image: { w: 320, h: 200 },
    button: { w: 180, h: 52 },
    productCard: { w: 260, h: 320 },
    card: { w: 320, h: 220 },
    search: { w: 280, h: 48 },
    module: { w: 320, h: 180 },
  }[type];
  const fallback = { x: 40, y: 40 + index * 24, width: defaults.w, height: defaults.h };
  const props = raw?.props || {};
  return {
    id: String(raw?.id || `block_${index + 1}`).slice(0, 40),
    type,
    zIndex: clampNum(raw?.zIndex, 1, 999, index + 1),
    locked: !!raw?.locked,
    visible: raw?.visible !== false,
    parentId: String(raw?.parentId || '').slice(0, 40),
    desktop: sanitizeCanvasBox(raw?.desktop, fallback),
    mobile: sanitizeCanvasBox(raw?.mobile, { x: 16, y: fallback.y, width: Math.min(343, defaults.w), height: defaults.h }),
    props: {
      text: String(props.text || '').slice(0, 2000),
      fontSize: clampNum(props.fontSize, 12, 96, 18),
      fontWeight: props.fontWeight === '700' ? '700' : '500',
      align: ['left', 'center', 'right'].includes(props.align) ? props.align : 'left',
      src: cleanShopImage(props.src),
      alt: String(props.alt || '').slice(0, 200),
      fit: props.fit === 'contain' ? 'contain' : 'cover',
      label: String(props.label || '').slice(0, 80),
      href: cleanShopLink(props.href),
      name: String(props.name || '').slice(0, 120),
      price: String(props.price || '').slice(0, 40),
      sku: String(props.sku || '').slice(0, 80),
      category: String(props.category || '').slice(0, 80),
      slot: props.slot === 'footer' ? 'footer' : 'header',
      bindMode: props.bindMode === 'collection' ? 'collection' : 'product',
      collection: String(props.collection || '').slice(0, 80),
      compareAt: String(props.compareAt || '').slice(0, 40),
      padding: clampNum(props.padding, 0, 48, 10),
      showImage: props.showImage !== false,
      showTitle: props.showTitle !== false,
      showPrice: props.showPrice !== false,
      showCompare: props.showCompare !== false,
      showCart: !!props.showCart,
      autoplay: props.autoplay !== false,
      interval: clampNum(props.interval, 2, 20, 4),
      slides: (Array.isArray(props.slides) ? props.slides : []).slice(0, 8).map((slide) => ({
        src: cleanShopImage(slide?.src),
        alt: String(slide?.alt || '').slice(0, 200),
        href: cleanShopLink(slide?.href),
      })),
    },
    layout: {
      desktop: { fontSize: clampNum(raw?.layout?.desktop?.fontSize, 12, 96, clampNum(props.fontSize, 12, 96, 18)) },
      mobile: { fontSize: clampNum(raw?.layout?.mobile?.fontSize, 14, 96, clampNum(props.fontSize, 14, 96, 18)) },
    },
    action: sanitizeCanvasAction(raw?.action, props),
    style: {
      backgroundColor: cleanColor(raw?.style?.backgroundColor, type === 'button' ? '#142033' : 'transparent'),
      color: cleanColor(raw?.style?.color, type === 'button' ? '#ffffff' : '#142033'),
      borderRadius: clampNum(raw?.style?.borderRadius, 0, 80, 0),
      opacity: clampNum(raw?.style?.opacity, 0, 1, 1),
    },
  };
}

function sanitizeCanvasDoc(raw = {}) {
  return {
    title: String(raw.title || '').trim().slice(0, 80) || '店面頁面',
    canvas: {
      desktopWidth: 1200,
      mobileWidth: 375,
      backgroundColor: cleanColor(raw.canvas?.backgroundColor, '#ffffff'),
    },
    blocks: (Array.isArray(raw.blocks) ? raw.blocks : []).slice(0, 80).map(sanitizeCanvasBlock),
  };
}

export async function getShopCanvasDraft(slug) {
  await connectMongo();
  const key = String(slug || '').trim().toLowerCase();
  const doc = key
    ? await shopPagesCol().findOne({ slug: key })
    : await shopPagesCol().findOne({ isHome: true });
  if (!doc) return null;
  return {
    id: String(doc.id),
    slug: String(doc.slug || ''),
    title: String(doc.title || ''),
    isHome: !!doc.isHome,
    draft: doc.draft || sanitizeCanvasDoc({ title: doc.title, blocks: [] }),
    published: !!doc.published,
  };
}

export async function saveShopCanvas(payload = {}, publish = false) {
  await connectMongo();
  const draft = sanitizeCanvasDoc(payload.draft || payload);
  const title = draft.title;
  let slug = String(payload.slug || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
  const id = String(payload.id || `page_${Date.now().toString(36)}`);
  if (!slug) slug = 'home';
  const clash = await shopPagesCol().findOne({ slug, id: { $ne: id } });
  if (clash) throw new Error('這個網址代稱已有頁面');
  const wantHome = payload.isHome === true;
  if (wantHome) await shopPagesCol().updateMany({ id: { $ne: id } }, { $set: { isHome: false } });
  const now = new Date();
  const $set = { id, slug, title, isHome: wantHome, draft, updatedAt: now, frames: [] };
  if (publish) {
    $set.published = draft;
    $set.publishedAt = now;
  }
  await shopPagesCol().updateOne({ id }, { $set, $setOnInsert: { createdAt: now } }, { upsert: true });
  const homeCount = await shopPagesCol().countDocuments({ isHome: true });
  if (!homeCount) await shopPagesCol().updateOne({ id }, { $set: { isHome: true } });
  return getShopCanvasDraft(slug);
}

export async function deleteShopPage(id) {
  await connectMongo();
  const key = String(id || '');
  const doc = await shopPagesCol().findOne({ id: key });
  if (!doc) throw new Error('找不到頁面');
  if (doc.slug === 'site-chrome') throw new Error('頁首頁尾不能從列表刪除');
  const count = await shopPagesCol().countDocuments({ slug: { $ne: 'site-chrome' } });
  if (count <= 1) throw new Error('至少要保留一個頁面');
  await shopPagesCol().deleteOne({ id: key });
  if (doc.isHome) {
    const next = await shopPagesCol().findOne({ slug: { $ne: 'site-chrome' } });
    if (next) await shopPagesCol().updateOne({ id: next.id }, { $set: { isHome: true } });
  }
  return { ok: true };
}

export async function listShopPages() {
  await connectMongo();
  const docs = await shopPagesCol().find({}).sort({ isHome: -1, title: 1 }).toArray();
  return docs.map(publicShopPage);
}

export async function getShopPageBySlug(slug) {
  await connectMongo();
  const key = String(slug || '').trim().toLowerCase();
  const doc = key
    ? await shopPagesCol().findOne({ slug: key })
    : await shopPagesCol().findOne({ isHome: true });
  return publicShopPage(doc);
}

export async function saveShopPage(payload = {}) {
  await connectMongo();
  const title = String(payload.title || '').trim().slice(0, 80) || '未命名頁面';
  let slug = String(payload.slug || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
  const id = String(payload.id || `page_${Date.now().toString(36)}`);
  if (!slug) slug = id.replace(/[^a-z0-9-]/g, '').slice(0, 40) || `p${Date.now().toString(36)}`;
  const frames = (Array.isArray(payload.frames) ? payload.frames : []).slice(0, 40).map(sanitizeShopFrame);
  const notice = String(payload.notice || '').trim().slice(0, 200);
  const wantHome = !!payload.isHome;
  if (wantHome) await shopPagesCol().updateMany({ id: { $ne: id } }, { $set: { isHome: false } });
  const now = new Date();
  await shopPagesCol().updateOne(
    { id },
    {
      $set: { id, slug, title, notice, isHome: wantHome, frames, updatedAt: now },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true }
  );
  const homeCount = await shopPagesCol().countDocuments({ isHome: true });
  if (!homeCount) await shopPagesCol().updateOne({ id }, { $set: { isHome: true } });
  return publicShopPage(await shopPagesCol().findOne({ id }));
}

function shopMediaFoldersCol() {
  return db.collection('shop_media_folders');
}
function shopMediaItemsCol() {
  return db.collection('shop_media_items');
}

function publicShopMediaFolder(doc) {
  if (!doc) return null;
  return {
    id: String(doc.id),
    name: String(doc.name || ''),
    createdAt: doc.createdAt || null,
  };
}

function publicShopMediaItem(doc) {
  if (!doc) return null;
  return {
    id: String(doc.id),
    folderId: String(doc.folderId || ''),
    name: String(doc.name || ''),
    fileId: String(doc.fileId || ''),
    url: `/api/shop/media/file/${encodeURIComponent(String(doc.fileId || doc.id))}`,
    mimeType: String(doc.mimeType || 'image/jpeg'),
    size: Number(doc.size) || 0,
    createdAt: doc.createdAt || null,
  };
}

export async function listShopMedia(folderId = '') {
  await connectMongo();
  const folders = (await shopMediaFoldersCol().find({}).sort({ name: 1 }).toArray()).map(publicShopMediaFolder);
  const q = folderId ? { folderId: String(folderId) } : {};
  const items = (await shopMediaItemsCol().find(q).sort({ createdAt: -1 }).limit(200).toArray()).map(publicShopMediaItem);
  return { folders, items, folderId: String(folderId || '') };
}

export async function createShopMediaFolder(name) {
  await connectMongo();
  const title = String(name || '').trim().slice(0, 60);
  if (!title) throw new Error('請輸入資料夾名稱');
  const id = `folder_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
  const doc = { _id: id, id, name: title, createdAt: new Date() };
  await shopMediaFoldersCol().insertOne(doc);
  return publicShopMediaFolder(doc);
}

export async function deleteShopMediaFolder(folderId) {
  await connectMongo();
  const id = String(folderId || '');
  const count = await shopMediaItemsCol().countDocuments({ folderId: id });
  if (count) throw new Error('請先清空資料夾內的圖片');
  await shopMediaFoldersCol().deleteOne({ id });
  return { ok: true };
}

export async function createShopMediaItem({ folderId, fileId, name, mimeType, size }) {
  await connectMongo();
  const folder = String(folderId || '');
  if (folder) {
    const hit = await shopMediaFoldersCol().findOne({ id: folder });
    if (!hit) throw new Error('找不到資料夾');
  }
  const mime = String(mimeType || '');
  if (!/^image\//i.test(mime)) throw new Error('只能上傳圖片');
  const id = `img_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
  const doc = {
    _id: id,
    id,
    folderId: folder,
    fileId: String(fileId || ''),
    name: String(name || '圖片').slice(0, 120),
    mimeType: mime,
    size: Number(size) || 0,
    createdAt: new Date(),
  };
  if (!doc.fileId) throw new Error('缺少檔案');
  await shopMediaItemsCol().insertOne(doc);
  return publicShopMediaItem(doc);
}

export async function deleteShopMediaItem(itemId) {
  await connectMongo();
  const doc = await shopMediaItemsCol().findOne({ id: String(itemId || '') });
  if (!doc) throw new Error('找不到圖片');
  await shopMediaItemsCol().deleteOne({ id: doc.id });
  try {
    if (doc.fileId) await deleteFile(doc.fileId);
  } catch (_) {
    /* file may already be gone */
  }
  return { ok: true };
}

export async function getShopMediaFileMeta(fileId) {
  await connectMongo();
  const id = String(fileId || '');
  const byFile = await shopMediaItemsCol().findOne({ fileId: id });
  const byId = byFile || (await shopMediaItemsCol().findOne({ id }));
  if (!byId) throw new Error('找不到圖片');
  return { fileId: String(byId.fileId || byId.id), item: publicShopMediaItem(byId) };
}

/** 可加入 POS 的調動貨品×尺碼（尚未掛靠） */
export async function listPosCatalogOptions(user) {
  await connectMongo();
  await ensurePosReady();
  if (!posCanManageCatalog(user)) throw new Error('只有管理員／主管可管理可售目錄');
  const products = await transferProductsCol().find({ active: { $ne: false } }).sort({ id: 1 }).toArray();
  const linked = await posProductsCol().find({}).project({ transferProductId: 1, size: 1 }).toArray();
  const linkedSet = new Set(linked.map((x) => `${x.transferProductId}__${x.size}`));
  const options = [];
  for (const p of products) {
    const sizes = Array.isArray(p.sizes) && p.sizes.length ? p.sizes : ['均碼'];
    for (const size of sizes) {
      const key = `${String(p._id || p.id)}__${size}`;
      if (linkedSet.has(key)) continue;
      options.push({
        transferProductId: String(p._id || p.id),
        name: p.name || '',
        category: p.category || '',
        color: p.color || '',
        size,
        suggestedSku: buildTransferSku(p.id, p.color, size),
      });
    }
  }
  return { options };
}

export async function addPosSellable(user, input = {}) {
  await connectMongo();
  await ensurePosReady();
  if (!posCanManageCatalog(user)) throw new Error('只有管理員／主管可加入可售商品');
  const transferProductId = normalizeProductId(input.transferProductId || input.productId);
  const size = String(input.size || '').trim();
  if (!transferProductId || !size) throw new Error('請選擇調動貨品與尺碼');
  const tp = await findActiveTransferProduct(transferProductId);
  if (!tp) throw new Error('找不到調動貨品');
  const uid = productDocKey(tp);
  const sizes = Array.isArray(tp.sizes) && tp.sizes.length ? tp.sizes : ['均碼'];
  if (!sizes.includes(size)) throw new Error('此貨品沒有該尺碼');
  const dup = await posProductsCol().findOne({ transferProductId: uid, size });
  if (dup) throw new Error('此貨品尺碼已在可售目錄');
  const price = Number(input.price);
  if (!isFinite(price) || price < 0) throw new Error('請填寫有效售價');
  const sku = String(input.sku || buildTransferSku(tp.id, tp.color, size)).trim();
  if (!sku) throw new Error('請填寫條碼／SKU');
  const id = `sell_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const now = formatHkDateTime();
  const name = String(input.name || tp.name || '').trim() || tp.name;
  const doc = {
    _id: id,
    id,
    transferProductId: uid,
    size,
    name,
    sku,
    price: Math.round(price * 100) / 100,
    active: true,
    category: tp.category || '',
    color: tp.color || '',
    updatedAt: now,
    createdAt: now,
  };
  await posProductsCol().insertOne(doc);
  const me = publicUser(user);
  await appendModuleLog({
    module: 'pos',
    time: now,
    action: '加入可售商品',
    detail: `${uid}｜${size}｜$${doc.price}｜${sku}`,
    userId: me?.id,
    userName: me?.name || me?.login,
    user: me?.name || me?.login,
  });
  const qtyMap = await buildTransferQtyMap();
  invalidatePosCatalogCache();
  return { product: { ...stripPosProduct(doc), stock: stockFromMap(qtyMap, uid, size) } };
}

export async function listPosTransactions(user, { memberId, memberPhone } = {}) {
  await connectMongo();
  await ensurePosReady();
  const me = publicUser(user);
  const isAdmin = posIsSystemAdmin(me);
  const stores = posUserStores(me);
  const filter = isAdmin || !stores.length ? {} : { store: { $in: stores } };
  const id = String(memberId || '').trim();
  const phone = String(memberPhone || '').trim();
  if (id || phone) {
    const own = [];
    if (id) own.push({ memberId: id });
    if (phone) own.push({ memberPhone: phone });
    filter.$and = [...(filter.$and || []), { $or: own }];
  }
  const docs = await posTransactionsCol().find(filter).sort({ createdAtMs: -1 }).limit(id || phone ? 100 : 500).toArray();
  return { transactions: docs.map(stripPosTransaction), stores, canManage: posCanManageCatalog(me), canReset: isAdmin };
}

export async function getPosTransaction(user, id) {
  await connectMongo();
  const doc = await posTransactionsCol().findOne({ id: String(id || '') });
  if (!doc) throw new Error('找不到交易');
  const me = publicUser(user);
  if (!posIsSystemAdmin(me)) {
    const stores = posUserStores(me);
    if (stores.length && !stores.includes(doc.store)) throw new Error('無權查看此交易');
  }
  const tx = stripPosTransaction(doc);
  if (!tx.memberNo && (tx.memberId || tx.memberPhone)) {
    const member = (await findMemberDoc(tx.memberId)) || (await findMemberDoc(tx.memberPhone));
    tx.memberNo = String(member?.memberNo || member?.id || tx.memberId || '');
  }
  return tx;
}

export async function adjustPosProduct(user, productId, patch = {}) {
  await connectMongo();
  await ensurePosReady();
  if (!posCanManageCatalog(user)) throw new Error('只有管理員／主管可調整商品');
  const id = String(productId || '');
  const existing = await posProductsCol().findOne({ id });
  if (!existing) throw new Error('找不到可售商品');
  if (patch.stock) throw new Error('庫存請在「貨品調動」校正；POS 不可改數量');
  const $set = { updatedAt: formatHkDateTime() };
  if (patch.price != null && patch.price !== '') {
    const price = Number(patch.price);
    if (!isFinite(price) || price < 0) throw new Error('售價無效');
    $set.price = Math.round(price * 100) / 100;
  }
  if (patch.sku != null) {
    const sku = String(patch.sku).trim();
    if (!sku) throw new Error('SKU／條碼不可空白');
    $set.sku = sku;
  }
  if (patch.active != null) $set.active = !!patch.active;
  if (patch.name != null && String(patch.name).trim()) $set.name = String(patch.name).trim();
  const updated = await posProductsCol().findOneAndUpdate({ id }, { $set }, { returnDocument: 'after' });
  const doc = updated?.value || updated;
  const me = publicUser(user);
  await appendModuleLog({
    module: 'pos',
    time: formatHkDateTime(),
    action: '調整可售商品',
    detail: `${id}｜${existing.transferProductId}｜${existing.size}`,
    userId: me?.id,
    userName: me?.name || me?.login,
    user: me?.name || me?.login,
  });
  const qtyMap = await buildTransferQtyMap();
  invalidatePosCatalogCache();
  return {
    ...stripPosProduct(doc),
    stock: stockFromMap(qtyMap, doc.transferProductId, doc.size),
  };
}

async function deductTransferStock(transferProductId, size, store, qty) {
  const _id = `${transferProductId}__${size}__${store}`;
  const before = await getInventoryQty(transferProductId, size, store);
  const res = await transferInventoryCol().findOneAndUpdate(
    { _id, quantity: { $gte: qty } },
    {
      $inc: { quantity: -qty },
      $set: { productId: transferProductId, size, store, updatedAt: new Date() },
    },
    { returnDocument: 'after' }
  );
  const doc = res?.value || res;
  if (!doc) {
    // 列不存在或不足
    if (before < qty) throw new Error(`庫存不足：${transferProductId} ${size}＠${store}（剩餘 ${before}）`);
    throw new Error(`找不到庫存列：${transferProductId} ${size}＠${store}`);
  }
  invalidatePosCatalogCache();
  return { before, after: Number(doc.quantity) || 0 };
}

function posPaymentsCol() {
  return db.collection('pos_payments');
}

const POS_PAYMENT_NAMES = {
  cash: '現金',
  credit_card: '信用卡',
  octopus: '八達通',
  fps: 'FPS',
  online: '線上付款（Stripe）',
  alipayhk: 'AlipayHK',
};

async function quotePosCheckout(user, payload = {}) {
  await connectMongo();
  await ensurePosReady();
  const me = publicUser(user);
  if (!me) throw new Error('未登入');
  const store = String(payload.store || '');
  const allowed = posUserStores(me);
  if (!POS_STORES.includes(store)) throw new Error('店舖無效');
  if (allowed.length && !allowed.includes(store) && !posIsSystemAdmin(me)) {
    throw new Error('不可在非所屬單位收銀');
  }
  const itemsIn = Array.isArray(payload.items) ? payload.items : [];
  if (!itemsIn.length) throw new Error('購物車是空的');
  const lines = [];
  for (const raw of itemsIn) {
    const sellableId = String(raw.productId || '');
    const qty = Number(raw.qty);
    if (!sellableId || !Number.isInteger(qty) || qty <= 0) throw new Error('商品數量無效');
    const sellable = await posProductsCol().findOne({ id: sellableId, active: { $ne: false } });
    if (!sellable || !sellable.transferProductId) throw new Error(`找不到可售商品：${sellableId}`);
    lines.push({ sellable, qty });
  }
  await ensureMembersReady();
  const ptsSettings = await getPosPointsSettingsInternal();
  const now = new Date();
  const memberKey = String(payload.memberId || payload.memberPhone || '').trim();
  let memberDoc = null;
  if (memberKey) {
    memberDoc = await findMemberDoc(memberKey);
    if (!memberDoc) throw new Error('找不到會員');
    if (memberDoc.active === false) throw new Error('會員已停用');
  }
  const holidayDates = await holidayDatesNow();
  const pricing = memberPricingFor(memberDoc?.level, {
    holidayDates,
    at: now,
    birthDay: memberDoc?.birthDay,
    birthMonth: memberDoc?.birthMonth,
  });
  const discountOverride = normalizeCheckoutDiscount(payload.discountRate);
  const linePricing = discountOverride
    ? { level: memberDoc ? pricing.level : '', rate: discountOverride.rate, fold: discountOverride.fold, manualRate: true }
    : (memberDoc ? pricing : null);
  const tpIds = [...new Set(lines.map((d) => String(d.sellable.transferProductId || '')).filter(Boolean))];
  const transferDocs = tpIds.length
    ? await transferProductsCol().find({ $or: [{ _id: { $in: tpIds } }, { id: { $in: tpIds } }] }).toArray()
    : [];
  const tpMap = new Map();
  transferDocs.forEach((p) => {
    tpMap.set(String(p._id), p);
    if (p.id) tpMap.set(String(p.id), p);
  });
  let listSubtotal = 0;
  let priced = [];
  for (const d of lines) {
    const tp = tpMap.get(String(d.sellable.transferProductId || '')) || {};
    const listUnit = transferListPrice(tp) || Number(d.sellable.price) || 0;
    const unitPrice = resolveMemberUnitPrice(
      Object.keys(tp).length ? tp : { price: d.sellable.price },
      linePricing,
    ) || listUnit;
    listSubtotal += Math.round(listUnit * d.qty * 100) / 100;
    priced.push({
      qty: d.qty,
      unitPrice,
      lineTotal: Math.round(unitPrice * d.qty * 100) / 100,
      transferProductId: d.sellable.transferProductId,
      productId: d.sellable.id,
    });
  }
  const activePromos = await loadActivePromotionsForCheckout('POS');
  const promoResult = applyBundleFixedPromotions(priced, {
    promotions: activePromos,
    memberLevel: memberDoc ? pricing.level : '',
    platform: 'POS',
    at: now,
    hasManualDiscount: !!discountOverride,
  });
  const memberSubtotal = promoResult.items.reduce((s, it) => s + (Number(it.lineTotal) || 0), 0);
  const subtotal = Math.round(listSubtotal * 100) / 100;
  const roundedSubtotal = Math.round(subtotal);
  const usePricedTotal = !!(memberDoc || discountOverride || promoResult.applied);
  const memberDue = usePricedTotal ? Math.round(memberSubtotal) : roundedSubtotal;
  const afterMember = usePricedTotal ? memberDue : subtotal;
  const accountBalance = Number(payload.accountBalance || 0);
  if (!Number.isFinite(accountBalance)) throw new Error('賬戶餘額無效');
  let pointsDiscount = 0;
  const wantRedeem = Number(payload.pointsToRedeem || 0);
  if (wantRedeem) {
    if (!ptsSettings.redeemEnabled) throw new Error('積分兌換已關閉');
    if (!memberDoc) throw new Error('請先選擇會員才能折抵積分');
    if (!Number.isInteger(wantRedeem) || wantRedeem <= 0) throw new Error('折抵積分無效');
    const n = ptsSettings.pointsPerDollar;
    if (wantRedeem % n !== 0) throw new Error(`折抵積分須為 ${n} 的倍數（每 ${n} 分＝$1）`);
    pointsDiscount = wantRedeem / n;
    const bal = Math.max(0, Number(memberDoc.points) || 0);
    if (wantRedeem > bal) throw new Error(`積分不足（餘額 ${bal}）`);
    const maxDiscount = Math.max(0, afterMember + accountBalance);
    if (pointsDiscount > maxDiscount + 1e-9) throw new Error('折抵金額不可超過應付總額');
  }
  const rawOrderTotal = afterMember + accountBalance - pointsDiscount;
  if (rawOrderTotal < -0.005) throw new Error('訂單總計不可為負');
  const orderTotal = Math.max(0, Math.round(rawOrderTotal));
  return { orderTotal, store, me, promotion: promoResult.applied };
}

function publicPosPayment(doc) {
  if (!doc) return null;
  return {
    id: String(doc.id || doc._id || ''),
    provider: String(doc.provider || ''),
    status: String(doc.status || ''),
    amount: Number(doc.amount) || 0,
    currency: String(doc.currency || 'hkd'),
    checkoutUrl: doc.checkoutUrl || '',
    transactionId: doc.transactionId || '',
    orderNo: doc.orderNo || '',
    error: doc.error || '',
  };
}

function buildCheckoutPayload(quoted, payload, paymentMethod, paymentId) {
  return {
    store: quoted.store,
    paymentMethod,
    remark: String(payload.remark || ''),
    memberId: String(payload.memberId || ''),
    memberName: String(payload.memberName || ''),
    memberPhone: String(payload.memberPhone || ''),
    items: (Array.isArray(payload.items) ? payload.items : []).map((row) => ({
      productId: String(row.productId || ''),
      qty: Number(row.qty),
    })),
    pointsToRedeem: Number(payload.pointsToRedeem || 0) || undefined,
    discountRate: payload.discountRate,
    draftId: payload.draftId || '',
    onlinePaymentId: paymentId,
  };
}

export async function startPosOnlineCheckout(user, payload = {}, urls = {}) {
  await connectMongo();
  const secret = String(process.env.STRIPE_SECRET_KEY || '').trim();
  if (!secret) throw new Error('尚未設定線上付款（STRIPE_SECRET_KEY）');
  const quoted = await quotePosCheckout(user, payload);
  if (quoted.orderTotal <= 0) throw new Error('應付為 0，請改用其他付款方式');
  const id = `pay_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const checkoutPayload = buildCheckoutPayload(quoted, payload, 'online', id);
  const cents = Math.round(quoted.orderTotal * 100);
  const success = String(urls.successUrl || '').trim();
  const cancel = String(urls.cancelUrl || '').trim();
  if (!success || !cancel) throw new Error('缺少付款返回網址');
  const form = new URLSearchParams();
  form.set('mode', 'payment');
  form.set('success_url', success);
  form.set('cancel_url', cancel);
  form.set('client_reference_id', id);
  form.set('metadata[paymentId]', id);
  form.set('line_items[0][quantity]', '1');
  form.set('line_items[0][price_data][currency]', 'hkd');
  form.set('line_items[0][price_data][unit_amount]', String(cents));
  form.set('line_items[0][price_data][product_data][name]', `店舖結賬 ${quoted.store}`);
  const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form,
  });
  const stripeJson = await stripeRes.json().catch(() => ({}));
  if (!stripeRes.ok || !stripeJson.url) {
    throw new Error(stripeJson?.error?.message || '未能建立付款連結');
  }
  const doc = {
    _id: id,
    id,
    provider: 'stripe',
    status: 'pending',
    amount: quoted.orderTotal,
    currency: 'hkd',
    payload: checkoutPayload,
    checkoutUrl: String(stripeJson.url),
    stripeSessionId: String(stripeJson.id || ''),
    actorId: String(quoted.me.id),
    createdAt: new Date(),
  };
  await posPaymentsCol().insertOne(doc);
  return publicPosPayment(doc);
}

export async function startPosAlipayHkCheckout(user, payload = {}, urls = {}) {
  await connectMongo();
  if (!alipayHkConfigured()) {
    throw new Error('尚未設定 AlipayHK（ALIPAYHK_PARTNER_ID／PRIVATE_KEY／PUBLIC_KEY）');
  }
  const quoted = await quotePosCheckout(user, payload);
  if (quoted.orderTotal <= 0) throw new Error('應付為 0，請改用其他付款方式');
  const id = `pay_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const checkoutPayload = buildCheckoutPayload(quoted, payload, 'alipayhk', id);
  const notifyUrl = String(urls.notifyUrl || '').trim();
  if (!notifyUrl) throw new Error('缺少 AlipayHK 回調網址');
  const checkoutUrl = buildAlipayHkCheckoutUrl({
    outTradeNo: id,
    amount: quoted.orderTotal,
    subject: `店舖結賬 ${quoted.store}`,
    notifyUrl,
    referUrl: String(urls.referUrl || process.env.ALIPAYHK_REFER_URL || notifyUrl).trim(),
  });
  const doc = {
    _id: id,
    id,
    provider: 'alipayhk',
    status: 'pending',
    amount: quoted.orderTotal,
    currency: 'hkd',
    payload: checkoutPayload,
    checkoutUrl,
    actorId: String(quoted.me.id),
    createdAt: new Date(),
  };
  await posPaymentsCol().insertOne(doc);
  return publicPosPayment(doc);
}

export async function getPosOnlinePayment(user, id) {
  await connectMongo();
  const me = publicUser(user);
  if (!me) throw new Error('未登入');
  const doc = await posPaymentsCol().findOne({ id: String(id || '') });
  if (!doc) throw new Error('找不到這筆付款');
  if (String(doc.actorId) !== String(me.id) && !posCanManageCatalog(me)) {
    throw new Error('沒有權限查看這筆付款');
  }
  return publicPosPayment(doc);
}

async function fulfillPosPaymentRecord(paymentId, meta = {}) {
  await connectMongo();
  const id = String(paymentId || '');
  if (!id) throw new Error('缺少付款單號');
  const doc = await posPaymentsCol().findOne({ id });
  if (!doc) throw new Error('找不到這筆付款');
  if (doc.status === 'paid' && doc.transactionId) {
    return publicPosPayment(doc);
  }
  if (meta.currency && String(meta.currency).toLowerCase() !== 'hkd') throw new Error('貨幣不符');
  if (meta.amountCents != null) {
    const paidCents = Number(meta.amountCents);
    if (!Number.isFinite(paidCents) || paidCents !== Math.round(Number(doc.amount) * 100)) {
      throw new Error('付款金額不符');
    }
  }
  if (meta.amount != null) {
    const paid = Math.round(Number(meta.amount) * 100) / 100;
    if (!Number.isFinite(paid) || paid !== Math.round(Number(doc.amount) * 100) / 100) {
      throw new Error('付款金額不符');
    }
  }
  const claimed = await posPaymentsCol().findOneAndUpdate(
    { id, status: 'pending' },
    {
      $set: {
        status: 'fulfilling',
        providerTradeNo: meta.providerTradeNo || doc.providerTradeNo || '',
        stripeSessionId: meta.stripeSessionId || doc.stripeSessionId || '',
      },
    },
    { returnDocument: 'after' }
  );
  const current = claimed?.value || claimed;
  if (!current) {
    const again = await posPaymentsCol().findOne({ id });
    return publicPosPayment(again);
  }
  const actor = await getUserById(current.actorId);
  if (!actor) throw new Error('找不到收銀員工');
  try {
    const transaction = await checkoutPos(actor, current.payload || {}, { trustedOnline: true });
    await posPaymentsCol().updateOne(
      { id },
      {
        $set: {
          status: 'paid',
          transactionId: transaction.id,
          orderNo: transaction.orderNo || '',
          paidAt: new Date(),
          error: '',
        },
      }
    );
  } catch (e) {
    await posPaymentsCol().updateOne(
      { id },
      { $set: { status: 'paid_unfulfilled', error: String(e.message || e), paidAt: new Date() } }
    );
    throw e;
  }
  return publicPosPayment(await posPaymentsCol().findOne({ id }));
}

export async function fulfillPosOnlinePayment(session) {
  const paymentId = String(session?.metadata?.paymentId || session?.client_reference_id || '');
  return fulfillPosPaymentRecord(paymentId, {
    amountCents: Number(session.amount_total),
    currency: session.currency,
    stripeSessionId: String(session.id || ''),
    providerTradeNo: String(session.payment_intent || ''),
  });
}

export async function handleAlipayHkNotify(params = {}) {
  await connectMongo();
  if (!verifyAlipayHkParams(params)) throw new Error('AlipayHK 簽名不符');
  const notifyId = String(params.notify_id || '');
  if (notifyId) {
    const ok = await verifyAlipayHkNotifyId(notifyId);
    if (!ok) throw new Error('AlipayHK 通知來源未能驗證');
  }
  const status = String(params.trade_status || '');
  if (status !== 'TRADE_FINISHED' && status !== 'TRADE_SUCCESS') {
    return { ok: true, ignored: true, status };
  }
  const paymentId = String(params.out_trade_no || '');
  await fulfillPosPaymentRecord(paymentId, {
    amount: Number(params.total_fee),
    currency: params.currency || 'HKD',
    providerTradeNo: String(params.trade_no || ''),
  });
  return { ok: true };
}

export async function checkoutPos(user, payload = {}, options = {}) {
  await connectMongo();
  await ensurePosReady();
  const me = publicUser(user);
  if (!me) throw new Error('未登入');
  const store = String(payload.store || '');
  const allowed = posUserStores(me);
  if (!POS_STORES.includes(store)) throw new Error('店舖無效');
  if (allowed.length && !allowed.includes(store) && !posIsSystemAdmin(me)) {
    throw new Error('不可在非所屬單位收銀');
  }
  const itemsIn = Array.isArray(payload.items) ? payload.items : [];
  if (!itemsIn.length) throw new Error('購物車是空的');
  const paymentMethod = String(payload.paymentMethod || 'cash');
  const paymentNames = POS_PAYMENT_NAMES;
  if (!paymentNames[paymentMethod]) throw new Error('支付方式無效');
  if ((paymentMethod === 'online' || paymentMethod === 'alipayhk') && !options.trustedOnline) {
    throw new Error('線上付款須由支付回調完成，不能直接結賬');
  }
  const accountBalance = Number(payload.accountBalance || 0);
  if (!isFinite(accountBalance)) throw new Error('賬戶餘額無效');

  const lines = [];
  for (const raw of itemsIn) {
    const sellableId = String(raw.productId || '');
    const qty = Number(raw.qty);
    if (!sellableId || !Number.isInteger(qty) || qty <= 0) throw new Error('商品數量無效');
    const sellable = await posProductsCol().findOne({ id: sellableId, active: { $ne: false } });
    if (!sellable || !sellable.transferProductId) throw new Error(`找不到可售商品：${sellableId}`);
    lines.push({ sellable, qty });
  }

  const deducted = [];
  try {
    for (const line of lines) {
      const d = await deductTransferStock(line.sellable.transferProductId, line.sellable.size, store, line.qty);
      deducted.push({ ...line, ...d });
    }
  } catch (e) {
    for (const d of deducted) {
      try {
        await adjustInventoryQty(d.sellable.transferProductId, d.sellable.size, store, d.qty);
      } catch (_) {}
    }
    throw e;
  }

  await ensureMembersReady();
  const ptsSettings = await getPosPointsSettingsInternal();
  const now = new Date();
  const memberKey = String(payload.memberId || payload.memberPhone || '').trim();
  let memberDoc = null;
  if (memberKey) {
    memberDoc = await findMemberDoc(memberKey);
    if (!memberDoc) throw new Error('找不到會員');
    if (memberDoc.active === false) throw new Error('會員已停用');
  }
  const holidayDates = await holidayDatesNow();
  const pricing = memberPricingFor(memberDoc?.level, {
    holidayDates,
    at: now,
    birthDay: memberDoc?.birthDay,
    birthMonth: memberDoc?.birthMonth,
  });
  const discountOverride = normalizeCheckoutDiscount(payload.discountRate);
  const linePricing = discountOverride
    ? { level: memberDoc ? pricing.level : '', rate: discountOverride.rate, fold: discountOverride.fold, manualRate: true }
    : (memberDoc ? pricing : null);

  const tpIds = [...new Set(deducted.map((d) => String(d.sellable.transferProductId || '')).filter(Boolean))];
  const transferDocs = tpIds.length
    ? await transferProductsCol()
        .find({ $or: [{ _id: { $in: tpIds } }, { id: { $in: tpIds } }] })
        .toArray()
    : [];
  const tpMap = new Map();
  transferDocs.forEach((p) => {
    tpMap.set(String(p._id), p);
    if (p.id) tpMap.set(String(p.id), p);
  });

  let listSubtotal = 0;
  const pricedItems = deducted.map((d) => {
    const tp = tpMap.get(String(d.sellable.transferProductId || '')) || {};
    const listUnit = transferListPrice(tp) || Number(d.sellable.price) || 0;
    const unitPrice = resolveMemberUnitPrice(
      Object.keys(tp).length ? tp : { price: d.sellable.price },
      linePricing,
    ) || listUnit;
    const listLine = Math.round(listUnit * d.qty * 100) / 100;
    const lineTotal = Math.round(unitPrice * d.qty * 100) / 100;
    listSubtotal += listLine;
    return {
      qty: d.qty,
      name: d.sellable.name,
      sku: d.sellable.sku,
      size: d.sellable.size,
      unitPrice,
      listUnitPrice: listUnit,
      lineTotal,
      productId: d.sellable.id,
      transferProductId: d.sellable.transferProductId,
    };
  });
  const activePromos = await loadActivePromotionsForCheckout('POS');
  const promoResult = applyBundleFixedPromotions(pricedItems, {
    promotions: activePromos,
    memberLevel: memberDoc ? pricing.level : '',
    platform: 'POS',
    at: now,
    hasManualDiscount: !!discountOverride,
  });
  const items = promoResult.items;
  const memberSubtotal = items.reduce((s, it) => s + (Number(it.lineTotal) || 0), 0);
  const subtotal = Math.round(listSubtotal * 100) / 100;
  const roundedSubtotal = Math.round(subtotal);
  const usePricedTotal = !!(memberDoc || discountOverride || promoResult.applied);
  const memberDue = usePricedTotal ? Math.round(memberSubtotal) : roundedSubtotal;
  const memberDiscount = usePricedTotal ? Math.max(0, roundedSubtotal - memberDue) : 0;
  const afterMember = usePricedTotal ? memberDue : subtotal;

  let pointsRedeemed = 0;
  let pointsDiscount = 0;
  const wantRedeem = Number(payload.pointsToRedeem || 0);
  if (wantRedeem) {
    if (!ptsSettings.redeemEnabled) throw new Error('積分兌換已關閉');
    if (!memberDoc) throw new Error('請先選擇會員才能折抵積分');
    if (!Number.isInteger(wantRedeem) || wantRedeem <= 0) throw new Error('折抵積分無效');
    const n = ptsSettings.pointsPerDollar;
    if (wantRedeem % n !== 0) throw new Error(`折抵積分須為 ${n} 的倍數（每 ${n} 分＝$1）`);
    pointsDiscount = wantRedeem / n;
    const bal = Math.max(0, Number(memberDoc.points) || 0);
    if (wantRedeem > bal) throw new Error(`積分不足（餘額 ${bal}）`);
    const maxDiscount = Math.max(0, afterMember + accountBalance);
    if (pointsDiscount > maxDiscount + 1e-9) throw new Error('折抵金額不可超過應付總額');
    pointsRedeemed = wantRedeem;
  }

  const rawOrderTotal = afterMember + accountBalance - pointsDiscount;
  if (rawOrderTotal < -0.005) {
    for (const d of deducted) {
      await adjustInventoryQty(d.sellable.transferProductId, d.sellable.size, store, d.qty);
    }
    throw new Error('訂單總計不可為負');
  }
  const orderTotal = Math.max(0, Math.round(rawOrderTotal));

  const meta = await posMetaCol().findOneAndUpdate(
    { _id: 'main' },
    { $inc: { seq: 1 }, $setOnInsert: { _id: 'main' } },
    { upsert: true, returnDocument: 'after' }
  );
  const seq = (meta?.value || meta)?.seq || Date.now() % 100000;
  const orderNo = String(3000000 + seq);
  const orderNoAlt = String(50000 + (seq % 10000));
  const hkNow = hkDateParts(now);
  const year = hkNow.year;
  const invoiceNo = `INV-${year}-${String(seq).padStart(8, '0')}`;
  const id = `tx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const time = formatHkDateTime(now);
  const stamp = `${hkNow.year}-${hkNow.month}-${hkNow.day} ${hkNow.hour}:${hkNow.minute}:${hkNow.second}`;
  const tx = {
    _id: id,
    id,
    receiptNo: `R${Date.now().toString(36).toUpperCase()}`,
    orderNo,
    orderNoAlt,
    invoiceNo,
    store,
    staffId: String(me.id),
    staffName: me.name || me.login || '',
    memberId: String(payload.memberId || memberDoc?.id || ''),
    memberName: String(payload.memberName || memberDoc?.name || ''),
    memberPhone: String(payload.memberPhone || memberDoc?.phone || ''),
    memberLevel: memberDoc ? pricing.level : '',
    memberDiscountRate: discountOverride ? discountOverride.rate : (memberDoc ? pricing.rate : 1),
    memberDiscountFold: discountOverride ? `${discountOverride.fold}（手動）` : (memberDoc ? pricing.fold : ''),
    memberDiscount,
    promotionId: promoResult.applied?.id || '',
    promotionName: promoResult.applied?.name || '',
    promotionDiscount: promoResult.promotionDiscount || 0,
    promotion: promoResult.applied || null,
    remark: String(payload.remark || '').trim(),
    paymentMethod,
    paymentMethodName: paymentNames[paymentMethod],
    paymentStatus: '已付款',
    orderStatus: `訂單已完成（${store}店）`,
    status: 'completed',
    items,
    returns: [],
    subtotal,
    collected: 0,
    accountBalance,
    orderTotal,
    paid: orderTotal,
    pointsRedeemed: 0,
    pointsDiscount: 0,
    createdAt: stamp,
    createdAtMs: now.getTime(),
    createdAtLabel: time,
    pointsEarned: 0,
    pointsBalanceAfter: null,
  };
  await posTransactionsCol().insertOne(tx);

  // 會員積分：先扣折抵，再依「小計−折抵額」累積
  if (memberKey) {
    try {
      let balanceAfter = null;
      if (pointsRedeemed > 0) {
        const red = await applyMemberPoints({
          memberId: memberKey,
          delta: -pointsRedeemed,
          type: 'redeem',
          reason: `結帳折抵｜${orderNo}｜${pointsRedeemed}分＝$${pointsDiscount}`,
          actor: me,
          posTransactionId: id,
          posOrderNo: orderNo,
          amountBase: pointsDiscount,
        });
        balanceAfter = red.entry.balanceAfter;
        tx.pointsRedeemed = Math.abs(red.actualDelta);
        tx.pointsDiscount = pointsDiscount;
      }
      const earnBase = Math.max(0, orderTotal);
      const earn = pointsFromAmount(earnBase);
      if (earn > 0) {
        const pts = await applyMemberPoints({
          memberId: memberKey,
          delta: earn,
          type: 'earn',
          reason: `消費累積｜${orderNo}｜實收$${orderTotal}×5%`,
          actor: me,
          posTransactionId: id,
          posOrderNo: orderNo,
          amountBase: earnBase,
        });
        tx.pointsEarned = pts.actualDelta;
        balanceAfter = pts.entry.balanceAfter;
        if (pts.referral) {
          tx.referralPoints = pts.referral.actualDelta;
          tx.referralMemberId = pts.referral.member?.id || '';
          tx.referralMemberName = pts.referral.member?.name || '';
        }
      }
      tx.pointsBalanceAfter = balanceAfter;
      await posTransactionsCol().updateOne(
        { id },
        {
          $set: {
            pointsEarned: tx.pointsEarned,
            pointsRedeemed: tx.pointsRedeemed,
            pointsDiscount: tx.pointsDiscount,
            pointsBalanceAfter: tx.pointsBalanceAfter,
            referralPoints: tx.referralPoints || 0,
            referralMemberId: tx.referralMemberId || '',
            referralMemberName: tx.referralMemberName || '',
          },
        }
      );
    } catch (e) {
      console.warn('POS points checkout skipped:', e.message || e);
    }
  }

  // 調動側：每項寫一筆 POS 銷售異動
  const actorName = me.name || me.login || me.id;
  for (const d of deducted) {
    const before = {};
    const after = {};
    for (const s of TRANSFER_STORES) {
      const q = await getInventoryQty(d.sellable.transferProductId, d.sellable.size, s);
      after[s] = q;
      before[s] = s === store ? d.before : q;
    }
    const adjId = 'AD' + String(Date.now()) + '-' + crypto.randomBytes(2).toString('hex');
    await transferStockAdjustmentsCol().insertOne({
      _id: adjId,
      id: adjId,
      type: 'pos_sale',
      reason: 'POS 銷售',
      productId: d.sellable.transferProductId,
      productName: d.sellable.name || '',
      size: d.sellable.size,
      before,
      after,
      store,
      qtySold: d.qty,
      posTransactionId: id,
      posOrderNo: orderNo,
      createdAt: time,
      createdAtMs: Date.now(),
      createdBy: String(me.id),
      createdByName: actorName,
    });
  }

  await appendModuleLog({
    module: 'pos',
    time,
    action: '完成收銀',
    detail: `${store}｜${orderNo}｜$${orderTotal.toFixed(2)}｜扣調動庫存`,
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });

  const draftId = String(payload.draftId || '').trim();
  if (draftId) {
    try {
      await posDraftsCol().deleteOne({ id: draftId, store });
    } catch (e) {
      console.warn('POS draft cleanup skipped:', e.message || e);
    }
  }

  return stripPosTransaction(tx);
}

export async function returnPosTransaction(user, txId, payload = {}) {
  await connectMongo();
  await ensurePosReady();
  if (!posCanManageCatalog(user)) throw new Error('只有管理員／主管可退貨');
  const me = publicUser(user);
  const id = String(txId || '');
  const tx = await posTransactionsCol().findOne({ id });
  if (!tx) throw new Error('找不到交易');
  if (!posIsSystemAdmin(me)) {
    const stores = posUserStores(me);
    if (stores.length && !stores.includes(tx.store)) throw new Error('無權退此交易');
  }
  if (tx.status === 'full_return' || String(tx.orderStatus || '').indexOf('全部退貨') >= 0) {
    throw new Error('此單已全部退貨');
  }
  const reason = String(payload.reason || '').trim();
  if (!reason) throw new Error('請填寫退貨原因');
  const refundMethod = String(payload.refundMethod || 'cash');
  const refundNames = { cash: '現金', credit_card: '信用卡', octopus: '八達通', fps: 'FPS' };
  if (!refundNames[refundMethod]) throw new Error('退款方式無效');
  const reqItems = Array.isArray(payload.items) ? payload.items : [];
  if (!reqItems.length) throw new Error('請選擇退貨品項');

  const items = Array.isArray(tx.items) ? tx.items.map((it) => ({ ...it })) : [];
  const returnLines = [];
  for (const raw of reqItems) {
    const productId = String(raw.productId || '');
    const qty = Number(raw.qty);
    if (!productId || !Number.isInteger(qty) || qty <= 0) throw new Error('退貨數量無效');
    const line = items.find((it) => String(it.productId) === productId);
    if (!line) throw new Error('找不到品項：' + productId);
    const already = Number(line.returnedQty) || 0;
    const remain = Number(line.qty) - already;
    if (qty > remain) throw new Error(`${line.name} 可退數量僅餘 ${remain}`);
    if (!line.transferProductId) throw new Error(`${line.name} 缺少調動貨品對應，無法回庫`);
    returnLines.push({ line, qty, productId });
  }

  const store = tx.store;
  const restocked = [];
  try {
    for (const rl of returnLines) {
      const before = await getInventoryQty(rl.line.transferProductId, rl.line.size, store);
      await adjustInventoryQty(rl.line.transferProductId, rl.line.size, store, rl.qty);
      const afterQty = await getInventoryQty(rl.line.transferProductId, rl.line.size, store);
      restocked.push({ ...rl, before, after: afterQty });
    }
  } catch (e) {
    for (const r of restocked) {
      try {
        await adjustInventoryQty(r.line.transferProductId, r.line.size, store, -r.qty);
      } catch (_) {}
    }
    throw e;
  }

  let refundAmount = 0;
  for (const rl of returnLines) {
    const line = items.find((it) => String(it.productId) === rl.productId);
    line.returnedQty = (Number(line.returnedQty) || 0) + rl.qty;
    refundAmount += (Number(line.unitPrice) || 0) * rl.qty;
  }
  refundAmount = Math.round(refundAmount * 100) / 100;

  const allReturned = items.every((it) => (Number(it.returnedQty) || 0) >= Number(it.qty));
  const status = allReturned ? 'full_return' : 'partial_return';
  const orderStatus = allReturned
    ? `全部退貨（${store}店）`
    : `部分退貨（${store}店）`;

  const now = new Date();
  const time = formatHkDateTime(now);
  const returnRec = {
    id: `ret_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    at: time,
    atMs: now.getTime(),
    byId: String(me.id),
    byName: me.name || me.login || '',
    reason,
    refundMethod,
    refundMethodName: refundNames[refundMethod],
    refundAmount,
    items: returnLines.map((rl) => ({
      productId: rl.productId,
      transferProductId: rl.line.transferProductId,
      name: rl.line.name,
      sku: rl.line.sku,
      size: rl.line.size,
      qty: rl.qty,
      unitPrice: rl.line.unitPrice,
      lineRefund: Math.round((Number(rl.line.unitPrice) || 0) * rl.qty * 100) / 100,
    })),
    pointsDeducted: 0,
    pointsClamped: false,
  };

  // 會員積分：按退貨金額取整扣回（不足扣至 0）
  const memberKey = String(tx.memberId || tx.memberPhone || '').trim();
  if (memberKey) {
    const deduct = pointsFromAmount(refundAmount);
    if (deduct > 0) {
      try {
        await ensureMembersReady();
        const pts = await applyMemberPoints({
          memberId: memberKey,
          delta: -deduct,
          type: 'return',
          reason: `退貨扣回｜${tx.orderNo}｜${reason}`,
          actor: me,
          posTransactionId: id,
          posOrderNo: tx.orderNo,
          returnId: returnRec.id,
          amountBase: refundAmount,
        });
        returnRec.pointsDeducted = Math.abs(pts.actualDelta);
        returnRec.pointsClamped = !!pts.clamped;
        returnRec.pointsBalanceAfter = pts.entry.balanceAfter;
      } catch (e) {
        console.warn('POS points return skipped:', e.message || e);
      }
    }
  }

  const returns = Array.isArray(tx.returns) ? tx.returns.slice() : [];
  returns.push(returnRec);

  await posTransactionsCol().updateOne(
    { id },
    {
      $set: {
        items,
        returns,
        status,
        orderStatus,
        paymentStatus: allReturned ? '已退款' : '部分退款',
        updatedAt: time,
        updatedAtMs: now.getTime(),
      },
    }
  );

  const actorName = me.name || me.login || me.id;
  for (const r of restocked) {
    const before = {};
    const after = {};
    for (const s of TRANSFER_STORES) {
      const q = await getInventoryQty(r.line.transferProductId, r.line.size, s);
      after[s] = q;
      before[s] = s === store ? r.before : q;
    }
    const adjId = 'AD' + String(Date.now()) + '-' + crypto.randomBytes(2).toString('hex');
    await transferStockAdjustmentsCol().insertOne({
      _id: adjId,
      id: adjId,
      type: 'pos_return',
      reason: 'POS 退貨',
      productId: r.line.transferProductId,
      productName: r.line.name || '',
      size: r.line.size,
      before,
      after,
      store,
      qtyReturned: r.qty,
      posTransactionId: id,
      posOrderNo: tx.orderNo,
      returnId: returnRec.id,
      createdAt: time,
      createdAtMs: Date.now(),
      createdBy: String(me.id),
      createdByName: actorName,
    });
  }

  await appendModuleLog({
    module: 'pos',
    time,
    action: 'POS 退貨',
    detail: `${tx.orderNo}｜${store}｜退 $${refundAmount.toFixed(2)}｜${reason}`,
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });

  const updated = await posTransactionsCol().findOne({ id });
  return stripPosTransaction(updated);
}

export async function revisePosOrderItems(user, txId, payload = {}) {
  await connectMongo();
  await ensurePosReady();
  if (!posCanManageCatalog(user)) throw new Error('只有管理員／主管可換貨');
  const me = publicUser(user);
  const id = String(txId || '');
  const tx = await posTransactionsCol().findOne({ id });
  if (!tx) throw new Error('找不到訂單');
  if (!posIsSystemAdmin(me)) {
    const stores = posUserStores(me);
    if (stores.length && !stores.includes(tx.store)) throw new Error('無權修改此訂單');
  }
  if (tx.status === 'full_return' || tx.status === 'voided' || tx.status === 'cancelled') {
    throw new Error('此單已結束，無法換貨');
  }
  const removals = Array.isArray(payload.removals) ? payload.removals : [];
  const additions = Array.isArray(payload.additions) ? payload.additions : [];
  if (!removals.length && !additions.length) throw new Error('請新增或刪除至少一項');

  let items = Array.isArray(tx.items) ? tx.items.map((it) => ({ ...it })) : [];
  const store = tx.store;
  const restocked = [];
  const deducted = [];
  let delta = 0;
  try {
    for (const raw of removals) {
      const productId = String(raw.productId || '');
      const qty = Number(raw.qty);
      if (!productId || !Number.isInteger(qty) || qty <= 0) throw new Error('刪除數量無效');
      const line = items.find((it) => String(it.productId) === productId);
      if (!line) throw new Error('找不到要刪除的品項');
      const remain = (Number(line.qty) || 0) - (Number(line.returnedQty) || 0);
      if (qty > remain) throw new Error(`${line.name || '商品'} 可刪數量僅餘 ${remain}`);
      if (!line.transferProductId) throw new Error(`${line.name || '商品'} 缺少庫存對應`);
      const before = await getInventoryQty(line.transferProductId, line.size, store);
      await adjustInventoryQty(line.transferProductId, line.size, store, qty);
      line.qty = (Number(line.qty) || 0) - qty;
      line.lineTotal = Math.round((Number(line.unitPrice) || 0) * line.qty * 100) / 100;
      delta -= (Number(line.unitPrice) || 0) * qty;
      restocked.push({ line, qty, before });
    }
    items = items.filter((it) => (Number(it.qty) || 0) > 0);
    for (const raw of additions) {
      const sellableId = String(raw.productId || '');
      const qty = Number(raw.qty);
      if (!sellableId || !Number.isInteger(qty) || qty <= 0) throw new Error('新增數量無效');
      const sellable = await posProductsCol().findOne({ id: sellableId, active: { $ne: false } });
      if (!sellable || !sellable.transferProductId) throw new Error('找不到可加入的商品');
      const d = await deductTransferStock(sellable.transferProductId, sellable.size, store, qty);
      const unitPrice = Number(sellable.price) || 0;
      const existing = items.find((it) => String(it.productId) === sellable.id);
      if (existing) {
        existing.qty = (Number(existing.qty) || 0) + qty;
        existing.lineTotal = Math.round((Number(existing.unitPrice) || unitPrice) * existing.qty * 100) / 100;
      } else {
        items.push({
          productId: sellable.id,
          transferProductId: sellable.transferProductId,
          name: sellable.name || '',
          sku: sellable.sku || '',
          size: sellable.size || '',
          qty,
          returnedQty: 0,
          unitPrice,
          lineTotal: Math.round(unitPrice * qty * 100) / 100,
        });
      }
      delta += unitPrice * qty;
      deducted.push({ sellable, qty, before: d.before });
    }
    if (!items.length) throw new Error('訂單至少要保留一項。若要整單取消，請使用退貨。');
  } catch (e) {
    for (const d of deducted) {
      try { await adjustInventoryQty(d.sellable.transferProductId, d.sellable.size, store, d.qty); } catch (_) {}
    }
    for (const r of restocked) {
      try { await adjustInventoryQty(r.line.transferProductId, r.line.size, store, -r.qty); } catch (_) {}
    }
    throw e;
  }

  const now = new Date();
  const time = formatHkDateTime(now);
  const orderTotal = Math.max(0, Math.round(((Number(tx.orderTotal) || 0) + delta) * 100) / 100);
  const revisions = Array.isArray(tx.revisions) ? tx.revisions.slice() : [];
  revisions.push({
    at: time,
    byName: me.name || me.login || '',
    removed: restocked.map((r) => ({ name: r.line.name, size: r.line.size, qty: r.qty })),
    added: deducted.map((d) => ({ name: d.sellable.name, size: d.sellable.size, qty: d.qty })),
  });
  await posTransactionsCol().updateOne(
    { id },
    { $set: { items, orderTotal, revisions, orderStatus: `已換貨（${store}店）`, updatedAt: time, updatedAtMs: now.getTime() } }
  );
  const actorName = me.name || me.login || me.id;
  async function writeAdj(productId, productName, size, qty, beforeHint, reason) {
    const before = {};
    const after = {};
    for (const s of TRANSFER_STORES) {
      const q = await getInventoryQty(productId, size, s);
      after[s] = q;
      before[s] = s === store ? beforeHint : q;
    }
    const adjId = 'AD' + String(now.getTime()) + '-' + crypto.randomBytes(2).toString('hex');
    await transferStockAdjustmentsCol().insertOne({
      _id: adjId, id: adjId, type: 'pos_exchange', reason,
      productId, productName, size, before, after, store, qty,
      posTransactionId: id, posOrderNo: tx.orderNo,
      createdAt: time, createdAtMs: now.getTime(),
      createdBy: String(me.id), createdByName: actorName,
    });
  }
  for (const r of restocked) await writeAdj(r.line.transferProductId, r.line.name || '', r.line.size, r.qty, r.before, 'POS 換貨回庫');
  for (const d of deducted) await writeAdj(d.sellable.transferProductId, d.sellable.name || '', d.sellable.size, d.qty, d.before, 'POS 換貨出庫');
  await appendModuleLog({
    module: 'pos', time, action: 'POS 換貨',
    detail: `${tx.orderNo || id}｜${store}｜刪 ${restocked.length}｜加 ${deducted.length}`,
    userId: me.id, userName: actorName, user: actorName,
  });
  return stripPosTransaction(await posTransactionsCol().findOne({ id }));
}

export async function exchangePosTransaction(user, txId, payload = {}) {
  await connectMongo();
  await ensurePosReady();
  if (!posCanManageCatalog(user)) throw new Error('只有管理員／主管可換貨');
  const me = publicUser(user);
  const id = String(txId || '');
  const tx = await posTransactionsCol().findOne({ id });
  if (!tx) throw new Error('找不到交易');
  if (!posIsSystemAdmin(me)) {
    const stores = posUserStores(me);
    if (stores.length && !stores.includes(tx.store)) throw new Error('無權換此交易');
  }
  if (tx.status === 'full_return' || String(tx.orderStatus || '').indexOf('全部退貨') >= 0) {
    throw new Error('此單已全部退貨，無法換貨');
  }
  const reason = String(payload.reason || '').trim();
  if (!reason) throw new Error('請填寫換貨原因');
  const paymentNames = { cash: '現金', credit_card: '信用卡', octopus: '八達通', fps: 'FPS' };
  const settleMethod = String(payload.settleMethod || payload.paymentMethod || tx.paymentMethod || 'cash');
  if (!paymentNames[settleMethod]) throw new Error('收／退款方式無效');

  const returnReq = Array.isArray(payload.returnItems) ? payload.returnItems : [];
  const exchangeReq = Array.isArray(payload.exchangeItems) ? payload.exchangeItems : [];
  if (!returnReq.length) throw new Error('請選擇退回品項');
  if (!exchangeReq.length) throw new Error('請選擇換入品項');

  const items = Array.isArray(tx.items) ? tx.items.map((it) => ({ ...it })) : [];
  const returnLines = [];
  let returnAmount = 0;
  for (const raw of returnReq) {
    const productId = String(raw.productId || '');
    const qty = Number(raw.qty);
    if (!productId || !Number.isInteger(qty) || qty <= 0) throw new Error('退回數量無效');
    const line = items.find((it) => String(it.productId) === productId);
    if (!line) throw new Error('找不到退回品項：' + productId);
    const already = Number(line.returnedQty) || 0;
    const remain = Number(line.qty) - already;
    if (qty > remain) throw new Error(`${line.name} 可退數量僅餘 ${remain}`);
    if (!line.transferProductId) throw new Error(`${line.name} 缺少調動貨品對應`);
    returnAmount += (Number(line.unitPrice) || 0) * qty;
    returnLines.push({ line, qty, productId });
  }
  returnAmount = Math.round(returnAmount * 100) / 100;

  const exchangeLines = [];
  let exchangeAmount = 0;
  for (const raw of exchangeReq) {
    const sellableId = String(raw.productId || '');
    const qty = Number(raw.qty);
    if (!sellableId || !Number.isInteger(qty) || qty <= 0) throw new Error('換入數量無效');
    const sellable = await posProductsCol().findOne({ id: sellableId, active: { $ne: false } });
    if (!sellable || !sellable.transferProductId) throw new Error('找不到換入可售商品：' + sellableId);
    const unitPrice = Number(sellable.price) || 0;
    exchangeAmount += unitPrice * qty;
    exchangeLines.push({ sellable, qty, unitPrice });
  }
  exchangeAmount = Math.round(exchangeAmount * 100) / 100;
  const diff = Math.round((exchangeAmount - returnAmount) * 100) / 100;

  const store = tx.store;
  const restocked = [];
  const deducted = [];
  try {
    for (const rl of returnLines) {
      const before = await getInventoryQty(rl.line.transferProductId, rl.line.size, store);
      await adjustInventoryQty(rl.line.transferProductId, rl.line.size, store, rl.qty);
      restocked.push({ ...rl, before });
    }
    for (const el of exchangeLines) {
      const d = await deductTransferStock(el.sellable.transferProductId, el.sellable.size, store, el.qty);
      deducted.push({ ...el, ...d });
    }
  } catch (e) {
    for (const d of deducted) {
      try {
        await adjustInventoryQty(d.sellable.transferProductId, d.sellable.size, store, d.qty);
      } catch (_) {}
    }
    for (const r of restocked) {
      try {
        await adjustInventoryQty(r.line.transferProductId, r.line.size, store, -r.qty);
      } catch (_) {}
    }
    throw e;
  }

  for (const rl of returnLines) {
    const line = items.find((it) => String(it.productId) === rl.productId);
    line.returnedQty = (Number(line.returnedQty) || 0) + rl.qty;
  }

  const now = new Date();
  const time = formatHkDateTime(now);
  const exchId = `ex_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const exchangeRec = {
    id: exchId,
    at: time,
    atMs: now.getTime(),
    byId: String(me.id),
    byName: me.name || me.login || '',
    reason,
    settleMethod,
    settleMethodName: paymentNames[settleMethod],
    returnAmount,
    exchangeAmount,
    diff,
    returnItems: returnLines.map((rl) => ({
      productId: rl.productId,
      transferProductId: rl.line.transferProductId,
      name: rl.line.name,
      sku: rl.line.sku,
      size: rl.line.size,
      qty: rl.qty,
      unitPrice: rl.line.unitPrice,
      lineRefund: Math.round((Number(rl.line.unitPrice) || 0) * rl.qty * 100) / 100,
    })),
    exchangeItems: deducted.map((d) => ({
      productId: d.sellable.id,
      transferProductId: d.sellable.transferProductId,
      name: d.sellable.name,
      sku: d.sellable.sku,
      size: d.sellable.size,
      qty: d.qty,
      unitPrice: d.unitPrice,
      lineTotal: Math.round(d.unitPrice * d.qty * 100) / 100,
    })),
    pointsReturned: 0,
    pointsEarned: 0,
    pointsClamped: false,
  };

  const memberKey = String(tx.memberId || tx.memberPhone || '').trim();
  if (memberKey) {
    try {
      await ensureMembersReady();
      const retPts = pointsFromAmount(returnAmount);
      if (retPts > 0) {
        const p = await applyMemberPoints({
          memberId: memberKey,
          delta: -retPts,
          type: 'return',
          reason: `換貨退回扣分｜${tx.orderNo}`,
          actor: me,
          posTransactionId: id,
          posOrderNo: tx.orderNo,
          returnId: exchId,
          amountBase: returnAmount,
        });
        exchangeRec.pointsReturned = Math.abs(p.actualDelta);
        exchangeRec.pointsClamped = !!p.clamped;
        exchangeRec.pointsBalanceAfter = p.entry.balanceAfter;
      }
      const earnPts = pointsFromAmount(exchangeAmount);
      if (earnPts > 0) {
        const p = await applyMemberPoints({
          memberId: memberKey,
          delta: earnPts,
          type: 'earn',
          reason: `換貨換入累積｜${tx.orderNo}`,
          actor: me,
          posTransactionId: id,
          posOrderNo: tx.orderNo,
          returnId: exchId,
          amountBase: exchangeAmount,
        });
        exchangeRec.pointsEarned = p.actualDelta;
        exchangeRec.pointsBalanceAfter = p.entry.balanceAfter;
      }
    } catch (e) {
      console.warn('POS points exchange skipped:', e.message || e);
    }
  }

  const allReturned = items.every((it) => (Number(it.returnedQty) || 0) >= Number(it.qty));
  const status = allReturned ? 'full_return' : 'partial_return';
  const orderStatus = allReturned ? `全部退貨／已換貨（${store}店）` : `部分退貨／已換貨（${store}店）`;
  const exchanges = Array.isArray(tx.exchanges) ? tx.exchanges.slice() : [];
  exchanges.push(exchangeRec);

  await posTransactionsCol().updateOne(
    { id },
    {
      $set: {
        items,
        exchanges,
        status,
        orderStatus,
        updatedAt: time,
        updatedAtMs: now.getTime(),
      },
    }
  );

  const actorName = me.name || me.login || me.id;
  for (const r of restocked) {
    const before = {};
    const after = {};
    for (const s of TRANSFER_STORES) {
      const q = await getInventoryQty(r.line.transferProductId, r.line.size, s);
      after[s] = q;
      before[s] = s === store ? r.before : q;
    }
    const adjId = 'AD' + String(Date.now()) + '-' + crypto.randomBytes(2).toString('hex');
    await transferStockAdjustmentsCol().insertOne({
      _id: adjId,
      id: adjId,
      type: 'pos_exchange_in',
      reason: 'POS 換貨回庫',
      productId: r.line.transferProductId,
      productName: r.line.name || '',
      size: r.line.size,
      before,
      after,
      store,
      qtyReturned: r.qty,
      posTransactionId: id,
      posOrderNo: tx.orderNo,
      exchangeId: exchId,
      createdAt: time,
      createdAtMs: Date.now(),
      createdBy: String(me.id),
      createdByName: actorName,
    });
  }
  for (const d of deducted) {
    const before = {};
    const after = {};
    for (const s of TRANSFER_STORES) {
      const q = await getInventoryQty(d.sellable.transferProductId, d.sellable.size, s);
      after[s] = q;
      before[s] = s === store ? d.before : q;
    }
    const adjId = 'AD' + String(Date.now()) + '-' + crypto.randomBytes(2).toString('hex');
    await transferStockAdjustmentsCol().insertOne({
      _id: adjId,
      id: adjId,
      type: 'pos_exchange_out',
      reason: 'POS 換貨出庫',
      productId: d.sellable.transferProductId,
      productName: d.sellable.name || '',
      size: d.sellable.size,
      before,
      after,
      store,
      qtySold: d.qty,
      posTransactionId: id,
      posOrderNo: tx.orderNo,
      exchangeId: exchId,
      createdAt: time,
      createdAtMs: Date.now(),
      createdBy: String(me.id),
      createdByName: actorName,
    });
  }

  await appendModuleLog({
    module: 'pos',
    time,
    action: 'POS 換貨',
    detail: `${tx.orderNo}｜${store}｜退 $${returnAmount.toFixed(2)}｜換 $${exchangeAmount.toFixed(2)}｜差 $${diff.toFixed(2)}｜${reason}`,
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });

  const updated = await posTransactionsCol().findOne({ id });
  return stripPosTransaction(updated);
}

function posSettlementsCol() {
  return db.collection('pos_settlements');
}

function hkYmdFromMs(ms) {
  const d = new Date(Number(ms) || Date.now());
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  return `${y}-${m}-${day}`;
}

function hkTodayYmd() {
  return hkYmdFromMs(Date.now());
}

function hkDayBounds(ymd) {
  const s = String(ymd || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('日期格式無效（YYYY-MM-DD）');
  const start = new Date(`${s}T00:00:00+08:00`).getTime();
  const end = new Date(`${s}T23:59:59.999+08:00`).getTime();
  return { start, end };
}

function posRound2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function posCanAccessStore(user, store) {
  const me = publicUser(user);
  if (!me) return false;
  if (!POS_STORES.includes(store)) return false;
  if (posIsSystemAdmin(me) || posCanManageCatalog(me)) return true;
  return posUserStores(me).includes(store);
}

function stripPosSettlement(doc) {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return rest;
}

async function buildPosSalesSummary({ store, from, to } = {}) {
  const fromYmd = String(from || hkTodayYmd());
  const toYmd = String(to || fromYmd);
  const { start } = hkDayBounds(fromYmd);
  const { end } = hkDayBounds(toYmd);
  if (start > end) throw new Error('開始日期不可晚於結束日期');
  const filter = { createdAtMs: { $gte: start, $lte: end } };
  if (store) filter.store = store;
  const txs = await posTransactionsCol().find(filter).toArray();
  const byPayment = { cash: 0, credit_card: 0, octopus: 0, fps: 0 };
  const byRefundMethod = { cash: 0, credit_card: 0, octopus: 0, fps: 0 };
  let salesCount = 0;
  let salesAmount = 0;
  let refundCount = 0;
  let refundAmount = 0;
  let cashSales = 0;
  let cashRefunds = 0;
  let latestActivityMs = 0;
  const days = {};

  for (const tx of txs) {
    const amt = Number(tx.orderTotal) || 0;
    salesCount += 1;
    salesAmount += amt;
    const pm = tx.paymentMethod || 'cash';
    if (byPayment[pm] != null) byPayment[pm] += amt;
    if (pm === 'cash') cashSales += amt;
    latestActivityMs = Math.max(latestActivityMs, Number(tx.createdAtMs) || 0);
    const dayKey = `${tx.store || ''}__${hkYmdFromMs(tx.createdAtMs)}`;
    if (!days[dayKey]) {
      days[dayKey] = {
        date: hkYmdFromMs(tx.createdAtMs),
        store: tx.store || '',
        salesCount: 0,
        salesAmount: 0,
        refundCount: 0,
        refundAmount: 0,
        cashSales: 0,
        cashRefunds: 0,
      };
    }
    const day = days[dayKey];
    day.salesCount += 1;
    day.salesAmount += amt;
    if (pm === 'cash') day.cashSales += amt;

    for (const r of Array.isArray(tx.returns) ? tx.returns : []) {
      const ra = Number(r.refundAmount) || 0;
      refundCount += 1;
      refundAmount += ra;
      const rm = r.refundMethod || 'cash';
      if (byRefundMethod[rm] != null) byRefundMethod[rm] += ra;
      if (rm === 'cash') cashRefunds += ra;
      latestActivityMs = Math.max(latestActivityMs, Number(r.atMs) || 0);
      day.refundCount += 1;
      day.refundAmount += ra;
      if (rm === 'cash') day.cashRefunds += ra;
    }
  }

  const dayRows = Object.values(days)
    .map((d) => ({
      ...d,
      salesAmount: posRound2(d.salesAmount),
      refundAmount: posRound2(d.refundAmount),
      netAmount: posRound2(d.salesAmount - d.refundAmount),
      cashSales: posRound2(d.cashSales),
      cashRefunds: posRound2(d.cashRefunds),
      expectedCash: posRound2(d.cashSales - d.cashRefunds),
    }))
    .sort((a, b) => {
      const dc = String(b.date).localeCompare(String(a.date));
      if (dc) return dc;
      return String(a.store).localeCompare(String(b.store), 'zh-Hant');
    });

  return {
    store: store || '',
    from: fromYmd,
    to: toYmd,
    salesCount,
    salesAmount: posRound2(salesAmount),
    refundCount,
    refundAmount: posRound2(refundAmount),
    netAmount: posRound2(salesAmount - refundAmount),
    byPayment: {
      cash: posRound2(byPayment.cash),
      credit_card: posRound2(byPayment.credit_card),
      octopus: posRound2(byPayment.octopus),
      fps: posRound2(byPayment.fps),
    },
    byRefundMethod: {
      cash: posRound2(byRefundMethod.cash),
      credit_card: posRound2(byRefundMethod.credit_card),
      octopus: posRound2(byRefundMethod.octopus),
      fps: posRound2(byRefundMethod.fps),
    },
    cashSales: posRound2(cashSales),
    cashRefunds: posRound2(cashRefunds),
    expectedCash: posRound2(cashSales - cashRefunds),
    latestActivityMs,
    days: dayRows,
  };
}

async function syncDailySettlementWork(store, dateYmd, { done, actor } = {}) {
  const daily = await getDaily();
  const works = Array.isArray(daily.works) ? daily.works.slice() : [];
  let changed = false;
  let matched = 0;
  const nowLabel = formatHkDateTime();
  for (const w of works) {
    if (!w || w.kind !== 'settlement') continue;
    if (String(w.unit) !== String(store)) continue;
    if (w.status === 'cancelled') continue;
    const due = String(w.dueDate || '');
    if (due && due !== dateYmd) continue;
    if (!due && dateYmd !== hkTodayYmd()) continue;
    matched += 1;
    if (done) {
      if (w.status === 'done') continue;
      w.status = 'done';
      w.completedAt = nowLabel;
      w.completedBy = String(actor?.id || '');
      w.completedByName = actor?.name || actor?.login || '';
      w.completedViaPosSettlement = true;
      w.updatedAt = nowLabel;
      changed = true;
    } else {
      if (w.status !== 'done') continue;
      w.status = 'open';
      w.completedAt = null;
      w.completedBy = null;
      w.completedByName = null;
      w.completedViaPosSettlement = false;
      w.updatedAt = nowLabel;
      changed = true;
    }
  }
  if (done && matched === 0) {
    works.push({
      id: `settlement_${store}_${dateYmd}`,
      title: '每日結算',
      content: '由 POS 日結模組自動建立／完成',
      unit: store,
      kind: 'settlement',
      priority: 'normal',
      status: 'done',
      dueDate: dateYmd,
      startDate: dateYmd,
      assigneeIds: [],
      attachments: [],
      requireAttachment: false,
      completedAt: nowLabel,
      completedBy: String(actor?.id || ''),
      completedByName: actor?.name || actor?.login || '',
      completedViaPosSettlement: true,
      createdAt: nowLabel,
      updatedAt: nowLabel,
      createdBy: String(actor?.id || ''),
      createdByName: actor?.name || actor?.login || '',
    });
    changed = true;
  }
  if (changed) {
    const opLogs = Array.isArray(daily.opLogs) ? daily.opLogs.slice() : [];
    opLogs.unshift({
      time: nowLabel,
      user: actor?.name || actor?.login || '',
      userId: String(actor?.id || ''),
      userName: actor?.name || actor?.login || '',
      action: done ? '完成結算' : '重開結算',
      detail: `${store}｜${dateYmd}｜經 POS 日結`,
    });
    if (opLogs.length > 500) opLogs.length = 500;
    await saveDaily({
      version: daily.version || 2,
      works,
      recurringTemplates: daily.recurringTemplates || [],
      opLogs,
    });
  }
  return changed;
}

export async function getPosSalesReport(user, query = {}) {
  await connectMongo();
  await ensurePosReady();
  const me = publicUser(user);
  if (!me) throw new Error('未登入');
  const stores = posUserStores(me);
  const canManage = posCanManageCatalog(me);
  const store = String(query.store || '').trim();
  const from = String(query.from || hkTodayYmd());
  const to = String(query.to || from);
  if (store) {
    if (!posCanAccessStore(me, store)) throw new Error('無權查看此店舖報表');
  } else if (!canManage && stores.length !== 1) {
    throw new Error('請選擇店舖');
  }
  const effectiveStore = store || (stores.length === 1 ? stores[0] : '');
  if (effectiveStore && !posCanAccessStore(me, effectiveStore)) {
    throw new Error('無權查看此店舖報表');
  }
  // 個人非管理：僅能查本店
  if (!canManage && effectiveStore && !stores.includes(effectiveStore)) {
    throw new Error('無權查看此店舖報表');
  }
  const summary = await buildPosSalesSummary({
    store: effectiveStore || undefined,
    from,
    to,
  });
  return {
    summary,
    stores: canManage ? POS_STORES.slice() : stores,
    canExport: canManage,
    canManage,
  };
}

export async function exportPosSalesReportCsv(user, query = {}) {
  const report = await getPosSalesReport(user, query);
  if (!report.canExport) throw new Error('只有管理員／主管可匯出 CSV');
  const s = report.summary;
  const lines = [];
  lines.push(['店舖', '由', '至', '銷售筆數', '營業額', '退貨筆數', '退款額', '淨額', '現金收款', '現金退款', '應有現金'].join(','));
  lines.push(
    [
      s.store || '全部',
      s.from,
      s.to,
      s.salesCount,
      s.salesAmount,
      s.refundCount,
      s.refundAmount,
      s.netAmount,
      s.cashSales,
      s.cashRefunds,
      s.expectedCash,
    ].join(',')
  );
  lines.push('');
  lines.push(['日期', '店舖', '銷售筆數', '營業額', '退貨筆數', '退款額', '淨額', '應有現金'].join(','));
  for (const d of s.days || []) {
    lines.push(
      [d.date, d.store || s.store || '', d.salesCount, d.salesAmount, d.refundCount, d.refundAmount, d.netAmount, d.expectedCash].join(',')
    );
  }
  lines.push('');
  lines.push(['支付方式', '金額'].join(','));
  lines.push(['現金', s.byPayment.cash].join(','));
  lines.push(['信用卡', s.byPayment.credit_card].join(','));
  lines.push(['八達通', s.byPayment.octopus].join(','));
  lines.push(['FPS', s.byPayment.fps].join(','));
  const csv = '\uFEFF' + lines.join('\n');
  return { csv, filename: `pos-report-${s.from}_${s.to}.csv` };
}

function emptyPosSalesSummary(store, from, to) {
  return {
    store: store || '',
    from,
    to,
    salesCount: 0,
    salesAmount: 0,
    refundCount: 0,
    refundAmount: 0,
    netAmount: 0,
    byPayment: { cash: 0, credit_card: 0, octopus: 0, fps: 0 },
    byRefundMethod: { cash: 0, credit_card: 0, octopus: 0, fps: 0 },
    cashSales: 0,
    cashRefunds: 0,
    expectedCash: 0,
    latestActivityMs: 0,
    days: [],
  };
}

export async function getPosSettlement(user, query = {}) {
  await connectMongo();
  await ensurePosReady();
  await posSettlementsCol().createIndex({ store: 1, date: 1 }, { unique: true });
  const me = publicUser(user);
  if (!me) throw new Error('未登入');
  const stores = posUserStores(me);
  const canManage = posCanManageCatalog(me);
  const storeList = canManage ? POS_STORES.slice() : stores;
  const date = String(query.date || hkTodayYmd());
  const store = String(query.store || (storeList[0] || stores[0] || '')).trim();
  if (!store) {
    return {
      store: '',
      date,
      live: emptyPosSalesSummary('', date, date),
      settlement: null,
      locked: false,
      reviewStatus: '',
      hasActivityAfter: false,
      stores: storeList,
      canManage,
      canSubmit: false,
      canUnlock: false,
      canApprove: false,
      canReject: false,
      warning: '此帳號未綁定 POS 店舖，請先在個人設置加入門市或倉庫',
    };
  }
  if (!POS_STORES.includes(store)) throw new Error('店舖無效');
  if (!posCanAccessStore(me, store)) throw new Error('無權查看此店舖日結');
  const live = await buildPosSalesSummary({ store, from: date, to: date });
  const doc = await posSettlementsCol().findOne({ store, date });
  const settlement = stripPosSettlement(doc);
  const locked = !!(settlement && settlement.locked);
  const reviewStatus = settlement?.reviewStatus || (locked ? 'pending_review' : '');
  const snapshotActivity = Number(settlement?.snapshot?.latestActivityMs) || Number(settlement?.submittedAtMs) || 0;
  const hasActivityAfter = locked && live.latestActivityMs > snapshotActivity;
  return {
    store,
    date,
    live,
    settlement,
    locked,
    reviewStatus,
    hasActivityAfter,
    stores: storeList,
    canManage,
    canSubmit: posCanAccessStore(me, store) && !locked,
    canUnlock: canManage && locked,
    canApprove: canManage && locked && reviewStatus === 'pending_review',
    canReject: canManage && locked && reviewStatus === 'pending_review',
  };
}

export async function submitPosSettlement(user, payload = {}) {
  await connectMongo();
  await ensurePosReady();
  await posSettlementsCol().createIndex({ store: 1, date: 1 }, { unique: true });
  const me = publicUser(user);
  if (!me) throw new Error('未登入');
  const store = String(payload.store || '').trim();
  const date = String(payload.date || hkTodayYmd());
  if (!POS_STORES.includes(store)) throw new Error('店舖無效');
  if (!posCanAccessStore(me, store)) throw new Error('無權提交此店舖日結');
  const cashCounted = Number(payload.cashCounted);
  if (!isFinite(cashCounted)) throw new Error('請填寫現金實點金額');
  const remark = String(payload.remark || '').trim();
  const attachments = Array.isArray(payload.attachments)
    ? payload.attachments
        .map((a) => ({
          id: String(a.id || a.fileId || ''),
          name: String(a.name || ''),
          mimeType: String(a.mimeType || ''),
        }))
        .filter((a) => a.id)
    : [];
  const existing = await posSettlementsCol().findOne({ store, date });
  if (existing && existing.locked) throw new Error('此日結已提交並鎖定；請主管退回或解除後再重交');

  const live = await buildPosSalesSummary({ store, from: date, to: date });
  const cashDiff = posRound2(cashCounted - live.expectedCash);
  const now = new Date();
  const time = formatHkDateTime(now);
  const snapshot = { ...live };
  const histEntry = {
    action: existing ? 'resubmit' : 'submit',
    at: time,
    atMs: now.getTime(),
    byId: String(me.id),
    byName: me.name || me.login || '',
    cashCounted: posRound2(cashCounted),
    cashDiff,
    expectedCash: live.expectedCash,
    remark,
    attachmentCount: attachments.length,
  };
  const history = Array.isArray(existing?.history) ? existing.history.slice() : [];
  history.push(histEntry);
  const id = existing?.id || `set_${store}_${date}`;
  const doc = {
    _id: id,
    id,
    store,
    date,
    locked: true,
    reviewStatus: 'pending_review',
    reviewNote: '',
    reviewedAt: null,
    reviewedById: null,
    reviewedByName: null,
    snapshot,
    cashCounted: posRound2(cashCounted),
    cashDiff,
    remark,
    attachments,
    submittedAt: time,
    submittedAtMs: now.getTime(),
    submittedById: String(me.id),
    submittedByName: me.name || me.login || '',
    history,
    unlockedAt: null,
    unlockedAtMs: null,
    unlockedById: null,
    unlockedByName: null,
  };
  await posSettlementsCol().replaceOne({ _id: id }, doc, { upsert: true });
  await syncDailySettlementWork(store, date, { done: true, actor: me });
  await appendModuleLog({
    module: 'pos',
    time,
    action: existing ? '重交日結' : '提交日結',
    detail: `${store}｜${date}｜應有現金 $${live.expectedCash.toFixed(2)}｜實點 $${posRound2(cashCounted).toFixed(2)}｜差 $${cashDiff.toFixed(2)}`,
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });
  return getPosSettlement(me, { store, date });
}

export async function unlockPosSettlement(user, payload = {}) {
  await connectMongo();
  await ensurePosReady();
  const me = publicUser(user);
  if (!me) throw new Error('未登入');
  if (!posCanManageCatalog(me)) throw new Error('只有管理員／主管可解除日結鎖定');
  const store = String(payload.store || '').trim();
  const date = String(payload.date || '');
  if (!POS_STORES.includes(store)) throw new Error('店舖無效');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('日期無效');
  const existing = await posSettlementsCol().findOne({ store, date });
  if (!existing) throw new Error('找不到日結紀錄');
  if (!existing.locked) throw new Error('此日結未鎖定');
  const now = new Date();
  const time = formatHkDateTime(now);
  const history = Array.isArray(existing.history) ? existing.history.slice() : [];
  history.push({
    action: 'unlock',
    at: time,
    atMs: now.getTime(),
    byId: String(me.id),
    byName: me.name || me.login || '',
  });
  await posSettlementsCol().updateOne(
    { _id: existing._id },
    {
      $set: {
        locked: false,
        reviewStatus: 'unlocked',
        unlockedAt: time,
        unlockedAtMs: now.getTime(),
        unlockedById: String(me.id),
        unlockedByName: me.name || me.login || '',
        history,
      },
    }
  );
  await syncDailySettlementWork(store, date, { done: false, actor: me });
  await appendModuleLog({
    module: 'pos',
    time,
    action: '解除日結鎖定',
    detail: `${store}｜${date}`,
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });
  return getPosSettlement(me, { store, date });
}

export async function approvePosSettlement(user, payload = {}) {
  await connectMongo();
  await ensurePosReady();
  const me = publicUser(user);
  if (!posCanManageCatalog(me)) throw new Error('只有管理員／主管可核對日結');
  const store = String(payload.store || '').trim();
  const date = String(payload.date || '');
  if (!POS_STORES.includes(store)) throw new Error('店舖無效');
  const existing = await posSettlementsCol().findOne({ store, date });
  if (!existing) throw new Error('找不到日結紀錄');
  if (!existing.locked) throw new Error('日結未鎖定，無法核對');
  const now = new Date();
  const time = formatHkDateTime(now);
  const note = String(payload.note || '').trim();
  const history = Array.isArray(existing.history) ? existing.history.slice() : [];
  history.push({
    action: 'approve',
    at: time,
    atMs: now.getTime(),
    byId: String(me.id),
    byName: me.name || me.login || '',
    note,
  });
  await posSettlementsCol().updateOne(
    { _id: existing._id },
    {
      $set: {
        reviewStatus: 'approved',
        reviewNote: note,
        reviewedAt: time,
        reviewedById: String(me.id),
        reviewedByName: me.name || me.login || '',
        history,
      },
    }
  );
  await appendModuleLog({
    module: 'pos',
    time,
    action: '核對日結通過',
    detail: `${store}｜${date}` + (note ? `｜${note}` : ''),
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });
  return getPosSettlement(me, { store, date });
}

export async function rejectPosSettlement(user, payload = {}) {
  await connectMongo();
  await ensurePosReady();
  const me = publicUser(user);
  if (!posCanManageCatalog(me)) throw new Error('只有管理員／主管可退回日結');
  const store = String(payload.store || '').trim();
  const date = String(payload.date || '');
  const note = String(payload.note || payload.reason || '').trim();
  if (!note) throw new Error('請填寫退回原因');
  if (!POS_STORES.includes(store)) throw new Error('店舖無效');
  const existing = await posSettlementsCol().findOne({ store, date });
  if (!existing) throw new Error('找不到日結紀錄');
  if (!existing.locked) throw new Error('日結未鎖定');
  const now = new Date();
  const time = formatHkDateTime(now);
  const history = Array.isArray(existing.history) ? existing.history.slice() : [];
  history.push({
    action: 'reject',
    at: time,
    atMs: now.getTime(),
    byId: String(me.id),
    byName: me.name || me.login || '',
    note,
  });
  await posSettlementsCol().updateOne(
    { _id: existing._id },
    {
      $set: {
        locked: false,
        reviewStatus: 'rejected',
        reviewNote: note,
        reviewedAt: time,
        reviewedById: String(me.id),
        reviewedByName: me.name || me.login || '',
        unlockedAt: time,
        unlockedAtMs: now.getTime(),
        unlockedById: String(me.id),
        unlockedByName: me.name || me.login || '',
        history,
      },
    }
  );
  await syncDailySettlementWork(store, date, { done: false, actor: me });
  await appendModuleLog({
    module: 'pos',
    time,
    action: '退回日結',
    detail: `${store}｜${date}｜${note}`,
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });
  return getPosSettlement(me, { store, date });
}

export async function getPosPointsSettings(user) {
  await connectMongo();
  await ensurePosReady();
  const me = publicUser(user);
  if (!me) throw new Error('未登入');
  const settings = await getPosPointsSettingsInternal();
  return { settings, canEdit: posCanManageCatalog(me) };
}

export async function updatePosPointsSettings(user, input = {}) {
  await connectMongo();
  await ensurePosReady();
  if (!posCanManageCatalog(user)) throw new Error('只有管理員／主管可修改積分設定');
  const me = publicUser(user);
  const $set = { updatedAt: formatHkDateTime(), updatedBy: String(me.id) };
  $set.pointsPerDollar = 1;
  if (input.redeemEnabled != null) $set.redeemEnabled = !!input.redeemEnabled;
  await posMetaCol().updateOne({ _id: 'points' }, { $set, $setOnInsert: { _id: 'points' } }, { upsert: true });
  const settings = await getPosPointsSettingsInternal();
  await appendModuleLog({
    module: 'pos',
    time: $set.updatedAt,
    action: '更新積分設定',
    detail: `每 ${settings.pointsPerDollar} 分＝$1｜兌換${settings.redeemEnabled ? '開' : '關'}`,
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });
  return { settings, canEdit: true };
}

const SYSTEM_SETTINGS_ID = 'system_settings';
let holidayDatesCache = { ms: 0, dates: [] };

function normalizeHolidayDate(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return '';
  return `${m[1]}-${m[2]}-${m[3]}`;
}

function normalizeHolidays(raw) {
  const map = new Map();
  for (const item of Array.isArray(raw) ? raw : []) {
    const date = normalizeHolidayDate(item?.date || item);
    if (!date) continue;
    const name = String(item?.name || '').trim();
    map.set(date, { date, name });
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function hkDateInfo(d = new Date()) {
  const at = d instanceof Date ? d : new Date(d);
  const ymd = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Hong_Kong',
    weekday: 'short',
  }).format(at);
  const isWeekend = weekday === 'Sat' || weekday === 'Sun';
  return { ymd, weekday, isWeekend };
}

async function getSystemSettingsInternal() {
  await metaCol().updateOne(
    { _id: SYSTEM_SETTINGS_ID },
    { $setOnInsert: { _id: SYSTEM_SETTINGS_ID, holidays: [] } },
    { upsert: true }
  );
  const doc = await metaCol().findOne({ _id: SYSTEM_SETTINGS_ID });
  return {
    holidays: normalizeHolidays(doc?.holidays),
    shiftPeriods: normalizeShiftPeriods(doc?.shiftPeriods),
    memberDiscounts: normalizeMemberDiscounts(doc?.memberDiscounts),
  };
}

function normalizeShiftPeriods(raw) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const label = String(item?.label || item || '').trim().slice(0, 40);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    out.push({ label });
    if (out.length >= 40) break;
  }
  return out;
}

async function holidayDatesNow() {
  if (Date.now() - holidayDatesCache.ms < 4000) return holidayDatesCache.dates;
  const settings = await getSystemSettingsInternal();
  const dates = settings.holidays.map((h) => h.date);
  holidayDatesCache = { ms: Date.now(), dates };
  return dates;
}

const DEFAULT_MEMBER_DISCOUNTS = {
  normal: 0.95,
  vip: 0.85,
  coach: 0.85,
  senior: 0.75,
  seniorRed: 0.85,
  birthday: 0.75,
};
let memberDiscountCache = { ...DEFAULT_MEMBER_DISCOUNTS };

function clampDiscountRate(raw, fallback) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0.1 || n > 1) return fallback;
  return Math.round(n * 1000) / 1000;
}

function normalizeMemberDiscounts(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const d = DEFAULT_MEMBER_DISCOUNTS;
  const next = {
    normal: clampDiscountRate(src.normal, d.normal),
    vip: clampDiscountRate(src.vip, d.vip),
    coach: clampDiscountRate(src.coach, d.coach),
    senior: clampDiscountRate(src.senior, d.senior),
    seniorRed: clampDiscountRate(src.seniorRed, d.seniorRed),
    birthday: clampDiscountRate(src.birthday, d.birthday),
  };
  memberDiscountCache = next;
  return next;
}

export const MEMBER_LEVELS = [
  { id: '新會員', label: '新會員', note: '原價，無會員折扣；生日當日及其前後 3 日 75 折' },
  { id: '普通會員', label: '普通會員', note: '購買 95 折；生日當日及其前後 3 日 75 折' },
  { id: '尊貴會員', label: '尊貴會員', note: '購買 85 折；生日當日及其前後 3 日 75 折' },
  { id: '教練會員', label: '教練會員', note: '購買 85 折；生日當日及其前後 3 日 75 折' },
  { id: '長者會員', label: '長者會員', note: '平日 75 折，星期六日及紅日 85 折；生日當日及其前後 3 日 75 折' },
];
const MEMBER_LEVEL_IDS = new Set(MEMBER_LEVELS.map((x) => x.id));

function daysInMonthUtc(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isBirthdayWindow(birthDay, birthMonth, at = new Date()) {
  const day = Number(birthDay);
  const month = Number(birthMonth);
  if (!Number.isInteger(day) || !Number.isInteger(month)) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const info = hkDateInfo(at);
  const [y, m, d] = info.ymd.split('-').map(Number);
  const todayUtc = Date.UTC(y, m - 1, d);
  const dayMs = 86400000;
  for (const year of [y - 1, y, y + 1]) {
    const clamped = Math.min(day, daysInMonthUtc(year, month));
    const bdayUtc = Date.UTC(year, month - 1, clamped);
    if (Math.abs(Math.round((todayUtc - bdayUtc) / dayMs)) <= 3) return true;
  }
  return false;
}

export function memberPricingFor(level, { holidayDates = [], at = new Date(), birthDay, birthMonth } = {}) {
  const lv = normalizeMemberLevel(level);
  const info = hkDateInfo(at);
  const isRedDay = info.isWeekend || (holidayDates || []).includes(info.ymd);
  let rate = 1;
  let fold = '原價';
  const rates = memberDiscountCache;
  if (lv === '普通會員') {
    rate = rates.normal;
    fold = discountFoldFromRate(rate);
  } else if (lv === '尊貴會員') {
    rate = rates.vip;
    fold = discountFoldFromRate(rate);
  } else if (lv === '教練會員') {
    rate = rates.coach;
    fold = discountFoldFromRate(rate);
  } else if (lv === '長者會員') {
    if (isRedDay) {
      rate = rates.seniorRed;
      fold = `${discountFoldFromRate(rate)}（星期六日／紅日）`;
    } else {
      rate = rates.senior;
      fold = `${discountFoldFromRate(rate)}（平日）`;
    }
  }
  const birthday = isBirthdayWindow(birthDay, birthMonth, at);
  if (birthday && rate > rates.birthday) {
    rate = rates.birthday;
    fold = `${discountFoldFromRate(rate)}（生日優惠）`;
  } else if (birthday) {
    fold = fold.includes('生日') ? fold : `${fold}／生日優惠`;
  }
  return {
    level: lv,
    rate,
    fold,
    isRedDay,
    isWeekend: info.isWeekend,
    isBirthday: birthday,
    date: info.ymd,
  };
}

export async function getSystemSettings(user) {
  await connectMongo();
  const me = publicUser(user);
  if (!me?.id) throw new Error('未登入');
  const settings = await getSystemSettingsInternal();
  return {
    settings,
    levels: MEMBER_LEVELS,
    memberDiscounts: settings.memberDiscounts,
    canEdit: posCanManageCatalog(me),
    today: memberPricingFor('長者會員', { holidayDates: settings.holidays.map((h) => h.date) }),
  };
}

export async function updateSystemSettings(user, input = {}) {
  await connectMongo();
  const touchesHolidays = input.holidays != null;
  const touchesShifts = input.shiftPeriods != null;
  const touchesDiscounts = input.memberDiscounts != null;
  if (!touchesHolidays && !touchesShifts && !touchesDiscounts) throw new Error('沒有要更新的設定');
  if ((touchesHolidays || touchesDiscounts) && !posCanManageCatalog(user)) throw new Error('只有管理員／主管可修改系統設置');
  if (touchesShifts && !canEditRoster(user)) throw new Error('只有經理、主管或系統管理員可以設定時間段');
  const me = publicUser(user);
  const current = await getSystemSettingsInternal();
  const holidays = touchesHolidays ? normalizeHolidays(input.holidays) : current.holidays;
  const shiftPeriods = touchesShifts ? normalizeShiftPeriods(input.shiftPeriods) : current.shiftPeriods;
  const memberDiscounts = touchesDiscounts ? normalizeMemberDiscounts(input.memberDiscounts) : current.memberDiscounts;
  const time = formatHkDateTime();
  await metaCol().updateOne(
    { _id: SYSTEM_SETTINGS_ID },
    {
      $set: {
        holidays,
        shiftPeriods,
        memberDiscounts,
        updatedAt: time,
        updatedAtMs: Date.now(),
        updatedBy: String(me.id),
      },
      $setOnInsert: { _id: SYSTEM_SETTINGS_ID },
    },
    { upsert: true }
  );
  holidayDatesCache = { ms: 0, dates: [] };
  await appendModuleLog({
    module: 'settings',
    time,
    action: touchesDiscounts ? '更新會員折扣' : (touchesShifts && !touchesHolidays ? '更新更表時間段' : '更新紅日假期'),
    detail: touchesDiscounts
      ? `普通 ${memberDiscounts.normal}｜尊貴 ${memberDiscounts.vip}｜教練 ${memberDiscounts.coach}｜長者平日 ${memberDiscounts.senior}｜長者紅日 ${memberDiscounts.seniorRed}｜生日 ${memberDiscounts.birthday}`
      : (touchesShifts && !touchesHolidays ? `共 ${shiftPeriods.length} 段` : `共 ${holidays.length} 日`),
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });
  return getSystemSettings(me);
}

export async function addPosSellablesBatch(user, input = {}) {
  await connectMongo();
  await ensurePosReady();
  if (!posCanManageCatalog(user)) throw new Error('只有管理員／主管可批次加入可售');
  const rows = Array.isArray(input.items) ? input.items : [];
  if (!rows.length) throw new Error('請選擇至少一項');
  const added = [];
  const errors = [];
  for (const row of rows) {
    try {
      const r = await addPosSellable(user, {
        transferProductId: row.transferProductId,
        size: row.size,
        price: row.price != null && row.price !== '' ? row.price : input.defaultPrice,
        sku: row.sku,
        name: row.name,
      });
      added.push(r.product);
    } catch (e) {
      errors.push({
        transferProductId: row.transferProductId,
        size: row.size,
        error: String(e.message || e),
      });
    }
  }
  return { added, errors, addedCount: added.length, errorCount: errors.length };
}

export async function adjustPosProductsBatch(user, input = {}) {
  await connectMongo();
  await ensurePosReady();
  if (!posCanManageCatalog(user)) throw new Error('只有管理員／主管可批次調整');
  const ids = Array.isArray(input.ids) ? input.ids.map(String).filter(Boolean) : [];
  if (!ids.length) throw new Error('請選擇商品');
  const patch = {};
  if (input.price != null && input.price !== '') patch.price = input.price;
  if (input.active != null) patch.active = input.active;
  if (!Object.keys(patch).length) throw new Error('請指定售價或上下架');
  const updated = [];
  const errors = [];
  for (const id of ids) {
    try {
      updated.push(await adjustPosProduct(user, id, patch));
    } catch (e) {
      errors.push({ id, error: String(e.message || e) });
    }
  }
  return { updated, errors, updatedCount: updated.length, errorCount: errors.length };
}

export async function resetPosDemo(user) {
  await connectMongo();
  if (!posIsSystemAdmin(user)) throw new Error('只有系統管理員可重置 POS');
  await ensurePosIndexes();
  await ensureMembersReady();
  await posProductsCol().deleteMany({});
  await posTransactionsCol().deleteMany({});
  await posDraftsCol().deleteMany({});
  await posSettlementsCol().deleteMany({ isSample: true });
  await membersCol().deleteMany({ isSample: true });
  await memberPointsCol().deleteMany({ isSample: true });
  await posMetaCol().replaceOne({ _id: 'main' }, { _id: 'main', seq: 1000 }, { upsert: true });
  await posMetaCol().deleteOne({ _id: 'samples' });
  const me = publicUser(user);
  await appendModuleLog({
    module: 'pos',
    time: formatHkDateTime(),
    action: '重置雲端 POS',
    detail: '清空可售目錄與交易，並重新載入示範資料（不改調動庫存）',
    userId: me?.id,
    userName: me?.name || me?.login,
    user: me?.name || me?.login,
  });
  const seeded = await seedPosSamples(user, { force: true });
  invalidatePosCatalogCache();
  posCatalogSynced = false;
  return { ok: true, seeded };
}

/* ═══════════ 雲端會員＋積分 ═══════════ */
function membersCol() {
  return db.collection('pos_members');
}
function memberPointsCol() {
  return db.collection('pos_member_points');
}
let membersReadyPromise = null;
async function ensureMembersReady() {
  if (!membersReadyPromise) {
    membersReadyPromise = ensureMembersReadyOnce().catch((err) => {
      membersReadyPromise = null;
      throw err;
    });
  }
  return membersReadyPromise;
}
async function ensureMembersReadyOnce() {
  await membersCol().createIndex({ phone: 1 }, { unique: true });
  try {
    await membersCol().createIndex({ id: 1 }, { unique: true });
  } catch (e) {
    console.warn('pos_members unique id index:', e.message || e);
  }
  await membersCol().createIndex({ memberNo: 1 });
  await membersCol().createIndex({ name: 1 });
  await membersCol().createIndex({ id: 1, name: 1 });
  await membersCol().createIndex({ active: 1, id: 1, name: 1 });
  await membersCol().createIndex({ active: 1, updatedAtMs: -1 });
  await memberPointsCol().createIndex({ memberId: 1, createdAtMs: -1 });
  await memberPointsCol().createIndex({ id: 1 }, { unique: true });
  await membersCol().createIndex({ referrerId: 1 });
  await membersCol().updateMany({ points: { $exists: false } }, { $set: { points: 0 } });
  await membersCol().updateMany(
    { source: 'excel-import', level: { $in: ['VIP 會員', 'VIP', 'vip'] } },
    { $set: { level: '尊貴會員' } }
  );
  await membersCol().updateMany(
    { source: 'excel-import', level: { $in: ['一般會員', ''] } },
    { $set: { level: '新會員' } }
  );
  await membersCol().updateMany({ level: '一般會員' }, { $set: { level: '普通會員' } });
  await membersCol().updateMany({ level: { $in: ['VIP 會員', 'VIP', 'vip'] } }, { $set: { level: '尊貴會員' } });
}
function memberLevelFilter(level) {
  const id = String(level || '').trim();
  if (!id || id === 'all') return null;
  if (id === '尊貴會員') return { level: { $in: ['尊貴會員', 'VIP 會員', 'VIP', 'vip'] } };
  if (id === '普通會員') return { level: { $in: ['普通會員', '一般會員'] } };
  if (id === '新會員') return { level: { $in: ['新會員', ''] } };
  return { level: id };
}
const MEMBER_LIST_PROJECTION = {
  id: 1,
  memberNo: 1,
  name: 1,
  phone: 1,
  level: 1,
  points: 1,
  active: 1,
  referrerId: 1,
  referrerName: 1,
  referrerPhone: 1,
  referrer: 1,
};
function stripMember(doc, ctx = {}) {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  if (rest.points == null) rest.points = 0;
  rest.level = normalizeMemberLevel(rest.level);
  if (!rest.memberNo) rest.memberNo = isSequentialMemberId(rest.id) ? rest.id : '';
  rest.pricing = memberPricingFor(rest.level, {
    holidayDates: ctx.holidayDates || [],
    at: ctx.at || new Date(),
    birthDay: rest.birthDay,
    birthMonth: rest.birthMonth,
  });
  rest.referrerId = String(rest.referrerId || '').trim();
  rest.referrerName = String(rest.referrerName || rest.referrer || '').trim();
  rest.referrerPhone = String(rest.referrerPhone || '').trim();
  if (Array.isArray(ctx.referredMembers)) rest.referredMembers = ctx.referredMembers;
  return rest;
}

function compactReferredMember(doc, ctx = {}) {
  const m = stripMember(doc, ctx);
  if (!m) return null;
  return {
    id: m.id,
    memberNo: m.memberNo || m.id,
    name: m.name || '',
    phone: m.phone || '',
    points: Number(m.points) || 0,
    active: m.active !== false,
    createdAt: m.createdAt || '',
  };
}

async function listReferredMembers(referrerId) {
  const id = String(referrerId || '').trim();
  if (!id) return [];
  const docs = await membersCol()
    .find({ referrerId: id })
    .sort({ createdAtMs: -1, id: 1 })
    .limit(500)
    .toArray();
  const holidayDates = await holidayDatesNow();
  const at = new Date();
  return docs.map((d) => compactReferredMember(d, { holidayDates, at })).filter(Boolean);
}

async function resolveReferrerDoc(raw, { excludeId } = {}) {
  const q = String(raw || '').trim();
  if (!q) return null;
  const doc = await findMemberDoc(q);
  if (!doc) throw new Error('找不到介紹人：請輸入已登記會員的電話或會員編號');
  const id = String(doc.id || doc.memberNo || doc._id || '').trim();
  if (excludeId && id && String(excludeId) === id) throw new Error('不可將自己設為介紹人');
  if (doc.active === false) throw new Error('介紹人會員已停用');
  return doc;
}

function referrerFieldsFromDoc(doc) {
  if (!doc) return { referrerId: '', referrerName: '', referrerPhone: '' };
  return {
    referrerId: String(doc.id || doc.memberNo || doc._id || '').trim(),
    referrerName: String(doc.name || '').trim(),
    referrerPhone: String(doc.phone || '').trim(),
  };
}
function normalizeMemberLevel(raw) {
  const s = String(raw || '').trim();
  if (MEMBER_LEVEL_IDS.has(s)) return s;
  const key = s.toLowerCase();
  if (key === 'new' || s === '新會員') return '新會員';
  if (key === 'normal' || s === '一般會員' || s === '普通會員') return '普通會員';
  if (key === 'vip' || s.includes('VIP') || s.includes('vip') || s === '尊貴會員') return '尊貴會員';
  if (key === 'coach' || s.includes('教練')) return '教練會員';
  if (key === 'senior' || s.includes('長者')) return '長者會員';
  return '新會員';
}
export function formatMemberId(n) {
  const num = Number(n);
  if (!Number.isInteger(num) || num < 1 || num > 99999999) throw new Error('會員編號無效');
  return String(num).padStart(8, '0');
}
function isSequentialMemberId(id) {
  return /^0\d{7}$/.test(String(id || ''));
}
async function maxSequentialMemberNum() {
  const docs = await membersCol()
    .find(
      { $or: [{ id: /^0\d{7}$/ }, { memberNo: /^0\d{7}$/ }, { _id: /^0\d{7}$/ }] },
      { projection: { id: 1, memberNo: 1, _id: 1 } }
    )
    .toArray();
  let max = 0;
  for (const d of docs) {
    for (const v of [d.id, d.memberNo, d._id]) {
      if (!isSequentialMemberId(v)) continue;
      const n = parseInt(String(v), 10);
      if (n > max) max = n;
    }
  }
  return max;
}
async function allocateNextMemberId() {
  for (let attempt = 0; attempt < 30; attempt++) {
    const next = formatMemberId((await maxSequentialMemberNum()) + 1);
    const clash = await membersCol().findOne({ $or: [{ _id: next }, { id: next }, { memberNo: next }] });
    if (!clash) return next;
  }
  throw new Error('無法分配會員編號');
}
function pointsFromAmount(amount) {
  const n = Number(amount);
  if (!isFinite(n) || n <= 0) return 0;
  return Math.round(n * 0.05);
}
async function findMemberDoc(idOrPhone) {
  const raw = String(idOrPhone || '').trim();
  if (!raw) return null;
  const phoneKey = normalizeMemberPhone(raw);
  const or = [{ id: raw }, { phone: raw }, { _id: raw }, { memberNo: raw }];
  if (phoneKey && phoneKey !== raw) {
    or.push({ id: phoneKey }, { phone: phoneKey }, { _id: phoneKey });
  }
  return membersCol().findOne({ $or: or });
}
function stripPointLedger(doc) {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return rest;
}

/** 直接介紹人獎勵：與消費人相同，按實收 5%（見結帳 earn）。 */
const REFERRAL_DIRECT_RATE = 0.05;
/**
 * 間接介紹人（第二層起，例如 A←B←C 的 A）暫用此比例。
 * 之後要改 A 從 C 拿多少，只改這裡即可。
 */
const REFERRAL_INDIRECT_RATE = 0.05;

/** delta>0 加分；delta<0 扣分（不足則扣至 0） */
async function applyMemberPoints({
  memberId,
  delta,
  type,
  reason,
  actor,
  posTransactionId,
  posOrderNo,
  returnId,
  amountBase,
  skipReferral,
  sourceMemberId,
  sourceMemberName,
} = {}) {
  const member = await findMemberDoc(memberId);
  if (!member) throw new Error('找不到會員');
  const want = Number(delta) || 0;
  if (!Number.isInteger(want) || want === 0) throw new Error('積分變動無效');
  const before = Math.max(0, Number(member.points) || 0);
  let actual = want;
  let clamped = false;
  if (want < 0 && before + want < 0) {
    actual = -before;
    clamped = true;
  }
  if (actual === 0 && want < 0) {
    // 已是 0，仍記一筆扣至零（若想扣但無分）
    clamped = true;
  }
  const after = before + actual;
  const now = new Date();
  const time = formatHkDateTime(now);
  await membersCol().updateOne(
    { _id: member._id },
    {
      $set: {
        points: after,
        updatedAt: time,
        updatedAtMs: now.getTime(),
      },
    }
  );
  const lid = `pt_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
  const entry = {
    _id: lid,
    id: lid,
    memberId: String(member.id || member.phone),
    memberPhone: member.phone,
    memberName: member.name || '',
    delta: actual,
    requestedDelta: want,
    balanceBefore: before,
    balanceAfter: after,
    clamped,
    type,
    reason: String(reason || '').trim(),
    amountBase: amountBase != null ? Number(amountBase) : null,
    posTransactionId: posTransactionId || '',
    posOrderNo: posOrderNo || '',
    returnId: returnId || '',
    createdAt: time,
    createdAtMs: now.getTime(),
    createdBy: String(actor?.id || ''),
    createdByName: actor?.name || actor?.login || '',
    sourceMemberId: sourceMemberId ? String(sourceMemberId) : '',
    sourceMemberName: sourceMemberName ? String(sourceMemberName) : '',
  };
  await memberPointsCol().insertOne(entry);
  let referral = null;
  // 被介紹人消費：本人與介紹鏈各得獎勵（整數分）。直接介紹人 5%；再上一層暫同 5%（REFERRAL_INDIRECT_RATE，之後可改）。退貨／換貨扣回時同步扣回。
  if (!skipReferral && (type === 'earn' || type === 'return')) {
    const selfId = String(member.id || member.memberNo || member._id || '').trim();
    const pairPoints = type === 'earn' ? actual : Math.abs(Number(want) || 0);
    const amountLabel = amountBase != null && amountBase !== '' ? `$${amountBase}` : '';
    const sourceName = member.name || selfId;
    const visited = new Set([selfId].filter(Boolean));
    let currentId = String(member.referrerId || '').trim();
    let level = 1;
    const maxDepth = 20;
    while (currentId && !visited.has(currentId) && level <= maxDepth && pairPoints > 0) {
      visited.add(currentId);
      // 直接介紹人：與消費人相同 5% 積分；間接（第二層起）：暫用 REFERRAL_INDIRECT_RATE（預設同 5%）
      let award = pairPoints;
      let rateLabel = '5%';
      if (level >= 2) {
        const base = Number(amountBase);
        if (Number.isFinite(base) && base > 0) {
          award = Math.max(0, Math.round(base * REFERRAL_INDIRECT_RATE));
        } else {
          award = Math.max(0, Math.round(pairPoints * (REFERRAL_INDIRECT_RATE / REFERRAL_DIRECT_RATE)));
        }
        rateLabel = `${Math.round(REFERRAL_INDIRECT_RATE * 1000) / 10}%`;
      }
      if (!award) {
        currentId = '';
        break;
      }
      try {
        const awarded = await applyMemberPoints({
          memberId: currentId,
          delta: type === 'earn' ? award : -award,
          type: type === 'earn' ? 'referral_earn' : 'referral_return',
          reason: type === 'earn'
            ? `介紹獎勵${level > 1 ? `（第${level}層）` : ''}｜${sourceName}｜實收${amountLabel}×${rateLabel}`
            : `介紹獎勵扣回${level > 1 ? `（第${level}層）` : ''}｜${sourceName}｜實收${amountLabel}×${rateLabel}`,
          actor,
          posTransactionId,
          posOrderNo,
          returnId,
          amountBase,
          skipReferral: true,
          sourceMemberId: selfId,
          sourceMemberName: member.name || '',
        });
        if (!referral) referral = awarded;
        const nextDoc = await findMemberDoc(currentId);
        currentId = String(nextDoc?.referrerId || '').trim();
        level += 1;
      } catch (e) {
        console.warn('POS referral points skipped:', e.message || e);
        break;
      }
    }
  }
  return {
    member: stripMember({ ...member, points: after }),
    entry: stripPointLedger(entry),
    clamped,
    actualDelta: actual,
    referral,
  };
}

export async function listMembers(user, { q, includeInactive, page, pageSize, level, status } = {}) {
  await connectMongo();
  await ensureMembersReady();
  const filter = {};
  const statusKey = String(status || '').trim();
  if (statusKey === 'active') filter.active = { $ne: false };
  else if (statusKey === 'inactive') filter.active = false;
  else if (!includeInactive) filter.active = { $ne: false };
  const levelFilter = memberLevelFilter(level);
  if (levelFilter) Object.assign(filter, levelFilter);
  const kw = String(q || '').trim();
  if (kw) {
    const phone = normalizeMemberPhone(kw);
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { name: { $regex: escaped, $options: 'i' } },
      { id: kw },
      { memberNo: kw },
      { phone: phone || kw },
      { email: { $regex: escaped, $options: 'i' } },
      { remark: { $regex: escaped, $options: 'i' } },
    ];
  }
  const paged = page != null && page !== '' || pageSize != null && pageSize !== '';
  const size = Math.min(100, Math.max(1, Number(pageSize) || 50));
  const pageNum = Math.max(1, Number(page) || 1);
  const query = membersCol().find(filter).sort({ id: 1, name: 1 });
  if (paged) query.project(MEMBER_LIST_PROJECTION).skip((pageNum - 1) * size).limit(size);
  else query.limit(10000);
  const [total, docs] = await Promise.all([
    paged ? membersCol().countDocuments(filter) : Promise.resolve(0),
    query.toArray(),
  ]);
  const holidayDates = await holidayDatesNow();
  const at = new Date();
  return {
    members: docs.map((d) => stripMember(d, { holidayDates, at })),
    total: paged ? total : docs.length,
    page: paged ? pageNum : 1,
    pageSize: paged ? size : docs.length,
    canEdit: posCanManageCatalog(user),
    levels: MEMBER_LEVELS,
  };
}

export async function listMemberPoints(user, id) {
  await connectMongo();
  await ensureMembersReady();
  const me = publicUser(user);
  if (!me?.id) throw new Error('未登入');
  const member = await findMemberDoc(id);
  if (!member) throw new Error('找不到會員');
  const memberIds = [member.id, member.memberNo, member.phone, member._id]
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  const docs = await memberPointsCol()
    .find({ memberId: { $in: [...new Set(memberIds)] } })
    .sort({ createdAtMs: -1 })
    .limit(200)
    .toArray();
  const holidayDates = await holidayDatesNow();
  const referredMembers = await listReferredMembers(String(member.id || member.memberNo || ''));
  return {
    member: stripMember(member, { holidayDates, at: new Date(), referredMembers }),
    ledger: docs.map(stripPointLedger),
    referredMembers,
    canEdit: posCanManageCatalog(user),
  };
}

export async function addReferredMember(user, referrerId, query) {
  await connectMongo();
  await ensureMembersReady();
  const me = publicUser(user);
  if (!me?.id) throw new Error('未登入');
  const referrer = await findMemberDoc(referrerId);
  if (!referrer) throw new Error('找不到會員');
  const q = String(query || '').trim();
  if (!q) throw new Error('請輸入電話或會員編號');
  const referred = await findMemberDoc(q);
  if (!referred) throw new Error('找不到會員：請輸入已登記的電話或會員編號');
  const rid = String(referrer.id || referrer.memberNo || referrer._id || '').trim();
  const tid = String(referred.id || referred.memberNo || referred._id || '').trim();
  if (!rid || !tid) throw new Error('會員編號無效');
  if (rid === tid) throw new Error('不可將自己加入介紹名單');
  if (String(referrer.referrerId || '').trim() === tid) throw new Error('不可互相介紹');
  if (referred.active === false) throw new Error('該會員已停用');
  const already = String(referred.referrerId || '').trim();
  if (already === rid) throw new Error('此會員已在介紹名單中');
  const fields = referrerFieldsFromDoc(referrer);
  const time = formatHkDateTime();
  await membersCol().updateOne(
    { _id: referred._id },
    {
      $set: {
        ...fields,
        referrer: fields.referrerName,
        updatedAt: time,
        updatedAtMs: Date.now(),
        updatedBy: String(me.id),
      },
    }
  );
  await appendModuleLog({
    module: 'pos',
    time,
    action: '加入介紹名單',
    detail: `${referrer.name || rid}｜←｜${referred.name || tid}｜${referred.phone || q}`,
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });
  const holidayDates = await holidayDatesNow();
  const updated = await membersCol().findOne({ _id: referred._id });
  return {
    referred: compactReferredMember(updated, { holidayDates, at: new Date() }),
    referredMembers: await listReferredMembers(rid),
    replaced: !!already,
  };
}

export async function lookupMember(user, q) {
  await connectMongo();
  await ensureMembersReady();
  const me = publicUser(user);
  if (!me?.id) throw new Error('未登入');
  const raw = String(q || '').trim();
  if (!raw) return { member: null };
  const doc = await findMemberDoc(raw);
  if (!doc) return { member: null };
  const holidayDates = await holidayDatesNow();
  return { member: stripMember(doc, { holidayDates, at: new Date() }) };
}

export async function getMember(user, id) {
  await connectMongo();
  await ensureMembersReady();
  const me = publicUser(user);
  if (!me?.id) throw new Error('未登入');
  const member = await findMemberDoc(id);
  if (!member) throw new Error('找不到會員');
  const holidayDates = await holidayDatesNow();
  const referredMembers = await listReferredMembers(String(member.id || member.memberNo || ''));
  return {
    member: stripMember(member, { holidayDates, at: new Date(), referredMembers }),
    referredMembers,
    canEdit: posCanManageCatalog(user),
  };
}

export async function adjustMemberPoints(user, id, input = {}) {
  await connectMongo();
  await ensureMembersReady();
  const me = publicUser(user);
  if (!me?.id) throw new Error('未登入');
  const delta = Number(input.delta);
  if (!Number.isInteger(delta) || delta === 0) throw new Error('請輸入非零整數積分（可正可負）');
  const reason = String(input.reason || '').trim();
  if (!reason) throw new Error('請填寫調分原因');
  const result = await applyMemberPoints({
    memberId: id,
    delta,
    type: 'adjust',
    reason,
    actor: me,
  });
  await appendModuleLog({
    module: 'pos',
    time: result.entry.createdAt,
    action: '手動調分',
    detail: `${result.member.name}｜${result.member.phone}｜${delta > 0 ? '+' : ''}${delta}｜${reason}`,
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });
  return result;
}

function birthFieldsFromInput(input = {}, existing = {}) {
  let birthDate = input.birthDate != null ? String(input.birthDate).trim() : String(existing.birthDate || '');
  let birthDay = input.birthDay != null ? String(input.birthDay).trim() : String(existing.birthDay || '');
  let birthMonth = input.birthMonth != null ? String(input.birthMonth).trim() : String(existing.birthMonth || '');
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  if (iso) {
    birthMonth = String(Number(iso[2]));
    birthDay = String(Number(iso[3]));
  } else {
    birthDate = '';
  }
  return { birthDate, birthDay, birthMonth };
}

export async function createMember(user, input = {}) {
  await connectMongo();
  await ensureMembersReady();
  const me = publicUser(user);
  if (!me?.id) throw new Error('未登入');
  const name = String(input.name || '').trim();
  if (!name) throw new Error('請填寫姓名');
  const phone = normalizeMemberPhone(input.phone);
  if (!phone) throw new Error('請填寫有效電話（至少 8 位數字，可長於 8 位）');
  const existing = await membersCol().findOne({ phone });
  if (existing) throw new Error('此電話已登記為會員：' + (existing.name || phone));
  const memberId = await allocateNextMemberId();
  const now = new Date();
  const time = formatHkDateTime(now);
  const email = String(input.email || '').trim();
  const birth = birthFieldsFromInput(input);
  const referrerRaw = String(input.referrerId || input.referrer || input.referrerQuery || '').trim();
  const referrerDoc = await resolveReferrerDoc(referrerRaw);
  const referral = referrerFieldsFromDoc(referrerDoc);
  const doc = {
    _id: memberId,
    id: memberId,
    memberNo: memberId,
    phone,
    name,
    level: normalizeMemberLevel(input.level || '新會員'),
    remark: String(input.remark || '').trim(),
    email,
    birthDate: birth.birthDate,
    birthDay: birth.birthDay,
    birthMonth: birth.birthMonth,
    ...referral,
    points: 0,
    active: true,
    createdAt: time,
    createdAtMs: now.getTime(),
    updatedAt: time,
    updatedAtMs: now.getTime(),
    createdBy: String(me.id),
    createdByName: me.name || me.login || '',
  };
  await membersCol().insertOne(doc);
  await appendModuleLog({
    module: 'pos',
    time,
    action: '新增會員',
    detail: `${memberId}｜${name}｜${phone}｜${doc.level}${referral.referrerId ? `｜介紹人 ${referral.referrerId}` : ''}`,
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });
  const holidayDates = await holidayDatesNow();
  return stripMember(doc, { holidayDates, at: now });
}

export async function updateMember(user, id, input = {}) {
  await connectMongo();
  await ensureMembersReady();
  const me = publicUser(user);
  if (!me?.id) throw new Error('未登入');
  const existing = await findMemberDoc(id);
  if (!existing) throw new Error('找不到會員');
  const $set = {
    updatedAt: formatHkDateTime(),
    updatedAtMs: Date.now(),
    updatedBy: String(me.id),
  };
  if (input.name != null) {
    const name = String(input.name).trim();
    if (!name) throw new Error('姓名不可空白');
    $set.name = name;
  }
  if (input.level != null) $set.level = normalizeMemberLevel(input.level);
  if (input.remark != null) $set.remark = String(input.remark).trim();
  if (input.email != null) $set.email = String(input.email).trim();
  if (input.birthDate != null || input.birthDay != null || input.birthMonth != null) {
    const birth = birthFieldsFromInput(input, existing);
    $set.birthDate = birth.birthDate;
    $set.birthDay = birth.birthDay;
    $set.birthMonth = birth.birthMonth;
  }
  if (input.phone != null && input.phone !== '') {
    const newPhone = normalizeMemberPhone(input.phone);
    if (!newPhone) throw new Error('新電話無效（至少 8 位數字）');
    if (newPhone !== existing.phone) {
      const clash = await membersCol().findOne({ phone: newPhone });
      if (clash && String(clash._id) !== String(existing._id)) throw new Error('新電話已被其他會員使用');
      $set.phone = newPhone;
    }
  }
  await membersCol().updateOne({ _id: existing._id }, { $set });
  if ($set.phone || $set.name) {
    await memberPointsCol().updateMany(
      { memberId: String(existing.id || existing.memberNo || existing.phone) },
      { $set: { memberPhone: $set.phone || existing.phone, memberName: $set.name || existing.name } }
    );
  }
  const updated = await membersCol().findOne({ _id: existing._id });
  await appendModuleLog({
    module: 'pos',
    time: $set.updatedAt,
    action: '編輯會員',
    detail: `${updated.name}｜${updated.phone}｜${updated.level || ''}`,
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });
  const holidayDates = await holidayDatesNow();
  return stripMember(updated, { holidayDates, at: new Date() });
}

export async function setMemberActive(user, id, active) {
  await connectMongo();
  await ensureMembersReady();
  if (!posCanManageCatalog(user)) throw new Error('只有管理員／主管可停用／啟用會員');
  const me = publicUser(user);
  const existing = await findMemberDoc(id);
  if (!existing) throw new Error('找不到會員');
  const time = formatHkDateTime();
  await membersCol().updateOne(
    { _id: existing._id },
    { $set: { active: !!active, updatedAt: time, updatedAtMs: Date.now(), updatedBy: String(me.id) } }
  );
  const updated = await membersCol().findOne({ _id: existing._id });
  await appendModuleLog({
    module: 'pos',
    time,
    action: active ? '啟用會員' : '停用會員',
    detail: `${updated.name}｜${updated.phone}`,
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });
  return stripMember(updated);
}

export async function importPosMembers(records, { actorName = 'Excel 導入', dryRun = false } = {}) {
  await connectMongo();
  await ensureMembersReady();
  const now = new Date();
  const time = formatHkDateTime(now);
  const summary = {
    total: Array.isArray(records) ? records.length : 0,
    inserted: 0,
    skippedExisting: 0,
    skippedInvalid: 0,
    startId: '',
    endId: '',
    skipped: [],
  };
  const valid = [];
  const seenPhone = new Set();
  for (const rec of records || []) {
    const name = String(rec?.name || '').trim();
    const phone = normalizeMemberPhone(rec?.phone);
    if (!name || !phone) {
      summary.skippedInvalid += 1;
      summary.skipped.push({ reason: !name ? 'missing_name' : 'invalid_phone', name, phone: rec?.phone || '' });
      continue;
    }
    if (seenPhone.has(phone)) {
      summary.skippedInvalid += 1;
      summary.skipped.push({ reason: 'duplicate_in_file', name, phone });
      continue;
    }
    seenPhone.add(phone);
    valid.push({ rec, name, phone });
  }
  const existingPhones = valid.length
    ? await membersCol()
        .find({ phone: { $in: valid.map((x) => x.phone) } }, { projection: { phone: 1, name: 1 } })
        .toArray()
    : [];
  const existingSet = new Set(existingPhones.map((d) => d.phone));
  const toInsert = [];
  for (const row of valid) {
    if (existingSet.has(row.phone)) {
      summary.skippedExisting += 1;
      summary.skipped.push({ reason: 'existing_phone', name: row.name, phone: row.phone });
      continue;
    }
    toInsert.push(row);
  }
  const startNum = (await maxSequentialMemberNum()) + 1;
  const docs = [];
  const ledgers = [];
  toInsert.forEach((row, i) => {
    const memberId = formatMemberId(startNum + i);
    const rec = row.rec || {};
    const points = Math.max(0, Math.floor(Number(rec.points) || 0));
    const email = String(rec.email || '').trim();
    const birthDay = String(rec.birthDay || '').trim();
    const birthMonth = String(rec.birthMonth || '').trim();
    const referrer = String(rec.referrer || '').trim();
    const customerGroup = String(rec.customerGroup || '').trim();
    const balance = Number(rec.balance);
    const remark = String(rec.remark || '').trim();
    const doc = {
      _id: memberId,
      id: memberId,
      memberNo: memberId,
      phone: row.phone,
      name: row.name,
      level: normalizeMemberLevel(rec.level || customerGroup),
      remark,
      email,
      birthDay,
      birthMonth,
      referrer,
      customerGroup,
      balance: Number.isFinite(balance) ? balance : 0,
      points,
      active: true,
      source: 'excel-import',
      createdAt: time,
      createdAtMs: now.getTime(),
      updatedAt: time,
      updatedAtMs: now.getTime(),
      createdBy: 'import',
      createdByName: actorName,
    };
    docs.push(doc);
    if (points > 0) {
      const lid = `pt_import_${memberId}`;
      ledgers.push({
        _id: lid,
        id: lid,
        memberId,
        memberPhone: row.phone,
        memberName: row.name,
        delta: points,
        requestedDelta: points,
        balanceBefore: 0,
        balanceAfter: points,
        clamped: false,
        type: 'adjust',
        reason: '舊系統導入',
        amountBase: null,
        posTransactionId: '',
        posOrderNo: '',
        returnId: '',
        createdAt: time,
        createdAtMs: now.getTime(),
        createdBy: 'import',
        createdByName: actorName,
      });
    }
  });
  summary.inserted = docs.length;
  if (docs.length) {
    summary.startId = docs[0].id;
    summary.endId = docs[docs.length - 1].id;
  }
  if (dryRun) return summary;
  const chunk = 250;
  for (let i = 0; i < docs.length; i += chunk) {
    await membersCol().insertMany(docs.slice(i, i + chunk), { ordered: true });
  }
  for (let i = 0; i < ledgers.length; i += chunk) {
    try {
      await memberPointsCol().insertMany(ledgers.slice(i, i + chunk), { ordered: false });
    } catch (e) {
      if (e?.code !== 11000) throw e;
    }
  }
  await appendModuleLog({
    module: 'pos',
    time,
    action: '導入會員',
    detail: `${summary.startId || '—'}–${summary.endId || '—'}｜新增 ${summary.inserted}｜略過已存在 ${summary.skippedExisting}｜無效 ${summary.skippedInvalid}`,
    userId: 'import',
    userName: actorName,
    user: actorName,
  });
  return summary;
}

function stripPosDraft(doc) {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return rest;
}

function normalizeDraftItems(itemsIn) {
  const items = [];
  for (const raw of Array.isArray(itemsIn) ? itemsIn : []) {
    const productId = String(raw.productId || '').trim();
    const qty = Number(raw.qty);
    if (!productId || !Number.isInteger(qty) || qty <= 0) continue;
    items.push({
      productId,
      name: String(raw.name || ''),
      sku: String(raw.sku || ''),
      size: String(raw.size || ''),
      unitPrice: Math.round((Number(raw.unitPrice) || 0) * 100) / 100,
      qty,
    });
  }
  return items;
}

export async function listPosDrafts(user, query = {}) {
  await connectMongo();
  await ensurePosReady();
  const me = publicUser(user);
  if (!me) throw new Error('未登入');
  const stores = posUserStores(me);
  const store = String(query.store || stores[0] || '').trim();
  if (!POS_STORES.includes(store)) throw new Error('店舖無效');
  if (!posCanAccessStore(me, store)) throw new Error('無權查看此店舖草稿');
  const docs = await posDraftsCol().find({ store }).sort({ updatedAtMs: -1 }).limit(100).toArray();
  return {
    store,
    drafts: docs.map(stripPosDraft),
    canManage: posCanManageCatalog(me),
    me: { id: String(me.id), name: me.name || me.login || '' },
  };
}

export async function savePosDraft(user, payload = {}) {
  await connectMongo();
  await ensurePosReady();
  const me = publicUser(user);
  if (!me) throw new Error('未登入');
  const store = String(payload.store || '').trim();
  if (!POS_STORES.includes(store)) throw new Error('店舖無效');
  if (!posCanAccessStore(me, store)) throw new Error('無權在此店舖保存草稿');
  const items = normalizeDraftItems(payload.items);
  if (!items.length) throw new Error('購物車是空的，無法保存草稿');
  const label = String(payload.label || payload.title || payload.memberName || '').trim();
  const remark = String(payload.remark || '').trim();
  const paymentMethod = String(payload.paymentMethod || 'cash');
  const pointsToRedeem = Math.max(0, Math.floor(Number(payload.pointsToRedeem) || 0));
  const memberId = String(payload.memberId || '').trim();
  const memberName = String(payload.memberName || '').trim();
  const memberPhone = String(payload.memberPhone || '').trim();
  const discountInput = String(payload.discountInput ?? '').trim().slice(0, 16);
  const subtotal = Math.round(items.reduce((s, it) => s + it.unitPrice * it.qty, 0) * 100) / 100;
  const itemCount = items.reduce((s, it) => s + it.qty, 0);
  const now = new Date();
  const time = formatHkDateTime(now);
  const existingId = String(payload.id || payload.draftId || '').trim();
  let id = existingId;
  let createdAt = time;
  let createdAtMs = now.getTime();
  let createdById = String(me.id);
  let createdByName = me.name || me.login || '';

  if (existingId) {
    const existing = await posDraftsCol().findOne({ id: existingId });
    if (!existing) throw new Error('找不到草稿');
    if (existing.store !== store) throw new Error('不可改到其他店舖');
    const isOwner = String(existing.createdById) === String(me.id);
    if (!isOwner && !posCanManageCatalog(me)) throw new Error('只有建立者或主管可更新此草稿');
    createdAt = existing.createdAt || time;
    createdAtMs = Number(existing.createdAtMs) || createdAtMs;
    createdById = existing.createdById || createdById;
    createdByName = existing.createdByName || createdByName;
  } else {
    id = `draft_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  }

  const doc = {
    _id: id,
    id,
    store,
    label,
    remark,
    paymentMethod,
    pointsToRedeem,
    memberId,
    memberName,
    memberPhone,
    discountInput,
    items,
    subtotal,
    itemCount,
    createdAt,
    createdAtMs,
    createdById,
    createdByName,
    updatedAt: time,
    updatedAtMs: now.getTime(),
    updatedById: String(me.id),
    updatedByName: me.name || me.login || '',
  };
  await posDraftsCol().replaceOne({ _id: id }, doc, { upsert: true });
  await appendModuleLog({
    module: 'pos',
    time,
    action: existingId ? '更新收銀草稿' : '保存收銀草稿',
    detail: `${store}｜${id}｜${itemCount}件｜$${subtotal.toFixed(2)}${label ? `｜${label}` : ''}`,
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });
  return { draft: stripPosDraft(doc) };
}

export async function deletePosDraft(user, draftId) {
  await connectMongo();
  await ensurePosReady();
  const me = publicUser(user);
  if (!me) throw new Error('未登入');
  const id = String(draftId || '').trim();
  const doc = await posDraftsCol().findOne({ id });
  if (!doc) throw new Error('找不到草稿');
  if (!posCanAccessStore(me, doc.store)) throw new Error('無權操作此店舖草稿');
  const isOwner = String(doc.createdById) === String(me.id);
  if (!isOwner && !posCanManageCatalog(me)) throw new Error('只有建立者或主管可刪除此草稿');
  await posDraftsCol().deleteOne({ id });
  await appendModuleLog({
    module: 'pos',
    time: formatHkDateTime(),
    action: '刪除收銀草稿',
    detail: `${doc.store}｜${id}`,
    userId: me.id,
    userName: me.name || me.login,
    user: me.name || me.login,
  });
  return { ok: true };
}

/**
 * 為 POS 各功能植入示範資料（可售、會員、積分、交易、日結）。
 * 不改動調動庫存數量；交易為歷史樣本，不扣庫。
 */
export async function seedPosSamples(user, { force = false } = {}) {
  await connectMongo();
  await ensurePosReady();
  await ensureTransferSeed();
  await ensureMembersReady();
  await getPosPointsSettingsInternal();
  await posSettlementsCol().createIndex({ store: 1, date: 1 }, { unique: true });

  const me = publicUser(user);
  if (!me) throw new Error('未登入');

  const existingMeta = await posMetaCol().findOne({ _id: 'samples' });
  const sellableCount = await posProductsCol().countDocuments({});
  if (!force && existingMeta?.seededAt && sellableCount > 0) {
    return { ok: true, skipped: true, reason: 'already_seeded' };
  }

  if (force) {
    await posProductsCol().deleteMany({ isSample: true });
    await posTransactionsCol().deleteMany({ isSample: true });
    await membersCol().deleteMany({ isSample: true });
    await memberPointsCol().deleteMany({ isSample: true });
    await posSettlementsCol().deleteMany({ isSample: true });
  }

  const now = new Date();
  const time = formatHkDateTime(now);
  const today = hkTodayYmd();
  const dayMs = 24 * 60 * 60 * 1000;
  const ymdOffset = (daysAgo) => hkYmdFromMs(now.getTime() - daysAgo * dayMs);
  const actorName = me.name || me.login || '示範收銀';

  // —— 可售商品（掛靠調動種子貨品）——
  const sellableSpecs = [
    { id: 'sell_sample_s001_m', transferProductId: 'WS-S001', size: 'M', price: 1280, sku: 'WS-S001-M', name: '成人 2mm 防寒膠衣' },
    { id: 'sell_sample_s001_l', transferProductId: 'WS-S001', size: 'L', price: 1280, sku: 'WS-S001-L', name: '成人 2mm 防寒膠衣' },
    { id: 'sell_sample_f001_m', transferProductId: 'WS-F001', size: 'M', price: 680, sku: 'WS-F001-M', name: '成人抓毛套裝' },
    { id: 'sell_sample_f001_l', transferProductId: 'WS-F001', size: 'L', price: 680, sku: 'WS-F001-L', name: '成人抓毛套裝' },
    { id: 'sell_sample_u001_s', transferProductId: 'WS-U001', size: 'S', price: 320, sku: 'WS-U001-S', name: '成人長袖防曬衣' },
    { id: 'sell_sample_u001_m', transferProductId: 'WS-U001', size: 'M', price: 320, sku: 'WS-U001-M', name: '成人長袖防曬衣' },
  ];
  let sellablesAdded = 0;
  for (const s of sellableSpecs) {
    const tp = await transferProductsCol().findOne({
      $or: [{ _id: s.transferProductId }, { id: s.transferProductId }],
    });
    if (!tp) continue;
    const exists = await posProductsCol().findOne({
      $or: [{ id: s.id }, { transferProductId: s.transferProductId, size: s.size }],
    });
    if (exists) continue;
    await posProductsCol().insertOne({
      _id: s.id,
      id: s.id,
      transferProductId: s.transferProductId,
      name: s.name || tp.name,
      sku: s.sku,
      size: s.size,
      price: s.price,
      category: tp.category || '',
      color: tp.color || '',
      active: true,
      isSample: true,
      createdAt: time,
      updatedAt: time,
      createdBy: String(me.id),
    });
    sellablesAdded += 1;
  }
  const sellables = await posProductsCol()
    .find({ id: { $in: sellableSpecs.map((x) => x.id) } })
    .toArray();
  const bySku = new Map(sellables.map((p) => [p.sku, p]));

  // —— 會員 ——
  const memberSpecs = [
    { phone: '91110001', name: '陳志明', level: 'VIP 會員', points: 2580, remark: '示範 VIP' },
    { phone: '91110002', name: '李美玲', level: '一般會員', points: 620, remark: '示範一般會員' },
    { phone: '91110003', name: '王大偉', level: 'VIP 會員', points: 5120, remark: '示範長期客戶' },
    { phone: '91110004', name: '張小燕', level: '一般會員', points: 150, remark: '示範新會員' },
  ];
  let membersAdded = 0;
  for (const m of memberSpecs) {
    const exists = await membersCol().findOne({ phone: m.phone });
    if (exists) {
      if (force || exists.isSample) {
        await membersCol().updateOne(
          { _id: exists._id },
          {
            $set: {
              name: m.name,
              level: m.level,
              points: m.points,
              remark: m.remark,
              active: true,
              isSample: true,
              updatedAt: time,
              updatedAtMs: now.getTime(),
            },
          }
        );
      }
      continue;
    }
    await membersCol().insertOne({
      _id: m.phone,
      id: m.phone,
      phone: m.phone,
      name: m.name,
      level: m.level,
      remark: m.remark,
      points: m.points,
      active: true,
      isSample: true,
      createdAt: time,
      createdAtMs: now.getTime(),
      updatedAt: time,
      updatedAtMs: now.getTime(),
      createdBy: String(me.id),
      createdByName: actorName,
    });
    membersAdded += 1;
  }

  // —— 積分流水（樣本）——
  let pointsAdded = 0;
  const pointSamples = [
    { memberId: '91110001', delta: 500, type: 'adjust', reason: '示範：開戶贈分', daysAgo: 20 },
    { memberId: '91110001', delta: -100, type: 'redeem', reason: '示範：結帳折抵', daysAgo: 3 },
    { memberId: '91110002', delta: 200, type: 'earn', reason: '示範：消費累積', daysAgo: 5 },
    { memberId: '91110003', delta: 800, type: 'earn', reason: '示範：消費累積', daysAgo: 8 },
    { memberId: '91110004', delta: 150, type: 'adjust', reason: '示範：新會員禮', daysAgo: 2 },
  ];
  for (const [idx, p] of pointSamples.entries()) {
    const id = `pt_sample_${idx + 1}`;
    const exists = await memberPointsCol().findOne({ id });
    if (exists && !force) continue;
    if (exists) await memberPointsCol().deleteOne({ id });
    const member = await findMemberDoc(p.memberId);
    if (!member) continue;
    const atMs = now.getTime() - p.daysAgo * dayMs;
    const bal = Math.max(0, Number(member.points) || 0);
    await memberPointsCol().insertOne({
      _id: id,
      id,
      memberId: String(member.id || member.phone),
      memberPhone: member.phone,
      memberName: member.name || '',
      delta: p.delta,
      requestedDelta: p.delta,
      balanceBefore: Math.max(0, bal - p.delta),
      balanceAfter: bal,
      clamped: false,
      type: p.type,
      reason: p.reason,
      amountBase: null,
      posTransactionId: '',
      posOrderNo: '',
      isSample: true,
      createdAt: formatHkDateTime(new Date(atMs)),
      createdAtMs: atMs,
      createdBy: String(me.id),
      createdByName: actorName,
    });
    pointsAdded += 1;
  }

  // —— 交易樣本（不扣庫存）——
  function lineFromSku(sku, qty) {
    const p = bySku.get(sku);
    if (!p) return null;
    const unitPrice = Number(p.price) || 0;
    const lineTotal = Math.round(unitPrice * qty * 100) / 100;
    return {
      qty,
      name: p.name,
      sku: p.sku,
      size: p.size,
      unitPrice,
      lineTotal,
      productId: p.id,
      transferProductId: p.transferProductId,
      returnedQty: 0,
    };
  }

  const txSpecs = [
    {
      id: 'tx_sample_1',
      daysAgo: 0,
      store: '觀塘',
      paymentMethod: 'cash',
      memberPhone: '91110002',
      items: [
        ['WS-U001-M', 2],
        ['WS-F001-M', 1],
      ],
      remark: '示範：今日現金單',
    },
    {
      id: 'tx_sample_2',
      daysAgo: 0,
      store: '觀塘',
      paymentMethod: 'octopus',
      memberPhone: '91110001',
      items: [['WS-S001-M', 1]],
      remark: '示範：今日八達通＋會員',
      pointsRedeemed: 100,
    },
    {
      id: 'tx_sample_3',
      daysAgo: 1,
      store: '荔枝角',
      paymentMethod: 'credit_card',
      memberPhone: '91110003',
      items: [
        ['WS-S001-L', 1],
        ['WS-U001-S', 1],
      ],
      remark: '示範：昨日信用卡',
    },
    {
      id: 'tx_sample_4',
      daysAgo: 2,
      store: '灣仔',
      paymentMethod: 'fps',
      items: [['WS-F001-L', 2]],
      remark: '示範：FPS',
    },
    {
      id: 'tx_sample_5',
      daysAgo: 3,
      store: '屯門',
      paymentMethod: 'cash',
      memberPhone: '91110004',
      items: [['WS-U001-M', 1]],
      remark: '示範：屯門現金',
    },
    {
      id: 'tx_sample_6',
      daysAgo: 5,
      store: '觀塘',
      paymentMethod: 'credit_card',
      items: [
        ['WS-S001-M', 1],
        ['WS-F001-M', 1],
      ],
      remark: '示範：報表用歷史單',
      status: 'partial_return',
      orderStatus: '部分退貨',
      returnedSku: 'WS-F001-M',
    },
  ];

  const paymentNames = { cash: '現金', credit_card: '信用卡', octopus: '八達通', fps: 'FPS' };
  const storePrefix = { 觀塘: 'KT', 荔枝角: 'LC', 灣仔: 'WC', 屯門: 'TM' };
  let txsAdded = 0;
  for (const [idx, spec] of txSpecs.entries()) {
    const exists = await posTransactionsCol().findOne({ id: spec.id });
    if (exists && !force) continue;
    if (exists) await posTransactionsCol().deleteOne({ id: spec.id });

    const items = [];
    for (const [sku, qty] of spec.items) {
      const line = lineFromSku(sku, qty);
      if (line) items.push(line);
    }
    if (!items.length) continue;

    let subtotal = items.reduce((s, it) => s + it.lineTotal, 0);
    subtotal = Math.round(subtotal * 100) / 100;
    const pointsRedeemed = Number(spec.pointsRedeemed) || 0;
    const pointsDiscount = pointsRedeemed > 0 ? pointsRedeemed / 100 : 0;
    const orderTotal = Math.max(0, Math.round((subtotal - pointsDiscount) * 100) / 100);
    const atMs = now.getTime() - spec.daysAgo * dayMs - idx * 3600 * 1000;
    const ymd = ymdOffset(spec.daysAgo);
    const member = spec.memberPhone ? await findMemberDoc(spec.memberPhone) : null;
    const orderNo = `${storePrefix[spec.store] || 'POS'}${ymd.replace(/-/g, '')}${String(idx + 1).padStart(4, '0')}`;

    const returns = [];
    if (spec.returnedSku) {
      const line = items.find((it) => it.sku === spec.returnedSku);
      if (line) {
        line.returnedQty = 1;
        const refundAmount = line.unitPrice;
        returns.push({
          id: `ret_sample_${idx + 1}`,
          at: formatHkDateTime(new Date(atMs + 2 * 3600 * 1000)),
          atMs: atMs + 2 * 3600 * 1000,
          reason: '示範退貨',
          refundMethod: 'cash',
          refundMethodName: '現金',
          refundAmount,
          items: [{ productId: line.productId, qty: 1, name: line.name }],
        });
      }
    }

    await posTransactionsCol().insertOne({
      _id: spec.id,
      id: spec.id,
      orderNo,
      receiptNo: orderNo,
      store: spec.store,
      paymentMethod: spec.paymentMethod,
      paymentMethodName: paymentNames[spec.paymentMethod] || spec.paymentMethod,
      accountBalance: 0,
      subtotal,
      pointsRedeemed,
      pointsDiscount,
      pointsEarned: member ? Math.floor(subtotal - pointsDiscount) : 0,
      orderTotal,
      items,
      returns,
      exchanges: [],
      status: spec.status || 'completed',
      orderStatus: spec.orderStatus || '完成',
      memberId: member ? String(member.id || member.phone) : '',
      memberName: member?.name || '',
      memberPhone: member?.phone || '',
      remark: spec.remark || '',
      staffId: String(me.id),
      staffName: actorName,
      cashierName: actorName,
      isSample: true,
      createdAt: formatHkDateTime(new Date(atMs)),
      createdAtMs: atMs,
      createdBy: String(me.id),
      createdByName: actorName,
    });
    txsAdded += 1;
  }

  // —— 日結樣本：昨日觀塘「待核對」——
  let settlementsAdded = 0;
  const setDate = ymdOffset(1);
  const setId = `set_sample_觀塘_${setDate}`;
  const setExists = await posSettlementsCol().findOne({ _id: setId });
  if (!setExists || force) {
    if (setExists) await posSettlementsCol().deleteOne({ _id: setId });
    const live = await buildPosSalesSummary({ store: '觀塘', from: setDate, to: setDate });
    const cashCounted = posRound2((live.expectedCash || 0) + 20);
    await posSettlementsCol().replaceOne(
      { _id: setId },
      {
        _id: setId,
        id: setId,
        store: '觀塘',
        date: setDate,
        locked: true,
        reviewStatus: 'pending_review',
        reviewNote: '',
        reviewedAt: null,
        reviewedById: null,
        reviewedByName: null,
        snapshot: { ...live },
        cashCounted,
        cashDiff: posRound2(cashCounted - (live.expectedCash || 0)),
        remark: '示範日結：待主管核對',
        attachments: [],
        submittedAt: time,
        submittedAtMs: now.getTime(),
        submittedById: String(me.id),
        submittedByName: actorName,
        history: [
          {
            action: 'submit',
            at: time,
            atMs: now.getTime(),
            byId: String(me.id),
            byName: actorName,
            cashCounted,
            remark: '示範提交',
          },
        ],
        isSample: true,
      },
      { upsert: true }
    );
    settlementsAdded = 1;
  }

  await posMetaCol().updateOne(
    { _id: 'samples' },
    {
      $set: {
        _id: 'samples',
        seededAt: time,
        seededAtMs: now.getTime(),
        seededBy: String(me.id),
        counts: {
          sellables: sellablesAdded,
          members: membersAdded,
          points: pointsAdded,
          transactions: txsAdded,
          settlements: settlementsAdded,
        },
      },
    },
    { upsert: true }
  );

  await appendModuleLog({
    module: 'pos',
    time,
    action: '載入 POS 示範資料',
    detail: `可售+${sellablesAdded}｜會員+${membersAdded}｜交易+${txsAdded}｜日結+${settlementsAdded}`,
    userId: me.id,
    userName: actorName,
    user: actorName,
  });

  invalidatePosCatalogCache();
  return {
    ok: true,
    skipped: false,
    sellablesAdded,
    membersAdded,
    pointsAdded,
    transactionsAdded: txsAdded,
    settlementsAdded,
  };
}

export { POS_STORES };

export async function closeMongo() {
  if (client) {
    await client.close();
    client = null;
    db = null;
    bucket = null;
  }
}
