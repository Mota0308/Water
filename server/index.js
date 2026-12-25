import crypto from 'crypto';
import zlib from 'zlib';
import express from 'express';
import { renderHoldPdf } from './holdPdf.js';
import { buildRosterPdfTable, renderRosterPdf } from './rosterPdf.js';
import cors from 'cors';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import {
  mongoConfigured,
  connectMongo,
  getDaily,
  saveDaily,
  getProjectsState,
  saveProjectsState,
  getNotificationsStateForUser,
  createNotification,
  markNotificationRead,
  markNotificationUnread,
  openNotification,
  confirmNotificationRead,
  tickNotificationSegment,
  voteNotificationPoll,
  endNotification,
  toggleNotificationPin,
  filterNotificationForViewerWithRole,
  uploadFile as uploadFileMongo,
  downloadFile as downloadFileMongo,
  deleteFile as deleteFileMongo,
  loginWithPassword,
  changeOwnPassword,
  getSessionUser,
  destroySession,
  listUsersPublic,
  getRosterMonth,
  setRosterCell,
  listLeaveRequests,
  createLeaveRequest,
  decideLeaveRequest,
  listClockInsToday,
  createClockIn,
  listHolds,
  getHold,
  createHold,
  updateHoldStatus,
  deleteHold,
  createUser,
  updateUserProfile,
  canCreateEmployee,
  publicUser,
  assignPhoneToUser,
  changeUserPhone,
  isAdminAccount,
  appendModuleLog,
  listTransferInventory,
  applyTransferRequest,
  decideTransferRequest,
  listTransferOrders,
  getTransferOrder,
  createTransferProduct,
  setTransferInventoryQuantities,
  listTransferStockAdjustments,
  listTransferProducts,
  listTransferProductsPage,
  updateTransferProduct,
  deleteTransferProduct,
  listTransferProductChanges,
  TRANSFER_STORES,
  TRANSFER_CATEGORIES,
  TRANSFER_PRODUCT_ATTR_DEFS,
  getTransferProductOptions,
  addTransferProductOption,
  addTransferProductOptionsBatch,
  removeTransferProductOption,
  saveTransferProductOptions,
  listPosProducts,
  listPosProductPage,
  searchPosProducts,
  lookupPosProduct,
  listPosProductsByIds,
  getPosSession,
  listShopCatalog,
  createShopOrder,
  listShopPages,
  deleteShopPage,
  getShopPageBySlug,
  saveShopPage,
  getShopCanvasDraft,
  saveShopCanvas,
  listShopMedia,
  createShopMediaFolder,
  deleteShopMediaFolder,
  createShopMediaItem,
  deleteShopMediaItem,
  getShopMediaFileMeta,
  listPosTransactions,
  getPosTransaction,
  adjustPosProduct,
  checkoutPos,
  startPosOnlineCheckout,
  startPosAlipayHkCheckout,
  getPosOnlinePayment,
  fulfillPosOnlinePayment,
  handleAlipayHkNotify,
  returnPosTransaction,
  exchangePosTransaction,
  revisePosOrderItems,
  resetPosDemo,
  seedPosSamples,
  listPosDrafts,
  savePosDraft,
  deletePosDraft,
  getPosSalesReport,
  exportPosSalesReportCsv,
  getPosSettlement,
  submitPosSettlement,
  unlockPosSettlement,
  approvePosSettlement,
  rejectPosSettlement,
  getPosPointsSettings,
  updatePosPointsSettings,
  getSystemSettings,
  updateSystemSettings,
  listPromotions,
  listActivePromotions,
  createPromotion,
  updatePromotion,
  deletePromotion,
  listPosCatalogOptions,
  addPosSellable,
  addPosSellablesBatch,
  adjustPosProductsBatch,
  listMembers,
  lookupMember,
  getMember,
  createMember,
  updateMember,
  addReferredMember,
  setMemberActive,
  listMemberPoints,
  adjustMemberPoints,
} from './mongo.js';
import {
  driveConfigured,
  exportUsersToDrive,
  getDriveExportStatus,
  uploadFile as uploadFileDrive,
  downloadFile as downloadFileDrive,
  isDriveStorageQuotaError,
} from './drive.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const webRoot = path.join(root, 'store-web');
const SESSION_COOKIE = 'store_auth';
const SESSION_DAYS = 30;

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const text = fs.readFileSync(filePath, 'utf8');
  text.split(/\r?\n/).forEach((line) => {
    const s = line.trim();
    if (!s || s.startsWith('#')) return;
    const i = s.indexOf('=');
    if (i < 1) return;
    const key = s.slice(0, i).trim();
    let val = s.slice(i + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] == null) process.env[key] = val;
  });
}
loadEnvFile(path.join(root, '.env'));
loadEnvFile(path.join(__dirname, '.env'));

const port = Number(process.env.PORT || 8080);
const maxUploadMb = Number(process.env.MAX_UPLOAD_MB);
const uploadLimits =
  Number.isFinite(maxUploadMb) && maxUploadMb > 0
    ? { fileSize: maxUploadMb * 1024 * 1024 }
    : undefined;
const upload = multer({
  storage: multer.memoryStorage(),
  ...(uploadLimits ? { limits: uploadLimits } : {}),
});

/** Busboy 預設把檔名當 latin1，中文會變成亂碼；已是中文則原樣保留。 */
function decodeUploadFilename(name) {
  const raw = String(name || '').replace(/\0/g, '').trim();
  if (!raw) return 'upload.bin';
  if (/[\u3400-\u9fff]/.test(raw)) return raw;
  try {
    const decoded = Buffer.from(raw, 'latin1').toString('utf8');
    if (decoded && !decoded.includes('\uFFFD') && /[\u3400-\u9fff]/.test(decoded)) return decoded;
  } catch {
    /* keep raw */
  }
  return raw;
}

function driveFolderConfigured() {
  return !!(
    driveConfigured() && String(process.env.GOOGLE_DRIVE_FOLDER_ID || '').trim()
  );
}

function looksLikeMongoObjectId(id) {
  return /^[a-fA-F0-9]{24}$/.test(String(id || ''));
}

function preferDriveFileStorage() {
  return String(process.env.FILE_STORAGE || '').trim().toLowerCase() === 'google-drive';
}

function resolveFileStorageLabel() {
  if (preferDriveFileStorage() && driveFolderConfigured()) return 'google-drive';
  if (mongoConfigured()) return 'mongodb-gridfs';
  if (driveFolderConfigured()) return 'google-drive';
  return null;
}

async function uploadAppFile(opts) {
  // 暫時預設存 MongoDB；Railway 設 FILE_STORAGE=google-drive 才優先寫 Drive
  if (preferDriveFileStorage() && driveFolderConfigured()) {
    try {
      const saved = await uploadFileDrive(opts);
      return { ...saved, storage: 'google-drive' };
    } catch (e) {
      if (isDriveStorageQuotaError(e) && mongoConfigured()) {
        console.warn('[files] Drive storage quota blocked SA upload; falling back to Mongo GridFS:', e.message || e);
        const saved = await uploadFileMongo(opts);
        return { ...saved, storage: 'mongodb', driveFallback: true };
      }
      throw e;
    }
  }
  if (mongoConfigured()) {
    const saved = await uploadFileMongo(opts);
    return { ...saved, storage: 'mongodb' };
  }
  if (driveFolderConfigured()) {
    const saved = await uploadFileDrive(opts);
    return { ...saved, storage: 'google-drive' };
  }
  throw new Error('未設定檔案儲存：請設定 MongoDB（MONGODB_URI）或 Google Drive');
}

async function downloadAppFile(fileId) {
  const id = String(fileId || '').trim();
  if (!id) throw new Error('File not found');

  // 舊附件：Mongo GridFS ObjectId
  if (looksLikeMongoObjectId(id) && mongoConfigured()) {
    try {
      return await downloadFileMongo(id);
    } catch (_) {
      /* fall through to Drive */
    }
  }

  if (driveConfigured()) {
    try {
      return await downloadFileDrive(id);
    } catch (e) {
      if (looksLikeMongoObjectId(id) && mongoConfigured()) {
        return downloadFileMongo(id);
      }
      throw e;
    }
  }

  if (mongoConfigured()) {
    return downloadFileMongo(id);
  }
  throw new Error('File not found');
}

async function deleteAppFile(fileId) {
  const id = String(fileId || '').trim();
  if (!id) throw new Error('File not found');
  if (looksLikeMongoObjectId(id) && mongoConfigured()) {
    try {
      return await deleteFileMongo(id);
    } catch (e) {
      if (!driveConfigured()) throw e;
    }
  }
  // Drive 實體刪除暫不強制（服務帳戶未必有權）；引用已由前端從項目移除即可
  if (driveConfigured() && !looksLikeMongoObjectId(id)) {
    return { ok: true, id, storage: 'google-drive-ref-only' };
  }
  if (mongoConfigured()) {
    return deleteFileMongo(id);
  }
  throw new Error('File not found');
}

const app = express();
app.use(
  cors({
    origin: true,
    credentials: true,
  })
);
app.post('/api/payments/alipayhk/notify', express.urlencoded({ extended: false }), async (req, res) => {
  try {
    await handleAlipayHkNotify(req.body || {});
    res.status(200).send('SUCCESS');
  } catch (e) {
    console.error(e);
    res.status(400).send('FAIL');
  }
});

app.post('/api/payments/stripe/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  try {
    const secret = String(process.env.STRIPE_WEBHOOK_SECRET || '').trim();
    if (!secret) {
      res.status(503).json({ error: '尚未設定 STRIPE_WEBHOOK_SECRET' });
      return;
    }
    const header = String(req.headers['stripe-signature'] || '');
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body || '');
    const parts = {};
    header.split(',').forEach((piece) => {
      const i = piece.indexOf('=');
      if (i > 0) parts[piece.slice(0, i)] = piece.slice(i + 1);
    });
    const timestamp = parts.t;
    const signature = parts.v1;
    if (!timestamp || !signature) {
      res.status(400).json({ error: '簽名無效' });
      return;
    }
    if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) {
      res.status(400).json({ error: '簽名已過期' });
      return;
    }
    const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.${raw}`).digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(400).json({ error: '簽名不符' });
      return;
    }
    const event = JSON.parse(raw);
    if (event.type === 'checkout.session.completed' && event.data?.object?.payment_status === 'paid') {
      await fulfillPosOnlinePayment(event.data.object);
    }
    res.json({ received: true });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});
app.use(express.json({ limit: '8mb' }));
app.use((req, res, next) => {
  const accept = String(req.headers['accept-encoding'] || '');
  if (!accept.includes('gzip')) return next();
  const sendJson = res.json.bind(res);
  res.json = (body) => {
    const raw = Buffer.from(JSON.stringify(body));
    if (raw.length < 1024) return sendJson(body);
    zlib.gzip(raw, (err, buf) => {
      if (err || res.headersSent) return sendJson(body);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.end(buf);
    });
    return res;
  };
  next();
});

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  header.split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i < 1) return;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  });
  return out;
}

function extractToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const q = req.query?.access_token || req.query?.token;
  if (q) return String(q);
  const cookies = parseCookies(req);
  if (cookies[SESSION_COOKIE]) return cookies[SESSION_COOKIE];
  return '';
}

function setAuthCookie(res, token) {
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  const secure = process.env.NODE_ENV === 'production' || process.env.RAILWAY_ENVIRONMENT ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`
  );
}

function clearAuthCookie(res) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
}

function readPackageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    return String(pkg.version || '1.0.0');
  } catch {
    return '1.0.0';
  }
}

/** Deploy fingerprint: package version + app.js/index.html mtime (changes on each code deploy). */
function getAppVersionInfo() {
  const pkgVersion = readPackageVersion();
  const candidates = [path.join(webRoot, 'app.js'), path.join(webRoot, 'pos.js'), path.join(webRoot, 'index.html')];
  let buildId = '0';
  let builtAt = null;
  let latestMs = 0;
  for (const filePath of candidates) {
    try {
      const st = fs.statSync(filePath);
      if (st.mtimeMs > latestMs) {
        latestMs = st.mtimeMs;
        buildId = String(Math.floor(st.mtimeMs));
        builtAt = st.mtime.toISOString();
      }
    } catch {
      /* ignore missing file */
    }
  }
  return {
    version: `${pkgVersion}-${buildId}`,
    pkgVersion,
    buildId,
    builtAt,
  };
}

app.get('/api/health', async (req, res) => {
  const ver = getAppVersionInfo();
  const payload = {
    ok: true,
    configured: mongoConfigured(),
    mongoConfigured: mongoConfigured(),
    driveConfigured: driveConfigured(),
    storage: mongoConfigured() ? 'mongodb' : null,
    fileStorage: resolveFileStorageLabel(),
    drive: driveConfigured() ? 'google-drive' : null,
    db: process.env.MONGODB_DB || 'store_employee',
    auth: true,
    version: ver.version,
    buildId: ver.buildId,
    builtAt: ver.builtAt,
  };
  // ?driveProbe=1 → 不需登入的 Drive 連線檢查（不含金鑰內容）
  if (String(req.query.driveProbe || '') === '1' && driveConfigured()) {
    try {
      payload.driveProbe = await getDriveExportStatus();
    } catch (e) {
      payload.driveProbe = { ok: false, error: String(e.message || e) };
    }
  } else if (String(req.query.driveProbe || '') === '1') {
    payload.driveProbe = { ok: false, configured: false, error: 'Drive 未設定' };
  }
  res.json(payload);
});

app.get('/api/version', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(getAppVersionInfo());
});

function requireDb(_req, res, next) {
  if (!mongoConfigured()) {
    return res.status(503).json({
      error: 'MongoDB not configured. Set MONGODB_URI (and optional MONGODB_DB).',
    });
  }
  next();
}

async function requireAuth(req, res, next) {
  if (!mongoConfigured()) {
    return res.status(503).json({
      error: 'MongoDB not configured. Set MONGODB_URI (and optional MONGODB_DB).',
    });
  }
  try {
    const token = extractToken(req);
    const user = await getSessionUser(token);
    if (!user) {
      return res.status(401).json({ error: '未登入或工作階段已過期，請重新登入。' });
    }
    req.authToken = token;
    req.user = user;
    next();
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
}

app.post('/api/auth/login', requireDb, async (req, res) => {
  try {
    const login = String(req.body?.login || req.body?.user || '').trim();
    const pw = String(req.body?.pw || req.body?.password || '');
    if (!login || !pw) return res.status(400).json({ error: '請輸入電話號碼（或舊賬號）及密碼。' });
    const result = await loginWithPassword(login, pw);
    setAuthCookie(res, result.token);
    res.json({
      token: result.token,
      expiresAt: result.expiresAt,
      user: result.user,
      needsPhoneBind: !!result.needsPhoneBind,
    });
  } catch (e) {
    res.status(401).json({ error: String(e.message || e) });
  }
});

app.post('/api/auth/logout', requireDb, async (req, res) => {
  try {
    const token = extractToken(req);
    await destroySession(token);
    clearAuthCookie(res);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  res.json({ user: publicUser(req.user), needsPhoneBind: !!publicUser(req.user)?.needsPhoneBind });
});

/** 登入者更改自己的密碼 */
app.post('/api/auth/change-password', requireAuth, async (req, res) => {
  try {
    const currentPw = req.body?.currentPw ?? req.body?.oldPassword ?? '';
    const newPw = req.body?.newPw ?? req.body?.newPassword ?? '';
    const confirmPw = req.body?.confirmPw ?? req.body?.confirmPassword;
    if (confirmPw != null && String(confirmPw) !== String(newPw)) {
      return res.status(400).json({ error: '兩次輸入的新密碼不一致' });
    }
    const updated = await changeOwnPassword(req.user.id || req.user._id, currentPw, newPw);
    res.json({ ok: true, user: updated });
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

/** 舊帳首次登入後自行綁定電話 */
app.post('/api/auth/bind-phone', requireAuth, async (req, res) => {
  try {
    const phone = req.body?.phone;
    const updated = await assignPhoneToUser(req.user.id || req.user._id, phone, {
      allowSelf: true,
      actorUserId: String(req.user.id || req.user._id),
    });
    // session 已在 rewrite 時改 userId
    res.json({ user: updated, needsPhoneBind: false });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/users', requireAuth, async (_req, res) => {
  try {
    res.json({ users: await listUsersPublic() });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get('/api/roster', requireAuth, async (req, res) => {
  try {
    res.json(await getRosterMonth(req.query?.month));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.put('/api/roster', requireAuth, async (req, res) => {
  try {
    res.json(await setRosterCell(req.user, req.body || {}));
  } catch (e) {
    const msg = String(e.message || e);
    res.status(/沒有權限/.test(msg) ? 403 : 400).json({ error: msg });
  }
});

app.get('/api/roster/pdf', requireAuth, async (req, res) => {
  try {
    const hidden = String(req.query?.hidden || '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    const table = await buildRosterPdfTable({
      month: req.query?.month,
      filter: req.query?.filter,
      hiddenIds: hidden,
    });
    const pdf = await renderRosterPdf(table);
    const suffix = table.filter && table.filter !== '全部' ? `-${table.filter}` : '';
    const filename = `更表-${table.month}${suffix}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="roster-${table.month}.pdf"; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.send(pdf);
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/leave-requests', requireAuth, async (req, res) => {
  try {
    res.json(await listLeaveRequests(req.user, req.query?.month));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/leave-requests', requireAuth, async (req, res) => {
  try {
    res.json(await createLeaveRequest(req.user, req.body || {}));
  } catch (e) {
    const msg = String(e.message || e);
    res.status(/不能申請/.test(msg) ? 403 : 400).json({ error: msg });
  }
});

app.post('/api/leave-requests/:id/decision', requireAuth, async (req, res) => {
  try {
    res.json(await decideLeaveRequest(req.user, req.params.id, req.body || {}));
  } catch (e) {
    const msg = String(e.message || e);
    res.status(/沒有權限/.test(msg) ? 403 : 400).json({ error: msg });
  }
});

app.get('/api/clock-ins', requireAuth, async (req, res) => {
  try {
    res.json(await listClockInsToday(req.user));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.post('/api/clock-ins', requireAuth, async (req, res) => {
  try {
    res.json(await createClockIn(req.user, req.body || {}));
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/holds', requireAuth, async (req, res) => {
  try {
    res.json(await listHolds(req.user, req.query?.phone));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.post('/api/holds', requireAuth, async (req, res) => {
  try {
    res.json(await createHold(req.user, req.body || {}));
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.patch('/api/holds/:id', requireAuth, async (req, res) => {
  try {
    res.json(await updateHoldStatus(req.user, req.params.id, req.body?.status));
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.delete('/api/holds/:id', requireAuth, async (req, res) => {
  try {
    res.json(await deleteHold(req.user, req.params.id));
  } catch (e) {
    const msg = String(e.message || e);
    res.status(/沒有權限/.test(msg) ? 403 : 400).json({ error: msg });
  }
});

app.get('/api/holds/:id/pdf', requireAuth, async (req, res) => {
  try {
    const hold = await getHold(req.user, req.params.id);
    const pdf = await renderHoldPdf(hold);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${hold.no}.pdf"`);
    res.send(pdf);
  } catch (e) {
    const msg = String(e.message || e);
    res.status(/找不到/.test(msg) ? 404 : 500).json({ error: msg });
  }
});

/** 將 Mongo 用戶公開資料匯出到 Google Drive（users.json，不含密碼） */
app.post('/api/drive/export-users', requireAuth, async (req, res) => {
  try {
    if (!canCreateEmployee(req.user) && !isAdminAccount(req.user)) {
      return res.status(403).json({ error: '沒有權限匯出用戶到 Google Drive。' });
    }
    if (!driveConfigured()) {
      return res.status(503).json({
        error: 'Google Drive 未設定。請在 Railway 設定 GOOGLE_SERVICE_ACCOUNT_JSON 與 GOOGLE_DRIVE_FOLDER_ID。',
      });
    }
    if (!mongoConfigured()) {
      return res.status(503).json({ error: 'MongoDB 未設定，無法讀取用戶。' });
    }
    const users = await listUsersPublic();
    const result = await exportUsersToDrive(users);
    try {
      await appendModuleLog({
        module: 'settings',
        action: '匯出用戶到 Drive',
        detail: `users.json｜${result.count} 人｜fileId=${result.fileId}`,
        userId: req.user.id || req.user._id,
        userName: req.user.name || req.user.login || req.user.id,
        user: req.user.name || req.user.login || req.user.id,
      });
    } catch (logErr) {
      console.warn('appendModuleLog failed', logErr);
    }
    res.json(result);
  } catch (e) {
    console.error('[drive/export-users]', e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

/** Drive 連線診斷（管理員） */
app.get('/api/drive/status', requireAuth, async (req, res) => {
  try {
    if (!canCreateEmployee(req.user) && !isAdminAccount(req.user)) {
      return res.status(403).json({ error: '沒有權限。' });
    }
    res.json(await getDriveExportStatus());
  } catch (e) {
    console.error('[drive/status]', e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/users', requireAuth, async (req, res) => {
  try {
    if (!canCreateEmployee(req.user)) {
      return res.status(403).json({ error: '沒有權限創建員工。' });
    }
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({ error: 'JSON body required' });
    }
    const created = await createUser(req.body);
    res.json({ user: created });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

/** 主管／經理／系統管理員修改員工姓名、電話、地區 */
app.put('/api/users/:id', requireAuth, async (req, res) => {
  try {
    if (!canCreateEmployee(req.user) && !isAdminAccount(req.user)) {
      return res.status(403).json({ error: '沒有權限修改員工資料。' });
    }
    const user = await updateUserProfile(req.user, req.params.id, req.body || {});
    res.json({ user });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

/** 管理員為舊帳補登電話 */
app.post('/api/users/:id/assign-phone', requireAuth, async (req, res) => {
  try {
    if (!canCreateEmployee(req.user)) {
      return res.status(403).json({ error: '沒有權限補登電話。' });
    }
    const updated = await assignPhoneToUser(req.params.id, req.body?.phone, { actorIsAdmin: true });
    res.json({ user: updated });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

/** 管理員更換已綁定電話 */
app.post('/api/users/:id/change-phone', requireAuth, async (req, res) => {
  try {
    if (!canCreateEmployee(req.user)) {
      return res.status(403).json({ error: '沒有權限更換電話。' });
    }
    if (isAdminAccount({ login: req.params.id, id: req.params.id })) {
      return res.status(400).json({ error: '系統帳不可更換電話。' });
    }
    const updated = await changeUserPhone(req.params.id, req.body?.phone || req.body?.newPhone);
    res.json({ user: updated });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/transfer/inventory', requireAuth, async (_req, res) => {
  try {
    res.json(await listTransferInventory());
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get('/api/transfer/stores', requireAuth, async (_req, res) => {
  res.json({ stores: TRANSFER_STORES });
});

app.get('/api/transfer/meta', requireAuth, async (_req, res) => {
  try {
    const options = await getTransferProductOptions();
    res.json({
      stores: TRANSFER_STORES,
      categories: TRANSFER_CATEGORIES,
      sizePresets: options.sizeOptions,
      brands: options.brands,
      colors: options.colors,
      attributes: TRANSFER_PRODUCT_ATTR_DEFS,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get('/api/transfer/product-options', requireAuth, async (_req, res) => {
  try {
    res.json(await getTransferProductOptions());
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.post('/api/transfer/product-options', requireAuth, async (req, res) => {
  try {
    const type = String(req.body?.type || '').trim();
    const values = req.body?.values != null ? req.body.values : req.body?.value;
    const options = await addTransferProductOptionsBatch(type, values);
    res.json(options);
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.delete('/api/transfer/product-options', requireAuth, async (req, res) => {
  try {
    const type = String(req.body?.type || req.query?.type || '').trim();
    const value = req.body?.value != null ? req.body.value : req.query?.value;
    const options = await removeTransferProductOption(type, value);
    res.json(options);
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.put('/api/transfer/product-options', requireAuth, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({ error: 'JSON body required' });
    }
    const options = await saveTransferProductOptions(req.body);
    res.json(options);
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/transfer/products', requireAuth, async (req, res) => {
  try {
    const options = await getTransferProductOptions();
    const paged = req.query.page != null || req.query.limit != null;
    if (paged) {
      const page = await listTransferProductsPage(req.query);
      res.json({
        ...page,
        attributes: TRANSFER_PRODUCT_ATTR_DEFS,
        brands: options.brands,
        colors: options.colors,
        sizeOptions: options.sizeOptions,
        categories: page.categories && page.categories.length ? page.categories : options.categories,
      });
      return;
    }
    res.json({
      products: await listTransferProducts(),
      attributes: TRANSFER_PRODUCT_ATTR_DEFS,
      brands: options.brands,
      colors: options.colors,
      sizeOptions: options.sizeOptions,
      categories: options.categories,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.post('/api/transfer/products', requireAuth, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({ error: 'JSON body required' });
    }
    const product = await createTransferProduct(req.user, req.body);
    res.json({ product });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.put('/api/transfer/products/:id', requireAuth, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({ error: 'JSON body required' });
    }
    const product = await updateTransferProduct(req.user, req.params.id, req.body);
    res.json({ product });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.delete('/api/transfer/products/:id', requireAuth, async (req, res) => {
  try {
    const result = await deleteTransferProduct(req.user, req.params.id);
    res.json(result);
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/transfer/product-changes', requireAuth, async (req, res) => {
  try {
    res.json({ changes: await listTransferProductChanges(req.query?.limit) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.put('/api/transfer/inventory/qty', requireAuth, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({ error: 'JSON body required' });
    }
    const adjustment = await setTransferInventoryQuantities(req.user, req.body);
    res.json({ adjustment });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/transfer/stock-adjustments', requireAuth, async (req, res) => {
  try {
    const limit = req.query?.limit;
    res.json({ adjustments: await listTransferStockAdjustments(limit) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get('/api/transfer/orders', requireAuth, async (_req, res) => {
  try {
    res.json({ orders: await listTransferOrders() });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get('/api/transfer/orders/:id', requireAuth, async (req, res) => {
  try {
    const order = await getTransferOrder(req.params.id);
    if (!order) return res.status(404).json({ error: '找不到調動單' });
    res.json({ order });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.post('/api/transfer/orders', requireAuth, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({ error: 'JSON body required' });
    }
    const order = await applyTransferRequest(req.user, req.body);
    res.json({ order });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/transfer/orders/:id/decide', requireAuth, async (req, res) => {
  try {
    const decision = req.body?.decision || req.body?.action;
    const order = await decideTransferRequest(req.user, req.params.id, decision, req.body?.reason);
    res.json({ order });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/daily', requireAuth, async (_req, res) => {
  try {
    res.json(await getDaily());
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get('/api/pos/session', requireAuth, async (req, res) => {
  try {
    res.json(await getPosSession(req.user));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get('/api/pos/products', requireAuth, async (req, res) => {
  try {
    if (req.query.code != null) {
      res.json(await lookupPosProduct(req.user, req.query.code));
      return;
    }
    if (req.query.ids != null) {
      res.json(await listPosProductsByIds(req.user, req.query.ids));
      return;
    }
    if (req.query.page != null) {
      res.json(await listPosProductPage(req.user, req.query));
      return;
    }
    if (req.query.q != null || req.query.mode === 'sku') {
      res.json(await searchPosProducts(req.user, req.query.q, req.query.limit));
      return;
    }
    res.json(await listPosProducts(req.user));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get('/api/pos/transactions', requireAuth, async (req, res) => {
  try {
    res.json(await listPosTransactions(req.user, {
      memberId: req.query?.memberId,
      memberPhone: req.query?.memberPhone,
    }));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get('/api/pos/transactions/:id', requireAuth, async (req, res) => {
  try {
    res.json({ transaction: await getPosTransaction(req.user, req.params.id) });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/transactions/:id/return', requireAuth, async (req, res) => {
  try {
    const transaction = await returnPosTransaction(req.user, req.params.id, req.body || {});
    res.json({ transaction });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/transactions/:id/revise', requireAuth, async (req, res) => {
  try {
    const transaction = await revisePosOrderItems(req.user, req.params.id, req.body || {});
    res.json({ ok: true, transaction });
  } catch (e) {
    res.status(400).json({ ok: false, message: e.message || String(e) });
  }
});

app.post('/api/pos/transactions/:id/exchange', requireAuth, async (req, res) => {
  try {
    const transaction = await exchangePosTransaction(req.user, req.params.id, req.body || {});
    res.json({ transaction });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

function publicSiteBase(req) {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return String(process.env.PUBLIC_BASE_URL || `${proto}://${host}`).replace(/\/$/, '');
}

app.post('/api/pos/payments/online', requireAuth, async (req, res) => {
  try {
    const base = publicSiteBase(req);
    const payment = await startPosOnlineCheckout(req.user, req.body || {}, {
      successUrl: `${base}/pos-ui/index.html#/pos?pay=return`,
      cancelUrl: `${base}/pos-ui/index.html#/pos?pay=cancel`,
    });
    res.json({ payment });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/payments/alipayhk', requireAuth, async (req, res) => {
  try {
    const base = publicSiteBase(req);
    const payment = await startPosAlipayHkCheckout(req.user, req.body || {}, {
      notifyUrl: `${base}/api/payments/alipayhk/notify`,
      referUrl: String(process.env.ALIPAYHK_REFER_URL || base).trim(),
    });
    res.json({ payment });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/pos/payments/online/:id', requireAuth, async (req, res) => {
  try {
    res.json({ payment: await getPosOnlinePayment(req.user, req.params.id) });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/checkout', requireAuth, async (req, res) => {
  try {
    const transaction = await checkoutPos(req.user, req.body || {});
    res.json({ transaction });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/products/:id/adjust', requireAuth, async (req, res) => {
  try {
    const product = await adjustPosProduct(req.user, req.params.id, req.body || {});
    res.json({ product });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/pos/catalog-options', requireAuth, async (req, res) => {
  try {
    res.json(await listPosCatalogOptions(req.user));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/sellables', requireAuth, async (req, res) => {
  try {
    res.json(await addPosSellable(req.user, req.body || {}));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/sellables/batch', requireAuth, async (req, res) => {
  try {
    res.json(await addPosSellablesBatch(req.user, req.body || {}));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/products/batch-adjust', requireAuth, async (req, res) => {
  try {
    res.json(await adjustPosProductsBatch(req.user, req.body || {}));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/pos/points-settings', requireAuth, async (req, res) => {
  try {
    res.json(await getPosPointsSettings(req.user));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.put('/api/pos/points-settings', requireAuth, async (req, res) => {
  try {
    res.json(await updatePosPointsSettings(req.user, req.body || {}));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/system/settings', requireAuth, async (req, res) => {
  try {
    res.json(await getSystemSettings(req.user));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/promotions', requireAuth, async (req, res) => {
  try {
    res.json({ ok: true, ...(await listPromotions(req.user)) });
  } catch (e) {
    res.status(400).json({ ok: false, message: e.message || String(e) });
  }
});

app.get('/api/promotions/active', requireAuth, async (req, res) => {
  try {
    res.json({ ok: true, ...(await listActivePromotions(req.user, { platform: req.query.platform || 'POS' })) });
  } catch (e) {
    res.status(400).json({ ok: false, message: e.message || String(e) });
  }
});

app.post('/api/promotions', requireAuth, async (req, res) => {
  try {
    res.json({ ok: true, ...(await createPromotion(req.user, req.body || {})) });
  } catch (e) {
    res.status(400).json({ ok: false, message: e.message || String(e) });
  }
});

app.put('/api/promotions/:id', requireAuth, async (req, res) => {
  try {
    res.json({ ok: true, ...(await updatePromotion(req.user, req.params.id, req.body || {})) });
  } catch (e) {
    res.status(400).json({ ok: false, message: e.message || String(e) });
  }
});

app.delete('/api/promotions/:id', requireAuth, async (req, res) => {
  try {
    res.json({ ok: true, ...(await deletePromotion(req.user, req.params.id)) });
  } catch (e) {
    res.status(400).json({ ok: false, message: e.message || String(e) });
  }
});

app.put('/api/system/settings', requireAuth, async (req, res) => {
  try {
    res.json(await updateSystemSettings(req.user, req.body || {}));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/pos/members', requireAuth, async (req, res) => {
  try {
    res.json(
      await listMembers(req.user, {
        q: req.query?.q,
        includeInactive: String(req.query?.includeInactive || '') === '1',
        page: req.query?.page,
        pageSize: req.query?.pageSize,
        level: req.query?.level,
        status: req.query?.status,
      })
    );
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get('/api/pos/members/lookup', requireAuth, async (req, res) => {
  try {
    res.json(await lookupMember(req.user, req.query?.q));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/pos/members/:id', requireAuth, async (req, res) => {
  try {
    res.json(await getMember(req.user, req.params.id));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/members', requireAuth, async (req, res) => {
  try {
    res.json({ member: await createMember(req.user, req.body || {}) });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.put('/api/pos/members/:id', requireAuth, async (req, res) => {
  try {
    res.json({ member: await updateMember(req.user, req.params.id, req.body || {}) });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/members/:id/referred', requireAuth, async (req, res) => {
  try {
    res.json(await addReferredMember(req.user, req.params.id, req.body?.q || req.body?.query || req.body?.phone || ''));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/members/:id/active', requireAuth, async (req, res) => {
  try {
    const active = req.body?.active !== false && req.body?.active !== 'false' && req.body?.active !== 0;
    res.json({ member: await setMemberActive(req.user, req.params.id, active) });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/pos/members/:id/points', requireAuth, async (req, res) => {
  try {
    res.json(await listMemberPoints(req.user, req.params.id));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/members/:id/points', requireAuth, async (req, res) => {
  try {
    res.json(await adjustMemberPoints(req.user, req.params.id, req.body || {}));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/reset', requireAuth, async (req, res) => {
  try {
    res.json(await resetPosDemo(req.user));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/seed-samples', requireAuth, async (req, res) => {
  try {
    const force = !!(req.body && req.body.force);
    res.json(await seedPosSamples(req.user, { force }));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/pos/drafts', requireAuth, async (req, res) => {
  try {
    res.json(await listPosDrafts(req.user, req.query || {}));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/drafts', requireAuth, async (req, res) => {
  try {
    res.json(await savePosDraft(req.user, req.body || {}));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.delete('/api/pos/drafts/:id', requireAuth, async (req, res) => {
  try {
    res.json(await deletePosDraft(req.user, req.params.id));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/pos/report', requireAuth, async (req, res) => {
  try {
    res.json(await getPosSalesReport(req.user, req.query || {}));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/pos/report.csv', requireAuth, async (req, res) => {
  try {
    const { csv, filename } = await exportPosSalesReportCsv(req.user, req.query || {});
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/pos/settlement', requireAuth, async (req, res) => {
  try {
    res.json(await getPosSettlement(req.user, req.query || {}));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/settlement/submit', requireAuth, async (req, res) => {
  try {
    res.json(await submitPosSettlement(req.user, req.body || {}));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/settlement/unlock', requireAuth, async (req, res) => {
  try {
    res.json(await unlockPosSettlement(req.user, req.body || {}));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/settlement/approve', requireAuth, async (req, res) => {
  try {
    res.json(await approvePosSettlement(req.user, req.body || {}));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/pos/settlement/reject', requireAuth, async (req, res) => {
  try {
    res.json(await rejectPosSettlement(req.user, req.body || {}));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.put('/api/daily', requireAuth, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({ error: 'JSON body required' });
    }
    await saveDaily(req.body);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get('/api/projects', requireAuth, async (_req, res) => {
  try {
    res.json(await getProjectsState());
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.put('/api/projects', requireAuth, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({ error: 'JSON body required' });
    }
    await saveProjectsState(req.body);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.post('/api/module-logs', requireAuth, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({ error: 'JSON body required' });
    }
    const item = await appendModuleLog(req.body);
    res.json({ ok: true, log: item });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/notifications', requireAuth, async (req, res) => {
  try {
    res.json(await getNotificationsStateForUser(req.user));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.post('/api/notifications', requireAuth, async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({ error: 'JSON body required' });
    }
    const me = publicUser(req.user);
    const isSystem = !!req.body.systemSource;
    const body = {
      ...req.body,
      fromUserId: isSystem ? 'system' : String(me?.id || req.body.fromUserId || ''),
      fromName: isSystem ? '系統' : String(me?.name || me?.login || req.body.fromName || ''),
      systemSource: isSystem,
    };
    const item = await createNotification(body);
    const filtered = filterNotificationForViewerWithRole(item, req.user) || item;
    res.json(filtered);
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/notifications/:id/read', requireAuth, async (req, res) => {
  try {
    const me = publicUser(req.user);
    const userId = String(me?.id || '');
    if (!userId) return res.status(400).json({ error: 'userId required' });
    const item = await markNotificationRead(req.params.id, userId);
    res.json(filterNotificationForViewerWithRole(item, req.user) || item);
  } catch (e) {
    console.error(e);
    const msg = String(e.message || e);
    res.status(msg === 'Notification not found' ? 404 : 400).json({ error: msg });
  }
});

app.post('/api/notifications/:id/unread', requireAuth, async (req, res) => {
  try {
    const me = publicUser(req.user);
    const userId = String(me?.id || '');
    if (!userId) return res.status(400).json({ error: 'userId required' });
    const item = await markNotificationUnread(req.params.id, userId);
    res.json(filterNotificationForViewerWithRole(item, req.user) || item);
  } catch (e) {
    console.error(e);
    const msg = String(e.message || e);
    res.status(msg === 'Notification not found' ? 404 : 400).json({ error: msg });
  }
});

app.post('/api/notifications/:id/open', requireAuth, async (req, res) => {
  try {
    const me = publicUser(req.user);
    const userId = String(me?.id || '');
    if (!userId) return res.status(400).json({ error: 'userId required' });
    const item = await openNotification(req.params.id, userId);
    res.json(filterNotificationForViewerWithRole(item, req.user) || item);
  } catch (e) {
    console.error(e);
    const msg = String(e.message || e);
    res.status(msg === 'Notification not found' ? 404 : 400).json({ error: msg });
  }
});

app.post('/api/notifications/:id/confirm', requireAuth, async (req, res) => {
  try {
    const me = publicUser(req.user);
    const item = await confirmNotificationRead(req.params.id, req.user, me?.login, {
      segmentTicks: req.body?.segmentTicks,
    });
    res.json(filterNotificationForViewerWithRole(item, req.user) || item);
  } catch (e) {
    console.error(e);
    const msg = String(e.message || e);
    res.status(msg === 'Notification not found' ? 404 : 400).json({ error: msg });
  }
});

app.post('/api/notifications/:id/segment-tick', requireAuth, async (req, res) => {
  try {
    const item = await tickNotificationSegment(req.params.id, req.user, {
      index: req.body?.index,
      checked: req.body?.checked,
    });
    res.json(filterNotificationForViewerWithRole(item, req.user) || item);
  } catch (e) {
    console.error(e);
    const msg = String(e.message || e);
    res.status(msg === 'Notification not found' ? 404 : 400).json({ error: msg });
  }
});

app.post('/api/notifications/:id/poll-vote', requireAuth, async (req, res) => {
  try {
    const item = await voteNotificationPoll(req.params.id, req.user, {
      optionIds: req.body?.optionIds,
    });
    res.json(filterNotificationForViewerWithRole(item, req.user) || item);
  } catch (e) {
    console.error(e);
    const msg = String(e.message || e);
    res.status(msg === 'Notification not found' ? 404 : 400).json({ error: msg });
  }
});

app.post('/api/notifications/:id/end', requireAuth, async (req, res) => {
  try {
    const item = await endNotification(req.params.id, req.user, {
      mode: req.body?.mode,
      reason: req.body?.reason,
    });
    res.json(filterNotificationForViewerWithRole(item, req.user) || item);
  } catch (e) {
    console.error(e);
    const msg = String(e.message || e);
    res.status(msg === 'Notification not found' ? 404 : 400).json({ error: msg });
  }
});

app.post('/api/notifications/:id/pin', requireAuth, async (req, res) => {
  try {
    const item = await toggleNotificationPin(req.params.id, req.user);
    res.json(filterNotificationForViewerWithRole(item, req.user) || item);
  } catch (e) {
    console.error(e);
    const msg = String(e.message || e);
    res.status(msg === 'Notification not found' ? 404 : 400).json({ error: msg });
  }
});

app.post('/api/files', requireAuth, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'file field required' });
    if (!driveFolderConfigured() && !mongoConfigured()) {
      return res.status(503).json({
        error: '檔案儲存未設定。請在 Railway 設定 MONGODB_URI（目前預設存 MongoDB）。',
      });
    }
    if (!mongoConfigured() && driveFolderConfigured()) {
      console.warn('[files] MongoDB not configured; using Google Drive');
    }
    const saved = await uploadAppFile({
      buffer: req.file.buffer,
      filename: decodeUploadFilename(req.file.originalname),
      mimeType: req.file.mimetype,
    });
    res.json(saved);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get('/api/files/:id', requireAuth, async (req, res) => {
  try {
    const file = await downloadAppFile(req.params.id);
    const name = decodeUploadFilename(file.name);
    let mimeType = file.mimeType || 'application/octet-stream';
    if (/^text\//i.test(mimeType) && !/charset=/i.test(mimeType)) mimeType += '; charset=utf-8';
    const asciiName = name.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${asciiName || 'file'}"; filename*=UTF-8''${encodeURIComponent(name)}`);
    const stream = file.stream;
    stream.on('error', (err) => {
      console.error(err);
      if (!res.headersSent) res.status(404).json({ error: 'File not found' });
    });
    stream.pipe(res);
  } catch (e) {
    console.error(e);
    res.status(404).json({ error: String(e.message || e) });
  }
});

app.delete('/api/files/:id', requireAuth, async (req, res) => {
  try {
    const result = await deleteAppFile(req.params.id);
    res.json(result);
  } catch (e) {
    console.error(e);
    res.status(404).json({ error: String(e.message || e) });
  }
});

app.get('/api/shop/pages', async (_req, res) => {
  try {
    res.json({ pages: await listShopPages() });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/shop/pages/:slug', async (req, res) => {
  try {
    const page = await getShopPageBySlug(req.params.slug === 'home' ? '' : req.params.slug);
    if (!page) return res.status(404).json({ error: '找不到頁面' });
    res.json({ page });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/shop/canvas', requireAuth, async (req, res) => {
  try {
    const page = await getShopCanvasDraft(req.query.slug || '');
    res.json({ page });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/shop/canvas', requireAuth, async (req, res) => {
  try {
    const page = await saveShopCanvas(req.body || {}, !!req.body?.publish);
    res.json({ page });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.delete('/api/shop/pages/:id', requireAuth, async (req, res) => {
  try {
    res.json(await deleteShopPage(req.params.id));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/shop/pages', requireAuth, async (req, res) => {
  try {
    res.json({ page: await saveShopPage(req.body || {}) });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/shop/media', requireAuth, async (req, res) => {
  try {
    res.json(await listShopMedia(req.query.folderId || ''));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/shop/media/folders', requireAuth, async (req, res) => {
  try {
    res.json({ folder: await createShopMediaFolder(req.body?.name) });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.delete('/api/shop/media/folders/:id', requireAuth, async (req, res) => {
  try {
    res.json(await deleteShopMediaFolder(req.params.id));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/shop/media', requireAuth, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: '請選擇圖片' });
    if (!/^image\//i.test(String(req.file.mimetype || ''))) {
      return res.status(400).json({ error: '只能上傳圖片' });
    }
    const saved = await uploadAppFile({
      buffer: req.file.buffer,
      filename: decodeUploadFilename(req.file.originalname),
      mimeType: req.file.mimetype,
    });
    const item = await createShopMediaItem({
      folderId: req.body?.folderId || '',
      fileId: saved.id,
      name: decodeUploadFilename(req.file.originalname),
      mimeType: req.file.mimetype,
      size: req.file.size,
    });
    res.json({ item });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.delete('/api/shop/media/:id', requireAuth, async (req, res) => {
  try {
    res.json(await deleteShopMediaItem(req.params.id));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/shop/media/file/:id', async (req, res) => {
  try {
    const meta = await getShopMediaFileMeta(req.params.id);
    const file = await downloadAppFile(meta.fileId);
    const name = decodeUploadFilename(file.name || meta.item?.name || 'image');
    let mimeType = file.mimeType || meta.item?.mimeType || 'image/jpeg';
    if (/^text\//i.test(mimeType) && !/charset=/i.test(mimeType)) mimeType += '; charset=utf-8';
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    const asciiName = name.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
    res.setHeader('Content-Disposition', `inline; filename="${asciiName || 'image'}"; filename*=UTF-8''${encodeURIComponent(name)}`);
    file.stream.on('error', (err) => {
      console.error(err);
      if (!res.headersSent) res.status(404).json({ error: 'File not found' });
    });
    file.stream.pipe(res);
  } catch (e) {
    console.error(e);
    res.status(404).json({ error: String(e.message || e) });
  }
});

app.get('/api/shop/catalog', async (_req, res) => {
  try {
    res.json(await listShopCatalog());
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.post('/api/shop/orders', async (req, res) => {
  try {
    const order = await createShopOrder(req.body || {});
    res.json({ order });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.use(
  express.static(webRoot, {
    setHeaders(res, filePath) {
      const p = String(filePath).replace(/\\/g, '/');
      if (
        p.endsWith('index.html') ||
        p.endsWith('/app.js') ||
        p.endsWith('app.js') ||
        p.endsWith('/pos.js') ||
        p.endsWith('pos.js') ||
        p.endsWith('/shop.js') ||
        p.endsWith('shop.html') ||
        p.endsWith('/shop-editor.js') ||
        p.endsWith('shop-editor.html') ||
        p.includes('/shop-canvas/') ||
        p.includes('/pos-ui/')
      ) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      } else {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  })
);
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(path.join(webRoot, 'index.html'));
});

async function main() {
  if (mongoConfigured()) {
    try {
      await connectMongo();
    } catch (e) {
      console.error('MongoDB connect failed:', e.message || e);
      console.error('Server will start but /api/* will error until URI/network is fixed.');
    }
  } else {
    console.warn('MONGODB_URI not set — local mode (no cloud persist).');
  }
  app.listen(port, () => {
    console.log(`store-web server on http://localhost:${port}`);
    console.log(`Mongo configured: ${mongoConfigured()}`);
  });
}

main();
