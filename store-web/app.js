/* ═══════════ 基礎資料 ═══════════ */
const DEV_STAGES = ['企劃選材','技術規格單','打版','樣本修改與確認','量產準備','倉存與物流','陳列銷售'];
const REP_STAGES = ['銷售分析','打版','樣本修改與確認','量產準備','倉存與物流','陳列銷售'];
const SEC_STAGES = ['上傳貨物圖片','檢查','是否已處理'];
const REV_STAGES = ['上傳評價內容'];
const CATEGORIES = ['成人保暖衣','兒童保暖衣','成人抓毛','兒童抓毛','成人膠衣','兒童膠衣','成人泳裝','兒童泳裝','防曬用品','游水用品','防水袋','其他'];

const USERS_KEY = 'store-web-users-v1';
const AUTH_TOKEN_KEY = 'store-web-auth-token-v1';
const STAFF_REGIONS = ['觀塘','荔枝角','灣仔','屯門','國內倉','屯門中轉倉','觀塘中轉倉','國內倉(秋冬)','國內倉(春夏)'];
const SEED_ADMIN = {id:'adm', login:'admin', pw:'admin', name:'系統管理員', dept:'管理層', role:'system_admin', identity:'系統管理員', position:'全職', employment:'全職', unit:null, units:[], active:true};
const STAFF_IDENTITIES = ['經理','主管','員工','系統管理員'];
const STAFF_EMPLOYMENT = ['兼職','全職'];
let users = [Object.assign({}, SEED_ADMIN)];
let userSeq = 1;
function isAdmin(){ return currentUser && currentUser.role==='system_admin'; }
function isManager(){ return currentUser && currentUser.role==='manager'; }
function isPersonal(){ return currentUser && (currentUser.identity==='員工' || currentUser.role==='personal'); }
function canWriteProduction(){ return isAdmin(); }
function canCreateEmployee(){
  if(!currentUser) return false;
  if(currentUser.login==='admin' || currentUser.id==='adm') return true;
  const idn = currentUser.identity;
  return idn==='經理' || idn==='主管' || idn==='系統管理員';
}
/** 職位為兼職的賬號（系統帳除外） */
function isPartTimeAccount(user){
  user = user || currentUser;
  if(!user) return false;
  if(user.login==='admin' || user.id==='adm') return false;
  return String(user.position||user.employment||'')==='兼職';
}
const PART_TIME_VIEWS = { dailyToday:1, pushAll:1, pushUnread:1, pushRead:1, pushEnded:1, pushDetail:1, roster:1, clockIn:1, hold:1 };
function partTimeAllowsView(v){ return !!PART_TIME_VIEWS[v]; }
/** 可被指派為項目經手人／負責人：僅經理、主管（不含系統帳 admin、不含員工） */
function listAssignableStaff(){
  return users.filter(function(u){
    if(!u || u.active===false || u.login==='admin' || u.id==='adm') return false;
    if(userNeedsPhoneBind(u)) return false;
    return u.identity==='經理' || u.identity==='主管';
  });
}
/** 階段經手人（相容舊單值 handler） */
function stageHandlers(s){
  if(!s) return [];
  if(Array.isArray(s.handlers) && s.handlers.length){
    return s.handlers.filter(Boolean).filter(function(id,i,a){ return a.indexOf(id)===i; });
  }
  return s.handler ? [s.handler] : [];
}
function stageHandlersLabel(s){
  const hs = stageHandlers(s);
  return hs.length ? hs.map(userName).join('、') : '—';
}
function isStageHandler(s, uid){
  if(!uid) return false;
  return stageHandlers(s).indexOf(uid)>=0;
}
function setStageHandlers(s, ids){
  const hs = (Array.isArray(ids)?ids:[]).filter(Boolean).filter(function(id,i,a){ return a.indexOf(id)===i; });
  s.handlers = hs;
  s.handler = hs[0] || null;
}
function userUnits(u){
  if(!u) return [];
  if(Array.isArray(u.units) && u.units.length){
    return u.units.filter(function(x,i,a){ return STAFF_REGIONS.indexOf(x)>=0 && a.indexOf(x)===i; });
  }
  if(u.unit && STAFF_REGIONS.indexOf(u.unit)>=0) return [u.unit];
  if(u.fixedUnit && STAFF_REGIONS.indexOf(u.fixedUnit)>=0) return [u.fixedUnit];
  return [];
}
function normalizePhone(input){
  if(input==null) return null;
  let s = String(input).trim().replace(/[\s\-()]/g,'');
  if(!s) return null;
  if(s.indexOf('+852')===0) s = s.slice(4);
  else if(s.indexOf('852')===0 && s.length===11) s = s.slice(3);
  if(!/^\d{8}$/.test(s)) return null;
  return s;
}
function passwordFromPhone(phone){
  const p = normalizePhone(phone);
  return p ? p.slice(-4) : '';
}
function userNeedsPhoneBind(u){
  if(!u) return false;
  if(u.login==='admin' || u.id==='adm') return false;
  // 主鍵必須是電話；login 雖像電話但 id 仍為 u1 時仍需補登／遷移
  if(normalizePhone(u.id)) return false;
  return true;
}
function actorSnapshot(user){
  user = user || currentUser;
  if(!user) return { userId:'', userName:'—', userLabel:'—' };
  const phone = normalizePhone(user.phone) || normalizePhone(user.id) || '';
  const name = user.name || user.login || '—';
  const label = phone ? (name+'｜'+phone) : (user.login==='admin' ? name+'｜admin' : name+'｜'+(user.login||user.id||''));
  return { userId: user.id || '', userName: name, userPhone: phone || null, userLabel: label };
}
function normalizeUser(u){
  if(!u || typeof u!=='object') return u;
  const out = Object.assign({}, u);
  let units = userUnits(out);
  out.units = units;
  out.unit = units[0] || null;
  const phone = normalizePhone(out.phone) || normalizePhone(out.id) || normalizePhone(out.login);
  if(phone){ out.phone = phone; out.id = out.id || phone; }
  let identity = String(out.identity||'').trim();
  let employment = String(out.employment||'').trim();
  const rawPos = String(out.position||'').trim();
  if(!identity && STAFF_IDENTITIES.indexOf(rawPos)>=0) identity = rawPos;
  if(!employment && STAFF_EMPLOYMENT.indexOf(rawPos)>=0) employment = rawPos;
  if(!identity){
    if(out.login==='admin' || out.id==='adm') identity = '系統管理員';
    else if(out.role==='manager') identity = '主管';
    else if(out.role==='system_admin') identity = '經理';
    else identity = '員工';
  }
  if(out.login==='admin' || out.id==='adm') identity = '系統管理員';
  if(STAFF_IDENTITIES.indexOf(identity)<0) identity = (out.login==='admin' || out.id==='adm') ? '系統管理員' : '員工';
  if(STAFF_EMPLOYMENT.indexOf(employment)<0) employment = '全職';
  out.identity = identity;
  out.employment = employment;
  out.position = employment;
  if(identity==='經理' || identity==='主管' || identity==='系統管理員') out.role = 'system_admin';
  else out.role = 'personal';
  if(typeof out.active==='undefined') out.active = true;
  if(!out.dept) out.dept = units.join('、') || (identity==='員工'?'—':'管理層');
  out.needsPhoneBind = userNeedsPhoneBind(out);
  return out;
}
/** 舊示範帳（會從名單移除；admin 與之後「創建員工」新增的帳保留） */
const LEGACY_DEMO_LOGINS = ['manager','kt.staff','tm.staff','kwok','ann','coey','wh.staff'];
const LEGACY_DEMO_IDS = ['mgr','kt','tm','kwok','ann','coey','wh'];
function purgeLegacyDemoUsers(){
  const before = (users||[]).length;
  users = (users||[]).filter(function(u){
    if(!u) return false;
    if(u.login==='admin' || u.id==='adm') return true;
    const login = String(u.login||'').toLowerCase();
    if(LEGACY_DEMO_LOGINS.indexOf(login)>=0) return false;
    if(LEGACY_DEMO_IDS.indexOf(u.id)>=0) return false;
    return true;
  });
  return users.length !== before;
}
function ensureAdminUser(){
  const before = JSON.stringify(users||[]);
  users = (users||[]).map(normalizeUser).filter(Boolean);
  purgeLegacyDemoUsers();
  if(!users.some(function(u){ return u.login==='admin'; })){
    users.unshift(Object.assign({}, SEED_ADMIN));
  }
  let maxN = 0;
  users.forEach(function(u){
    const m = String(u.id||'').match(/^u(\d+)$/);
    if(m) maxN = Math.max(maxN, parseInt(m[1],10));
  });
  if(maxN >= userSeq) userSeq = maxN + 1;
  return before !== JSON.stringify(users);
}
function loadUsersLocal(){
  try{
    const j = JSON.parse(localStorage.getItem(USERS_KEY)||'null');
    if(Array.isArray(j) && j.length) users = j;
  }catch(e){}
  if(ensureAdminUser()) saveUsersLocal();
}
function saveUsersLocal(){
  ensureAdminUser();
  try{ localStorage.setItem(USERS_KEY, JSON.stringify(users)); }catch(e){}
}
function roleLabel(u){
  if(!u) return '—';
  const idn = u.identity || (u.role==='system_admin'?'經理':(u.role==='manager'?'主管':'員工'));
  const emp = (u.login==='admin' || u.id==='adm') ? '' : (u.position || u.employment || '');
  const units = userUnits(u);
  return [idn, emp, units.length?units.join('、'):''].filter(Boolean).join('｜');
}
const userName = id => { const u = users.find(u=>u.id===id); return (u && u.name) || '—'; };
const userDept = id => { const u=users.find(x=>x.id===id); return u?(u.dept||userUnits(u).join('、')||''):''; };

/* 狀態定義 */
const ST = {
  notstart:'未開始', pending:'待處理', doing:'進行中', wait:'待確認',
  fix:'需要修改', done:'已完成', skip:'直接下一階段', na:'不適用'
};
function stTag(s){
  const map = {'未開始':'s-notstart','待處理':'s-pending','進行中':'s-doing','待確認':'s-wait',
    '需要修改':'s-fix','已退回':'s-return','已完成':'s-done','直接下一階段':'s-skip','不適用':'s-na','逾期':'s-overdue',
    '暫停':'s-pause','已取消':'s-cancel','已封存':'s-archive','草稿':'s-wait'};
  return `<span class="tag ${map[s]||'s-notstart'}">${s}</span>`;
}

/* ═══════════ 項目資料 ═══════════ */
function mkStage(name, handlerOrHandlers, status, opts={}){
  const hs = Array.isArray(handlerOrHandlers)
    ? handlerOrHandlers.filter(Boolean)
    : (handlerOrHandlers ? [handlerOrHandlers] : []);
  return {
    name,
    handler: hs[0]||null,
    handlers: hs,
    status,
    deadline:opts.deadline||'',
    completedAt:opts.completedAt||null,
    content:opts.content||'',
    files:opts.files||[],
    skipReason:opts.skipReason||'',
    returnReason:opts.returnReason||''
  };
}
let projects = [];
let projectsHydrated = false;
let projSeq = 1;
let repProjSeq = 1;
let secProjSeq = 1;
let revProjSeq = 1;
let moduleLogs = { daily: [], production: [], replenishment: [], seconds: [], reviews: [], push: [] };
const SAMPLE_PROJECT_IDS = ['P001','P002','P003'];
const SAMPLE_PROJECT_CODES = ['WS-999','WS-888','WS-777'];
const SAMPLE_PROJECT_NAMES = ['成人日本光皮長短','1mm兒童抓毛上衣','兒童防曬套裝'];
const SAMPLE_DAILY_TITLES = ['整理今日到貨箱單','更新門市陳列清單','逾期示範：昨夜未完成點貨'];
const SAMPLE_TPL_TITLES = ['門市巡檢','倉存點算'];
const SAMPLE_LOG_RE = /WS-999|WS-888|WS-777|逾期示範|門市巡檢|倉存點算|整理今日到貨|更新門市陳列|成人日本光皮|兒童抓毛上衣|兒童防曬套裝|每日結算/;
function isSampleDailyWork(w){
  if(!w) return true;
  if(SAMPLE_DAILY_TITLES.indexOf(w.title)>=0) return true;
  if(String(w.title||'').indexOf('逾期示範')>=0) return true;
  if(w.kind==='settlement' && /示範每日結算|每日結算示範/.test(String(w.title||''))) return true;
  if(SAMPLE_TPL_TITLES.indexOf(w.title)>=0) return true;
  return false;
}
function isSampleDailyTemplate(t){
  return !t || SAMPLE_TPL_TITLES.indexOf(t.title)>=0;
}
function purgeSampleProjects(){
  const before = projects.length;
  projects = (projects||[]).filter(function(p){
    if(!p) return false;
    // 不可只憑 P001–P003：真實首批項目也會是這些 id
    if(SAMPLE_PROJECT_CODES.indexOf(p.code)>=0) return false;
    if(SAMPLE_PROJECT_NAMES.indexOf(p.name)>=0) return false;
    return true;
  });
  let maxP = 0, maxR = 0, maxC = 0, maxV = 0;
  projects.forEach(function(p){
    const mp = String(p.id||'').match(/^P(\d+)$/i);
    const mr = String(p.id||'').match(/^R(\d+)$/i);
    const mc = String(p.id||'').match(/^C(\d+)$/i);
    const mv = String(p.id||'').match(/^V(\d+)$/i);
    if(mp) maxP = Math.max(maxP, parseInt(mp[1],10));
    if(mr) maxR = Math.max(maxR, parseInt(mr[1],10));
    if(mc) maxC = Math.max(maxC, parseInt(mc[1],10));
    if(mv) maxV = Math.max(maxV, parseInt(mv[1],10));
  });
  if(maxP >= projSeq) projSeq = maxP + 1;
  if(maxR >= repProjSeq) repProjSeq = maxR + 1;
  if(maxC >= secProjSeq) secProjSeq = maxC + 1;
  if(maxV >= revProjSeq) revProjSeq = maxV + 1;
  if(!projects.length && projSeq < 1) projSeq = 1;
  return projects.length !== before;
}
function purgeSampleModuleLogs(){
  let changed = false;
  ['daily','production','replenishment'].forEach(function(mod){
    const arr = moduleLogs[mod];
    if(!Array.isArray(arr)) return;
    const next = arr.filter(function(l){
      const blob = String((l&&l.detail)||'') + '|' + String((l&&l.action)||'');
      return !SAMPLE_LOG_RE.test(blob);
    });
    if(next.length !== arr.length){ moduleLogs[mod] = next; changed = true; }
  });
  return changed;
}
function purgeSampleDailyState(s){
  s = s || loadDailyState();
  const wBefore = (s.works||[]).length;
  const tBefore = (s.recurringTemplates||[]).length;
  const logBefore = (s.opLogs||[]).length;
  const removedTplIds = {};
  (s.recurringTemplates||[]).forEach(function(t){
    if(isSampleDailyTemplate(t)) removedTplIds[t.id]=true;
  });
  s.recurringTemplates = (s.recurringTemplates||[]).filter(function(t){ return !isSampleDailyTemplate(t); });
  s.works = (s.works||[]).filter(function(w){
    if(isSampleDailyWork(w)) return false;
    if(w.templateId && removedTplIds[w.templateId]) return false;
    return true;
  });
  s.opLogs = (s.opLogs||[]).filter(function(l){
    const blob = String((l&&l.detail)||'') + '|' + String((l&&l.action)||'');
    return !SAMPLE_LOG_RE.test(blob);
  });
  return (s.works.length!==wBefore) || (s.recurringTemplates.length!==tBefore) || (s.opLogs.length!==logBefore);
}
let notifications = [];
let notifSeq = 1;
const NOTIF_KEY = 'store-web-notifications-v1';
const NOTIF_CATEGORIES = ['補貨','價錢更新','緊急通知','一般通知'];
const NOTIF_PRIORITIES = ['一般','重要','緊急'];
let mailboxOpen = false;
let mailboxTab = 'inbox'; // inbox | sent
let mailboxDetailId = null;
let mailboxDetailTab = 'inbox'; // which tab opened the detail
let mailboxSearchKw = '';
let pushDraftFiles = []; // {name, dataUrl} draft attachments for compose
let pushDraftSegments = ['']; // 新增通知：詳細內容分段
let pushDraftPoll = { enabled: false, question: '', options: ['', ''], multiple: false };

let currentUser = null, currentModule = 'production', currentView = 'home', currentProject = null, currentTab = 'overview', commentFilter = '全部';
/** 三層側欄展開狀態（空字串＝依目前模組自動展開） */
var sidebarOpenL1 = '';
var sidebarOpenL2 = '';
var sidebarNavManual = false;
let listType = 'dev', fCat='全部', fStatus='全部', fKw='';

/* ═══════════ Cloud API（MongoDB via Node） ═══════════ */
let apiEnabled = false;
let apiReady = false;
let apiBase = (typeof window !== 'undefined' && window.STORE_API_BASE) ? String(window.STORE_API_BASE).replace(/\/$/, '') : '';
let authToken = '';
let projectsSaveTimer = null;
let dailySaveTimer = null;
function loadAuthToken(){
  try{ authToken = localStorage.getItem(AUTH_TOKEN_KEY) || ''; }catch(e){ authToken = ''; }
  return authToken;
}
function saveAuthToken(token){
  authToken = token || '';
  try{
    if(authToken) localStorage.setItem(AUTH_TOKEN_KEY, authToken);
    else localStorage.removeItem(AUTH_TOKEN_KEY);
  }catch(e){}
}
function clearAuthToken(){ saveAuthToken(''); }
function apiUrl(path){ return apiBase + path; }
function withFileToken(url){
  if(!url || !authToken) return url;
  if(String(url).indexOf('/api/files/')<0) return url;
  const sep = String(url).indexOf('?')>=0 ? '&' : '?';
  return String(url)+sep+'access_token='+encodeURIComponent(authToken);
}
async function apiFetch(path, opts){
  opts = opts || {};
  const headers = Object.assign({}, opts.headers || {});
  if(authToken && !headers.Authorization) headers.Authorization = 'Bearer '+authToken;
  const r = await fetch(apiUrl(path), Object.assign({}, opts, { headers: headers, credentials: 'include' }));
  if(r.status===401){
    clearAuthToken();
    if(currentUser){
      currentUser = null;
      try{
        document.getElementById('app').classList.add('hidden');
        document.getElementById('page-login').classList.remove('hidden');
      }catch(e){}
    }
  }
  if(!r.ok){
    let msg = r.statusText;
    try{ const j = await r.json(); msg = j.error || msg; }catch(_){ try{ msg = await r.text(); }catch(__){} }
    const err = new Error(msg || ('HTTP '+r.status));
    err.status = r.status;
    throw err;
  }
  const ct = r.headers.get('content-type')||'';
  if(ct.includes('application/json')){
    const text = await r.text();
    if(!text || !String(text).trim()) return {};
    try{ return JSON.parse(text); }
    catch(e){ throw new Error('Invalid JSON from '+path); }
  }
  return r;
}
function fileStorageId(f){
  if(!f || typeof f !== 'object') return '';
  return String(f.driveFileId || f.id || f.fileId || '').trim();
}
function slimFileRef(f){
  if(!f || typeof f !== 'object') return f;
  var driveFileId = fileStorageId(f);
  if(driveFileId){
    return { name:f.name, by:f.by, time:f.time, ver:f.ver, latest:f.latest, driveFileId:driveFileId, id:driveFileId, mimeType:f.mimeType };
  }
  if(f.dataUrl && String(f.dataUrl).length > 250000){
    return { name:f.name, by:f.by, time:f.time, ver:f.ver, latest:f.latest, omitted:true };
  }
  return f;
}
function slimProjectsPayload(){
  // 開發 → projects；補貨 → replenishment_projects；次貨 → seconds_projects
  const productionProjects = projects.filter(function(p){ return p && p.type!=='rep' && p.type!=='sec' && p.type!=='rev'; });
  const replenishmentProjects = projects.filter(function(p){ return p && p.type==='rep'; });
  const secondsProjects = projects.filter(function(p){ return p && p.type==='sec'; });
  const reviewProjects = projects.filter(function(p){ return p && p.type==='rev'; });
  const cloned = JSON.parse(JSON.stringify({
    productionProjects,
    replenishmentProjects,
    secondsProjects,
    reviewProjects,
    projects: productionProjects.concat(replenishmentProjects, secondsProjects, reviewProjects),
    projSeq,
    repProjSeq,
    secProjSeq,
    revProjSeq,
    moduleLogs
  }));
  function slimList(list){
    (list||[]).forEach(function(p){
      if(p.coverFileId && p.coverUrl && String(p.coverUrl).startsWith('data:')) p.coverUrl = apiUrl('/api/files/'+p.coverFileId);
      (p.files||[]).forEach(function(f,i){ p.files[i] = slimFileRef(f); });
      (p.stages||[]).forEach(function(s){
        if(Array.isArray(s.files)) s.files = s.files.map(slimFileRef);
      });
      (p.comments||[]).forEach(function(c){
        if(c.file && typeof c.file === 'object') c.file = slimFileRef(c.file);
      });
    });
  }
  slimList(cloned.productionProjects);
  slimList(cloned.replenishmentProjects);
  slimList(cloned.secondsProjects);
  slimList(cloned.reviewProjects);
  slimList(cloned.projects);
  return cloned;
}
function slimDailyPayload(state){
  const cloned = JSON.parse(JSON.stringify(state));
  (cloned.works||[]).forEach(w=>{
    if(Array.isArray(w.attachments)) w.attachments = w.attachments.map(slimFileRef);
    if(Array.isArray(w.descImages)) w.descImages = w.descImages.map(slimFileRef);
  });
  (cloned.recurringTemplates||[]).forEach(t=>{
    if(Array.isArray(t.descImages)) t.descImages = t.descImages.map(slimFileRef);
  });
  return cloned;
}
let cloudSyncMessage = '';
function refreshCloudSyncStatus(){
  const el = document.getElementById('cloud-sync-status');
  if(!el) return;
  if(!apiEnabled){
    el.textContent = '⚠ 本機模式';
    el.style.color = '#ffcc80';
    el.title = '未連接 MongoDB，資料只在此瀏覽器，其他裝置看不到。';
    return;
  }
  if(cloudSyncMessage){
    el.textContent = '⚠ 同步失敗';
    el.style.color = '#ffcdd2';
    el.title = cloudSyncMessage;
    return;
  }
  el.textContent = '☁ 雲端';
  el.style.color = '#c8e6c9';
  el.title = '資料保存在 MongoDB 雲端後端';
}
function noteCloudError(e){
  cloudSyncMessage = String((e && e.message) || e || '同步失敗');
  console.warn('cloud sync', cloudSyncMessage);
  refreshCloudSyncStatus();
}
function noteCloudOk(){
  cloudSyncMessage = '';
  refreshCloudSyncStatus();
}
function requireCloud(actionLabel){
  if(apiEnabled) return true;
  alert2((actionLabel||'此操作')+'需要連接 MongoDB 雲端。請確認 Railway 已設定 MONGODB_URI，並重新整理頁面。');
  return false;
}
function persistProjects(){
  if(!apiEnabled) return;
  clearTimeout(projectsSaveTimer);
  projectsSaveTimer = setTimeout(function(){
    persistProjectsNow().catch(noteCloudError);
  }, 350);
}
async function persistProjectsNow(){
  if(!apiEnabled) return;
  // 尚未從雲端載入完成、或記憶體是空列表時，不得 PUT（登入／切頁／pagehide 曾因此把整庫清掉）
  if(!projectsHydrated) return;
  if(!(projects||[]).length) return;
  await apiFetch('/api/projects', {
    method:'PUT',
    headers:{'Content-Type':'application/json'},
    body: JSON.stringify(slimProjectsPayload())
  });
  noteCloudOk();
}
async function persistDailyNow(){
  if(!apiEnabled || !dailyStateCache) return;
  var seqAtStart = typeof dailyPersistSeq === 'number' ? dailyPersistSeq : 0;
  await apiFetch('/api/daily', {
    method:'PUT',
    headers:{'Content-Type':'application/json'},
    body: JSON.stringify(slimDailyPayload(dailyStateCache))
  });
  // 僅在沒有更新的本地變更時清 dirty，避免舊 PUT 回覆把新變更標成已同步
  if(seqAtStart === dailyPersistSeq){
    try{ localStorage.setItem(DAILY_DIRTY_KEY, '0'); }catch(e){}
  }
  noteCloudOk();
}
function scheduleDailyCloudSave(){
  if(!apiEnabled || !dailyStateCache) return;
  clearTimeout(dailySaveTimer);
  dailySaveTimer = setTimeout(function(){
    persistDailyNow().catch(noteCloudError);
  }, 350);
}
async function flushCloudSaves(){
  if(!apiEnabled) return;
  clearTimeout(projectsSaveTimer);
  clearTimeout(dailySaveTimer);
  projectsSaveTimer = null;
  dailySaveTimer = null;
  // 專案與每日工作分開寫入：任一方失敗不得阻擋另一方，否則會出現
  //「畫面上有任務／刷新後消失」（每日 PUT 被專案錯誤短路）。
  let lastErr = null;
  try{
    await persistProjectsNow();
  }catch(e){
    lastErr = e;
  }
  try{
    await persistDailyNow();
  }catch(e){
    lastErr = e;
  }
  if(lastErr){
    noteCloudError(lastErr);
    throw lastErr;
  }
  noteCloudOk();
}
/**
 * 雲端 users collection 為唯一正式來源（GET 不含密碼）。
 * 回傳本機有、雲端沒有的非 admin 賬號，供登入後以 POST /api/users 救援。
 */
function applyUsersFromCloud(cloudUsers){
  const localCopy = (users||[]).map(normalizeUser).filter(Boolean);
  const orphans = [];
  if(Array.isArray(cloudUsers) && cloudUsers.length){
    users = cloudUsers.map(normalizeUser).filter(Boolean);
    ensureAdminUser();
    const have = {};
    users.forEach(function(u){ have[String(u.login||'').toLowerCase()] = true; });
    localCopy.forEach(function(u){
      const key = String(u.login||'').toLowerCase();
      if(!key || key==='admin' || have[key]) return;
      if(!u.pw) return; // 無密碼無法救援上傳
      orphans.push(u);
    });
  } else {
    users = localCopy.length ? localCopy : [Object.assign({}, SEED_ADMIN)];
    ensureAdminUser();
  }
  ensureAdminUser();
  saveUsersLocal();
  return orphans;
}
async function rescueOrphanUsers(orphans){
  if(!apiEnabled || !authToken || !orphans || !orphans.length) return;
  if(!canCreateEmployee()) return;
  for(let i=0;i<orphans.length;i++){
    const u = orphans[i];
    try{
      await apiFetch('/api/users', {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({
          id: u.id, login: u.login, pw: u.pw, name: u.name,
          position: u.position, identity: u.identity, employment: u.employment, role: u.role, units: u.units||[], unit: u.unit||null,
          dept: u.dept, active: u.active!==false
        })
      });
    }catch(e){ console.warn('rescue user', u.login, e); }
  }
  try{
    const ju = await apiFetch('/api/users');
    if(Array.isArray(ju.users)){
      users = ju.users.map(normalizeUser).filter(Boolean);
      ensureAdminUser();
      saveUsersLocal();
    }
  }catch(e){}
}
async function loadCloudAppData(){
  // 先讀本機快取：若上次雲端寫入失敗（dirty），刷新時不可被舊雲端整包蓋掉。
  let localDaily = null;
  let localDirty = false;
  try{
    const raw = localStorage.getItem(DAILY_KEY);
    if(raw) localDaily = dailyNormalizeState(JSON.parse(raw));
    localDirty = localStorage.getItem(DAILY_DIRTY_KEY) === '1';
  }catch(e){}

  const daily = await apiFetch('/api/daily');
  const cloud = dailyNormalizeState(daily);
  // 只要本機有快取就與雲端合併（done 優先），避免 dirty=0 時舊雲端 open 蓋掉剛剔選的 done。
  const shouldMerge = !!(localDaily && (
    localDirty ||
    (Array.isArray(localDaily.works) && localDaily.works.length) ||
    (Array.isArray(localDaily.recurringTemplates) && localDaily.recurringTemplates.length)
  ));

  const worksBefore = Array.isArray(cloud.works) ? cloud.works.length : 0;
  const tplBefore = Array.isArray(cloud.recurringTemplates) ? cloud.recurringTemplates.length : 0;

  if(shouldMerge){
    dailyStateCache = mergeDailyStates(cloud, localDaily);
  } else {
    dailyStateCache = dedupeDailyState(cloud);
  }

  const deduped =
    (dailyStateCache.works||[]).length < worksBefore ||
    (dailyStateCache.recurringTemplates||[]).length < tplBefore;
  const dailyChanged = purgeSampleDailyState(dailyStateCache) || deduped;
  try{ localStorage.setItem(DAILY_KEY, JSON.stringify(dailyStateCache)); }catch(e){}
  if(dailyChanged || localDirty || shouldMerge){
    try{ await persistDailyNow(); }catch(e){ console.warn('sync daily after load', e); }
  } else {
    try{ localStorage.setItem(DAILY_DIRTY_KEY, '0'); }catch(e){}
  }

  const ps = await apiFetch('/api/projects');
  let incoming = [];
  if(Array.isArray(ps.productionProjects) || Array.isArray(ps.replenishmentProjects) || Array.isArray(ps.secondsProjects) || Array.isArray(ps.reviewProjects)){
    incoming = [].concat(ps.productionProjects||[], ps.replenishmentProjects||[], ps.secondsProjects||[], ps.reviewProjects||[]);
  }
  // 拆欄位若為空陣列，仍要讀舊版混陣列，避免把真實項目當成「沒有資料」
  if(!incoming.length && Array.isArray(ps.projects) && ps.projects.length){
    incoming = ps.projects;
  }
  // 已載入過的列表，不要被一次空的 GET 蓋掉（畫面會空、接著 flush 曾清雲端）
  if(incoming.length || !projectsHydrated){
    projects = incoming;
  }
  projectsHydrated = true;
  // 正規化階段經手人：舊 handler 單值 → handlers[]
  projects.forEach(function(p){
    if(!p) return;
    if(p.type !== 'rep' && p.type !== 'sec' && p.type !== 'rev') p.type = 'dev';
    if(!Array.isArray(p.stages)) p.stages = [];
    if(!Array.isArray(p.comments)) p.comments = [];
    if(!Array.isArray(p.files)) p.files = [];
    if(!Array.isArray(p.logs)) p.logs = [];
    p.stages.forEach(function(s){
      if(!s) return;
      if(!Array.isArray(s.files)) s.files = [];
      setStageHandlers(s, stageHandlers(s));
    });
  });
  // 補齊建立時間並依新→舊排序（列表／首頁共用）
  projects.forEach(function(p){
    if(!p || Number(p.createdAtMs)>0) return;
    const ms = projCreatedMs(p);
    if(ms) p.createdAtMs = ms;
  });
  projects = sortProjectsNewestFirst(projects);
  if(typeof ps.projSeq === 'number') projSeq = ps.projSeq;
  else if(!projects.filter(function(p){ return p.type!=='rep'; }).length) projSeq = 1;
  if(typeof ps.repProjSeq === 'number') repProjSeq = ps.repProjSeq;
  else if(!projects.filter(function(p){ return p.type==='rep'; }).length) repProjSeq = 1;
  if(typeof ps.secProjSeq === 'number') secProjSeq = ps.secProjSeq;
  else if(!projects.filter(function(p){ return p.type==='sec'; }).length) secProjSeq = 1;
  if(typeof ps.revProjSeq === 'number') revProjSeq = ps.revProjSeq;
  else if(!projects.filter(function(p){ return p.type==='rev'; }).length) revProjSeq = 1;
  if(ps.moduleLogs && typeof ps.moduleLogs === 'object'){
    moduleLogs = Object.assign({ daily:[], production:[], replenishment:[], seconds:[], reviews:[], push:[] }, ps.moduleLogs);
  }
  const orphans = applyUsersFromCloud(ps.users);
  let projectsDirty = false;
  if(purgeSampleProjects()) projectsDirty = true;
  if(purgeSampleModuleLogs()) projectsDirty = true;
  if(projectsDirty) await persistProjectsNow();
  await loadNotifications();
  if(orphans && orphans.length) await rescueOrphanUsers(orphans);
}
/* ═══════════ 上傳進度彈窗（獨立於表單 modal） ═══════════ */
var _uploadUi = {
  active: false,
  batch: false,
  resolveWait: null
};
function ensureUploadProgressDom(){
  var bg = document.getElementById('upload-progress-bg');
  if(bg) return bg;
  bg = document.createElement('div');
  bg.id = 'upload-progress-bg';
  bg.className = 'upload-progress-bg hidden';
  bg.setAttribute('aria-live', 'polite');
  bg.innerHTML = '<div class="upload-progress-card" id="upload-progress-card"></div>';
  document.body.appendChild(bg);
  return bg;
}
function openUploadProgressUI(opts){
  opts = opts || {};
  _uploadUi.active = true;
  _uploadUi.batch = !!opts.batch;
  _uploadUi.resolveWait = null;
  var bg = ensureUploadProgressDom();
  var card = document.getElementById('upload-progress-card');
  var title = opts.title || '上傳附件';
  var name = opts.name || '';
  var total = Math.max(1, Number(opts.total) || 1);
  var index = Math.max(1, Number(opts.index) || 1);
  if(card){
    card.innerHTML =
      '<h3>📤 '+escHtml(title)+'</h3>'+
      '<p class="up-name" id="upload-progress-name">'+escHtml(name || '準備上傳…')+'</p>'+
      '<div class="upload-progress-bar"><i id="upload-progress-fill" style="width:0%"></i></div>'+
      '<div class="upload-progress-meta" id="upload-progress-meta">'+
        (total>1 ? ('檔案 '+index+'／'+total+' · ') : '')+'0%'+
      '</div>'+
      '<div class="upload-progress-result" id="upload-progress-result"></div>'+
      '<div class="actions" id="upload-progress-actions" style="display:none"></div>';
  }
  bg.classList.remove('hidden');
}
function updateUploadProgressUI(opts){
  opts = opts || {};
  if(!_uploadUi.active) return;
  var nameEl = document.getElementById('upload-progress-name');
  var fill = document.getElementById('upload-progress-fill');
  var meta = document.getElementById('upload-progress-meta');
  var pct = Math.max(0, Math.min(100, Math.round(Number(opts.pct) || 0)));
  var total = Math.max(1, Number(opts.total) || 1);
  var index = Math.max(1, Number(opts.index) || 1);
  if(nameEl && opts.name!=null) nameEl.textContent = String(opts.name || '');
  if(fill) fill.style.width = pct + '%';
  if(meta){
    meta.textContent = (total>1 ? ('檔案 '+index+'／'+total+' · ') : '') + pct + '%';
  }
}
function finishUploadProgressUI(opts){
  opts = opts || {};
  if(!_uploadUi.active) return Promise.resolve();
  var result = document.getElementById('upload-progress-result');
  var actions = document.getElementById('upload-progress-actions');
  var fill = document.getElementById('upload-progress-fill');
  var ok = opts.ok !== false;
  if(fill) fill.style.width = ok ? '100%' : (fill.style.width || '0%');
  if(result){
    result.className = 'upload-progress-result ' + (ok ? 'ok' : 'err');
    result.textContent = opts.message || (ok ? '上傳成功' : '上傳失敗');
  }
  function hide(){
    var bg = document.getElementById('upload-progress-bg');
    if(bg) bg.classList.add('hidden');
    _uploadUi.active = false;
    _uploadUi.batch = false;
    var waiter = _uploadUi.resolveWait;
    _uploadUi.resolveWait = null;
    if(waiter) waiter();
  }
  if(ok){
    if(actions){ actions.style.display = 'none'; actions.innerHTML = ''; }
    return new Promise(function(resolve){
      setTimeout(function(){ hide(); resolve(); }, opts.holdMs != null ? opts.holdMs : 900);
    });
  }
  return new Promise(function(resolve){
    _uploadUi.resolveWait = resolve;
    if(actions){
      actions.style.display = 'flex';
      actions.innerHTML = '<button type="button" class="btn sm" id="upload-progress-ok">確定</button>';
      var btn = document.getElementById('upload-progress-ok');
      if(btn){
        btn.onclick = function(){ hide(); };
      }
    } else {
      hide();
    }
  });
}
function cloudUploadViaXhr(file, onProgress){
  return new Promise(function(resolve, reject){
    var xhr = new XMLHttpRequest();
    xhr.open('POST', apiUrl('/api/files'));
    if(authToken) xhr.setRequestHeader('Authorization', 'Bearer '+authToken);
    xhr.withCredentials = true;
    xhr.upload.onprogress = function(e){
      if(!e.lengthComputable || typeof onProgress !== 'function') return;
      onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = function(){
      if(xhr.status === 401){
        try{ clearAuthToken(); }catch(_e){}
        reject(new Error('未登入或工作階段已過期，請重新登入。'));
        return;
      }
      if(xhr.status < 200 || xhr.status >= 300){
        var msg = xhr.statusText || ('HTTP '+xhr.status);
        try{
          var j = JSON.parse(xhr.responseText || '{}');
          if(j && j.error) msg = j.error;
        }catch(_e){}
        reject(new Error(msg));
        return;
      }
      try{ resolve(JSON.parse(xhr.responseText || '{}')); }
      catch(e){ reject(new Error('上傳回應無效')); }
    };
    xhr.onerror = function(){ reject(new Error('網絡錯誤，上傳失敗')); };
    xhr.onabort = function(){ reject(new Error('上傳已取消')); };
    var fd = new FormData();
    fd.append('file', file);
    xhr.send(fd);
  });
}
async function cloudUploadFile(file, opts){
  opts = opts || {};
  var silentUi = !!opts.silentUi;
  var ownUi = !silentUi;
  var onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  if(ownUi){
    openUploadProgressUI({
      title: opts.title || '上傳附件',
      name: (file && file.name) || '檔案',
      total: 1,
      index: 1
    });
  }
  try{
    if(!apiEnabled){
      if(onProgress) onProgress(30);
      updateUploadProgressUI({ name:(file&&file.name)||'檔案', pct:60, total:1, index:1 });
      var local = { name:file.name, dataUrl: await readFileAsDataUrl(file) };
      if(onProgress) onProgress(100);
      updateUploadProgressUI({ name:local.name, pct:100, total:1, index:1 });
      if(ownUi) await finishUploadProgressUI({ ok:true, message:'已處理：'+local.name });
      return local;
    }
    var j = await cloudUploadViaXhr(file, function(pct){
      if(onProgress) onProgress(pct);
      if(ownUi || _uploadUi.active){
        updateUploadProgressUI({
          name: (file && file.name) || '檔案',
          pct: pct,
          total: opts.total || 1,
          index: opts.index || 1
        });
      }
    });
    var result = {
      name: (file && file.name) || j.name,
      driveFileId: j.id,
      mimeType: j.mimeType,
      dataUrl: withFileToken(apiUrl('/api/files/'+j.id))
    };
    if(ownUi) await finishUploadProgressUI({ ok:true, message:'上傳成功：'+result.name });
    return result;
  }catch(e){
    if(ownUi){
      await finishUploadProgressUI({ ok:false, message:'上傳失敗：'+((e && e.message) || e) });
    }
    throw e;
  }
}
async function cloudUploadFiles(files, opts){
  opts = opts || {};
  var list = Array.prototype.slice.call(files || []).filter(Boolean);
  if(!list.length) return [];
  openUploadProgressUI({
    title: opts.title || '上傳附件',
    name: list[0].name || '檔案',
    total: list.length,
    index: 1,
    batch: true
  });
  var out = [];
  try{
    for(var i=0;i<list.length;i++){
      var f = list[i];
      updateUploadProgressUI({ name:f.name||('檔案 '+(i+1)), pct:0, total:list.length, index:i+1 });
      var up = await cloudUploadFile(f, {
        silentUi: true,
        total: list.length,
        index: i+1,
        onProgress: function(pct){
          updateUploadProgressUI({ name:f.name||('檔案 '+(i+1)), pct:pct, total:list.length, index:i+1 });
        }
      });
      out.push(up);
      updateUploadProgressUI({ name:f.name||('檔案 '+(i+1)), pct:100, total:list.length, index:i+1 });
    }
    await finishUploadProgressUI({
      ok: true,
      message: '已成功上傳 '+out.length+' 個檔案'
    });
    return out;
  }catch(e){
    await finishUploadProgressUI({
      ok: false,
      message: '上傳失敗（已完成 '+out.length+'／'+list.length+'）：'+((e && e.message) || e)
    });
    throw e;
  }
}
async function cloudDeleteFile(fileId){
  if(!apiEnabled || !fileId) return;
  try{
    await apiFetch('/api/files/'+encodeURIComponent(fileId), { method:'DELETE' });
  }catch(_e){ /* 引用已從項目移除即可；實體刪除失敗不阻斷 */ }
}
async function cloudUploadDataUrl(name, dataUrl, opts){
  if(!apiEnabled) return { name:name, dataUrl:dataUrl };
  const blob = await (await fetch(dataUrl)).blob();
  const file = new File([blob], name || 'file.bin', { type: blob.type || 'application/octet-stream' });
  return cloudUploadFile(file, opts);
}
function fileHref(f){
  if(!f) return '#';
  if(typeof f === 'string') return '#';
  var driveFileId = fileStorageId(f);
  if(driveFileId) return withFileToken(apiUrl('/api/files/'+driveFileId));
  return f.dataUrl || '#';
}
async function initCloud(){
  apiReady = false;
  try{ clearAuthToken(); }catch(e){}
  try{
    const health = await apiFetch('/api/health');
    apiEnabled = !!(health.mongoConfigured || health.configured || health.driveConfigured);
    if(!apiEnabled){
      console.warn('API up but MongoDB not configured; using local mode.');
      loadUsersLocal();
      apiReady = true;
      return;
    }
    // 取消自動登入：不依本機 token／cookie 恢復工作階段，每次開啟都要重新登入
    try{
      await apiFetch('/api/auth/logout', { method:'POST', headers:{'Content-Type':'application/json'}, body:'{}' });
    }catch(_e){}
    clearAuthToken();
    loadUsersLocal();
  }catch(e){
    console.warn('Cloud init failed, fallback to local mode:', e);
    apiEnabled = false;
    loadUsersLocal();
    loadNotificationsLocal();
  }
  apiReady = true;
}

/* ═══════════ 信箱／推送通知 ═══════════ */
function loadNotificationsLocal(){
  try{
    const raw = localStorage.getItem(NOTIF_KEY);
    if(!raw){ notifications = []; notifSeq = 1; return; }
    const j = JSON.parse(raw);
    notifications = Array.isArray(j.notifications) ? j.notifications : [];
    notifSeq = typeof j.notifSeq === 'number' ? j.notifSeq : 1;
  }catch(e){
    notifications = [];
    notifSeq = 1;
  }
}
function saveNotificationsLocal(){
  try{
    const slim = notifications.map(n=>{
      const copy = Object.assign({}, n);
      if(Array.isArray(copy.attachments)) copy.attachments = copy.attachments.map(slimFileRef);
      return copy;
    });
    localStorage.setItem(NOTIF_KEY, JSON.stringify({ notifications: slim, notifSeq }));
  }catch(e){}
}
async function loadNotifications(){
  if(!apiEnabled){
    loadNotificationsLocal();
    refreshMailboxUi();
    return;
  }
  try{
    const ns = await apiFetch('/api/notifications');
    notifications = Array.isArray(ns.notifications) ? ns.notifications : [];
    notifSeq = typeof ns.notifSeq === 'number' ? ns.notifSeq : 1;
  }catch(e){
    console.warn('load notifications', e);
  }
  refreshMailboxUi();
}
function notifPriorityRank(p){
  if(p==='緊急') return 0;
  if(p==='重要') return 1;
  return 2;
}
function isNotifUnreadForMe(n){
  if(!currentUser || !n) return false;
  // 推送通知完結／取消後不可再確認已讀，亦不計入未讀待辦
  if(!isTransferNotice(n) && n.status && n.status!=='進行中') return false;
  const rec = (n.recipients||[]).find(r => String(r.userId) === String(currentUser.id));
  if(!rec) return false;
  if(rec.status) return rec.status !== 'read';
  return !rec.read;
}
function isPushNoticeConfirmable(n){
  if(!n || isTransferNotice(n)) return false;
  return !n.status || n.status==='進行中';
}
function notifReadStats(n){
  const recs = Array.isArray(n && n.recipients) ? n.recipients : [];
  let read = 0, opened = 0, unopen = 0;
  recs.forEach(function(r){
    const st = r.status || (r.read ? 'read' : 'unopen');
    if(st==='read') read++;
    else if(st==='opened') opened++;
    else unopen++;
  });
  return { total: recs.length, read: read, opened: opened, unopen: unopen };
}
function recipientReadStatus(r){
  if(!r) return 'unopen';
  if(r.status==='read' || r.status==='opened' || r.status==='unopen') return r.status;
  return r.read ? 'read' : 'unopen';
}
function recipientReadStatusTag(st){
  if(st==='read') return '<span class="tag" style="background:#e8f5e9;color:#2e7d32">已讀</span>';
  if(st==='opened') return '<span class="tag" style="background:#fff8e1;color:#8d6e00">已開啟</span>';
  return '<span class="tag" style="background:#ffebee;color:#c62828">未讀</span>';
}
function sortMailboxItems(list, preferUnread){
  const arr = (list || []).slice();
  arr.sort(function(a,b){
    if(preferUnread){
      const au = isNotifUnreadForMe(a) ? 0 : 1;
      const bu = isNotifUnreadForMe(b) ? 0 : 1;
      if(au!==bu) return au - bu;
    }
    const dt = (b.createdAtMs||0) - (a.createdAtMs||0);
    if(dt!==0) return dt;
    return notifPriorityRank(a.priority) - notifPriorityRank(b.priority);
  });
  return arr;
}
function myInboxItems(){
  if(!currentUser) return [];
  const uid = currentUser.id;
  return sortMailboxItems(
    notifications.filter(n => (n.recipients||[]).some(r => r.userId === uid)),
    true
  );
}
function mySentItems(){
  if(!currentUser) return [];
  const uid = String(currentUser.id);
  return sortMailboxItems(
    notifications.filter(n => String(n.fromUserId||'') === uid),
    false
  );
}
function myMailboxItems(){
  return mailboxTab === 'sent' ? mySentItems() : myInboxItems();
}
function mailboxNoticeSearchBlob(n){
  if(!n) return '';
  const segs = Array.isArray(n.contentSegments) ? n.contentSegments.join(' ') : '';
  const cat = (NOTICE_CAT_META[noticeCatKey(n)]||{}).name || '';
  return [
    n.title, n.summary, n.content, segs, n.fromName, n.priority, cat,
    n.category, n.actionType, n.id,
    n.poll && n.poll.question,
    n.poll && Array.isArray(n.poll.options) ? n.poll.options.map(function(o){ return o.text || o; }).join(' ') : ''
  ].map(function(x){ return String(x||''); }).join(' ');
}
function filterMailboxItems(list, kw){
  const q = String(kw||'').trim().toLowerCase();
  if(!q) return list || [];
  return (list||[]).filter(function(n){
    return mailboxNoticeSearchBlob(n).toLowerCase().indexOf(q)>=0;
  });
}
function setMailboxSearchKw(kw, opts){
  opts = opts || {};
  mailboxSearchKw = String(kw||'');
  const input = document.getElementById('mailbox-search-input');
  if(input && opts.syncInput!==false && input.value!==mailboxSearchKw){
    input.value = mailboxSearchKw;
  }
  if(opts.refresh!==false) refreshMailboxUi();
}
function clearMailboxSearch(){
  setMailboxSearchKw('', { syncInput:true, refresh:true });
}
function unreadCount(){
  if(!currentUser) return 0;
  return notifications.filter(function(n){ return isNotifUnreadForMe(n); }).length;
}
function setMailboxTab(tab){
  mailboxTab = (tab === 'sent') ? 'sent' : 'inbox';
  const inboxBtn = document.getElementById('mailbox-tab-inbox');
  const sentBtn = document.getElementById('mailbox-tab-sent');
  if(inboxBtn) inboxBtn.classList.toggle('active', mailboxTab==='inbox');
  if(sentBtn) sentBtn.classList.toggle('active', mailboxTab==='sent');
  refreshMailboxUi();
}
function notifPriorityTag(p){
  const cls = p==='緊急' ? 'n-pri-urgent' : (p==='重要' ? 'n-pri-important' : 'n-pri-normal');
  return `<span class="tag ${cls}">${p||'一般'}</span>`;
}
function findMailboxItem(id){
  return (notifications||[]).find(function(n){ return n.id === id; }) || null;
}
async function openMailboxDetail(id){
  mailboxDetailId = id;
  mailboxDetailTab = mailboxTab;
  const bg = document.getElementById('mailbox-detail-bg');
  if(bg) bg.classList.remove('hidden');
  const item = findMailboxItem(id);
  if(item && !isTransferNotice(item) && mailboxTab==='inbox' && apiEnabled && currentUser){
    try{
      await apiFetch('/api/notifications/'+encodeURIComponent(id)+'/open', { method:'POST', headers:{'Content-Type':'application/json'}, body:'{}' });
      await loadNotifications();
    }catch(_e){}
  }
  refreshMailboxDetailUi();
}
function closeMailboxDetail(){
  mailboxDetailId = null;
  const bg = document.getElementById('mailbox-detail-bg');
  if(bg) bg.classList.add('hidden');
}
function mailboxReceiptHtml(item){
  const recs = Array.isArray(item.recipients) ? item.recipients : [];
  const stats = notifReadStats(item);
  const readList = recs.filter(function(r){ return recipientReadStatus(r)==='read'; });
  const openedList = recs.filter(function(r){ return recipientReadStatus(r)==='opened'; });
  const unopenList = recs.filter(function(r){ return recipientReadStatus(r)==='unopen'; });
  function rowHtml(r, timeField){
    const name = escHtml(userName(r.userId) || r.userId || '—');
    const t = timeField==='confirm' ? (r.confirmTime || r.readAt) : (timeField==='open' ? r.openTime : null);
    if(t) return '<li>'+name+' <span style="color:#90a4ae">（'+escHtml(t)+'）</span></li>';
    return '<li>'+name+'</li>';
  }
  return '<div class="md-receipts">'
    +'<h4>已讀回條</h4>'
    +'<div class="md-receipt-summary">已讀 '+stats.read+'｜已開啟 '+stats.opened+'｜未讀 '+stats.unopen+'（共 '+stats.total+'）</div>'
    +'<div style="font-size:12px;font-weight:bold;color:#2e7d32;margin-bottom:4px">已讀</div>'
    +(readList.length ? '<ul>'+readList.map(function(r){ return rowHtml(r, 'confirm'); }).join('')+'</ul>' : '<p class="md-receipt-empty">尚無已讀</p>')
    +'<div style="font-size:12px;font-weight:bold;color:#8d6e00;margin-bottom:4px">已開啟</div>'
    +(openedList.length ? '<ul>'+openedList.map(function(r){ return rowHtml(r, 'open'); }).join('')+'</ul>' : '<p class="md-receipt-empty">尚無已開啟未確認</p>')
    +'<div style="font-size:12px;font-weight:bold;color:#c62828;margin-bottom:4px">未讀</div>'
    +(unopenList.length ? '<ul>'+unopenList.map(function(r){ return rowHtml(r, null); }).join('')+'</ul>' : '<p class="md-receipt-empty">無人未讀</p>')
    +'</div>';
}
function refreshMailboxDetailUi(){
  if(!mailboxDetailId) return;
  const titleEl = document.getElementById('mailbox-detail-title');
  const bodyEl = document.getElementById('mailbox-detail-body');
  const actionsEl = document.getElementById('mailbox-detail-actions');
  const readBtn = document.getElementById('mailbox-detail-read-btn');
  if(!titleEl || !bodyEl || !actionsEl || !readBtn) return;
  const item = findMailboxItem(mailboxDetailId);
  if(!item){
    titleEl.textContent = '通知';
    bodyEl.innerHTML = '<p style="color:#888;font-size:13px">找不到此通知。</p>';
    actionsEl.innerHTML = '';
    readBtn.classList.add('hidden');
    return;
  }
  const isSentView = mailboxDetailTab === 'sent';
  const uid = currentUser && currentUser.id;
  const rec = uid ? (item.recipients||[]).find(function(r){ return r.userId === uid; }) : null;
  const isRead = !!(rec && rec.read);
  titleEl.textContent = item.title || (item.content||'').slice(0,40) || '（無標題）';
  const metaTo = isSentView
    ? '｜收件 '+(Array.isArray(item.recipients)?item.recipients.length:0)+' 人'
    : '｜來自 '+escHtml(item.fromName||'—');
  bodyEl.innerHTML =
    '<div class="md-meta">'+escHtml(item.category||'一般通知')+'｜'+notifPriorityTag(item.priority)
    +(item.whatsappNotified?'｜已whatsApp通知':'')
    +'｜'+escHtml(item.createdAt||'')+metaTo+'</div>'
    +(isSentView
      ? '<div class="md-content">'+escHtml(item.content||'（無內容）')+'</div>'
      : noticeSegmentsReadHtml(item, {
          isRecipient: !!rec,
          confirmed: isRead,
          interactive: true
        }))
    +noticePollHtml(item, { canVote: !isSentView && !!rec })
    +notifAttachHtml(noticeAttachmentsForDisplay(item))
    +(isSentView ? mailboxReceiptHtml(item) : '');
  if(isSentView){
    actionsEl.innerHTML = noticeCtaButtonHtml(item, { className: 'btn green sm' });
    readBtn.classList.add('hidden');
  } else if(isTransferNotice(item)){
    actionsEl.innerHTML = transferMailboxActionsHtml(item);
    readBtn.classList.remove('hidden');
    readBtn.className = 'md-read-toggle '+(isRead?'is-read':'is-unread');
    readBtn.textContent = isRead ? '已讀' : '未讀';
    readBtn.title = isRead ? '點擊改為未讀' : '點擊改為已讀';
  } else {
    const ctaBtn = noticeCtaButtonHtml(item, { className: 'btn green sm' });
    actionsEl.innerHTML = (ctaBtn ? ctaBtn+' ' : '')
      +'<button type="button" class="btn sm" data-call="openPushNotice" data-arg0="'+escHtml(String(item.id))+'">在推送通知開啟</button>';
    readBtn.classList.remove('hidden');
    if(isRead){
      readBtn.className = 'md-read-toggle is-read';
      readBtn.textContent = '已確認';
      readBtn.title = '已確認閱讀（不可改回）';
    } else if(!isPushNoticeConfirmable(item)){
      readBtn.className = 'md-read-toggle is-read';
      readBtn.textContent = '已完結未確認';
      readBtn.title = '通知已完結，無法再確認已讀';
    } else {
      const segsReady = allNoticeSegmentsTicked(item);
      readBtn.className = 'md-read-toggle is-unread';
      readBtn.textContent = '確認已讀';
      readBtn.title = segsReady
        ? '確認已閱讀及知悉'
        : '請先勾選所有段落的「本人已閱讀本段內容」';
      readBtn.style.opacity = segsReady ? '' : '0.7';
    }
  }
}
async function toggleMailboxDetailRead(){
  if(!mailboxDetailId || !currentUser) return;
  if(mailboxDetailTab === 'sent') return;
  const item = findMailboxItem(mailboxDetailId);
  if(!item) return;
  if(!isTransferNotice(item)){
    if(!isPushNoticeConfirmable(item)){
      alert2('此通知已完結，無法再確認已讀。');
      return;
    }
    if(isNotifUnreadForMe(item)){
      askConfirmMailboxRead(mailboxDetailId);
    }
    return;
  }
  const rec = (item.recipients||[]).find(function(r){ return r.userId === currentUser.id; });
  const isRead = !!(rec && rec.read);
  await setNotifReadState(mailboxDetailId, !isRead);
}
function askConfirmMailboxRead(id){
  const item = findMailboxItem(id);
  if(item && !isPushNoticeConfirmable(item)){
    alert2('此通知已完結，無法再確認已讀。');
    return;
  }
  if(item && noticeContentSegments(item).length && !allNoticeSegmentsTicked(item)){
    alert2('請先在本則通知逐段勾選「本人已閱讀本段內容」，再確認整則已讀。');
    return;
  }
  showModal(
    '<h3>確認已讀？</h3>'+
    '<p style="font-size:14px;line-height:1.6">確定已閱讀並知悉此通知內容？<br><span style="color:#888">確認後將標記為已讀，通常不可改回。</span></p>'+
    '<div class="actions">'+
      '<button type="button" class="btn gray sm" onclick="closeModal()">取消</button>'+
      '<button type="button" class="btn green sm" data-call="doConfirmMailboxRead" data-arg0="'+escHtml(String(id))+'">確定確認已讀</button>'+
    '</div>'
  );
}
async function doConfirmMailboxRead(id){
  closeModal();
  if(!id || !currentUser) return;
  const item = findMailboxItem(id);
  if(item && !isPushNoticeConfirmable(item)){
    alert2('此通知已完結，無法再確認已讀。');
    return;
  }
  if(item && !allNoticeSegmentsTicked(item)){
    alert2('請先勾選所有段落的已讀，才能確認整則通知。');
    refreshMailboxDetailUi();
    return;
  }
  try{
    await apiFetch('/api/notifications/'+encodeURIComponent(id)+'/confirm', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ segmentTicks: myNoticeSegmentTicks(item) })
    });
    await loadNotifications();
    refreshMailboxUi();
    refreshMailboxDetailUi();
    alert2('已成功確認閱讀。');
  }catch(e){ alert2('確認失敗：'+(e.message||e)); }
}
function refreshMailboxUi(){
  const badge = document.getElementById('mailbox-badge');
  const list = document.getElementById('mailbox-list');
  const inboxBtn = document.getElementById('mailbox-tab-inbox');
  const sentBtn = document.getElementById('mailbox-tab-sent');
  if(inboxBtn) inboxBtn.classList.toggle('active', mailboxTab==='inbox');
  if(sentBtn) sentBtn.classList.toggle('active', mailboxTab==='sent');
  if(!badge || !list) return;
  const n = unreadCount();
  if(n > 0){
    badge.textContent = n > 99 ? '99+' : String(n);
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
  if(!currentUser){
    list.innerHTML = '<p class="mailbox-empty">登入後可查看通知。</p>';
    closeMailboxDetail();
    return;
  }
  const searchInput = document.getElementById('mailbox-search-input');
  if(searchInput && document.activeElement!==searchInput && searchInput.value!==mailboxSearchKw){
    searchInput.value = mailboxSearchKw;
  }
  const allItems = myMailboxItems();
  const items = filterMailboxItems(allItems, mailboxSearchKw);
  const isSent = mailboxTab === 'sent';
  if(!allItems.length){
    list.innerHTML = '<p class="mailbox-empty">'+(isSent?'尚無發送記錄。':'暫無通知。')+'</p>';
  } else if(!items.length){
    list.innerHTML = '<p class="mailbox-empty">沒有符合「'+escHtml(String(mailboxSearchKw).trim())+'」的通知。</p>';
  } else {
    const uid = currentUser.id;
    list.innerHTML = items.map(item=>{
      const title = item.title || (item.content||'').slice(0,40) || '（無標題）';
      const nidAttr = escHtml(String(item.id));
      let statusHtml;
      let rowClass = 'mailbox-row';
      if(isSent){
        const st = notifReadStats(item);
        statusHtml = '<span class="mb-status mb-receipt">已讀 '+st.read+'｜開 '+st.opened+'｜未 '+st.unopen+'</span>';
      } else {
        const rec = (item.recipients||[]).find(r => r.userId === uid);
        const st = recipientReadStatus(rec);
        const ended = !isTransferNotice(item) && item.status && item.status!=='進行中';
        if(st!=='read' && !ended) rowClass += ' unread';
        if(st==='read') statusHtml = '<span class="mb-status">已讀</span>';
        else if(ended) statusHtml = '<span class="mb-status">完結未確認</span>';
        else statusHtml = '<span class="mb-status">'+(st==='opened'?'已開啟':'未讀')+'</span>';
      }
      const who = isSent
        ? '<span class="mb-from">收件 '+(Array.isArray(item.recipients)?item.recipients.length:0)+' 人</span>'
        : '<span class="mb-from">'+escHtml(item.fromName||'—')+'</span>';
      return '<div class="'+rowClass+'" data-nid="'+nidAttr+'">'
        +'<div class="mailbox-row-main"><div class="mailbox-row-line">'
        +statusHtml
        +notifPriorityTag(item.priority)
        +(item.poll && item.poll.question?'<span class="tag" style="background:#f3e5f5;color:#6a1b9a">投票</span>':'')
        +noticeWhatsappTag(item)
        +'<span class="mb-date">'+escHtml(item.createdAt||'')+'</span>'
        +'<span class="mb-title">'+escHtml(title)+'</span>'
        +who
        +'</div></div></div>';
    }).join('');
  }
  if(mailboxDetailId) refreshMailboxDetailUi();
}
function bindMailboxDelegates(){
  const list = document.getElementById('mailbox-list');
  if(list && list.dataset.bound!=='1'){
    list.dataset.bound = '1';
    list.addEventListener('click', function(e){
      const row = e.target && e.target.closest ? e.target.closest('.mailbox-row') : null;
      if(!row || !list.contains(row)) return;
      const id = row.getAttribute('data-nid');
      if(id) openMailboxDetail(id);
    });
  }
  const search = document.getElementById('mailbox-search-input');
  if(search && search.dataset.bound!=='1'){
    search.dataset.bound = '1';
    search.addEventListener('input', function(){
      setMailboxSearchKw(search.value, { syncInput:false, refresh:true });
    });
    search.addEventListener('keydown', function(e){
      if(e.key==='Escape'){
        e.preventDefault();
        clearMailboxSearch();
        search.blur();
      }
    });
  }
  const actions = document.getElementById('mailbox-detail-actions');
  if(actions && actions.dataset.bound!=='1'){
    actions.dataset.bound = '1';
    actions.addEventListener('click', function(e){
      const btn = e.target && e.target.closest ? e.target.closest('[data-tid][data-decision]') : null;
      if(!btn || !actions.contains(btn)) return;
      e.preventDefault();
      e.stopPropagation();
      decideTransferFromMailbox(btn.getAttribute('data-tid'), btn.getAttribute('data-decision'));
    });
  }
}
function holdBusy(el, result){
  if(!el || !result || typeof result.then !== 'function') return result;
  const btn = (el.tagName==='BUTTON' || (el.classList && el.classList.contains('btn'))) ? el : (el.closest ? el.closest('button, .btn') : null);
  if(!btn || btn.dataset.busy==='1') return result;
  const prev = btn.textContent;
  const swapText = btn.tagName==='BUTTON' && !btn.querySelector('*') && prev && prev.length <= 16;
  btn.dataset.busy = '1';
  btn.classList.add('is-busy');
  btn.setAttribute('aria-busy', 'true');
  if(swapText) btn.textContent = '處理中…';
  return Promise.resolve(result).finally(function(){
    if(!btn.isConnected) return;
    btn.dataset.busy = '';
    btn.classList.remove('is-busy');
    btn.removeAttribute('aria-busy');
    if(swapText) btn.textContent = prev;
  });
}
function bindStaticChrome(){
  if(document.body.dataset.chromeBound==='1') return;
  document.body.dataset.chromeBound = '1';
  document.addEventListener('touchstart', function(){}, {passive:true});
  const loginBtn = document.getElementById('btn-login');
  if(loginBtn) loginBtn.addEventListener('click', function(){
    if(loginBtn.dataset.busy==='1') return;
    holdBusy(loginBtn, doLogin());
  });
  const logoutBtn = document.getElementById('btn-logout');
  if(logoutBtn) logoutBtn.addEventListener('click', function(){ logout(); });
  const mailboxBtn = document.getElementById('mailbox-btn');
  if(mailboxBtn) mailboxBtn.addEventListener('click', function(e){ toggleMailbox(e); });

  document.addEventListener('click', function(e){
    const t = e.target;
    if(!t || !t.closest) return;
    if(!t.closest('.tp-combo')){
      try{ transferComboCloseAll(); }catch(_e){}
    }
    if(t.id==='mailbox-modal-bg'){ closeMailbox(); return; }
    if(t.id==='mailbox-detail-bg'){ closeMailboxDetail(); return; }
    const actionEl = t.closest('[data-action]');
    const action = actionEl ? actionEl.getAttribute('data-action') : '';
    if(action==='close-mailbox'){ closeMailbox(); return; }
    if(action==='close-mailbox-detail'){ closeMailboxDetail(); return; }
    if(action==='clear-mailbox-search'){ clearMailboxSearch(); return; }
    if(action==='tab-inbox'){ setMailboxTab('inbox'); return; }
    if(action==='tab-sent'){ setMailboxTab('sent'); return; }
    if(action==='toggle-read'){ toggleMailboxDetailRead(); return; }
    if(action==='dismiss-update'){ dismissAppUpdate(); return; }
    if(action==='apply-update'){ applyAppUpdate(); return; }
    if(action==='close-modal'){ closeModal(); return; }
    if(action==='submit-transfer-apply-cart'){
      holdBusy(actionEl, submitTransferApplyCart());
      return;
    }
    if(action==='tf-apply-add-cart'){
      addTransferApplyCartLine();
      return;
    }
    if(action==='tf-apply-remove-cart'){
      const idx = Number(actionEl.getAttribute('data-idx'));
      if(Number.isFinite(idx)) removeTransferApplyCartLine(idx);
      return;
    }
    if(action==='tf-apply-select-product'){
      const pid = actionEl.getAttribute('data-pid');
      if(pid!=null) selectTransferApplyProduct(pid);
      return;
    }
    if(action==='toggle-transfer-timeline'){
      const tid = actionEl.getAttribute('data-tid');
      if(tid) toggleTransferHistoryExpand(tid);
      return;
    }
    if(action==='toggle-transfer-inv'){
      if(t.closest('[data-call], button, input, select, textarea, a')){
        // 列上的編輯／刪除等按鈕繼續走 data-call
      } else {
        const pid = actionEl.getAttribute('data-pid');
        if(pid) toggleTransferInvExpand(pid);
        return;
      }
    }
    if(action==='submit-transfer-product'){ holdBusy(actionEl, submitTransferProduct()); return; }
    if(action==='submit-transfer-product-edit'){ holdBusy(actionEl, submitTransferProductEdit()); return; }
    if(action==='confirm-push-read'){
      const nid = actionEl.getAttribute('data-nid');
      if(nid) askConfirmPushRead(nid);
      return;
    }
    if(action==='submit-push-end'){
      const nid = actionEl.getAttribute('data-nid');
      if(nid) holdBusy(actionEl, submitPushEnd(nid));
      return;
    }
    if(action==='submit-push-publish'){ closeModal(); holdBusy(actionEl, sendPushNotification()); return; }
    if(action==='submit-transfer-stock'){
      const pid = actionEl.getAttribute('data-pid');
      if(pid!=null) holdBusy(actionEl, submitTransferStockEdit(pid));
      return;
    }
    const callEl = t.closest('[data-call]');
    if(callEl){
      const fnName = callEl.getAttribute('data-call') || '';
      const fn = typeof window[fnName] === 'function' ? window[fnName] : null;
      if(!fn) return;
      if((callEl.tagName==='BUTTON' || callEl.classList.contains('btn')) && (callEl.dataset.busy==='1' || callEl.disabled)) return;
      const args = [];
      for(let i = 0; i < 8; i++){
        const raw = callEl.getAttribute('data-arg' + i);
        if(raw === null) break;
        if(raw === 'true') args.push(true);
        else if(raw === 'false') args.push(false);
        else if(/^-?\d+(\.\d+)?$/.test(raw)) args.push(Number(raw));
        else args.push(raw);
      }
      e.preventDefault();
      try{ holdBusy(callEl, fn.apply(null, args)); }catch(err){ console.error(fnName, err); }
      return;
    }
  });
  bindMailboxDelegates();
}
function transferMailboxJumpBtn(transferId){
  if(!transferId) return '';
  return '<button type="button" class="btn sm" data-call="openTransferFromNotice" data-arg0="'+escHtml(String(transferId))+'">前往調動記錄</button>';
}
function openTransferFromNotice(transferId){
  transferId = String(transferId||'').trim();
  if(!transferId) return;
  if(!currentUser){ alert2('請先登入。'); return; }
  if(!apiEnabled){ alert2('需要連接 MongoDB 雲端。'); return; }
  try{ closeMailbox(); }catch(e){}
  transferHistoryExpandedId = transferId;
  go('transferHistory');
  loadTransferOrders(true).then(function(){ render(); }).catch(function(){ render(); });
}
function transferMailboxActionsHtml(item){
  if(!item || item.actionType!=='transfer_decide' || !item.transferId) return '';
  const jump = transferMailboxJumpBtn(item.transferId);
  const wrapStart = '<div class="mailbox-transfer-actions" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">';
  if(item.transferResolved){
    return wrapStart
      +'<span style="font-size:12px;color:#78909c">此調動已處理'+(item.transferDecision?'：'+escHtml(item.transferDecision):'')+'</span>'
      +jump
      +'</div>';
  }
  const isOwn = currentUser && String(item.fromUserId||'')===String(currentUser.id);
  if(isOwn){
    return wrapStart
      +'<span style="font-size:12px;color:#78909c">你是申請人，不可自行審批。</span>'
      +jump
      +'</div>';
  }
  const tidAttr = escHtml(String(item.transferId));
  return wrapStart
    +'<button type="button" class="btn sm green" data-tid="'+tidAttr+'" data-decision="approve">確認</button>'
    +'<button type="button" class="btn sm red" data-tid="'+tidAttr+'" data-decision="reject">拒絕</button>'
    +jump
    +'</div>';
}
async function decideTransferFromMailbox(transferId, decision){
  if(!apiEnabled || !authToken){ alert2('需要連接雲端。'); return; }
  let reason = '';
  if(decision==='reject'){
    reason = prompt('拒絕理由（可留空）：') || '';
  }else if(!confirm('確認通過此調動？通過後會立即扣減調出店庫存並加入調入店。')){
    return;
  }
  try{
    await apiFetch('/api/transfer/orders/'+encodeURIComponent(transferId)+'/decide', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ decision, reason })
    });
    transferOrdersCache = null;
    transferInvCache = null;
    transferProductPageData = null;
    await loadNotifications();
    if(currentView==='transferInventory' || currentView==='transferHistory' || currentView==='transferStockLog' || currentView==='transferProducts' || currentView==='transferProductLog' || currentView==='transferApply' || currentView==='posCashier'){
      if(currentView==='transferApply' || currentView==='posCashier'){
        try{ await loadTransferInventory(true); }catch(_e){}
      }
      try{ await loadTransferOrders(true); }catch(_e){}
      render();
    }else{
      refreshMailboxUi();
    }
    alert2(decision==='approve' ? '已確認，庫存已更新。' : '已拒絕此調動申請。');
  }catch(e){
    alert2('處理失敗：'+(e.message||e));
    await loadNotifications().catch(function(){});
    refreshMailboxUi();
  }
}
function notifAttachHtml(files){
  if(!Array.isArray(files) || !files.length) return '';
  return `<div style="margin-top:10px;padding-top:10px;border-top:1px solid #eceff1">
    <div style="font-size:12px;color:#546e7a;margin-bottom:6px">附件（${files.length}）</div>
    ${files.map(function(f,i){
    const href = (typeof fileHref==='function') ? fileHref(f) : (f.dataUrl||'#');
    const name = escHtml(f.name||('附件'+(i+1)));
    const mime = String(f.mimeType||'').toLowerCase();
    const rawName = String(f.name||'');
    const isVid = mime.indexOf('video/')===0 || /\.(mp4|webm|ogg|mov|m4v|mkv)$/i.test(rawName);
    if(isVid && href && href!=='#'){
      return `<div style="margin:6px 0 10px">
        <video src="${href}" controls playsinline preload="metadata" style="width:100%;max-width:480px;max-height:320px;border-radius:8px;background:#000;display:block"></video>
        <span style="display:inline-block;margin-top:4px;font-size:12px">▶ ${name}</span>
      </div>`;
    }
    const isImg = mime.indexOf('image/')===0 || /\.(jpe?g|png|gif|webp|bmp)$/i.test(rawName);
    if(isImg && href && href!=='#'){
      return `<div style="margin:6px 0 10px"><a class="file-link" href="${href}" target="_blank" rel="noopener" style="display:block">
        <img src="${href}" alt="${name}" style="max-width:100%;max-height:220px;border-radius:8px;border:1px solid #e0e0e0;display:block;object-fit:contain;background:#fafafa">
        <span style="display:inline-block;margin-top:4px;font-size:12px">📎 ${name}</span>
      </a></div>`;
    }
    return `<a class="file-link" href="${href}" download="${name.replace(/"/g,'')}" target="_blank" rel="noopener" style="display:inline-block;margin:2px 8px 2px 0">📎 ${name}</a>`;
  }).join('')}
  </div>`;
}
/** 從「突發任務：標題」解析工作標題 */
function extractAdhocTitleFromNotice(n){
  var title = String((n && n.title) || '').trim();
  var m = title.match(/^突發任務[：:]\s*(.+)$/);
  if(m) return String(m[1] || '').trim();
  if(String((n && n.category) || '') === '突發任務') return title;
  return '';
}
/**
 * 通知要顯示的附件：優先用通知本身的 attachments；
 * 舊版突發通知若漏存附件，則回填對應突發工作的說明圖。
 */
function noticeAttachmentsForDisplay(n){
  var own = Array.isArray(n && n.attachments) ? n.attachments.filter(Boolean) : [];
  if(own.length) return own;
  var workTitle = extractAdhocTitleFromNotice(n);
  if(!workTitle) return [];
  var seen = {};
  var out = [];
  var works = [];
  try{ works = (loadDailyState().works || []); }catch(_e){ works = []; }
  for(var i=0;i<works.length;i++){
    var w = works[i];
    if(!w || w.kind !== 'adhoc' || w.status === 'cancelled') continue;
    if(String(w.title || '').trim() !== workTitle) continue;
    var imgs = Array.isArray(w.descImages) ? w.descImages : [];
    for(var j=0;j<imgs.length;j++){
      var f = imgs[j];
      if(!f) continue;
      var key = (typeof fileStorageId === 'function' ? fileStorageId(f) : '') || String(f.dataUrl || '').slice(0, 80) || (String(f.name || '') + '#' + j);
      if(seen[key]) continue;
      seen[key] = true;
      out.push(f);
    }
  }
  return out;
}
function pushFileListHtml(){
  if(!pushDraftFiles.length) return '<p style="font-size:12px;color:#888;margin:6px 0">尚未添加附件。</p>';
  return `<div style="margin:8px 0">${pushDraftFiles.map((f,i)=>`
    <div class="file-item" style="margin-bottom:6px">
      <span>📎</span><span>${escHtml(f.name)}</span>
      <button type="button" class="btn red sm" onclick="pushRemoveDraftFile(${i})">移除</button>
    </div>`).join('')}</div>`;
}
function pushRenderFileList(){
  const el = document.getElementById('push-file-list');
  if(el) el.innerHTML = pushFileListHtml();
}
function pushRemoveDraftFile(i){
  pushDraftFiles.splice(i,1);
  pushRenderFileList();
}
async function pushOnFilesPick(input){
  const files = input && input.files;
  if(!files || !files.length) return;
  const list = Array.prototype.slice.call(files);
  openUploadProgressUI({
    title: '讀取附件',
    name: list[0].name || '檔案',
    total: list.length,
    index: 1,
    batch: list.length > 1
  });
  try{
    for(let i=0;i<list.length;i++){
      const f = list[i];
      updateUploadProgressUI({ name: f.name || ('檔案 '+(i+1)), pct: 0, total: list.length, index: i+1 });
      const dataUrl = await readFileAsDataUrl(f, function(pct){
        updateUploadProgressUI({ name: f.name || ('檔案 '+(i+1)), pct: pct, total: list.length, index: i+1 });
      });
      updateUploadProgressUI({ name: f.name || ('檔案 '+(i+1)), pct: 100, total: list.length, index: i+1 });
      pushDraftFiles.push({ name:f.name, dataUrl: dataUrl });
    }
    await finishUploadProgressUI({ ok: true, message: '已加入 '+list.length+' 個附件' });
  }catch(e){
    await finishUploadProgressUI({ ok: false, message: '讀取附件失敗：'+((e && e.message) || e) });
  }
  input.value = '';
  pushRenderFileList();
}
async function uploadPushAttachments(){
  const out = [];
  if(!pushDraftFiles.length) return out;
  if(apiEnabled){
    openUploadProgressUI({
      title: '上傳推送附件',
      name: '正在準備檔案…',
      total: pushDraftFiles.length,
      index: 1,
      batch: pushDraftFiles.length > 1
    });
    const files = [];
    try{
      for(let i=0;i<pushDraftFiles.length;i++){
        const f = pushDraftFiles[i];
        updateUploadProgressUI({
          name: '準備 '+(f.name || ('檔案 '+(i+1))),
          pct: 0,
          total: pushDraftFiles.length,
          index: i+1
        });
        const blob = await (await fetch(f.dataUrl)).blob();
        files.push(new File([blob], f.name || 'file.bin', { type: blob.type || 'application/octet-stream' }));
        updateUploadProgressUI({
          name: f.name || ('檔案 '+(i+1)),
          pct: 100,
          total: pushDraftFiles.length,
          index: i+1
        });
      }
    }catch(e){
      await finishUploadProgressUI({ ok: false, message: '準備附件失敗：'+((e && e.message) || e) });
      throw e;
    }
    const uploaded = await cloudUploadFiles(files, { title:'上傳推送附件' });
    for(let i=0;i<uploaded.length;i++){
      const up = uploaded[i];
      out.push({ name:up.name||files[i].name, dataUrl:up.dataUrl, driveFileId:up.driveFileId, mimeType:up.mimeType });
    }
    return out;
  }
  for(let i=0;i<pushDraftFiles.length;i++){
    const f = pushDraftFiles[i];
    out.push({ name:f.name, dataUrl:f.dataUrl });
  }
  return out;
}
function escHtml(s){
  return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
async function toggleMailbox(ev){
  if(ev) ev.stopPropagation();
  if(mailboxOpen){ closeMailbox(); return; }
  mailboxOpen = true;
  bindMailboxDelegates();
  const bg = document.getElementById('mailbox-modal-bg');
  if(bg) bg.classList.remove('hidden');
  await loadNotifications();
  refreshMailboxUi();
}
function closeMailbox(){
  mailboxOpen = false;
  closeMailboxDetail();
  const bg = document.getElementById('mailbox-modal-bg');
  if(bg) bg.classList.add('hidden');
}
async function setNotifReadState(id, read){
  if(!currentUser) return;
  const uid = currentUser.id;
  if(apiEnabled){
    try{
      const path = '/api/notifications/'+encodeURIComponent(id)+(read?'/read':'/unread');
      await apiFetch(path, {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ userId: uid })
      });
      await loadNotifications();
      refreshMailboxUi();
    }catch(e){
      alert2((read?'標為已讀':'標為未讀')+'失敗：'+(e.message||e));
    }
    return;
  }
  const item = notifications.find(n => n.id === id);
  if(!item) return;
  const rec = (item.recipients||[]).find(r => r.userId === uid);
  if(!rec) return;
  rec.read = !!read;
  rec.readAt = read ? nowStr() : null;
  saveNotificationsLocal();
  refreshMailboxUi();
}
async function markNotifRead(id){ return setNotifReadState(id, true); }
async function markNotifUnread(id){ return setNotifReadState(id, false); }
function pushRecipientCandidates(){
  if(!currentUser) return [];
  ensureAdminUser();
  // 允許把自己也選為接收對象
  return users.filter(u => u.active!==false);
}
function togglePushRecipients(on){
  document.querySelectorAll('#push-recipients input[type=checkbox]').forEach(cb=>{ cb.checked = !!on; });
}
function selectedPushRecipientIds(){
  return Array.from(document.querySelectorAll('#push-recipients input[type=checkbox]:checked')).map(cb => cb.value);
}
const NOTICE_CAT_META = {
  restock: { name: '補貨', icon: '📦' },
  price: { name: '價錢更新', icon: '💰' },
  urgent: { name: '緊急資訊', icon: '🚨' },
  general: { name: '一般資訊', icon: '📄' },
  product: { name: '產品資訊', icon: '🏷️' },
  transfer: { name: '貨品調動', icon: '🔄' },
  adhoc: { name: '突發任務', icon: '⚡' }
};
let pushNoticeId = null;
let pushStatsId = null;
let pushFilterCat = '全部';
let pushFilterRead = '全部';
let pushFilterKw = '';
let pushUrgentPrompted = false;

function isTransferNotice(n){
  return !!(n && (n.actionType==='transfer_decide' || n.cat==='transfer' || n.category==='貨品調動'));
}
function isAnnouncement(n){ return n && !isTransferNotice(n); }

/** 人工／系統導航 CTA（與調貨操作列分開） */
const NOTICE_CTA_EXCLUDE_VIEWS = { pushCreate: true, posReset: true };
const NOTICE_CTA_NEEDS_MOD = { home: true, myTasks: true, sysLogs: true, addProject: true };
function normalizeClientNoticeCta(raw){
  if(!raw || typeof raw!=='object') return null;
  const mod = String(raw.mod||'').trim();
  const view = String(raw.view||'').trim();
  if(!mod || !view || NOTICE_CTA_EXCLUDE_VIEWS[view]) return null;
  const out = { mod: mod, view: view };
  if(raw.projectId) out.projectId = String(raw.projectId).trim();
  if(raw.unit) out.unit = String(raw.unit).trim();
  if(raw.workId) out.workId = String(raw.workId).trim();
  if(raw.label) out.label = String(raw.label).trim();
  return out;
}
/** 系統產生的流程通知（非用戶手動推送）→ 推斷來源頁 */
function inferSystemNoticeCta(n){
  if(!n || isTransferNotice(n)) return null;
  const cat = String(n.category||'');
  const title = String(n.title||'');
  if(n.systemSource || n.fromUserId==='system' || n.fromName==='系統'){
    if(cat==='開發及生產' || title.indexOf('開發及生產')===0){
      return { mod:'production', view:'devList', projectId: n.cta && n.cta.projectId, label:'前往項目' };
    }
    if(cat==='補貨' || title.indexOf('補貨')===0){
      return { mod:'replenishment', view:'repList', projectId: n.cta && n.cta.projectId, label:'前往項目' };
    }
    if(cat==='次貨處理' || title.indexOf('次貨處理')===0){
      return { mod:'seconds', view:'secList', projectId: n.cta && n.cta.projectId, label:'前往項目' };
    }
    if(cat==='客戶評價' || cat==='新產品提案' || title.indexOf('客戶評價')===0 || title.indexOf('新產品提案')===0){
      return { mod:'reviews', view:'reviews', label:'前往新產品提案' };
    }
    if(cat==='恆常任務' || cat==='突發任務' || title.indexOf('恆常任務')===0 || title.indexOf('突發任務')===0){
      return { mod:'daily', view:'dailyToday', label:'前往今日工作' };
    }
  }
  if(cat==='恆常任務' || title.indexOf('恆常任務：')===0){
    return { mod:'daily', view:'dailyToday', label:'前往今日工作' };
  }
  if(cat==='突發任務' || title.indexOf('突發任務：')===0){
    return { mod:'daily', view:'dailyToday', label:'前往今日工作' };
  }
  if(cat==='開發及生產' || title.indexOf('開發及生產：')===0){
    return { mod:'production', view:'devList', label:'前往項目列表' };
  }
  if(cat==='補貨' || title.indexOf('補貨：')===0){
    return { mod:'replenishment', view:'repList', label:'前往項目列表' };
  }
  if(cat==='次貨處理' || title.indexOf('次貨處理：')===0){
    return { mod:'seconds', view:'secList', label:'前往項目列表' };
  }
  if(cat==='客戶評價' || cat==='新產品提案' || title.indexOf('客戶評價：')===0 || title.indexOf('新產品提案：')===0){
    return { mod:'reviews', view:'reviews', label:'前往新產品提案' };
  }
  return null;
}
function noticeCtaOf(n){
  if(!n || isTransferNotice(n)) return null;
  const stored = normalizeClientNoticeCta(n.cta);
  if(stored) return stored;
  return inferSystemNoticeCta(n);
}
function noticeCtaCleanLabel(label){
  return String(label||'')
    .replace(/（\d+）/g, '')
    .replace(/\(\d+\)/g, '')
    .replace(/／未閱讀$/, '／未閱讀')
    .trim();
}
function noticeCtaCatalog(){
  const out = [];
  const seen = {};
  (getSidebarTree()||[]).forEach(function(l1){
    (l1.children||[]).forEach(function(c){
      const mod = c.mod;
      (getSidebarItemsForModule(mod)||[]).forEach(function(it){
        const view = it[0];
        if(NOTICE_CTA_EXCLUDE_VIEWS[view]) return;
        const key = mod+'|'+view;
        if(seen[key]) return;
        seen[key] = true;
        out.push({
          mod: mod,
          view: view,
          label: noticeCtaCleanLabel(it[1]),
          group: c.label || mod
        });
      });
    });
  });
  return out;
}
function noticeCtaLabel(cta){
  if(!cta) return '';
  if(cta.label) return String(cta.label);
  const hit = noticeCtaCatalog().find(function(e){ return e.mod===cta.mod && e.view===cta.view; });
  if(hit && hit.label) return '前往'+hit.label;
  return '前往來源界面';
}
function canAccessNoticeCta(n){
  const cta = noticeCtaOf(n);
  if(!cta || !currentUser) return false;
  if(cta.projectId){
    const p = (projects||[]).find(function(x){ return String(x.id)===String(cta.projectId); });
    if(p){
      if(p.type!=='rep' && isPersonal()) return false;
      return true;
    }
  }
  if(cta.mod==='production' && isPersonal()) return false;
  if(cta.mod==='reviews' || cta.view==='reviews' || cta.view==='revList'){
    return (getSidebarItemsForModule('reviews')||[]).some(function(it){ return it[0]==='reviews'; });
  }
  const items = getSidebarItemsForModule(cta.mod)||[];
  return items.some(function(it){ return it[0]===cta.view; });
}
function noticeCtaButtonHtml(n, opts){
  opts = opts || {};
  if(!canAccessNoticeCta(n)) return '';
  const cta = noticeCtaOf(n);
  if(!cta) return '';
  const cls = opts.className || 'btn sm';
  return '<button type="button" class="'+cls+'" data-call="followNoticeCta" data-arg0="'+escHtml(String(n.id))+'">'+escHtml(noticeCtaLabel(cta))+'</button>';
}
function followNoticeCta(id){
  const n = findMailboxItem(id) || (notifications||[]).find(function(x){ return String(x.id)===String(id); });
  if(!n || isTransferNotice(n)) return;
  if(!canAccessNoticeCta(n)){
    alert2('你沒有權限開啟此功能。');
    return;
  }
  const cta = noticeCtaOf(n);
  if(!cta) return;
  try{ closeMailbox(); }catch(e){}
  if(cta.mod==='reviews' || cta.view==='reviews' || cta.view==='revList'){
    go('reviews');
    return;
  }
  if(cta.projectId && typeof openProject==='function'){
    openProject(cta.projectId, 'overview');
    return;
  }
  if(cta.unit && typeof setDailyUnitFilter==='function' && (cta.view==='dailyToday' || cta.mod==='daily')){
    dailyUnitFilterSelected = [String(cta.unit)];
    dailyUnitFilter = String(cta.unit);
  }
  if(NOTICE_CTA_NEEDS_MOD[cta.view]) goInModule(cta.mod, cta.view);
  else go(cta.view);
}
function readPushCtaFromForm(){
  const el = document.getElementById('push-cta');
  const raw = el ? String(el.value||'') : '';
  if(!raw || raw==='__none__') return null;
  const parts = raw.split('|');
  if(parts.length!==2) return null;
  const mod = String(parts[0]||'').trim();
  const view = String(parts[1]||'').trim();
  if(!mod || !view || NOTICE_CTA_EXCLUDE_VIEWS[view]) return null;
  return { mod: mod, view: view };
}
function pushCtaSelectHtml(){
  const entries = noticeCtaCatalog();
  let html = '<label>前往頁面（選填）</label><select id="push-cta">'
    +'<option value="__none__">無</option>';
  let lastGroup = '';
  entries.forEach(function(e){
    if(e.group!==lastGroup){
      if(lastGroup) html += '</optgroup>';
      html += '<optgroup label="'+escHtml(e.group)+'">';
      lastGroup = e.group;
    }
    html += '<option value="'+escHtml(e.mod+'|'+e.view)+'">'+escHtml(e.label)+'</option>';
  });
  if(lastGroup) html += '</optgroup>';
  html += '</select>';
  return html;
}
function noticeCatKey(n){
  if(!n) return 'general';
  if(isTransferNotice(n)) return 'transfer';
  if(n.cat && NOTICE_CAT_META[n.cat]) return n.cat;
  const c = String(n.category||'');
  if(c.indexOf('調動')>=0) return 'transfer';
  if(c.indexOf('突發')>=0) return 'adhoc';
  if(c.indexOf('恆常')>=0) return 'general';
  if(c.indexOf('開發')>=0) return 'general';
  if(c.indexOf('產品')>=0) return 'product';
  if(c.indexOf('補貨')>=0) return 'restock';
  if(c.indexOf('價錢')>=0) return 'price';
  if(c.indexOf('緊急')>=0) return 'urgent';
  return 'general';
}
function noticeCatTag(n){
  const k = noticeCatKey(n);
  const m = NOTICE_CAT_META[k] || NOTICE_CAT_META.general;
  return '<span class="tag n-cat">'+m.icon+' '+escHtml(m.name)+'</span>';
}
function noticeWhatsappTag(n){
  if(!n || !n.whatsappNotified) return '';
  return '<span class="tag" style="background:#e8f5e9;color:#1b5e20">已whatsApp通知</span>';
}
function myNoticeReader(n){
  if(!currentUser || !n) return null;
  const uid = String(currentUser.id);
  if(n.readers && n.readers[uid]) return n.readers[uid];
  const rec = (n.recipients||[]).find(function(r){ return String(r.userId)===uid; });
  if(!rec) return null;
  if(rec.status) return { status: rec.status, openTime: rec.openTime||null, confirmTime: rec.confirmTime||rec.readAt||null };
  return rec.read
    ? { status:'read', openTime: rec.readAt||null, confirmTime: rec.readAt||null }
    : { status:'unopen', openTime:null, confirmTime:null };
}
function isNoticeRecipient(n){
  if(!currentUser || !n) return false;
  const uid = String(currentUser.id);
  return (n.recipients||[]).some(function(r){ return String(r.userId)===uid; });
}
function announcementList(){
  return (notifications||[]).filter(isAnnouncement);
}
function myActiveAnnouncements(){
  return announcementList().filter(function(n){
    return n.status==='進行中' && isNoticeRecipient(n);
  });
}
function myUnreadAnnouncements(){
  return myActiveAnnouncements().filter(function(n){
    const s = myNoticeReader(n);
    return !s || s.status!=='read';
  });
}
function sortAnnouncements(list){
  return (list||[]).slice().sort(function(a,b){
    if(!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
    const au = noticeCatKey(a)==='urgent';
    const bu = noticeCatKey(b)==='urgent';
    if(au!==bu) return au ? -1 : 1;
    return (b.createdAtMs||0) - (a.createdAtMs||0);
  });
}
function noticeReadStateTag(n){
  const s = myNoticeReader(n);
  if(n.status!=='進行中' && (!s || s.status!=='read') && isNoticeRecipient(n)){
    return '<span class="tag" style="background:#eceff1;color:#78909c">到期未讀</span>';
  }
  if(!s || s.status==='unopen') return '<span class="tag" style="background:#ffebee;color:#c62828">未讀</span>';
  if(s.status==='opened') return '<span class="tag" style="background:#fff8e1;color:#8d6e00">已開啟</span>';
  return '<span class="tag" style="background:#e8f5e9;color:#2e7d32">✓ 已讀</span>';
}
function mailboxUnionNotices(){
  if(!currentUser) return [];
  const uid = String(currentUser.id);
  return (notifications||[]).filter(function(n){
    const inInbox = (n.recipients||[]).some(function(r){ return String(r.userId)===uid; });
    const inSent = String(n.fromUserId||'')===uid;
    return inInbox || inSent;
  });
}
/** 「所有通知」來源：信箱會出現的訊息；管理層另含其餘公告 */
function pushAllSourceList(){
  if(!currentUser) return [];
  const seen = {};
  const out = [];
  function add(n){
    if(!n || !n.id || seen[n.id]) return;
    seen[n.id] = true;
    out.push(n);
  }
  mailboxUnionNotices().forEach(add);
  if(isAdmin() || isManager()){
    (notifications||[]).forEach(function(n){
      if(!isTransferNotice(n)) add(n);
    });
  }
  return out;
}
function noticeCardHtml(n){
  const s = myNoticeReader(n);
  const unread = isNoticeRecipient(n) && (!s||s.status!=='read') && n.status==='進行中';
  const border = n.status!=='進行中' ? '#eee' : (noticeCatKey(n)==='urgent' ? '#e57373' : (unread ? '#e8d9a0' : '#e5e9f0'));
  const bg = n.status!=='進行中' ? '#f5f6f7' : (noticeCatKey(n)==='urgent' ? '#fff5f5' : (unread ? '#fdf9ee' : '#fff'));
  return '<div class="notice-card" style="border:1px solid '+border+';border-radius:10px;padding:14px;margin-bottom:10px;cursor:pointer;background:'+bg+'" data-call="openPushNotice" data-arg0="'+escHtml(String(n.id))+'">'
    +'<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px">'
    +(n.pinned&&n.status==='進行中'?'<span class="tag" style="background:#c62828;color:#fff">置頂</span>':'')
    +noticeCatTag(n)
    +(n.priority==='緊急'?'<span class="tag n-pri-urgent">緊急</span>':n.priority==='重要'?'<span class="tag n-pri-important">重要</span>':'')
    +(n.poll && n.poll.question?'<span class="tag" style="background:#f3e5f5;color:#6a1b9a">投票</span>':'')
    +noticeWhatsappTag(n)
    +'<span style="font-size:15px;flex:1;min-width:140px;'+(unread?'font-weight:bold':'')+'">'+(unread?'<span style="display:inline-block;width:8px;height:8px;background:#e53935;border-radius:50%;margin-right:6px"></span>':'')+escHtml(n.title||'（無標題）')+'</span>'
    +((noticeAttachmentsForDisplay(n).length)?'<span>📎</span>':'')
    +(isNoticeRecipient(n)?noticeReadStateTag(n):'<span class="tag">'+(escHtml(n.status||'進行中'))+'</span>')
    +'</div>'
    +'<div style="font-size:13px;color:#666;margin-bottom:6px">'+escHtml(n.summary||(n.content||'').slice(0,80))+'</div>'
    +'<div style="font-size:12px;color:#888;display:flex;gap:12px;flex-wrap:wrap">'
    +'<span>發布人：'+escHtml(n.fromName||'—')+'</span>'
    +'<span>發布：'+escHtml(n.createdAt||'')+'</span>'
    +(n.endDate?'<span>有效期至：'+escHtml(n.endDate)+'</span>':'')
    +(s&&s.status==='read'?'<span style="color:#2e7d32">✓ 本人已於 '+escHtml(s.confirmTime||'')+' 確認</span>':'')
    +'</div></div>';
}
function pushFilterBarHtml(){
  const cats = ['全部'].concat(Object.keys(NOTICE_CAT_META).map(function(k){ return NOTICE_CAT_META[k].name; }));
  return '<div class="filters">'
    +'<select onchange="pushFilterCat=this.value;render()">'
    +cats.map(function(c){ return '<option'+(pushFilterCat===c?' selected':'')+'>'+escHtml(c)+'</option>'; }).join('')
    +'</select>'
    +'<select onchange="pushFilterRead=this.value;render()">'
    +['全部','未讀','已開啟','已讀'].map(function(s){ return '<option'+(pushFilterRead===s?' selected':'')+'>'+s+'</option>'; }).join('')
    +'</select>'
    +'<input type="text" placeholder="搜尋標題／內容" value="'+escHtml(pushFilterKw)+'" onchange="pushFilterKw=this.value;render()" onkeydown="if(event.key===\'Enter\'){pushFilterKw=this.value;render()}">'
    +'</div>';
}
function applyPushFilters(list){
  let out = list || [];
  if(pushFilterCat && pushFilterCat!=='全部'){
    out = out.filter(function(n){ return (NOTICE_CAT_META[noticeCatKey(n)]||{}).name===pushFilterCat; });
  }
  if(pushFilterRead && pushFilterRead!=='全部'){
    out = out.filter(function(n){
      const s = myNoticeReader(n);
      if(pushFilterRead==='未讀' || pushFilterRead==='未開啟') return !s||s.status==='unopen';
      if(pushFilterRead==='已開啟' || pushFilterRead==='已開啟未確認') return s&&s.status==='opened';
      if(pushFilterRead==='已讀' || pushFilterRead==='已讀取') return s&&s.status==='read';
      return true;
    });
  }
  if(pushFilterKw){
    const kw = pushFilterKw.toLowerCase();
    out = out.filter(function(n){
      return (String(n.title||'')+String(n.summary||'')+String(n.content||'')).toLowerCase().indexOf(kw)>=0;
    });
  }
  return out;
}
async function openPushNotice(id){
  pushNoticeId = id;
  currentModule = 'push';
  currentView = 'pushDetail';
  const n = findMailboxItem(id);
  if(n && isAnnouncement(n) && isNoticeRecipient(n) && apiEnabled){
    try{
      await apiFetch('/api/notifications/'+encodeURIComponent(id)+'/open', { method:'POST', headers:{'Content-Type':'application/json'}, body:'{}' });
      await loadNotifications();
    }catch(_e){}
  }
  render();
}
function pushNoticeStats(n){
  const recs = Array.isArray(n.recipients) ? n.recipients : [];
  let read=0, opened=0, unopen=0;
  recs.forEach(function(r){
    const st = r.status || (r.read ? 'read' : 'unopen');
    if(st==='read') read++;
    else if(st==='opened') opened++;
    else unopen++;
  });
  const total = recs.length;
  return { total, read, opened, unopen, pct: total?Math.round(read/total*100):0 };
}
function vPushAll(){
  if(!currentUser) return '<div class="card"><h2>📢 所有通知</h2><p>請先登入。</p></div>';
  let list = applyPushFilters(sortAnnouncements(pushAllSourceList()));
  const urgentUnread = myUnreadAnnouncements().filter(function(n){ return noticeCatKey(n)==='urgent'; });
  const source = pushAllSourceList();
  const statsU = source.filter(function(n){
    if(!isNoticeRecipient(n)) return false;
    const s = myNoticeReader(n);
    return !s || s.status!=='read';
  }).length;
  const statsR = source.filter(function(n){
    if(!isNoticeRecipient(n)) return false;
    const s = myNoticeReader(n);
    return s && s.status==='read';
  }).length;
  return (urgentUnread.length
    ? '<div style="background:#ffebee;border:1px solid #ef9a9a;color:#b71c1c;padding:12px 14px;border-radius:8px;margin-bottom:12px;font-weight:bold;cursor:pointer" data-call="openPushNotice" data-arg0="'+escHtml(String(urgentUnread[0].id))+'">🚨 你有 '+urgentUnread.length+' 則緊急通知未確認已讀，請立即閱讀 →</div>'
    : '')
    +'<div class="card"><h2>📢 所有通知</h2>'
    +'<p style="font-size:13px;color:#666;margin:0 0 12px;line-height:1.55">包含所有會出現在信箱的訊息（推送、突發任務、貨品調動等）。</p>'
    +(!isAdmin()&&!isManager()?'<div class="stats" style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:12px">'
      +'<div class="stat" style="background:#f8f6fb;border-radius:8px;padding:12px;text-align:center"><div style="font-size:22px;font-weight:bold;color:#c62828">'+statsU+'</div><div style="font-size:12px;color:#777">未讀／已開啟</div></div>'
      +'<div class="stat" style="background:#f8f6fb;border-radius:8px;padding:12px;text-align:center"><div style="font-size:22px;font-weight:bold;color:#2e7d32">'+statsR+'</div><div style="font-size:12px;color:#777">已讀</div></div>'
      +'<div class="stat" style="background:#f8f6fb;border-radius:8px;padding:12px;text-align:center"><div style="font-size:22px;font-weight:bold;color:#1565c0">'+source.length+'</div><div style="font-size:12px;color:#777">全部訊息</div></div>'
      +'</div>':'')
    +pushFilterBarHtml()
    +(list.length?list.map(noticeCardHtml).join(''):'<p style="color:#888">沒有符合條件的通知。</p>')
    +'</div>';
}
function vPushUnread(){
  const list = sortAnnouncements(myUnreadAnnouncements());
  return '<div class="card"><h2>🔴 未回覆／未閱讀（'+list.length+'）</h2>'
    +'<div class="info-banner" style="background:#ede7f6;border:1px solid #b39ddb;color:#4a2c6b;padding:10px 14px;border-radius:8px;margin-bottom:12px;font-size:13px">必須進入詳情閱讀完整內容後剔選確認，才會計算為已讀。只看到標題不會算已讀。</div>'
    +(list.length?list.map(noticeCardHtml).join(''):'<p style="color:#888">🎉 你已確認所有通知。</p>')
    +'</div>';
}
function vPushRead(){
  const list = sortAnnouncements(myActiveAnnouncements().filter(function(n){ const s=myNoticeReader(n); return s&&s.status==='read'; }));
  return '<div class="card"><h2>✅ 已讀取（'+list.length+'）</h2>'
    +(list.length?list.map(noticeCardHtml).join(''):'<p style="color:#888">暫無已讀取通知。</p>')
    +'</div>';
}
function vPushEnded(){
  const list = announcementList().filter(function(n){
    if(n.status==='進行中') return false;
    return isNoticeRecipient(n) || String(n.fromUserId)===String(currentUser.id) || isAdmin() || isManager();
  });
  return '<div class="card"><h2>📁 已完結（'+list.length+'）</h2>'
    +'<div class="info-banner" style="background:#ede7f6;border:1px solid #b39ddb;color:#4a2c6b;padding:10px 14px;border-radius:8px;margin-bottom:12px;font-size:13px">通知到期或提早完結後移至此处；閱讀記錄仍保留。</div>'
    +(list.length?sortAnnouncements(list).map(noticeCardHtml).join(''):'<p style="color:#888">暫無已完結通知。</p>')
    +'</div>';
}
function vPushMine(){
  const list = pushAllSourceList().filter(function(n){
    return String(n.fromUserId)===String(currentUser.id) || isAdmin() || isManager();
  });
  const head = '<tr><th>編號</th><th>類別</th><th>標題</th><th>狀態</th><th>接收</th><th>已讀</th><th>已開啟</th><th>未讀</th><th>已讀%</th><th>操作</th></tr>';
  const body = !list.length
    ? '<tr><td colspan="10" style="color:#888;text-align:center">你未發布過通知。</td></tr>'
    : list.map(function(n){
      const st = pushNoticeStats(n);
      return '<tr>'
        +'<td>'+escHtml(n.id)+'</td><td>'+noticeCatTag(n)+'</td><td>'+escHtml(n.title||'')+'</td>'
        +'<td>'+escHtml(n.status||'')+'</td>'
        +'<td>'+st.total+'</td><td>'+st.read+'</td><td>'+st.opened+'</td><td>'+st.unopen+'</td>'
        +'<td><b style="color:'+(st.pct>=80?'#2e7d32':st.pct>=50?'#ef6c00':'#c62828')+'">'+st.pct+'%</b></td>'
        +'<td style="white-space:nowrap">'
        +'<button type="button" class="btn sm" data-call="viewPushStats" data-arg0="'+escHtml(String(n.id))+'">閱讀統計</button> '
        +(n.status==='進行中'&&!isTransferNotice(n)?'<button type="button" class="btn red sm" data-call="askEndPushNotice" data-arg0="'+escHtml(String(n.id))+'">提早完結</button>':'')
        +'</td></tr>';
    }).join('');
  return '<div class="card"><h2>📤 我發布的通知'+(isAdmin()||isManager()?'（管理層：顯示全部）':'')+'</h2>'
    +'<div class="table-wrap"><table>'+head+body+'</table></div></div>';
}
function viewPushStats(id){ pushStatsId=id; currentView='pushStats'; render(); }
function vPushStats(){
  const n = findMailboxItem(pushStatsId);
  if(!n) return vPushMine();
  const st = pushNoticeStats(n);
  const unitMap = {};
  (n.recipients||[]).forEach(function(r){
    const u = users.find(function(x){ return String(x.id)===String(r.userId); });
    const unit = (u && (userUnits(u)[0]||u.unit)) || '—';
    unitMap[unit] = unitMap[unit] || { total:0, read:0, opened:0, unopen:0 };
    unitMap[unit].total++;
    const rst = recipientReadStatus(r);
    if(rst==='read') unitMap[unit].read++;
    else if(rst==='opened') unitMap[unit].opened++;
    else unitMap[unit].unopen++;
  });
  return '<div class="card">'
    +'<button type="button" class="btn gray sm" data-call="go" data-arg0="pushMine">← 返回</button>'
    +'<h2 style="margin-top:12px">📊 閱讀統計｜'+escHtml(n.id)+' '+escHtml(n.title||'')+'</h2>'
    +'<div class="stats" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(90px,1fr));gap:10px;margin:12px 0">'
    +[['接收',st.total,'#1565c0'],['已讀',st.read,'#2e7d32'],['已開啟',st.opened,'#ef6c00'],['未讀',st.unopen,'#c62828'],['已讀%',st.pct+'%','#7b1fa2']].map(function(x){
      return '<div style="background:#f8f6fb;border-radius:8px;padding:12px;text-align:center"><div style="font-size:22px;font-weight:bold;color:'+x[2]+'">'+x[1]+'</div><div style="font-size:12px;color:#777">'+x[0]+'</div></div>';
    }).join('')
    +'</div>'
    +'<h3>👥 閱讀名單</h3><div class="table-wrap"><table><tr><th>姓名</th><th>閱讀狀態</th><th>首次開啟</th><th>確認時間</th></tr>'
    +(n.recipients||[]).map(function(r){
      const stt = recipientReadStatus(r);
      let tag = recipientReadStatusTag(stt);
      if(n.status!=='進行中' && stt!=='read') tag = '<span class="tag" style="background:#eceff1;color:#78909c">到期未讀</span>';
      return '<tr><td>'+escHtml(userName(r.userId)||r.userId)+'</td><td>'+tag+'</td><td>'+escHtml(r.openTime||'—')+'</td><td>'+escHtml(r.confirmTime||r.readAt||'—')+'</td></tr>';
    }).join('')
    +'</table></div>'
    +noticePollStatsHtml(n)
    +'<h3>🏪 按單位統計</h3><div class="table-wrap"><table><tr><th>單位</th><th>接收</th><th>已讀</th><th>已開啟</th><th>未讀</th><th>%</th></tr>'
    +Object.keys(unitMap).map(function(u){
      const d = unitMap[u];
      const pct = d.total?Math.round(d.read/d.total*100):0;
      return '<tr><td>'+escHtml(u)+'</td><td>'+d.total+'</td><td>'+d.read+'</td><td>'+d.opened+'</td><td>'+d.unopen+'</td><td><b>'+pct+'%</b></td></tr>';
    }).join('')
    +'</table></div></div>';
}
function vPushDetail(){
  const n = findMailboxItem(pushNoticeId);
  if(!n) return vPushAll();
  if(isTransferNotice(n)){
    const canManage = String(n.fromUserId)===String(currentUser.id) || isAdmin() || isManager();
    const stats = notifReadStats(n);
    return '<div class="card">'
      +'<button type="button" class="btn gray sm" data-call="go" data-arg0="pushAll">← 返回通知列表</button>'
      +'<div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">'+noticeCatTag(n)
      +'<span class="tag n-pri-important">重要</span>'
      +(n.transferResolved
        ? '<span class="tag" style="background:#eceff1;color:#546e7a">'+(String(n.transferDecision||'').indexOf('拒絕')>=0?'已拒絕':'已確認')+'</span>'
        : '<span class="tag" style="background:#fff3e0;color:#ef6c00">未確認</span>')
      +'</div>'
      +'<h2 style="font-size:19px;margin-top:8px">'+escHtml(n.title||'貨品調動')+'</h2>'
      +'<div style="margin-top:8px;font-size:13px;color:#777;display:flex;gap:14px;flex-wrap:wrap">'
      +'<span>編號：'+escHtml(n.id)+'</span><span>發布人：'+escHtml(n.fromName||'')+'</span>'
      +'<span>發布：'+escHtml(n.createdAt||'')+'</span>'
      +'<span>已讀 '+stats.read+'｜已開啟 '+stats.opened+'｜未讀 '+stats.unopen+'</span>'
      +'</div>'
      +'<div style="border:1px solid #e5e9f0;border-radius:10px;padding:16px;margin:12px 0;white-space:pre-wrap;line-height:1.7">'+escHtml(n.content||'')+'</div>'
      +'<div class="info-banner" style="background:#e3f2fd;border:1px solid #90caf9;color:#0d47a1;padding:10px 14px;border-radius:8px;font-size:13px;margin-bottom:12px">'
      +'貨品調動審批請在信箱處理（通過／拒絕）。'
      +'</div>'
      +'<div class="actions">'
      +transferMailboxJumpBtn(n.transferId)
      +'<button type="button" class="btn sm" data-call="openMailboxDetail" data-arg0="'+escHtml(String(n.id))+'">打開信箱詳情</button>'
      +(canManage?'<button type="button" class="btn sm" data-call="viewPushStats" data-arg0="'+escHtml(String(n.id))+'">📊 閱讀統計</button>':'')
      +'</div>'
      +(canManage?mailboxReceiptHtml(n):'')
      +'</div>';
  }
  const s = myNoticeReader(n);
  const isRecip = isNoticeRecipient(n);
  const confirmed = s && s.status==='read';
  let confirmHtml = '';
  if(isRecip){
    if(confirmed){
      confirmHtml = '<div style="border:2px solid #2e7d32;border-radius:10px;padding:16px;background:#f1f8f1;margin-top:14px">'
        +'<div style="font-size:15px;color:#2e7d32;font-weight:bold">✅ 已成功確認閱讀</div>'
        +'<div style="font-size:13px;margin-top:6px;color:#555">已由 <b>'+escHtml(currentUser.name)+'</b> 於 <b>'+escHtml(s.confirmTime||'')+'</b> 確認。首次開啟：'+escHtml(s.openTime||'—')+'</div></div>';
    } else if(n.status==='進行中'){
      const allDone = allNoticeSegmentsTicked(n);
      confirmHtml = '<div style="border:2px solid #4a2c6b;border-radius:10px;padding:16px;background:#f8f6fb;margin-top:14px">'
        +'<div style="font-size:13px;color:#888;margin-bottom:10px">⚠️ 請逐段勾選「已閱讀本段」。全部段落勾完後，才能勾選下方最終已讀並提交。</div>'
        +'<div id="push-seg-gate-hint" style="font-size:13px;color:#c62828;margin-bottom:10px;'+(allDone?'display:none':'')+'">尚有段落未勾選，最終已讀暫時無法勾選。</div>'
        +'<label style="display:flex;gap:10px;align-items:flex-start;font-size:14px;cursor:pointer;margin:0">'
        +'<input type="checkbox" id="push-read-chk" '+(allDone?'':'disabled ')+'onchange="var b=document.getElementById(\'push-confirm-btn\'); if(b) b.disabled=!this.checked" style="width:20px;height:20px">'
        +'<span>本人已閱讀及知悉以上全部通知內容。</span></label>'
        +'<button type="button" class="btn green" id="push-confirm-btn" disabled data-action="confirm-push-read" data-nid="'+escHtml(String(n.id))+'">確認已讀</button></div>';
    } else {
      confirmHtml = '<div style="border:2px solid #78909c;border-radius:10px;padding:16px;background:#f5f6f7;margin-top:14px;color:#78909c">⏰ 此通知已完結，本人於完結時仍未確認。</div>';
    }
  } else {
    confirmHtml = '<div class="info-banner" style="background:#ede7f6;border:1px solid #b39ddb;color:#4a2c6b;padding:10px 14px;border-radius:8px;margin-top:14px;font-size:13px">你不是此通知的接收者（檢視模式），不需要確認已讀。</div>';
  }
  const canManage = String(n.fromUserId)===String(currentUser.id) || isAdmin() || isManager();
  return '<div class="card">'
    +'<button type="button" class="btn gray sm" data-call="go" data-arg0="pushAll">← 返回通知列表</button>'
    +'<div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">'+noticeCatTag(n)
    +(n.priority==='緊急'?'<span class="tag n-pri-urgent">緊急</span>':n.priority==='重要'?'<span class="tag n-pri-important">重要</span>':'')
    +(n.poll && n.poll.question?'<span class="tag" style="background:#f3e5f5;color:#6a1b9a">投票</span>':'')
    +noticeWhatsappTag(n)
    +'<span class="tag">'+escHtml(n.status||'')+'</span></div>'
    +'<h2 style="font-size:19px;margin-top:8px">'+escHtml(n.title||'（無標題）')+'</h2>'
    +'<div style="margin-top:8px;font-size:13px;color:#777;display:flex;gap:14px;flex-wrap:wrap">'
    +'<span>編號：'+escHtml(n.id)+'</span><span>發布人：'+escHtml(n.fromName||'')+'</span>'
    +'<span>發布：'+escHtml(n.createdAt||'')+'</span>'
    +(n.startDate?'<span>生效：'+escHtml(n.startDate)+'</span>':'')
    +(n.endDate?'<span>有效期至：'+escHtml(n.endDate)+'</span>':'')
    +(n.recipientDesc?'<span>接收：'+escHtml(n.recipientDesc)+'</span>':'')
    +'</div>'
    +noticeSegmentsReadHtml(n, { isRecipient:isRecip, confirmed:confirmed, interactive:true })
    +noticePollHtml(n, { canVote: isRecip })
    +notifAttachHtml(noticeAttachmentsForDisplay(n))
    +(canAccessNoticeCta(n)
      ? '<div class="actions" style="margin-top:12px">'+noticeCtaButtonHtml(n, { className: 'btn green' })+'</div>'
      : '')
    +confirmHtml
    +(canManage?mailboxReceiptHtml(n):'')
    +(canManage?'<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">'
      +'<button type="button" class="btn sm" data-call="viewPushStats" data-arg0="'+escHtml(String(n.id))+'">📊 閱讀統計</button>'
      +(n.status==='進行中'?'<button type="button" class="btn red sm" data-call="askEndPushNotice" data-arg0="'+escHtml(String(n.id))+'">提早完結／取消</button>':'')
      +((isAdmin()||isManager())?'<button type="button" class="btn orange sm" data-call="togglePushPin" data-arg0="'+escHtml(String(n.id))+'">'+(n.pinned?'取消置頂':'置頂通知')+'</button>':'')
      +'</div>':'')
    +'</div>';
}
function askConfirmPushRead(id){
  const n = (notifications||[]).find(function(x){ return String(x.id)===String(id); });
  if(n && !isPushNoticeConfirmable(n)){
    alert2('此通知已完結，無法再確認已讀。');
    return;
  }
  if(n && !allNoticeSegmentsTicked(n)){
    alert2('請先勾選所有段落的已讀，才能確認整則通知。');
    return;
  }
  const finalChk = document.getElementById('push-read-chk');
  if(finalChk && !finalChk.checked){
    alert2('請勾選「本人已閱讀及知悉以上全部通知內容」。');
    return;
  }
  showModal(
    '<h3>確認已讀？</h3>'+
    '<p style="font-size:14px;line-height:1.6">確定已閱讀並知悉此通知全部段落？<br><span style="color:#888">確認後將標記為已讀，通常不可改回。</span></p>'+
    '<div class="actions">'+
      '<button type="button" class="btn gray sm" onclick="closeModal()">取消</button>'+
      '<button type="button" class="btn green sm" data-call="doConfirmPushRead" data-arg0="'+escHtml(String(id))+'">確定確認已讀</button>'+
    '</div>'
  );
}
async function doConfirmPushRead(id){
  closeModal();
  await confirmPushRead(id);
}
async function confirmPushRead(id){
  const n = (notifications||[]).find(function(x){ return String(x.id)===String(id); });
  if(n && !isPushNoticeConfirmable(n)){
    alert2('此通知已完結，無法再確認已讀。');
    return;
  }
  if(n && !allNoticeSegmentsTicked(n)){
    alert2('請先勾選所有段落的已讀，才能確認整則通知。');
    return;
  }
  try{
    await apiFetch('/api/notifications/'+encodeURIComponent(id)+'/confirm', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ segmentTicks: myNoticeSegmentTicks(n) })
    });
    await loadNotifications();
    render();
    alert2('已成功確認閱讀。');
  }catch(e){ alert2('確認失敗：'+(e.message||e)); }
}
function askEndPushNotice(id){
  showModal('<h3>提早完結／取消通知</h3>'
    +'<label>處理方式</label><select id="push-end-mode"><option>提早完結</option><option>取消通知</option></select>'
    +'<label>原因（必填）</label><input type="text" id="push-end-reason" placeholder="請輸入原因">'
    +'<div class="actions"><button type="button" class="btn gray sm" data-action="close-modal">取消</button>'
    +'<button type="button" class="btn red sm" data-action="submit-push-end" data-nid="'+escHtml(String(id))+'">確認</button></div>');
}
async function submitPushEnd(id){
  const mode = (document.getElementById('push-end-mode')||{}).value || '提早完結';
  const reason = ((document.getElementById('push-end-reason')||{}).value||'').trim();
  if(!reason){ alert2('請填寫原因。'); return; }
  try{
    await apiFetch('/api/notifications/'+encodeURIComponent(id)+'/end', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ mode, reason })
    });
    closeModal();
    await loadNotifications();
    currentView = 'pushMine';
    render();
  }catch(e){ alert2('操作失敗：'+(e.message||e)); }
}
async function togglePushPin(id){
  try{
    await apiFetch('/api/notifications/'+encodeURIComponent(id)+'/pin', { method:'POST', headers:{'Content-Type':'application/json'}, body:'{}' });
    await loadNotifications();
    render();
  }catch(e){ alert2('置頂失敗：'+(e.message||e)); }
}
function resolvePushRecipients(){
  const target = (document.getElementById('push-target')||{}).value || 'all';
  const stores = STORE_UNITS.slice();
  let ids = [];
  let desc = '';
  function activeUsers(){ return users.filter(function(u){ return u && u.active!==false; }); }
  if(target==='all'){
    ids = activeUsers().map(function(u){ return String(u.id); });
    desc = '全部同事（含自己）';
  } else if(target==='stores'){
    ids = activeUsers().filter(function(u){ return userUnits(u).some(function(x){ return stores.indexOf(x)>=0; }); }).map(function(u){ return String(u.id); });
    desc = '指定單位：全部門市';
  } else if(target==='regions'){
    const picked = Array.from(document.querySelectorAll('.push-region:checked')).map(function(cb){ return cb.value; });
    ids = activeUsers().filter(function(u){ return userUnits(u).some(function(x){ return picked.indexOf(x)>=0; }); }).map(function(u){ return String(u.id); });
    desc = '指定地區：'+picked.join('、');
  } else {
    ids = Array.from(document.querySelectorAll('#push-recipients input[type=checkbox]:checked')).map(function(cb){ return cb.value; });
    desc = '指定個人：'+ids.map(function(id){ return userName(id)||id; }).join('、');
  }
  ids = [...new Set(ids)];
  return { ids, desc };
}
function onPushTargetChange(){
  const v = (document.getElementById('push-target')||{}).value;
  const reg = document.getElementById('push-regions-wrap');
  const per = document.getElementById('push-persons-wrap');
  if(reg) reg.style.display = v==='regions' ? '' : 'none';
  if(per) per.style.display = v==='person' ? '' : 'none';
}
function noticeContentSegments(n){
  if(!n) return [];
  if(Array.isArray(n.contentSegments) && n.contentSegments.length){
    return n.contentSegments.map(function(s){ return String(s||'').trim(); }).filter(Boolean);
  }
  const c = String(n.content||'').trim();
  return c ? [c] : [];
}
function myNoticeSegmentTicks(n){
  const s = myNoticeReader(n);
  const segs = noticeContentSegments(n);
  const raw = (s && Array.isArray(s.segmentTicks)) ? s.segmentTicks
    : (n.readers && currentUser && n.readers[currentUser.id] && Array.isArray(n.readers[currentUser.id].segmentTicks))
      ? n.readers[currentUser.id].segmentTicks
      : [];
  return segs.map(function(_, i){ return !!raw[i]; });
}
function allNoticeSegmentsTicked(n){
  const segs = noticeContentSegments(n);
  if(!segs.length) return true;
  const ticks = myNoticeSegmentTicks(n);
  return segs.every(function(_, i){ return !!ticks[i]; });
}
function noticeSegmentsReadHtml(n, opts){
  opts = opts || {};
  const segs = noticeContentSegments(n);
  if(!segs.length){
    return '<div style="border:1px solid #e5e9f0;border-radius:10px;padding:16px;margin:12px 0;white-space:pre-wrap;line-height:1.7">'
      +escHtml(n.content||'（無內容）')+'</div>';
  }
  const isRecip = !!opts.isRecipient;
  const confirmed = !!opts.confirmed;
  const canTick = isRecip && !confirmed && n.status==='進行中' && !!opts.interactive;
  const ticks = myNoticeSegmentTicks(n);
  return segs.map(function(text, i){
    const checked = !!ticks[i];
    const tickHtml = canTick
      ? '<label style="display:flex;gap:10px;align-items:center;margin-top:12px;padding-top:10px;border-top:1px dashed #dce3ec;font-size:13px;cursor:pointer">'
        +'<input type="checkbox" class="push-seg-tick" data-nid="'+escHtml(String(n.id))+'" data-seg="'+i+'"'
        +(checked?' checked':'')
        +' onchange="onPushSegmentTick(this)" style="width:18px;height:18px">'
        +'<span>本人已閱讀本段內容</span></label>'
      : (isRecip
        ? '<div style="margin-top:10px;font-size:12px;color:'+(checked||confirmed?'#2e7d32':'#888')+'">'
          +(confirmed||checked?'✓ 本段已勾選':'○ 本段尚未勾選')+'</div>'
        : '');
    return '<div class="push-seg-block" style="border:1px solid #e5e9f0;border-radius:10px;padding:14px 16px;margin:10px 0;background:#fff">'
      +'<div style="font-size:12px;color:#7b1fa2;font-weight:bold;margin-bottom:6px">段落 '+(i+1)+'／'+segs.length+'</div>'
      +'<div style="white-space:pre-wrap;line-height:1.7">'+escHtml(text)+'</div>'
      +tickHtml
      +'</div>';
  }).join('');
}
function noticePollOf(n){
  if(!n || !n.poll || typeof n.poll!=='object') return null;
  const question = String(n.poll.question||'').trim();
  const options = Array.isArray(n.poll.options) ? n.poll.options : [];
  if(!question || options.length<2) return null;
  return n.poll;
}
function noticePollHtml(n, opts){
  opts = opts || {};
  const poll = noticePollOf(n);
  if(!poll) return '';
  const nid = escHtml(String(n.id||''));
  const my = Array.isArray(poll.myOptionIds) ? poll.myOptionIds.map(String) : [];
  const showResults = Array.isArray(poll.counts);
  const counts = showResults ? poll.counts : [];
  const totalVoters = showResults ? Number(poll.totalVoters||0) : 0;
  const canVote = !!opts.canVote && n.status==='進行中' && isNoticeRecipient(n);
  const inputType = poll.multiple ? 'checkbox' : 'radio';
  const rows = poll.options.map(function(o, i){
    const oid = String(o.id || i);
    const text = String(o.text || o.label || '');
    const count = Number(counts[i]||0);
    const pct = totalVoters ? Math.round(count/totalVoters*100) : 0;
    const mine = my.indexOf(oid)>=0;
    const result = showResults
      ? '<div class="notice-poll-bar"><div style="width:'+pct+'%"></div></div>'
        +'<div class="notice-poll-count">'+count+' 票（'+pct+'%）'+(mine?' · 你的選擇':'')+'</div>'
      : (mine?'<div class="notice-poll-count">已選</div>':'');
    if(canVote){
      return '<label class="notice-poll-opt">'
        +'<input type="'+inputType+'" name="notice-poll-'+nid+'" value="'+escHtml(oid)+'"'+(mine?' checked':'')+'>'
        +'<span class="notice-poll-opt-body"><span class="notice-poll-opt-text">'+escHtml(text)+'</span>'+result+'</span></label>';
    }
    return '<div class="notice-poll-opt is-static">'
      +'<span class="notice-poll-opt-body"><span class="notice-poll-opt-text">'+(mine?'✓ ':'')+escHtml(text)+'</span>'+result+'</span></div>';
  }).join('');
  const hint = poll.multiple ? '可選擇多個選項' : '只能選擇一個選項';
  const voteBtn = canVote
    ? '<button type="button" class="btn green sm" data-call="submitNoticePollVote" data-arg0="'+nid+'">'+(my.length?'更改投票':'提交投票')+'</button>'
    : '';
  const resultHint = showResults
    ? '<div class="notice-poll-meta">已有 '+totalVoters+' 人投票'+(n.status!=='進行中'?'（已完結）':'')+'</div>'
    : (canVote && !my.length ? '<div class="notice-poll-meta">投票後可查看結果</div>' : '');
  return '<div class="notice-poll" id="notice-poll-'+nid+'">'
    +'<div class="notice-poll-q">投票：'+escHtml(poll.question)+'</div>'
    +'<div class="notice-poll-meta">'+hint+'</div>'
    +rows
    +resultHint
    +voteBtn
    +'</div>';
}
function noticePollStatsHtml(n){
  const poll = noticePollOf(n);
  if(!poll) return '';
  const counts = Array.isArray(poll.counts) ? poll.counts : [];
  const totalVoters = Number(poll.totalVoters||0);
  const roster = Array.isArray(poll.voteRoster) ? poll.voteRoster : [];
  return '<h3>🗳 投票結果｜'+escHtml(poll.question)+'</h3>'
    +'<p style="font-size:13px;color:#666;margin:0 0 8px">'+(poll.multiple?'可複選':'單選')+'｜已有 '+totalVoters+' 人投票</p>'
    +'<div class="table-wrap"><table><tr><th>選項</th><th>票數</th><th>%</th>'+(roster.length?'<th>投票人</th>':'')+'</tr>'
    +poll.options.map(function(o, i){
      const count = Number(counts[i]||0);
      const pct = totalVoters ? Math.round(count/totalVoters*100) : 0;
      const hit = roster.find(function(r){ return String(r.id)===String(o.id); });
      const names = hit && Array.isArray(hit.userIds)
        ? hit.userIds.map(function(uid){ return userName(uid)||uid; }).join('、')
        : '';
      return '<tr><td>'+escHtml(o.text||'')+'</td><td>'+count+'</td><td>'+pct+'%</td>'
        +(roster.length?'<td style="font-size:12px">'+escHtml(names||'—')+'</td>':'')
        +'</tr>';
    }).join('')
    +'</table></div>';
}
async function submitNoticePollVote(id){
  if(!requireCloud('投票')) return;
  if(!id || !currentUser) return;
  const host = document.getElementById('notice-poll-'+id);
  if(!host) return;
  const optionIds = Array.from(host.querySelectorAll('input[name="notice-poll-'+id+'"]:checked')).map(function(el){
    return String(el.value||'');
  }).filter(Boolean);
  if(!optionIds.length){
    alert2('請至少選擇一個選項。');
    return;
  }
  try{
    await apiFetch('/api/notifications/'+encodeURIComponent(id)+'/poll-vote', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ optionIds: optionIds })
    });
    await loadNotifications();
    if(mailboxDetailId && String(mailboxDetailId)===String(id)) refreshMailboxDetailUi();
    if(currentView==='pushDetail' || currentView==='pushStats') render();
    else refreshMailboxUi();
  }catch(e){
    alert2('投票失敗：'+(e.message||e));
  }
}
function updatePushFinalReadGate(nid){
  const n = findMailboxItem(nid) || (notifications||[]).find(function(x){ return String(x.id)===String(nid); });
  const finalChk = document.getElementById('push-read-chk');
  const btn = document.getElementById('push-confirm-btn');
  const hint = document.getElementById('push-seg-gate-hint');
  const allDone = n ? allNoticeSegmentsTicked(n) : false;
  if(finalChk){
    finalChk.disabled = !allDone;
    if(!allDone) finalChk.checked = false;
  }
  if(btn){
    btn.disabled = !(allDone && finalChk && finalChk.checked);
  }
  if(hint){
    hint.style.display = allDone ? 'none' : '';
  }
}
async function onPushSegmentTick(el){
  if(!el || !currentUser) return;
  const nid = el.getAttribute('data-nid');
  const idx = Number(el.getAttribute('data-seg'));
  const checked = !!el.checked;
  if(!nid || !Number.isInteger(idx)) return;
  try{
    const item = await apiFetch('/api/notifications/'+encodeURIComponent(nid)+'/segment-tick', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ index: idx, checked })
    });
    // 更新本機快取，避免整頁重繪打亂捲動
    const i = (notifications||[]).findIndex(function(x){ return String(x.id)===String(nid); });
    if(i>=0 && item){
      notifications[i] = Object.assign({}, notifications[i], item);
    }
    updatePushFinalReadGate(nid);
    if(mailboxDetailId && String(mailboxDetailId)===String(nid)){
      // 同步信箱詳情的「確認已讀」可用狀態（不整頁重繪，保留勾選框焦點）
      const readBtn = document.getElementById('mailbox-detail-read-btn');
      const n = findMailboxItem(nid);
      if(readBtn && n && isNotifUnreadForMe(n) && isPushNoticeConfirmable(n)){
        const segsReady = allNoticeSegmentsTicked(n);
        readBtn.title = segsReady
          ? '確認已閱讀及知悉'
          : '請先勾選所有段落的「本人已閱讀本段內容」';
        readBtn.style.opacity = segsReady ? '' : '0.7';
      }
    }
  }catch(e){
    el.checked = !checked;
    alert2('勾選失敗：'+(e.message||e));
  }
}
function pushSyncSegmentsFromDom(){
  const areas = document.querySelectorAll('.push-seg-input');
  if(!areas.length) return pushDraftSegments.slice();
  const next = [];
  areas.forEach(function(ta){ next.push(String(ta.value||'')); });
  pushDraftSegments = next.length ? next : [''];
  return pushDraftSegments;
}
function pushSegmentsEditorHtml(){
  if(!Array.isArray(pushDraftSegments) || !pushDraftSegments.length) pushDraftSegments = [''];
  return '<div id="push-segments-editor">'
    +pushDraftSegments.map(function(text, i){
      return '<div class="push-seg-edit" data-seg="'+i+'" style="border:1px solid #e5e9f0;border-radius:10px;padding:12px;margin:0 0 10px;background:#fafbff">'
        +'<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">'
        +'<span style="font-size:13px;font-weight:bold;color:#4a2c6b">段落 '+(i+1)+'</span>'
        +'<button type="button" class="btn red sm" data-call="pushRemoveSegment" data-arg0="'+i+'" '+(pushDraftSegments.length<=1?'disabled':'')+'>刪除段落</button>'
        +'</div>'
        +'<textarea class="push-seg-input" style="min-height:90px;width:100%" placeholder="輸入本段詳細內容">'+escHtml(text)+'</textarea>'
        +'</div>';
    }).join('')
    +'<button type="button" class="btn sm" data-call="pushAddSegment">＋ 新增段落</button>'
    +'<p style="font-size:12px;color:#888;margin:8px 0 0">收信者須逐段勾選「已閱讀本段」，全部勾完後才能確認整則已讀。</p>'
    +'</div>';
}
function pushRenderSegmentsEditor(){
  const host = document.getElementById('push-segments-wrap');
  if(!host) return;
  // 不要在此再 sync：新增／刪除後 DOM 仍是舊段落數，會把剛改的 pushDraftSegments 蓋掉
  host.innerHTML = pushSegmentsEditorHtml();
}
function pushAddSegment(){
  pushSyncSegmentsFromDom();
  pushDraftSegments.push('');
  pushRenderSegmentsEditor();
}
function pushRemoveSegment(idx){
  pushSyncSegmentsFromDom();
  const i = Number(idx);
  if(!Number.isInteger(i) || i<0 || i>=pushDraftSegments.length) return;
  if(pushDraftSegments.length<=1){
    alert2('至少保留一段內容。');
    return;
  }
  pushDraftSegments.splice(i, 1);
  pushRenderSegmentsEditor();
}
function collectPushSegmentsForPublish(){
  pushSyncSegmentsFromDom();
  return pushDraftSegments.map(function(s){ return String(s||'').trim(); }).filter(Boolean);
}
function resetPushDraftPoll(){
  pushDraftPoll = { enabled: false, question: '', options: ['', ''], multiple: false };
}
function pushSyncPollFromDom(){
  const q = document.getElementById('push-poll-question');
  const multi = document.getElementById('push-poll-multiple');
  const enable = document.getElementById('push-poll-enable');
  const opts = document.querySelectorAll('.push-poll-opt-input');
  if(enable) pushDraftPoll.enabled = !!enable.checked;
  if(q) pushDraftPoll.question = String(q.value||'');
  if(multi) pushDraftPoll.multiple = !!multi.checked;
  if(opts.length){
    pushDraftPoll.options = Array.from(opts).map(function(el){ return String(el.value||''); });
  }
  if(!Array.isArray(pushDraftPoll.options) || pushDraftPoll.options.length<2){
    pushDraftPoll.options = (pushDraftPoll.options||[]).concat(['','']).slice(0, Math.max(2, (pushDraftPoll.options||[]).length));
    while(pushDraftPoll.options.length<2) pushDraftPoll.options.push('');
  }
  return pushDraftPoll;
}
function pushPollOptionsEditorHtml(){
  if(!Array.isArray(pushDraftPoll.options) || pushDraftPoll.options.length<2){
    pushDraftPoll.options = ['', ''];
  }
  return pushDraftPoll.options.map(function(text, i){
    return '<div class="push-poll-opt-row" style="display:flex;gap:8px;align-items:center;margin:6px 0">'
      +'<span style="font-size:12px;color:#888;min-width:48px">選項 '+(i+1)+'</span>'
      +'<input type="text" class="push-poll-opt-input" value="'+escHtml(text)+'" placeholder="輸入選項">'
      +'<button type="button" class="btn red sm" data-call="pushRemovePollOption" data-arg0="'+i+'" '+(pushDraftPoll.options.length<=2?'disabled':'')+'>刪除</button>'
      +'</div>';
  }).join('')
    +'<button type="button" class="btn sm" data-call="pushAddPollOption">＋ 新增選項</button>';
}
function pushPollEditorInnerHtml(){
  return '<label>投票問題</label>'
    +'<input type="text" id="push-poll-question" value="'+escHtml(pushDraftPoll.question||'')+'" placeholder="例如：本週例會你方便哪天？">'
    +'<label>選項</label>'
    +'<div id="push-poll-options">'+pushPollOptionsEditorHtml()+'</div>'
    +'<label style="display:flex;align-items:center;gap:8px;margin-top:10px;cursor:pointer;font-size:14px;color:#37474f"><input type="checkbox" id="push-poll-multiple" style="width:18px;height:18px"'+(pushDraftPoll.multiple?' checked':'')+'> 可選擇多個選項</label>'
    +'<p style="font-size:12px;color:#888;margin:8px 0 0">至少兩個選項。發布後收件人可在通知內投票。</p>';
}
function pushRenderPollOptions(){
  const host = document.getElementById('push-poll-options');
  if(!host) return;
  host.innerHTML = pushPollOptionsEditorHtml();
}
function onPushPollEnableChange(){
  pushSyncPollFromDom();
  const el = document.getElementById('push-poll-enable');
  pushDraftPoll.enabled = !!(el && el.checked);
  const wrap = document.getElementById('push-poll-wrap');
  if(wrap) wrap.style.display = pushDraftPoll.enabled ? '' : 'none';
}
function pushAddPollOption(){
  pushSyncPollFromDom();
  if(pushDraftPoll.options.length>=20){
    alert2('最多 20 個選項。');
    return;
  }
  pushDraftPoll.options.push('');
  pushRenderPollOptions();
}
function pushRemovePollOption(idx){
  pushSyncPollFromDom();
  const i = Number(idx);
  if(!Number.isInteger(i) || i<0 || i>=pushDraftPoll.options.length) return;
  if(pushDraftPoll.options.length<=2){
    alert2('至少保留兩個選項。');
    return;
  }
  pushDraftPoll.options.splice(i, 1);
  pushRenderPollOptions();
}
function collectPushPollForPublish(){
  pushSyncPollFromDom();
  if(!pushDraftPoll.enabled) return { poll: null };
  const question = String(pushDraftPoll.question||'').trim();
  const options = (pushDraftPoll.options||[]).map(function(s){ return String(s||'').trim(); }).filter(Boolean);
  if(!question) return { error: '請填寫投票問題。' };
  if(options.length<2) return { error: '投票請至少填寫兩個選項。' };
  return {
    poll: {
      question: question,
      options: options,
      multiple: !!pushDraftPoll.multiple
    }
  };
}
function confirmSendPush(){
  if(!requireCloud('推送通知')) return;
  const cat = (document.getElementById('push-cat')||{}).value || 'general';
  const priority = (document.getElementById('push-pri')||{}).value || '一般';
  const title = ((document.getElementById('push-title')||{}).value || '').trim();
  const summary = ((document.getElementById('push-summary')||{}).value || '').trim();
  const segments = collectPushSegmentsForPublish();
  const startDate = (document.getElementById('push-start')||{}).value || '';
  const endDate = (document.getElementById('push-end')||{}).value || '';
  const resolved = resolvePushRecipients();
  const cta = readPushCtaFromForm();
  const pollPack = collectPushPollForPublish();
  if(!title){ alert2('請填寫通知標題。'); return; }
  if(pollPack.error){ alert2(pollPack.error); return; }
  if(!segments.length && !pushDraftFiles.length){ alert2('請至少填寫一段詳細內容，或添加 1 個附件。'); return; }
  if(!resolved.ids.length){ alert2('請至少選擇一位收件人。'); return; }
  if(!endDate){ alert2('請選擇完結日期。'); return; }
  const catName = (NOTICE_CAT_META[cat]||NOTICE_CAT_META.general).name;
  const poll = pollPack.poll;
  showModal('<h3>確認發布</h3>'
    +'<p style="font-size:14px;line-height:1.7">類別：<b>'+escHtml(catName)+'</b>｜優先：<b>'+escHtml(priority)+'</b><br>'
    +'標題：<b>'+escHtml(title)+'</b><br>'
    +'內容段落：'+segments.length+' 段<br>'
    +'接收：'+escHtml(resolved.desc)+'（'+resolved.ids.length+' 人）<br>'
    +'生效：'+escHtml(startDate)+'｜完結：'+escHtml(endDate)+'<br>'
    +'前往：'+(cta?escHtml(noticeCtaLabel(cta)):'無')+'<br>'
    +(poll
      ? '投票：<b>'+escHtml(poll.question)+'</b>（'+poll.options.length+' 個選項，'+(poll.multiple?'可複選':'單選')+'）<br>'
      : '投票：無<br>')
    +'已whatsApp通知：<b>'+(!!(document.getElementById('push-whatsapp')||{}).checked?'是':'否')+'</b><br>'
    +'附件：'+pushDraftFiles.length+' 個</p>'
    +'<div class="actions"><button type="button" class="btn gray sm" data-action="close-modal">取消</button>'
    +'<button type="button" class="btn green sm" data-action="submit-push-publish">確定發布</button></div>');
}
async function sendPushNotification(){
  if(!requireCloud('推送通知')) return;
  const cat = (document.getElementById('push-cat')||{}).value || 'general';
  const priority = (document.getElementById('push-pri')||{}).value || '一般';
  const title = ((document.getElementById('push-title')||{}).value || '').trim();
  const summary = ((document.getElementById('push-summary')||{}).value || '').trim();
  const segments = collectPushSegmentsForPublish();
  const content = segments.join('\n\n');
  const startDate = (document.getElementById('push-start')||{}).value || '';
  const endDate = (document.getElementById('push-end')||{}).value || '';
  const resolved = resolvePushRecipients();
  if(!title || (!segments.length && !pushDraftFiles.length) || !resolved.ids.length || !currentUser) return;
  let attachments = [];
  try{ attachments = await uploadPushAttachments(); }
  catch(_e){ return; }
  const category = (NOTICE_CAT_META[cat]||NOTICE_CAT_META.general).name;
  const cta = readPushCtaFromForm();
  const pollPack = collectPushPollForPublish();
  if(pollPack.error){ alert2(pollPack.error); return; }
  const payload = {
    cat, category, priority, title, summary,
    content: content || (attachments.length?'（見附件）':''),
    contentSegments: segments.length ? segments : (attachments.length ? ['（見附件）'] : []),
    attachments, recipientIds: resolved.ids, recipientDesc: resolved.desc,
    startDate, endDate, pinned: cat==='urgent' || priority==='緊急',
    whatsappNotified: !!(document.getElementById('push-whatsapp')||{}).checked
  };
  if(cta) payload.cta = cta;
  if(pollPack.poll) payload.poll = pollPack.poll;
  try{
    const item = await apiFetch('/api/notifications', {
      method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(payload)
    });
    await loadNotifications();
    pushDraftFiles = [];
    pushDraftSegments = [''];
    resetPushDraftPoll();
    currentView = 'pushMine';
    render();
    const id = item && item.id ? item.id : '';
    showModal('<h3 style="color:#2e7d32">✅ 通知已發布</h3>'
      +'<p style="font-size:14px">通知編號：<b>'+escHtml(id)+'</b><br>共 '+resolved.ids.length+' 位接收者將收到未讀提示。</p>'
      +'<div class="actions">'
      +(id?'<button type="button" class="btn sm" data-call="viewPushStats" data-arg0="'+escHtml(id)+'">查看閱讀統計</button>':'')
      +'<button type="button" class="btn gray sm" data-action="close-modal" data-call="go" data-arg0="pushMine">我發布的通知</button></div>');
  }catch(e){ alert2('發布失敗：'+(e.message||e)); }
}
function vPushCreate(){
  const ymd = hkYmd(0);
  const endYmd = hkYmd(14);
  const catOpts = Object.keys(NOTICE_CAT_META).map(function(k){
    const m = NOTICE_CAT_META[k];
    return '<option value="'+k+'">'+m.icon+' '+m.name+'</option>';
  }).join('');
  const priOpts = NOTIF_PRIORITIES.map(function(p){ return '<option'+(p==='一般'?' selected':'')+'>'+p+'</option>'; }).join('');
  const regionChecks = TRANSFER_STORES_FE.map(function(s){
    return '<label class="rc-item"><input type="checkbox" class="push-region" value="'+escHtml(s)+'"> '+escHtml(s)+'</label>';
  }).join('');
  const cands = pushRecipientCandidates();
  const rows = cands.length
    ? cands.map(function(u){
        const self = currentUser && String(u.id)===String(currentUser.id);
        return '<label class="rc-item"><input type="checkbox" value="'+u.id+'"> '+escHtml(u.name)
          +(self?' <span style="color:#1565c0">（自己）</span>':'')
          +' <span style="color:#888">（'+escHtml(roleLabel(u))+'）</span></label>';
      }).join('')
    : '<p style="color:#888;font-size:13px;margin:0">目前沒有可選收件人。</p>';
  setTimeout(function(){ pushRenderFileList(); pushRenderSegmentsEditor(); }, 0);
  return '<div class="card"><h2>➕ 新增通知</h2>'
    +'<div class="info-banner" style="background:#ede7f6;border:1px solid #b39ddb;color:#4a2c6b;padding:10px 14px;border-radius:8px;margin-bottom:12px;font-size:13px">發布人：<b>'+escHtml(currentUser.name)+'</b>｜不可匿名；發布後保留操作記錄。</div>'
    +'<label>通知類別</label><select id="push-cat">'+catOpts+'</select>'
    +'<label>優先程度</label><select id="push-pri">'+priOpts+'</select>'
    +'<label>通知標題</label><input type="text" id="push-title" placeholder="例如：WS-777 新產品上架通知">'
    +'<label>通知摘要（列表顯示）</label><input type="text" id="push-summary" placeholder="簡短一句概括">'
    +'<label>詳細內容（分段）</label><div id="push-segments-wrap">'+pushSegmentsEditorHtml()+'</div>'
    +'<label>接收對象</label><select id="push-target" onchange="onPushTargetChange()">'
    +'<option value="all">全部同事（含自己）</option>'
    +'<option value="stores">指定單位：全部門市（四間港店）</option>'
    +'<option value="regions">指定地區（多選）</option>'
    +'<option value="person">指定個人（可含自己）</option></select>'
    +'<div id="push-regions-wrap" style="display:none;margin-top:8px;padding:10px;background:#f8f6fb;border-radius:8px">'+regionChecks+'</div>'
    +'<div id="push-persons-wrap" style="display:none;margin-top:8px">'
    +'<div class="recipient-box" id="push-recipients"><div class="rc-tools">'
    +'<button type="button" class="btn sm gray" onclick="togglePushRecipients(true)">全選</button>'
    +'<button type="button" class="btn sm gray" onclick="togglePushRecipients(false)">取消全選</button></div>'+rows+'</div></div>'
    +'<label>生效日期</label><input type="date" id="push-start" value="'+ymd+'">'
    +'<label>完結日期</label><input type="date" id="push-end" value="'+endYmd+'">'
    +pushCtaSelectHtml()
    +'<label style="display:flex;align-items:center;gap:8px;margin-top:12px;cursor:pointer;font-size:14px;color:#37474f"><input type="checkbox" id="push-poll-enable" style="width:18px;height:18px"'+(pushDraftPoll.enabled?' checked':'')+' onchange="onPushPollEnableChange()"> 加入投票</label>'
    +'<div id="push-poll-wrap" style="'+(pushDraftPoll.enabled?'':'display:none;')+'margin-top:8px;padding:12px;background:#f8f6fb;border:1px solid #e0d6ee;border-radius:8px">'
    +pushPollEditorInnerHtml()
    +'</div>'
    +'<label style="display:flex;align-items:center;gap:8px;margin-top:12px;cursor:pointer;font-size:14px;color:#37474f"><input type="checkbox" id="push-whatsapp" style="width:18px;height:18px"> 已whatsApp通知</label>'
    +'<label>附件</label><div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0">'
    +'<button type="button" class="btn green sm" onclick="document.getElementById(\'push-files\').click()">📎 添加附件</button>'
    +'<span style="font-size:12px;color:#888">可多次添加、可刪除；數量不限</span></div>'
    +'<input type="file" id="push-files" multiple onchange="pushOnFilesPick(this)" style="position:absolute;width:1px;height:1px;opacity:0;pointer-events:none">'
    +'<div id="push-file-list">'+pushFileListHtml()+'</div>'
    +'<button type="button" class="btn green" onclick="confirmSendPush()">預覽並發布</button></div>';
}
function vPushLogs(){
  if(!(isAdmin()||isManager())) return '<div class="card"><h2>📜 操作記錄</h2><p>僅管理層可查看。</p></div>';
  const rows = [];
  announcementList().forEach(function(n){
    (n.logs||[]).forEach(function(l){
      rows.push({ time:l.time||'', user:l.user||l.userName||'', action:l.action||'', detail:(n.id||'')+'｜'+(l.detail||'') });
    });
  });
  (moduleLogs.push||[]).forEach(function(l){
    rows.push({ time:l.time||'', user:l.user||l.userName||'', action:l.action||'', detail:l.detail||'' });
  });
  rows.sort(function(a,b){ return String(b.time).localeCompare(String(a.time)); });
  return '<div class="card"><h2>📜 系統操作記錄（管理層）</h2>'
    +'<div class="table-wrap"><table><tr><th>時間</th><th>操作人員</th><th>操作</th><th>詳情</th></tr>'
    +(rows.length?rows.slice(0,300).map(function(l){
      return '<tr><td style="font-size:11px;white-space:nowrap">'+escHtml(l.time)+'</td><td>'+escHtml(l.user)+'</td><td><b>'+escHtml(l.action)+'</b></td><td style="font-size:12px">'+escHtml(l.detail)+'</td></tr>';
    }).join(''):'<tr><td colspan="4" style="color:#888;text-align:center">暫無記錄</td></tr>')
    +'</table></div></div>';
}
function vPushNotify(){ return vPushCreate(); }
/** 突發任務／突發（緊急）通知：登入時要強制彈出信箱內容 */
function isUrgentMailboxItem(n){
  if(!n || isTransferNotice(n)) return false;
  const cat = String(n.category||'');
  const title = String(n.title||'');
  if(n.cat==='urgent' || noticeCatKey(n)==='urgent') return true;
  if(n.priority==='緊急') return true;
  if(cat.indexOf('緊急')>=0 || cat.indexOf('突發')>=0) return true;
  if(title.indexOf('突發任務')>=0 || title.indexOf('突發工作')>=0) return true;
  return false;
}
function listUnreadUrgentMailboxItems(){
  if(!currentUser) return [];
  return sortMailboxItems(
    (notifications||[]).filter(function(n){
      return isUrgentMailboxItem(n) && isNotifUnreadForMe(n);
    }),
    true
  );
}
async function maybePromptUrgentNotices(){
  if(!currentUser || pushUrgentPrompted) return;
  const list = listUnreadUrgentMailboxItems();
  if(!list.length) return;
  pushUrgentPrompted = true;
  const first = list[0];
  // 開啟信箱並直接彈出該則完整內容
  mailboxOpen = true;
  mailboxTab = 'inbox';
  const bg = document.getElementById('mailbox-modal-bg');
  if(bg) bg.classList.remove('hidden');
  refreshMailboxUi();
  await openMailboxDetail(first.id);
  if(list.length>1){
    const titleEl = document.getElementById('mailbox-detail-title');
    if(titleEl){
      titleEl.textContent = (first.title || '突發通知') + '（尚有 '+(list.length-1)+' 則未讀突發）';
    }
  }
}

/* ═══════════ 貨品調動｜貨品（含庫存）／調動記錄／庫存校正 ═══════════ */
const TRANSFER_STORES_FE = ['觀塘','荔枝角','灣仔','屯門','屯門中轉倉','觀塘中轉倉','國內倉(秋冬)','國內倉(春夏)'];
const TRANSFER_SIZE_PRESETS = ['S','M','L','XL','XXL','均碼'];
const TRANSFER_CATEGORY_FALLBACK = [
  '男士及膝泳褲','男士平腳泳褲','男士三角泳褲','男士沙灘褲',
  '女士比基尼｜坦基尼','女士連體泳衣','女士有袖泳衣','女士泳褲',
  '成人防曬泳裝','成人抓毛保暖泳裝','成人潛水料防寒膠衣','成人競賽泳裝',
  '男童泳褲','女童泳衣','兒童防曬泳裝','兒童抓毛保暖泳裝','兒童潛水料防寒膠衣','兒童競賽泳裝',
  '上水褸','嬰幼兒尿片褲','嬰兒保暖泳裝','嬰兒非充氣浮力泳圈',
  '兒童泳鏡 (0-6歲)','中童泳鏡 (6-14歲)','成人泳鏡','近視泳鏡','中童競賽訓練泳鏡','成人競賽訓練泳鏡',
  '兒童泳帽','成人泳帽','防曬帽子','防水袋｜防水背囊','手機防水套',
  '吸水毛巾｜速乾巾','洗髮水｜沐浴乳｜防曬乳','充氣浮力用品','輔助泳具','戲水玩具','鞋類','其他配件',
  '兒童潛水裝備','成人潛水裝備',
  '成人保暖衣','兒童保暖衣','成人抓毛','兒童抓毛','成人膠衣','兒童膠衣','防曬用品','游水用品','其他'
];
let transferProductOptionsCache = null; // { brands:[], colors:[], sizeOptions:[] }
let transferProductImageDraft = null; // { name, dataUrl, file } pending local pick before upload
let transferVariantDrafts = {}; // color -> { images:[{name,dataUrl,file,url,fileId}], upcs:{size:upc} }
let transferProductModalReturn = null; // snapshot to reopen add/edit product after adding options

let transferInvCache = null; // { stores, categories, rows }
let transferInvKw = '';
let transferInvCat = '全部';
let transferInvLoading = false;
let transferInvExpandedId = null;
const TRANSFER_PRODUCT_PAGE_SIZE = 20;
let transferProductPage = 1;
let transferProductPageData = null;
let transferProductPageLoading = false;
let transferProductPageError = '';
let transferProductPageReq = 0;
let transferProductsViewMode = 'table'; // table | grid
let transferOrdersCache = null; // array
let transferOrdersLoading = false;
let transferHistoryExpandedId = null;
let transferAdjCache = null; // array
let transferAdjLoading = false;
let transferProductsCache = null; // array
let transferProductsLoading = false;
function transferProductUid(p){
  if(!p) return '';
  return String(p.uid || p.id || '');
}
function findTransferProduct(ref){
  const id = String(ref||'');
  if(!id) return null;
  const list = transferProductsCache || [];
  const pageList = (transferProductPageData && transferProductPageData.products) || [];
  return list.find(function(x){ return transferProductUid(x)===id; })
    || list.find(function(x){ return String(x.id)===id; })
    || pageList.find(function(x){ return transferProductUid(x)===id; })
    || pageList.find(function(x){ return String(x.id)===id; })
    || null;
}
function transferProductModel(p){
  if(!p) return '';
  return String(p.model || p.id || '');
}
function secProductLabel(p){
  if(!p) return '';
  return transferProductModel(p)+'｜'+(p.name||'')+(p.color?'｜'+p.color:'')+'｜'+(p.category||'');
}
function secProductFields(p){
  const model = transferProductModel(p);
  return {
    code: model,
    name: [p.name, p.color].filter(Boolean).join('｜') || model,
    cat: p.category || '其他',
    linked: {
      productId: transferProductUid(p),
      model: model,
      name: p.name||'',
      category: p.category||'其他',
      color: p.color||'',
      qty: 1
    }
  };
}
function filterTransferProducts(kw){
  kw = String(kw||'').trim().toLowerCase();
  return (transferProductsCache||[]).filter(function(p){
    if(!p) return false;
    if(!kw) return true;
    return [p.id, p.model, p.name, p.nameEn, p.color, p.category, p.brand, transferProductModel(p)].join(' ').toLowerCase().indexOf(kw)>=0;
  });
}
function transferRefModel(ref){
  const p = findTransferProduct(ref);
  return p ? transferProductModel(p) : String(ref||'');
}
let transferProductChangesCache = null; // array
let transferProductChangesLoading = false;
let transferEditOriginalId = null;
/** 申請調動全頁狀態 */
let transferApplyState = {
  toStore: '觀塘',
  fromStore: '荔枝角',
  kw: '',
  selectedProductId: null,
  pickSize: '',
  pickQty: 1,
  cart: [], // { productId, productName, category, color, size, quantity, available }
  remark: '',
  page: 1
};
function resetTransferApplyState(keepStores){
  const ws = typeof getWorkingStore==='function' ? getWorkingStore() : '';
  const toStore = keepStores ? transferApplyState.toStore : (ws || '觀塘');
  let fromStore = keepStores ? transferApplyState.fromStore : '荔枝角';
  if(!keepStores && fromStore===toStore) fromStore = toStore==='觀塘' ? '荔枝角' : '觀塘';
  transferApplyState = {
    toStore,
    fromStore,
    kw: '',
    selectedProductId: null,
    pickSize: '',
    pickQty: 1,
    cart: [],
    remark: '',
    page: 1
  };
}

async function loadTransferInventory(force){
  if(!apiEnabled || !authToken){
    transferInvCache = { stores: TRANSFER_STORES_FE.slice(), categories: [], rows: [] };
    return transferInvCache;
  }
  if(transferInvCache && !force) return transferInvCache;
  transferInvLoading = true;
  try{
    const data = await apiFetch('/api/transfer/inventory');
    transferInvCache = {
      stores: Array.isArray(data.stores) && data.stores.length ? data.stores : TRANSFER_STORES_FE.slice(),
      categories: Array.isArray(data.categories) ? data.categories : [],
      rows: Array.isArray(data.rows) ? data.rows : []
    };
  }catch(e){
    noteCloudError(e);
    transferInvCache = transferInvCache || { stores: TRANSFER_STORES_FE.slice(), categories: [], rows: [] };
    throw e;
  }finally{
    transferInvLoading = false;
  }
  return transferInvCache;
}
async function loadTransferOrders(force){
  if(!apiEnabled || !authToken){
    transferOrdersCache = [];
    return transferOrdersCache;
  }
  if(transferOrdersCache && !force) return transferOrdersCache;
  transferOrdersLoading = true;
  try{
    const data = await apiFetch('/api/transfer/orders');
    transferOrdersCache = Array.isArray(data.orders) ? data.orders : [];
  }catch(e){
    noteCloudError(e);
    transferOrdersCache = transferOrdersCache || [];
    throw e;
  }finally{
    transferOrdersLoading = false;
  }
  return transferOrdersCache;
}
function setTransferInvKw(v){
  transferInvKw = String(v||'');
  transferProductPage = 1;
  transferProductPageData = null;
  transferInvExpandedId = null;
  render();
}
function setTransferInvCat(v){
  transferInvCat = v||'全部';
  transferProductPage = 1;
  transferProductPageData = null;
  transferInvExpandedId = null;
  render();
}
function setTransferProductPage(page){
  transferProductPage = Math.max(1, Number(page)||1);
  transferProductPageData = null;
  transferInvExpandedId = null;
  render();
}
function setTransferProductsViewMode(mode){
  transferProductsViewMode = (mode==='grid') ? 'grid' : 'table';
  render();
}
function refreshTransferInventory(){
  transferInvCache = null;
  loadTransferInventory(true).then(function(){ render(); }).catch(function(e){
    alert2('載入庫存失敗：'+(e.message||e));
    render();
  });
}
function refreshTransferOrders(){
  transferOrdersCache = null;
  loadTransferOrders(true).then(function(){ render(); }).catch(function(e){
    alert2('載入調動記錄失敗：'+(e.message||e));
    render();
  });
}
async function loadTransferAdjustments(force){
  if(!apiEnabled || !authToken){
    transferAdjCache = [];
    return transferAdjCache;
  }
  if(transferAdjCache && !force) return transferAdjCache;
  transferAdjLoading = true;
  try{
    const data = await apiFetch('/api/transfer/stock-adjustments');
    transferAdjCache = Array.isArray(data.adjustments) ? data.adjustments : [];
  }catch(e){
    noteCloudError(e);
    transferAdjCache = transferAdjCache || [];
    throw e;
  }finally{
    transferAdjLoading = false;
  }
  return transferAdjCache;
}
function refreshTransferAdjustments(){
  transferAdjCache = null;
  loadTransferAdjustments(true).then(function(){ render(); }).catch(function(e){
    alert2('載入庫存校正記錄失敗：'+(e.message||e));
    render();
  });
}
function transferSizeSortValue(sz){
  const s = String(sz==null?'':sz).trim();
  if(/^\d+(\.\d+)?$/.test(s)) return { n: Number(s), t: s };
  const m = s.match(/^(\d+(\.\d+)?)/);
  if(m) return { n: Number(m[1]), t: s };
  return { n: Number.POSITIVE_INFINITY, t: s };
}
function compareTransferSizes(a, b){
  const ka = transferSizeSortValue(a), kb = transferSizeSortValue(b);
  if(ka.n!==kb.n) return ka.n - kb.n;
  return String(ka.t).localeCompare(String(kb.t), 'zh-Hant', { numeric: true });
}
function sortTransferSizeValues(list){
  return (Array.isArray(list)?list:[]).slice().sort(compareTransferSizes);
}
function findTransferInvRow(productId, size){
  const rows = (transferInvCache && transferInvCache.rows) || [];
  const pid = String(productId||'');
  const sz = String(size||'');
  return rows.find(function(r){ return String(r.productId)===pid && String(r.size)===sz; }) || null;
}
function transferStoreOptions(selected, exclude){
  return TRANSFER_STORES_FE.map(function(s){
    if(exclude && s===exclude) return '';
    return '<option value="'+escHtml(s)+'"'+(selected===s?' selected':'')+'>'+escHtml(s)+'</option>';
  }).join('');
}
function transferCategoryOptionsHtml(selected){
  const cats = getTransferCategoryOptions();
  const sel = selected || (cats.indexOf('其他')>=0 ? '其他' : (cats[0] || '其他'));
  return cats.map(function(c){
    return '<option value="'+escHtml(c)+'"'+(c===sel?' selected':'')+'>'+escHtml(c)+'</option>';
  }).join('') + '<option value="__custom__"'+(sel==='__custom__'?' selected':'')+'>自訂類別…</option>';
}
function getTransferCategoryOptions(){
  const cats = [];
  const seen = {};
  function push(c){
    c = String(c||'').trim();
    if(!c || seen[c]) return;
    seen[c] = true;
    cats.push(c);
  }
  TRANSFER_CATEGORY_FALLBACK.forEach(push);
  ((transferProductOptionsCache && transferProductOptionsCache.categories) || []).forEach(push);
  ((transferInvCache && transferInvCache.categories) || []).forEach(push);
  (transferProductsCache || []).forEach(function(p){ push(p.category); });
  return cats;
}
function onTransferProductCatChange(){
  const sel = document.getElementById('tp-cat');
  const wrap = document.getElementById('tp-cat-custom-wrap');
  if(!sel || !wrap) return;
  wrap.style.display = sel.value==='__custom__' ? '' : 'none';
}
function collectTransferProductForm(){
  const id = ((document.getElementById('tp-id')||{}).value||'').trim();
  const name = ((document.getElementById('tp-name')||{}).value||'').trim();
  const catSel = (document.getElementById('tp-cat')||{}).value || '';
  const category = catSel==='__custom__'
    ? ((document.getElementById('tp-cat-custom')||{}).value||'').trim()
    : catSel.trim();
  snapshotTransferVariantDraftsFromDom();
  const colors = getTransferProductFormColors();
  const color = colors.length ? colors[0] : ((document.getElementById('tp-color')||{}).value||'').trim();
  const safetyStock = Number((document.getElementById('tp-safety')||{}).value);
  const brand = ((document.getElementById('tp-brand')||{}).value||'').trim();
  const nameEn = ((document.getElementById('tp-name-en')||{}).value||'').trim();
  const tickieCategory = ((document.getElementById('tp-tickie-cat')||{}).value||'').trim();
  const priceOriginalRaw = ((document.getElementById('tp-price-original')||{}).value||'').trim();
  const priceRetailRaw = ((document.getElementById('tp-price-retail')||{}).value||'').trim();
  const priceSpecialRaw = ((document.getElementById('tp-price-special')||{}).value||'').trim();
  if(typeof applyTransferProductNetDefaults==='function') applyTransferProductNetDefaults(false);
  const priceNetNewRaw = ((document.getElementById('tp-price-net-new')||{}).value||'').trim();
  const priceNetNormalRaw = ((document.getElementById('tp-price-net-normal')||{}).value||'').trim();
  const priceNetVipRaw = ((document.getElementById('tp-price-net-vip')||{}).value||'').trim();
  const priceNetCoachRaw = ((document.getElementById('tp-price-net-coach')||{}).value||'').trim();
  const priceNetSeniorRaw = ((document.getElementById('tp-price-net-senior')||{}).value||'').trim();
  const priceNetSeniorRedRaw = ((document.getElementById('tp-price-net-senior-red')||{}).value||'').trim();
  const tickiePointsRaw = ((document.getElementById('tp-tickie-points')||{}).value||'').trim();
  const sizes = getTransferProductFormSizes();
  const firstDraft = ensureTransferVariantDraft(color);
  const firstUpcs = firstDraft.upcs || {};
  const skus = buildTransferSkusMapFe(id, color, sizes);
  if(firstDraft.skus && typeof firstDraft.skus==='object'){
    sizes.forEach(function(sz){
      if(firstDraft.skus[sz]) skus[sz] = String(firstDraft.skus[sz]);
    });
  }
  const sku = sizes.length ? (skus[sizes[0]] || Object.values(skus)[0] || '') : '';
  const upcFinal = (sizes.length && firstUpcs[sizes[0]]) || firstUpcs[Object.keys(firstUpcs)[0]] || '';
  const firstImg = (firstDraft.images && firstDraft.images[0]) || {};
  return {
    id, name, category, color, colors, sizes, safetyStock,
    brand, sku, skus, upc: upcFinal, upcs: firstUpcs, nameEn,
    imageUrl: firstImg.url || '', imageFileId: firstImg.fileId || '',
    images: (firstDraft.images||[]).slice(),
    tickieCategory,
    priceOriginal: priceOriginalRaw==='' ? null : Number(priceOriginalRaw),
    priceRetail: priceRetailRaw==='' ? null : Number(priceRetailRaw),
    priceSpecial: priceSpecialRaw==='' ? null : Number(priceSpecialRaw),
    priceNetNew: priceNetNewRaw==='' ? null : Number(priceNetNewRaw),
    priceNetNormal: priceNetNormalRaw==='' ? null : Number(priceNetNormalRaw),
    priceNetVip: priceNetVipRaw==='' ? null : Number(priceNetVipRaw),
    priceNetCoach: priceNetCoachRaw==='' ? null : Number(priceNetCoachRaw),
    priceNetSenior: priceNetSeniorRaw==='' ? null : Number(priceNetSeniorRaw),
    priceNetSeniorRed: priceNetSeniorRedRaw==='' ? null : Number(priceNetSeniorRedRaw),
    priceNet: priceNetNewRaw==='' ? null : Number(priceNetNewRaw),
    tickiePoints: tickiePointsRaw==='' ? null : Number(tickiePointsRaw),
    variantDrafts: transferVariantDrafts
  };
}
function validateTransferProductForm(form){
  if(!form.id){ alert2('請填寫型號。'); return false; }
  if(!form.name){ alert2('請填寫商品名。'); return false; }
  if(!form.category){ alert2('請選擇或填寫產品分類。'); return false; }
  if(!form.sizes.length){ alert2('請至少選擇 1 個商品選項（尺碼）。'); return false; }
  if(!Number.isFinite(form.safetyStock) || form.safetyStock<0 || Math.floor(form.safetyStock)!==form.safetyStock){
    alert2('安全存量須為 ≥ 0 的整數。'); return false;
  }
  function okNum(v, label){
    if(v==null || v==='') return true;
    if(!Number.isFinite(v) || v<0){ alert2(label+'須為 ≥ 0 的數字。'); return false; }
    return true;
  }
  if(!okNum(form.priceOriginal, '原價')) return false;
  if(!okNum(form.priceRetail, '售價')) return false;
  if(!okNum(form.priceSpecial, '特價')) return false;
  if(!okNum(form.priceNetNew, '折實價（新會員）')) return false;
  if(!okNum(form.priceNetNormal, '折實價（普通會員）')) return false;
  if(!okNum(form.priceNetVip, '折實價（尊貴會員）')) return false;
  if(!okNum(form.priceNetCoach, '折實價（教練會員）')) return false;
  if(!okNum(form.priceNetSenior, '折實價（長者平日）')) return false;
  if(!okNum(form.priceNetSeniorRed, '折實價（長者紅日）')) return false;
  if(!okNum(form.tickiePoints, '剔剔積分')) return false;
  return true;
}
function getTransferBrandOptions(){
  const fromCache = (transferProductOptionsCache && transferProductOptionsCache.brands) || [];
  const fromProducts = (transferProductsCache||[]).map(function(p){ return String(p.brand||'').trim(); }).filter(Boolean);
  const out = [];
  const seen = {};
  fromCache.concat(fromProducts).forEach(function(b){
    if(!b || seen[b]) return;
    seen[b]=true; out.push(b);
  });
  return out.sort(function(a,b){ return a.localeCompare(b,'zh-Hant'); });
}
function getTransferColorOptions(){
  const fromCache = (transferProductOptionsCache && transferProductOptionsCache.colors) || [];
  const fromProducts = (transferProductsCache||[]).flatMap(function(p){
    const list = Array.isArray(p.colors) && p.colors.length ? p.colors : [p.color];
    return list.map(function(c){ return String(c||'').trim(); }).filter(Boolean);
  });
  const out = [];
  const seen = {};
  fromCache.concat(fromProducts).forEach(function(c){
    if(!c || seen[c]) return;
    seen[c]=true; out.push(c);
  });
  return out.sort(function(a,b){ return a.localeCompare(b,'zh-Hant'); });
}
function getTransferSizeOptions(){
  const fromCache = (transferProductOptionsCache && transferProductOptionsCache.sizeOptions) || [];
  if(fromCache.length) return fromCache.slice();
  return TRANSFER_SIZE_PRESETS.slice();
}
var TRANSFER_COLOR_ABBR_FE = {
  '黑':'BK','黑色':'BK','black':'BK',
  '白':'WH','白色':'WH','white':'WH',
  '粉':'PK','粉色':'PK','粉紅':'PK','粉紅色':'PK','pink':'PK',
  '紅':'RD','紅色':'RD','red':'RD',
  '藍':'BU','藍色':'BU','blue':'BU',
  '綠':'GN','綠色':'GN','green':'GN',
  '黃':'YE','黃色':'YE','yellow':'YE',
  '灰':'GY','灰色':'GY','gray':'GY','grey':'GY',
  '橙':'OG','橙色':'OG','橘':'OG','橘色':'OG','orange':'OG',
  '紫':'VT','紫色':'VT','purple':'VT',
  '棕':'BN','棕色':'BN','褐':'BN','褐色':'BN','brown':'BN',
  '金':'GD','金色':'GD','gold':'GD',
  '銀':'SR','銀色':'SR','silver':'SR',
  '米':'BE','米色':'BE','beige':'BE',
  '藏青':'NV','海軍藍':'NV','navy':'NV',
  '透明':'CL','clear':'CL'
};
function transferColorAbbrFe(color){
  const c = String(color||'').trim();
  if(!c) return '';
  if(TRANSFER_COLOR_ABBR_FE[c]) return TRANSFER_COLOR_ABBR_FE[c];
  const lower = c.toLowerCase();
  if(TRANSFER_COLOR_ABBR_FE[lower]) return TRANSFER_COLOR_ABBR_FE[lower];
  const keys = Object.keys(TRANSFER_COLOR_ABBR_FE).sort(function(a,b){ return b.length-a.length; });
  for(var i=0;i<keys.length;i++){
    var k = keys[i];
    if(c.indexOf(k)>=0 || lower.indexOf(String(k).toLowerCase())>=0) return TRANSFER_COLOR_ABBR_FE[k];
  }
  if(/^[A-Za-z]{2,4}$/.test(c)) return c.toUpperCase();
  const latin = c.replace(/[^A-Za-z0-9]/g,'').toUpperCase();
  if(latin.length>=2) return latin.slice(0,2);
  return 'XX';
}
function transferSizeAbbrFe(size){
  const s = String(size||'').trim();
  if(!s) return '';
  if(s==='均碼' || /^one\s*size$/i.test(s) || /^free$/i.test(s) || s.toUpperCase()==='F') return 'OS';
  const compact = s.replace(/\s+/g,'');
  const num = compact.match(/^(\d+)(.*)$/);
  if(num) return num[1].padStart(2,'0') + String(num[2]||'').toUpperCase();
  return compact.toUpperCase();
}
function buildTransferSkuFe(productId, color, size){
  const id = String(productId||'').trim();
  if(!id) return '';
  return id + transferColorAbbrFe(color) + transferSizeAbbrFe(size);
}
function buildTransferSkusMapFe(productId, color, sizes){
  const out = {};
  (Array.isArray(sizes)?sizes:[]).forEach(function(sz){
    const s = String(sz||'').trim();
    if(!s) return;
    out[s] = buildTransferSkuFe(productId, color, s);
  });
  return out;
}
/** 店內 UPC：EAN-13（2 開頭），與 SKU 規則無關 */
function ean13CheckDigitFe(digits12){
  const s = String(digits12||'').replace(/\D/g,'').slice(0,12).padStart(12,'0');
  let sum = 0;
  for(let i=0;i<12;i++) sum += Number(s.charAt(i)) * (i%2===0 ? 1 : 3);
  return String((10 - (sum % 10)) % 10);
}
function buildTransferUpcFe(){
  const now = Date.now().toString();
  const rand = String(Math.floor(Math.random()*1000)).padStart(3,'0');
  const body = ('2' + now.slice(-9) + rand).slice(0,12);
  return body + ean13CheckDigitFe(body);
}
function getTransferProductFormSizes(){
  const sizes = [];
  const st = transferComboStore['tp-sizes'];
  if(st && st.multi && Array.isArray(st.selected)){
    st.selected.forEach(function(s){ if(s) sizes.push(String(s)); });
  } else {
    const sizeSel = document.getElementById('tp-sizes');
    if(sizeSel){
      Array.prototype.forEach.call(sizeSel.selectedOptions||[], function(opt){
        if(opt && opt.value) sizes.push(opt.value);
      });
    }
  }
  return sizes;
}
function getTransferProductFormColors(){
  const colors = [];
  const st = transferComboStore['tp-color'];
  if(st && st.multi && Array.isArray(st.selected)){
    st.selected.forEach(function(c){ if(c) colors.push(String(c)); });
  } else {
    const el = document.getElementById('tp-color');
    if(el && el.multiple){
      Array.prototype.forEach.call(el.selectedOptions||[], function(opt){
        if(opt && opt.value) colors.push(opt.value);
      });
    } else if(el && String(el.value||'').trim()){
      colors.push(String(el.value).trim());
    }
  }
  return colors;
}
function transferVariantColorKey(color){
  return String(color||'') === '' ? '__none__' : String(color);
}
function transferVariantColorFromKey(key){
  return key === '__none__' ? '' : String(key||'');
}
function ensureTransferVariantDraft(color){
  const key = String(color||'');
  if(!transferVariantDrafts[key]) transferVariantDrafts[key] = { images: [], upcs: {}, skus: {}, skuManual: {} };
  if(!transferVariantDrafts[key].upcs) transferVariantDrafts[key].upcs = {};
  if(!transferVariantDrafts[key].skus) transferVariantDrafts[key].skus = {};
  if(!transferVariantDrafts[key].skuManual) transferVariantDrafts[key].skuManual = {};
  if(!Array.isArray(transferVariantDrafts[key].images)) transferVariantDrafts[key].images = [];
  return transferVariantDrafts[key];
}
function resetTransferVariantDrafts(fromProduct){
  transferVariantDrafts = {};
  if(!fromProduct) return;
  if(fromProduct.variantDrafts && typeof fromProduct.variantDrafts==='object'){
    transferVariantDrafts = fromProduct.variantDrafts;
    return;
  }
  const colors = Array.isArray(fromProduct.colors) && fromProduct.colors.length
    ? fromProduct.colors.map(String)
    : [String(fromProduct.color||'')];
  colors.forEach(function(color){
    const draft = ensureTransferVariantDraft(color);
    if(fromProduct.upcs && typeof fromProduct.upcs==='object'){
      Object.keys(fromProduct.upcs).forEach(function(sz){
        if(fromProduct.upcs[sz]) draft.upcs[sz] = String(fromProduct.upcs[sz]);
      });
    }
    if(!Object.keys(draft.upcs).length && fromProduct.upc && Array.isArray(fromProduct.sizes) && fromProduct.sizes[0]){
      draft.upcs[fromProduct.sizes[0]] = String(fromProduct.upc);
    }
    if(fromProduct.skus && typeof fromProduct.skus==='object'){
      Object.keys(fromProduct.skus).forEach(function(sz){
        if(fromProduct.skus[sz]){
          draft.skus[sz] = String(fromProduct.skus[sz]);
          const auto = buildTransferSkuFe(fromProduct.id, color, sz);
          draft.skuManual[sz] = String(fromProduct.skus[sz]) !== auto;
        }
      });
    }
    if(fromProduct.sku && Array.isArray(fromProduct.sizes) && fromProduct.sizes[0] && !draft.skus[fromProduct.sizes[0]]){
      draft.skus[fromProduct.sizes[0]] = String(fromProduct.sku);
      const auto0 = buildTransferSkuFe(fromProduct.id, color, fromProduct.sizes[0]);
      draft.skuManual[fromProduct.sizes[0]] = String(fromProduct.sku) !== auto0;
    }
    if(Array.isArray(fromProduct.images) && fromProduct.images.length){
      draft.images = fromProduct.images.map(function(img){
        return {
          name: img.name || '',
          url: img.url || img.imageUrl || '',
          fileId: img.fileId || img.imageFileId || '',
          dataUrl: img.dataUrl || '',
          file: img.file || null
        };
      });
    } else if(fromProduct.imageUrl || fromProduct.imageFileId){
      draft.images = [{
        name: '',
        url: fromProduct.imageUrl || '',
        fileId: fromProduct.imageFileId || '',
        dataUrl: '',
        file: null
      }];
    }
  });
}
function snapshotTransferVariantDraftsFromDom(){
  const used = {};
  document.querySelectorAll('input.tp-variant-upc').forEach(function(el){
    const color = transferVariantColorFromKey(el.getAttribute('data-color'));
    const size = String(el.getAttribute('data-size')||'');
    if(!size) return;
    const draft = ensureTransferVariantDraft(color);
    const v = String(el.value||'').trim();
    if(v){
      draft.upcs[size] = v;
      used[v] = true;
    }
  });
  document.querySelectorAll('input.tp-variant-sku').forEach(function(el){
    const color = transferVariantColorFromKey(el.getAttribute('data-color'));
    const size = String(el.getAttribute('data-size')||'');
    if(!size) return;
    const draft = ensureTransferVariantDraft(color);
    const v = String(el.value||'').trim();
    const auto = String(el.getAttribute('data-auto-sku')||'');
    if(!v){
      draft.skuManual[size] = false;
      delete draft.skus[size];
      return;
    }
    draft.skus[size] = v;
    if(v !== auto) draft.skuManual[size] = true;
  });
  return used;
}
function nextUniqueUpcFe(used){
  used = used || {};
  let upc = buildTransferUpcFe();
  let i = 0;
  while(used[upc] && i<24){
    upc = buildTransferUpcFe();
    i++;
  }
  used[upc] = true;
  return upc;
}
function transferProductImageHref(img){
  if(!img) return '';
  if(img.dataUrl) return img.dataUrl;
  if(img.fileId){
    return typeof withFileToken==='function' ? withFileToken(apiUrl('/api/files/'+img.fileId)) : (img.url||'');
  }
  return img.url || '';
}
function refreshTransferProductVariantPanels(){
  const host = document.getElementById('tp-variant-panels');
  if(!host) return;
  const usedUpcs = snapshotTransferVariantDraftsFromDom();
  const id = ((document.getElementById('tp-id')||{}).value||'').trim();
  const sizes = getTransferProductFormSizes();
  let colors = getTransferProductFormColors();
  if(!colors.length) colors = [''];
  colors.forEach(function(color){
    const draft = ensureTransferVariantDraft(color);
    sizes.forEach(function(sz){
      if(!draft.upcs[sz]) draft.upcs[sz] = nextUniqueUpcFe(usedUpcs);
      else usedUpcs[draft.upcs[sz]] = true;
    });
    Object.keys(draft.upcs).forEach(function(sz){
      if(sizes.indexOf(sz)<0) delete draft.upcs[sz];
    });
    Object.keys(draft.skus||{}).forEach(function(sz){
      if(sizes.indexOf(sz)<0){
        delete draft.skus[sz];
        if(draft.skuManual) delete draft.skuManual[sz];
      }
    });
  });
  host.innerHTML = colors.map(function(color){
    const draft = ensureTransferVariantDraft(color);
    const colorKey = transferVariantColorKey(color);
    const title = color ? ('顏色：'+escHtml(color)) : '未選顏色';
    const skuRows = sizes.length
      ? sizes.map(function(sz){
          const autoSku = id ? buildTransferSkuFe(id, color, sz) : '';
          if(!draft.skuManual[sz] || !draft.skus[sz]) draft.skus[sz] = autoSku;
          const sku = draft.skus[sz] || autoSku;
          const upc = draft.upcs[sz] || '';
          return '<tr>'
            +'<td style="white-space:nowrap;padding:6px 8px 6px 0"><b>'+escHtml(sz)+'</b></td>'
            +'<td style="padding:6px 8px 6px 0">'
            +'<input type="text" class="tp-variant-sku" data-color="'+escHtml(colorKey)+'" data-size="'+escHtml(sz)+'" data-auto-sku="'+escHtml(autoSku)+'" value="'+escHtml(sku)+'" placeholder="'+(autoSku||'先填型號後自動產生，可改')+'" style="width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #cfd8dc;border-radius:8px;font-size:13px">'
            +'</td>'
            +'<td style="padding:6px 0">'
            +'<input type="text" class="tp-variant-upc" data-color="'+escHtml(colorKey)+'" data-size="'+escHtml(sz)+'" value="'+escHtml(upc)+'" placeholder="自動產生，可改" style="width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #cfd8dc;border-radius:8px;font-size:13px">'
            +'</td>'
            +'</tr>';
        }).join('')
      : '<tr><td colspan="3" style="color:#90a4ae;font-size:12px;padding:6px 0">請先選擇尺碼，才會產生 SKU／UPC。</td></tr>';
    const thumbs = (draft.images||[]).length
      ? '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px">'+draft.images.map(function(img, ii){
          const href = transferProductImageHref(img);
          const preview = href
            ? '<img src="'+escHtml(href)+'" alt="" style="width:100%;height:100%;object-fit:contain;display:block">'
            : '<span style="font-size:11px;color:#90a4ae">無預覽</span>';
          return '<div style="width:72px">'
            +'<div style="width:72px;height:72px;border:1px solid #e0e0e0;border-radius:8px;background:#fafafa;overflow:hidden;display:flex;align-items:center;justify-content:center">'+preview+'</div>'
            +'<button type="button" class="btn red sm" style="width:100%;margin-top:4px;padding:2px 4px" data-call="removeTransferVariantImage" data-arg0="'+escHtml(colorKey)+'" data-arg1="'+ii+'">移除</button>'
            +'</div>';
        }).join('')+'</div>'
      : '<p style="font-size:12px;color:#90a4ae;margin:6px 0 0">尚未選擇圖片</p>';
    return '<div style="border:1px solid #e0e0e0;border-radius:10px;padding:12px;margin:0 0 10px;background:#fff">'
      +'<div style="font-weight:700;margin:0 0 8px">'+title+(id?' <span style="font-weight:400;color:#78909c;font-size:12px">型號 '+escHtml(id)+'</span>':'')+'</div>'
      +'<div class="table-wrap"><table style="width:100%;font-size:13px"><tr><th style="text-align:left">尺碼</th><th style="text-align:left">SKU（自動產生，可改）</th><th style="text-align:left">UPC（每尺碼不同）</th></tr>'
      +skuRows+'</table></div>'
      +'<label style="margin-top:10px">上傳圖片（可多張）</label>'
      +'<input type="file" accept="image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif" multiple data-color="'+escHtml(colorKey)+'" onchange="onTransferVariantImagesPick(this)">'
      +thumbs
      +'</div>';
  }).join('');
}
function onTransferVariantImagesPick(input){
  const files = input && input.files;
  if(!files || !files.length) return;
  const color = transferVariantColorFromKey(input.getAttribute('data-color'));
  const draft = ensureTransferVariantDraft(color);
  const list = Array.prototype.slice.call(files);
  let i = 0;
  function next(){
    if(i>=list.length){
      input.value = '';
      refreshTransferProductVariantPanels();
      return;
    }
    const file = list[i++];
    if(!/^image\//i.test(file.type||'') && !/\.(jpe?g|png|webp|gif)$/i.test(file.name||'')){
      next();
      return;
    }
    const reader = new FileReader();
    reader.onload = function(){
      draft.images.push({
        name: file.name,
        dataUrl: String(reader.result||''),
        file: file,
        url: '',
        fileId: ''
      });
      next();
    };
    reader.onerror = function(){ next(); };
    reader.readAsDataURL(file);
  }
  next();
}
function removeTransferVariantImage(colorKey, idx){
  const color = transferVariantColorFromKey(colorKey);
  const draft = ensureTransferVariantDraft(color);
  draft.images.splice(Number(idx)||0, 1);
  refreshTransferProductVariantPanels();
}
async function uploadTransferVariantImages(images){
  const out = [];
  const list = Array.isArray(images) ? images : [];
  for(let i=0;i<list.length;i++){
    const img = list[i] || {};
    if(img.fileId || (img.url && !img.file && !img.dataUrl)){
      out.push({ url: img.url||'', fileId: img.fileId||'', name: img.name||'' });
      continue;
    }
    if(img.file){
      const up = await cloudUploadFile(img.file, { title:'上傳產品圖片' });
      out.push({ url: up.dataUrl||'', fileId: up.driveFileId||'', name: img.name||img.file.name||'' });
    } else if(img.dataUrl){
      const up = await cloudUploadDataUrl(img.name||'image.jpg', img.dataUrl, { title:'上傳產品圖片' });
      out.push({ url: up.dataUrl||'', fileId: up.driveFileId||'', name: img.name||'' });
    }
  }
  return out;
}
async function prepareTransferProductVariants(form){
  snapshotTransferVariantDraftsFromDom();
  const base = form || collectTransferProductForm();
  let colors = Array.isArray(base.colors) && base.colors.length ? base.colors.slice() : (base.color ? [base.color] : ['']);
  if(!colors.length) colors = [''];
  const sizes = base.sizes || [];
  const payloads = [];
  for(let i=0;i<colors.length;i++){
    const color = colors[i];
    const draft = ensureTransferVariantDraft(color);
    const productId = String(base.id);
    const skus = buildTransferSkusMapFe(productId, color, sizes);
    if(draft.skus && typeof draft.skus==='object'){
      sizes.forEach(function(sz){ if(draft.skus[sz]) skus[sz] = String(draft.skus[sz]); });
    }
    const uploaded = await uploadTransferVariantImages(draft.images||[]);
    const upcs = {};
    sizes.forEach(function(sz){ if(draft.upcs && draft.upcs[sz]) upcs[sz] = draft.upcs[sz]; });
    payloads.push({
      id: productId,
      name: base.name,
      category: base.category,
      color: color,
      sizes: sizes,
      safetyStock: base.safetyStock,
      brand: base.brand,
      sku: sizes.length ? (skus[sizes[0]] || '') : '',
      skus: skus,
      upc: sizes.length ? (upcs[sizes[0]] || '') : '',
      upcs: upcs,
      nameEn: base.nameEn,
      imageUrl: uploaded[0] ? uploaded[0].url : '',
      imageFileId: uploaded[0] ? uploaded[0].fileId : '',
      images: uploaded,
      tickieCategory: base.tickieCategory,
      priceOriginal: base.priceOriginal,
      priceRetail: base.priceRetail,
      priceSpecial: base.priceSpecial,
      priceNetNew: base.priceNetNew,
      priceNetNormal: base.priceNetNormal,
      priceNetVip: base.priceNetVip,
      priceNetCoach: base.priceNetCoach,
      priceNetSenior: base.priceNetSenior,
      priceNetSeniorRed: base.priceNetSeniorRed,
      priceNet: base.priceNetNew,
      tickiePoints: base.tickiePoints
    });
  }
  return payloads;
}
var transferUpcManual = false;
var transferSkuManual = false;
function markTransferUpcManual(){
  const el = document.getElementById('tp-upc');
  const v = el ? String(el.value||'').trim() : '';
  transferUpcManual = !!v;
}
function markTransferSkuManual(){
  const el = document.getElementById('tp-sku');
  const v = el ? String(el.value||'').trim() : '';
  transferSkuManual = !!v;
}
function resetTransferSkuManual(manual){
  transferSkuManual = !!manual;
}
function resetTransferUpcManual(manual){
  transferUpcManual = !!manual;
}
function ensureAutoTransferUpc(){
  const upcInput = document.getElementById('tp-upc');
  if(!upcInput || transferUpcManual) return;
  if(!String(upcInput.value||'').trim()) upcInput.value = buildTransferUpcFe();
}
function refreshTransferProductSkuPreview(){
  refreshTransferProductVariantPanels();
}
var transferComboStore = {};
function transferComboInputStyle(){
  return 'width:100%;padding:8px 10px;border:1px solid #cfd8dc;border-radius:8px;box-sizing:border-box;font-size:14px';
}
function transferComboListStyle(){
  return 'display:none;position:absolute;left:0;right:0;top:100%;z-index:40;max-height:220px;overflow:auto;margin-top:4px;background:#fff;border:1px solid #cfd8dc;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.12)';
}
function transferComboSingleHtml(id, options, selected, cfg){
  cfg = cfg || {};
  const opts = (options || []).map(function(v){ return String(v); });
  transferComboStore[id] = {
    multi: false,
    options: opts,
    allowEmpty: !!cfg.allowEmpty,
    emptyLabel: cfg.emptyLabel || '（未選）',
    customValue: cfg.customValue || '',
    customLabel: cfg.customLabel || '',
    onChange: cfg.onChange || null,
    placeholder: cfg.placeholder || '輸入關鍵字搜尋…'
  };
  const sel = String(selected == null ? '' : selected);
  let display = '';
  if(sel && cfg.customValue && sel===cfg.customValue) display = cfg.customLabel || '自訂類別…';
  else if(sel) display = sel;
  return '<div class="tp-combo" data-combo="'+escHtml(id)+'" style="position:relative;margin:0 0 2px">'
    +'<input type="hidden" id="'+escHtml(id)+'" value="'+escHtml(sel)+'">'
    +'<input type="text" id="'+escHtml(id)+'-q" value="'+escHtml(display)+'" placeholder="'+escHtml(cfg.placeholder||'輸入關鍵字搜尋…')+'" '
    +'autocomplete="off" spellcheck="false" style="'+transferComboInputStyle()+'" '
    +'onfocus="this.select();transferComboOpen(\''+escHtml(id)+'\')" '
    +'oninput="transferComboOpen(\''+escHtml(id)+'\')" '
    +'onkeydown="transferComboKey(event,\''+escHtml(id)+'\')">'
    +'<div id="'+escHtml(id)+'-list" class="tp-combo-list" style="'+transferComboListStyle()+'"></div>'
    +'</div>';
}
function transferComboMultiHtml(id, options, selected, cfg){
  cfg = cfg || {};
  const opts = (options || []).map(function(v){ return String(v); });
  const selectedList = Array.isArray(selected) ? selected.map(String).filter(Boolean) : [];
  transferComboStore[id] = {
    multi: true,
    options: opts,
    selected: selectedList.slice(),
    placeholder: cfg.placeholder || '輸入關鍵字搜尋並選擇…'
  };
  const hiddenOpts = opts.slice();
  selectedList.forEach(function(s){ if(hiddenOpts.indexOf(s)<0) hiddenOpts.push(s); });
  return '<div class="tp-combo" data-combo="'+escHtml(id)+'" style="position:relative;margin:0 0 2px">'
    +'<select id="'+escHtml(id)+'" multiple style="display:none">'
    +hiddenOpts.map(function(s){
      return '<option value="'+escHtml(s)+'"'+(selectedList.indexOf(s)>=0?' selected':'')+'>'+escHtml(s)+'</option>';
    }).join('')
    +'</select>'
    +'<div id="'+escHtml(id)+'-chips" style="display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px">'
    +transferComboChipsHtml(id)
    +'</div>'
    +'<input type="text" id="'+escHtml(id)+'-q" value="" placeholder="'+escHtml(cfg.placeholder||'輸入關鍵字搜尋並選擇…')+'" '
    +'autocomplete="off" spellcheck="false" style="'+transferComboInputStyle()+'" '
    +'onfocus="transferComboOpen(\''+escHtml(id)+'\')" '
    +'oninput="transferComboOpen(\''+escHtml(id)+'\')" '
    +'onkeydown="transferComboKey(event,\''+escHtml(id)+'\')">'
    +'<div id="'+escHtml(id)+'-list" class="tp-combo-list" style="'+transferComboListStyle()+'"></div>'
    +'<p style="font-size:12px;color:#888;margin:4px 0 0">輸入關鍵字後點選加入；可選多個。</p>'
    +'</div>';
}
function transferComboChipsHtml(id){
  const st = transferComboStore[id];
  const selected = (st && st.selected) || [];
  if(!selected.length) return '<span style="font-size:12px;color:#90a4ae">尚未選擇</span>';
  return selected.map(function(v){
    return '<span style="display:inline-flex;align-items:center;gap:6px;padding:4px 8px;border:1px solid #e0e0e0;border-radius:999px;background:#f5f5f5;font-size:13px">'
      +'<span>'+escHtml(v)+'</span>'
      +'<button type="button" class="btn red sm" style="padding:0 6px;min-width:0;line-height:1.2" data-call="transferComboRemoveMulti" data-arg0="'+escHtml(id)+'" data-arg1="'+escHtml(v)+'">×</button>'
      +'</span>';
  }).join('');
}
function transferComboSyncMultiSelect(id){
  const st = transferComboStore[id];
  const sel = document.getElementById(id);
  if(!st || !st.multi || !sel) return;
  const want = {};
  (st.selected||[]).forEach(function(v){ want[String(v)] = true; });
  Array.prototype.forEach.call(sel.options, function(opt){
    opt.selected = !!want[opt.value];
  });
  (st.selected||[]).forEach(function(v){
    if(!Array.prototype.some.call(sel.options, function(o){ return o.value===v; })){
      const opt = document.createElement('option');
      opt.value = v;
      opt.textContent = v;
      opt.selected = true;
      sel.appendChild(opt);
    }
  });
}
function transferComboCloseAll(exceptId){
  Object.keys(transferComboStore).forEach(function(id){
    if(exceptId && id===exceptId) return;
    const list = document.getElementById(id+'-list');
    if(list) list.style.display = 'none';
  });
}
function transferComboOpen(id){
  const st = transferComboStore[id];
  const qEl = document.getElementById(id+'-q');
  const list = document.getElementById(id+'-list');
  if(!st || !qEl || !list) return;
  transferComboCloseAll(id);
  const q = String(qEl.value||'').trim().toLowerCase();
  let items = [];
  if(st.multi){
    const selectedSet = {};
    (st.selected||[]).forEach(function(v){ selectedSet[String(v)] = true; });
    items = (st.options||[]).filter(function(v){
      if(selectedSet[v]) return false;
      if(!q) return true;
      return String(v).toLowerCase().indexOf(q)>=0;
    }).map(function(v){ return { value:v, label:v }; });
  } else {
    if(st.allowEmpty && (!q || String(st.emptyLabel||'').toLowerCase().indexOf(q)>=0)){
      items.push({ value:'', label: st.emptyLabel||'（未選）' });
    }
    (st.options||[]).forEach(function(v){
      if(q && String(v).toLowerCase().indexOf(q)<0) return;
      items.push({ value:v, label:v });
    });
    if(st.customValue){
      const cl = st.customLabel || '自訂類別…';
      if(!q || cl.toLowerCase().indexOf(q)>=0 || '自訂'.indexOf(q)>=0){
        items.push({ value: st.customValue, label: cl });
      }
    }
  }
  if(!items.length){
    list.innerHTML = '<div style="padding:10px 12px;color:#90a4ae;font-size:13px">沒有符合的選項</div>';
    list.style.display = '';
    return;
  }
  list.innerHTML = items.map(function(it, idx){
    return '<button type="button" class="tp-combo-item" '
      +'style="display:block;width:100%;text-align:left;border:0;background:'+(idx%2?'#fafafa':'#fff')+';padding:10px 12px;cursor:pointer;font-size:14px" '
      +'onmousedown="event.preventDefault()" '
      +'data-call="transferComboPick" data-arg0="'+escHtml(id)+'" data-arg1="'+escHtml(String(it.value))+'">'
      +escHtml(it.label)
      +'</button>';
  }).join('');
  list.style.display = '';
}
function transferComboPick(id, value){
  const st = transferComboStore[id];
  if(!st) return;
  value = String(value==null?'':value);
  if(st.multi){
    if(!value) return;
    if((st.selected||[]).indexOf(value)<0) st.selected.push(value);
    const qEl = document.getElementById(id+'-q');
    if(qEl) qEl.value = '';
    const chips = document.getElementById(id+'-chips');
    if(chips) chips.innerHTML = transferComboChipsHtml(id);
    transferComboSyncMultiSelect(id);
    if(id==='tp-sizes' || id==='tp-color') refreshTransferProductSkuPreview();
    transferComboOpen(id);
    return;
  }
  const hidden = document.getElementById(id);
  const qEl = document.getElementById(id+'-q');
  if(hidden) hidden.value = value;
  if(qEl){
    if(value && st.customValue && value===st.customValue) qEl.value = st.customLabel || '自訂類別…';
    else qEl.value = value;
  }
  transferComboCloseAll();
  if(typeof st.onChange==='function') st.onChange();
  else if(st.onChange && typeof window[st.onChange]==='function') window[st.onChange]();
  else if(id==='tp-cat') onTransferProductCatChange();
  if(id==='tp-color' || id==='tp-sizes') refreshTransferProductSkuPreview();
}
function transferComboRemoveMulti(id, value){
  const st = transferComboStore[id];
  if(!st || !st.multi) return;
  st.selected = (st.selected||[]).filter(function(v){ return v!==String(value); });
  const chips = document.getElementById(id+'-chips');
  if(chips) chips.innerHTML = transferComboChipsHtml(id);
  transferComboSyncMultiSelect(id);
  if(id==='tp-sizes' || id==='tp-color') refreshTransferProductSkuPreview();
}
function transferComboKey(e, id){
  if(!e) return;
  if(e.key==='Escape'){
    transferComboCloseAll();
    return;
  }
  if(e.key==='Enter'){
    e.preventDefault();
    const list = document.getElementById(id+'-list');
    const first = list && list.querySelector('.tp-combo-item');
    if(first) first.click();
  }
}
function transferComboSetSingle(id, value, display){
  const hidden = document.getElementById(id);
  const qEl = document.getElementById(id+'-q');
  const st = transferComboStore[id];
  value = value==null ? '' : String(value);
  if(hidden) hidden.value = value;
  if(qEl){
    if(display!=null) qEl.value = String(display);
    else if(st && st.customValue && value===st.customValue) qEl.value = st.customLabel || '自訂類別…';
    else qEl.value = value;
  }
  if(id==='tp-cat') onTransferProductCatChange();
}
function transferComboSetMulti(id, values){
  const st = transferComboStore[id];
  if(!st || !st.multi) return;
  st.selected = (Array.isArray(values)?values:[]).map(String).filter(Boolean);
  const chips = document.getElementById(id+'-chips');
  if(chips) chips.innerHTML = transferComboChipsHtml(id);
  transferComboSyncMultiSelect(id);
}
function transferBrandSelectHtml(selected){
  return transferComboSingleHtml('tp-brand', getTransferBrandOptions(), selected, {
    allowEmpty: true,
    emptyLabel: '（未選品牌）',
    placeholder: '輸入關鍵字搜尋品牌…'
  });
}
function transferColorSelectHtml(selected){
  const selectedList = Array.isArray(selected)
    ? selected.map(String).filter(Boolean)
    : (selected ? [String(selected)] : []);
  const opts = getTransferColorOptions().slice();
  selectedList.forEach(function(c){ if(c && opts.indexOf(c)<0) opts.push(c); });
  return transferComboMultiHtml('tp-color', opts, selectedList, {
    placeholder: '輸入關鍵字搜尋顏色，可多選…'
  });
}
function transferSizeSelectHtml(selectedSizes){
  const selected = Array.isArray(selectedSizes) ? selectedSizes : [];
  const opts = getTransferSizeOptions().slice();
  selected.forEach(function(s){ if(s && opts.indexOf(s)<0) opts.push(s); });
  return transferComboMultiHtml('tp-sizes', opts, selected, {
    placeholder: '輸入關鍵字搜尋商品選項…'
  });
}
function transferCategorySelectHtml(selected){
  return transferComboSingleHtml('tp-cat', getTransferCategoryOptions(), selected, {
    allowEmpty: false,
    customValue: '__custom__',
    customLabel: '自訂類別…',
    placeholder: '輸入關鍵字搜尋產品分類…',
    onChange: 'onTransferProductCatChange'
  });
}
function transferOptionFieldLabelHtml(label, type){
  return '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px;margin-bottom:4px">'
    +'<label style="margin:0">'+escHtml(label)+'</label>'
    +'<button type="button" class="btn gray sm" data-call="openAddTransferProductOptionModal" data-arg0="true" data-arg1="'+escHtml(String(type||''))+'">＋ 添加</button>'
    +'</div>';
}
function transferProductImageThumbHtml(p){
  p = p || {};
  const href = p.imageFileId
    ? (typeof withFileToken==='function' ? withFileToken(apiUrl('/api/files/'+p.imageFileId)) : (p.imageUrl||''))
    : (p.imageUrl||'');
  const preview = href
    ? '<img src="'+escHtml(href)+'" alt="產品圖" style="width:100%;height:100%;object-fit:contain;display:block">'
    : '<span style="font-size:11px;color:#90a4ae;text-align:center;padding:8px;line-height:1.35">尚未<br>選擇圖片</span>';
  return '<div style="flex:0 0 108px;width:108px">'
    +'<div id="tp-image-preview" style="width:108px;height:108px;border:1px solid #e0e0e0;border-radius:10px;background:#fafafa;display:flex;align-items:center;justify-content:center;overflow:hidden">'
    +preview
    +'</div>'
    +'<div style="display:flex;flex-direction:column;gap:6px;margin-top:8px">'
    +'<button type="button" class="btn green sm" style="width:100%" onclick="document.getElementById(\'tp-image-file\').click()">上傳圖片</button>'
    +'<button type="button" class="btn gray sm" style="width:100%" data-call="clearTransferProductImageDraft">清除</button>'
    +'</div>'
    +'<div id="tp-image-name" style="font-size:11px;color:#78909c;margin-top:6px;word-break:break-all;line-height:1.35">'+(p.imageFileId||p.imageUrl?'已有圖片':'尚未選擇')+'</div>'
    +'<input type="file" id="tp-image-file" accept="image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif" onchange="onTransferProductImagePick(this)" style="position:absolute;width:1px;height:1px;opacity:0;pointer-events:none">'
    +'<input type="hidden" id="tp-image" value="'+escHtml(p.imageUrl||'')+'">'
    +'<input type="hidden" id="tp-image-file-id" value="'+escHtml(p.imageFileId||'')+'">'
    +'</div>';
}
function transferProductImageFieldHtml(p){
  // 相容舊呼叫：改為縮圖欄（顯示於品牌左側）
  return transferProductImageThumbHtml(p);
}
function transferProductPrimaryImage(p){
  p = p || {};
  if(Array.isArray(p.images) && p.images[0]){
    return {
      imageUrl: p.images[0].url || p.imageUrl || '',
      imageFileId: p.images[0].fileId || p.imageFileId || ''
    };
  }
  return { imageUrl: p.imageUrl||'', imageFileId: p.imageFileId||'' };
}
function transferProductListThumbHtml(p, size){
  p = p || {};
  const px = Number(size)||48;
  const primary = transferProductPrimaryImage(p);
  const href = primary.imageFileId
    ? (typeof withFileToken==='function' ? withFileToken(apiUrl('/api/files/'+primary.imageFileId)) : (primary.imageUrl||''))
    : (primary.imageUrl||'');
  if(href){
    return '<img src="'+escHtml(href)+'" alt="" loading="lazy" style="width:'+px+'px;height:'+px+'px;object-fit:contain;border:1px solid #e0e0e0;border-radius:8px;background:#fafafa;display:block;flex:0 0 '+px+'px">';
  }
  return '<span style="display:inline-flex;width:'+px+'px;height:'+px+'px;flex:0 0 '+px+'px;align-items:center;justify-content:center;border:1px dashed #cfd8dc;border-radius:8px;background:#fafafa;color:#90a4ae;font-size:10px">無圖</span>';
}
function onTransferProductImagePick(input){
  const file = input && input.files && input.files[0];
  if(!file) return;
  if(!/^image\//i.test(file.type||'') && !/\.(jpe?g|png|webp|gif)$/i.test(file.name||'')){
    alert2('請選擇圖片檔（JPG／PNG／WebP／GIF）。');
    input.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = function(){
    transferProductImageDraft = { name: file.name, dataUrl: String(reader.result||''), file: file };
    const nameEl = document.getElementById('tp-image-name');
    const preview = document.getElementById('tp-image-preview');
    if(nameEl) nameEl.textContent = '已選：'+file.name;
    if(preview){
      preview.innerHTML = '<img src="'+escHtml(String(reader.result||''))+'" alt="預覽" style="width:100%;height:100%;object-fit:contain;display:block">';
    }
  };
  reader.onerror = function(){ alert2('讀取圖片失敗。'); };
  reader.readAsDataURL(file);
}
function clearTransferProductImageDraft(){
  transferProductImageDraft = null;
  const fileInput = document.getElementById('tp-image-file');
  const urlInput = document.getElementById('tp-image');
  const idInput = document.getElementById('tp-image-file-id');
  const nameEl = document.getElementById('tp-image-name');
  const preview = document.getElementById('tp-image-preview');
  if(fileInput) fileInput.value = '';
  if(urlInput) urlInput.value = '';
  if(idInput) idInput.value = '';
  if(nameEl) nameEl.textContent = '尚未選擇';
  if(preview) preview.innerHTML = '<span style="font-size:11px;color:#90a4ae;text-align:center;padding:8px;line-height:1.35">尚未<br>選擇圖片</span>';
}
async function ensureTransferProductImageUploaded(form){
  if(!transferProductImageDraft || !transferProductImageDraft.file) return form;
  const up = await cloudUploadFile(transferProductImageDraft.file, { title:'上傳產品圖片' });
  form.imageFileId = up.driveFileId || '';
  form.imageUrl = up.dataUrl || '';
  transferProductImageDraft = null;
  return form;
}
function transferProductAttrFieldsHtml(p){
  p = p || {};
  function val(k){ return p[k]==null || p[k]==='' ? '' : String(p[k]); }
  return '<div style="margin:8px 0 4px">'
    +transferOptionFieldLabelHtml('品牌', 'brand')
    +transferBrandSelectHtml(val('brand'))
    +'<label>原價</label><input type="number" id="tp-price-original" min="0" step="0.01" value="'+escHtml(val('priceOriginal'))+'" placeholder="可留空">'
    +'<label>售價</label><input type="number" id="tp-price-retail" min="0" step="0.01" value="'+escHtml(val('priceRetail'))+'" placeholder="可留空">'
    +'<label>特價</label><input type="number" id="tp-price-special" min="0" step="0.01" value="'+escHtml(val('priceSpecial'))+'" placeholder="可留空">'
    +'<div style="margin:10px 0 6px;padding:10px 12px;border:1px solid #e0e6ed;border-radius:8px;background:#f7fafc">'
    +'<div style="font-size:13px;font-weight:bold;color:#37474f">會員折實價</div>'
    +'<p style="font-size:12px;color:#78909c;margin:4px 0 8px;line-height:1.45">預設跟特價／售價／原價及會員折扣自動帶出，可人手改。</p>'
    +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 12px">'
    +'<div><label style="margin-top:0">新會員</label><input type="number" id="tp-price-net-new" min="0" step="0.01" value="'+escHtml(val('priceNetNew')||val('priceNet'))+'" placeholder="自動"></div>'
    +'<div><label style="margin-top:0">普通會員（95折）</label><input type="number" id="tp-price-net-normal" min="0" step="0.01" value="'+escHtml(val('priceNetNormal'))+'" placeholder="自動"></div>'
    +'<div><label style="margin-top:0">尊貴會員（85折）</label><input type="number" id="tp-price-net-vip" min="0" step="0.01" value="'+escHtml(val('priceNetVip'))+'" placeholder="自動"></div>'
    +'<div><label style="margin-top:0">教練會員（85折）</label><input type="number" id="tp-price-net-coach" min="0" step="0.01" value="'+escHtml(val('priceNetCoach')||val('priceNetVip'))+'" placeholder="自動"></div>'
    +'<div><label style="margin-top:0">長者平日（75折）</label><input type="number" id="tp-price-net-senior" min="0" step="0.01" value="'+escHtml(val('priceNetSenior'))+'" placeholder="自動"></div>'
    +'<div><label style="margin-top:0">長者星期六日／紅日（85折）</label><input type="number" id="tp-price-net-senior-red" min="0" step="0.01" value="'+escHtml(val('priceNetSeniorRed'))+'" placeholder="自動"></div>'
    +'</div></div>'
    +'<label>剔剔積分類</label><input type="text" id="tp-tickie-cat" value="'+escHtml(val('tickieCategory'))+'" placeholder="可留空">'
    +'<label>剔剔積分</label><input type="number" id="tp-tickie-points" min="0" step="0.5" value="'+escHtml(val('tickiePoints'))+'" placeholder="例如 2">'
    +'</div>';
}
var TRANSFER_NET_PRICE_FIELDS = [
  { id: 'tp-price-net-new', rate: 1 },
  { id: 'tp-price-net-normal', rate: 0.95 },
  { id: 'tp-price-net-vip', rate: 0.85 },
  { id: 'tp-price-net-coach', rate: 0.85 },
  { id: 'tp-price-net-senior', rate: 0.75 },
  { id: 'tp-price-net-senior-red', rate: 0.85 },
];
function transferFormMoney(id){
  const raw = ((document.getElementById(id)||{}).value||'').trim();
  if(!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n>=0 ? Math.round(n*100)/100 : null;
}
function transferPriceBaseFromForm(){
  const special = transferFormMoney('tp-price-special');
  if(special!=null) return special;
  const retail = transferFormMoney('tp-price-retail');
  if(retail!=null) return retail;
  const original = transferFormMoney('tp-price-original');
  if(original!=null) return original;
  return null;
}
function applyTransferProductNetDefaults(force){
  const base = transferPriceBaseFromForm();
  TRANSFER_NET_PRICE_FIELDS.forEach(function(spec){
    const el = document.getElementById(spec.id);
    if(!el) return;
    if(!force && el.dataset.manual==='1') return;
    if(base==null){
      if(el.dataset.manual!=='1') el.value = '';
      return;
    }
    el.value = String(Math.round(base * spec.rate * 100) / 100);
  });
}
function markTransferProductNetManualState(){
  const base = transferPriceBaseFromForm();
  TRANSFER_NET_PRICE_FIELDS.forEach(function(spec){
    const el = document.getElementById(spec.id);
    if(!el) return;
    const cur = String(el.value||'').trim();
    if(!cur){ el.dataset.manual = ''; return; }
    if(base==null){ el.dataset.manual = '1'; return; }
    const expected = String(Math.round(base * spec.rate * 100) / 100);
    el.dataset.manual = cur===expected ? '' : '1';
  });
}
function bindTransferProductNetPriceAuto(){
  ['tp-price-original','tp-price-retail','tp-price-special'].forEach(function(id){
    const el = document.getElementById(id);
    if(!el || el.dataset.netBound==='1') return;
    el.dataset.netBound = '1';
    el.addEventListener('input', function(){ applyTransferProductNetDefaults(false); });
    el.addEventListener('change', function(){ applyTransferProductNetDefaults(false); });
  });
  TRANSFER_NET_PRICE_FIELDS.forEach(function(spec){
    const el = document.getElementById(spec.id);
    if(!el || el.dataset.netBound==='1') return;
    el.dataset.netBound = '1';
    el.addEventListener('input', function(){ el.dataset.manual = String(el.value||'').trim() ? '1' : ''; });
  });
  markTransferProductNetManualState();
  applyTransferProductNetDefaults(false);
}
function transferProductSizeChecksHtml(selectedSizes){
  return transferSizeSelectHtml(selectedSizes);
}
async function loadTransferProductOptions(force){
  if(!apiEnabled || !authToken){
    transferProductOptionsCache = { brands:[], colors:[], sizeOptions: TRANSFER_SIZE_PRESETS.slice(), categories: TRANSFER_CATEGORY_FALLBACK.slice() };
    return transferProductOptionsCache;
  }
  if(transferProductOptionsCache && !force) return transferProductOptionsCache;
  try{
    const data = await apiFetch('/api/transfer/product-options');
    transferProductOptionsCache = {
      brands: Array.isArray(data.brands) ? data.brands : [],
      colors: Array.isArray(data.colors) ? data.colors : [],
      sizeOptions: Array.isArray(data.sizeOptions) && data.sizeOptions.length ? data.sizeOptions : TRANSFER_SIZE_PRESETS.slice(),
      categories: Array.isArray(data.categories) && data.categories.length ? data.categories : TRANSFER_CATEGORY_FALLBACK.slice()
    };
  }catch(e){
    transferProductOptionsCache = transferProductOptionsCache || { brands:[], colors:[], sizeOptions: TRANSFER_SIZE_PRESETS.slice(), categories: TRANSFER_CATEGORY_FALLBACK.slice() };
  }
  return transferProductOptionsCache;
}
function openAddTransferProductOptionModal(fromProductForm, optType){
  if(!currentUser){ alert2('請先登入。'); return; }
  if(fromProductForm){
    try{
      transferProductModalReturn = {
        mode: transferEditOriginalId ? 'edit' : 'add',
        productId: transferEditOriginalId || null,
        form: collectTransferProductForm(),
        imageDraft: transferProductImageDraft
      };
    }catch(_e){
      transferProductModalReturn = { mode: transferEditOriginalId ? 'edit' : 'add', productId: transferEditOriginalId || null, form: null, imageDraft: transferProductImageDraft };
    }
  } else {
    transferProductModalReturn = null;
  }
  refreshTransferProductOptionModal(optType);
}
function transferProductOptionListForType(type){
  const cache = transferProductOptionsCache || { brands:[], colors:[], sizeOptions: TRANSFER_SIZE_PRESETS.slice(), categories: TRANSFER_CATEGORY_FALLBACK.slice() };
  if(type==='color') return (cache.colors||[]).slice();
  if(type==='size') return (cache.sizeOptions||[]).slice();
  if(type==='category') return (cache.categories||[]).slice();
  return (cache.brands||[]).slice();
}
function transferProductOptionTypeLabel(type){
  if(type==='color') return '顏色';
  if(type==='size') return '商品選項（尺碼）';
  if(type==='category') return '產品分類';
  return '品牌';
}
function refreshTransferProductOptionModal(optType){
  const type = String(optType||'brand');
  const typeLabel = transferProductOptionTypeLabel(type);
  const placeholder = type==='category'
    ? '例如：&#10;成人膠衣&#10;兒童膠衣&#10;或 防曬用品, 游水用品'
    : '例如：&#10;Arena&#10;Speedo&#10;或 黑, 白, 藍';
  const open = function(){
    const existing = transferProductOptionListForType(type);
    const listHtml = existing.length
      ? '<div style="display:flex;flex-wrap:wrap;gap:8px;margin:0 0 12px">'+existing.map(function(v){
          return '<span style="display:inline-flex;align-items:center;gap:6px;padding:6px 8px;border:1px solid #e0e0e0;border-radius:999px;background:#fafafa;font-size:13px">'
            +'<span>'+escHtml(v)+'</span>'
            +'<button type="button" class="btn red sm" style="padding:2px 8px;min-width:0;line-height:1.2" title="刪除" data-call="deleteTransferProductOption" data-arg0="'+escHtml(type)+'" data-arg1="'+escHtml(v)+'">刪除</button>'
            +'</span>';
        }).join('')+'</div>'
      : '<p style="font-size:12px;color:#888;margin:0 0 12px">尚無已新增選項。</p>';
    showModal(
      '<h3>管理'+escHtml(typeLabel)+'</h3>'
      +'<p style="font-size:13px;color:#666;margin:0 0 10px;line-height:1.55">可刪除未使用的選項；下方可一次新增多個（逗號、頓號或換行分隔）。仍被產品使用的選項無法刪除。</p>'
      +'<input type="hidden" id="tp-opt-type" value="'+escHtml(type)+'">'
      +'<label>現有選項</label>'
      +listHtml
      +'<label>新增選項（可多個）</label><textarea id="tp-opt-value" rows="5" placeholder="'+placeholder+'"></textarea>'
      +'<div class="actions">'
      +(transferProductModalReturn
        ? '<button type="button" class="btn gray sm" data-call="cancelTransferProductOptionAndReturn">返回產品表單</button>'
        : '<button type="button" class="btn gray sm" data-action="close-modal">取消</button>')
      +'<button type="button" class="btn green" data-call="submitTransferProductOption">儲存新增</button>'
      +'</div>'
    , { closeOnBackdrop: false });
  };
  loadTransferProductOptions(true).then(open).catch(open);
}
function parseTransferOptionValues(raw){
  return String(raw||'')
    .split(/[,，、\n\r;；]+/)
    .map(function(s){ return String(s||'').trim(); })
    .filter(Boolean)
    .filter(function(v,i,a){ return a.indexOf(v)===i; });
}
function applyTransferProductOptionsCache(data){
  transferProductOptionsCache = {
    brands: Array.isArray(data&&data.brands) ? data.brands : (transferProductOptionsCache&&transferProductOptionsCache.brands)||[],
    colors: Array.isArray(data&&data.colors) ? data.colors : (transferProductOptionsCache&&transferProductOptionsCache.colors)||[],
    sizeOptions: Array.isArray(data&&data.sizeOptions) && data.sizeOptions.length
      ? data.sizeOptions
      : (transferProductOptionsCache&&transferProductOptionsCache.sizeOptions)||TRANSFER_SIZE_PRESETS.slice(),
    categories: Array.isArray(data&&data.categories) && data.categories.length
      ? data.categories
      : (transferProductOptionsCache&&transferProductOptionsCache.categories)||TRANSFER_CATEGORY_FALLBACK.slice()
  };
}
async function deleteTransferProductOption(type, value){
  type = String(type||'').trim();
  value = String(value==null?'':value).trim();
  if(!type || !value) return;
  const label = transferProductOptionTypeLabel(type);
  if(!confirm('確定刪除'+label+'「'+value+'」？')) return;
  const keepReturn = transferProductModalReturn;
  try{
    const data = await apiFetch(
      '/api/transfer/product-options?type='+encodeURIComponent(type)+'&value='+encodeURIComponent(value),
      { method:'DELETE' }
    );
    applyTransferProductOptionsCache(data);
    transferProductModalReturn = keepReturn;
    refreshTransferProductOptionModal(type);
  }catch(e){
    transferProductModalReturn = keepReturn;
    alert2('刪除失敗：'+(e.message||e));
  }
}
function fillTransferProductFormFields(form){
  if(!form) return;
  function setVal(id, v){
    const el = document.getElementById(id);
    if(!el) return;
    el.value = v==null || v==='' ? '' : String(v);
  }
  setVal('tp-id', form.id);
  setVal('tp-name', form.name);
  setVal('tp-name-en', form.nameEn);
  setVal('tp-price-original', form.priceOriginal);
  setVal('tp-price-retail', form.priceRetail);
  setVal('tp-price-special', form.priceSpecial);
  setVal('tp-price-net-new', form.priceNetNew != null ? form.priceNetNew : form.priceNet);
  setVal('tp-price-net-normal', form.priceNetNormal);
  setVal('tp-price-net-vip', form.priceNetVip);
  setVal('tp-price-net-coach', form.priceNetCoach != null && form.priceNetCoach !== '' ? form.priceNetCoach : form.priceNetVip);
  setVal('tp-price-net-senior', form.priceNetSenior);
  setVal('tp-price-net-senior-red', form.priceNetSeniorRed);
  setVal('tp-tickie-cat', form.tickieCategory);
  setVal('tp-tickie-points', form.tickiePoints);
  setVal('tp-safety', form.safetyStock!=null?form.safetyStock:0);
  transferComboSetSingle('tp-brand', form.brand||'');
  const colors = Array.isArray(form.colors) && form.colors.length
    ? form.colors
    : (form.color ? [form.color] : []);
  transferComboSetMulti('tp-color', colors);
  if(form.category){
    const known = getTransferCategoryOptions().indexOf(String(form.category))>=0;
    if(known){
      transferComboSetSingle('tp-cat', form.category);
    } else {
      transferComboSetSingle('tp-cat', '__custom__');
      setVal('tp-cat-custom', form.category);
    }
  }
  if(Array.isArray(form.sizes)) transferComboSetMulti('tp-sizes', form.sizes);
  if(form.variantDrafts) resetTransferVariantDrafts(form);
  refreshTransferProductSkuPreview();
  bindTransferProductNetPriceAuto();
}
function reopenTransferProductModalAfterOptions(){
  const ret = transferProductModalReturn;
  transferProductModalReturn = null;
  if(!ret){ closeModal(); return; }
  if(ret.imageDraft) transferProductImageDraft = ret.imageDraft;
  if(ret.mode==='edit' && ret.productId){
    openEditTransferProductModal(ret.productId, ret.form);
  } else {
    openAddTransferProductModal(ret.form);
  }
}
function cancelTransferProductOptionAndReturn(){
  reopenTransferProductModalAfterOptions();
}
async function submitTransferProductOption(){
  const type = ((document.getElementById('tp-opt-type')||{}).value||'').trim();
  const values = parseTransferOptionValues(((document.getElementById('tp-opt-value')||{}).value||''));
  if(!values.length) return alert2('請輸入至少 1 個選項（可用逗號或換行分隔多個）。');
  try{
    const data = await apiFetch('/api/transfer/product-options', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ type: type, values: values })
    });
    applyTransferProductOptionsCache(data);
    const label = transferProductOptionTypeLabel(type);
    const msg = '已添加 '+values.length+' 個'+label+'：'+values.join('、');
    if(transferProductModalReturn){
      reopenTransferProductModalAfterOptions();
      setTimeout(function(){ alert2(msg); }, 50);
    } else {
      closeModal();
      alert2(msg);
    }
  }catch(e){
    alert2('添加失敗：'+(e.message||e));
  }
}
function invalidateTransferCaches(){
  transferInvCache = null;
  transferAdjCache = null;
  transferOrdersCache = null;
  transferProductsCache = null;
  transferProductChangesCache = null;
  transferProductOptionsCache = null;
  transferProductPageData = null;
}
async function loadTransferProducts(force){
  if(!apiEnabled || !authToken){
    transferProductsCache = [];
    return transferProductsCache;
  }
  if(transferProductsCache && !force) return transferProductsCache;
  transferProductsLoading = true;
  try{
    const data = await apiFetch('/api/transfer/products');
    transferProductsCache = Array.isArray(data.products) ? data.products : [];
    transferProductOptionsCache = {
      brands: Array.isArray(data.brands) ? data.brands : [],
      colors: Array.isArray(data.colors) ? data.colors : [],
      sizeOptions: Array.isArray(data.sizeOptions) && data.sizeOptions.length ? data.sizeOptions : TRANSFER_SIZE_PRESETS.slice(),
      categories: Array.isArray(data.categories) && data.categories.length ? data.categories : TRANSFER_CATEGORY_FALLBACK.slice()
    };
  }catch(e){
    noteCloudError(e);
    transferProductsCache = transferProductsCache || [];
    throw e;
  }finally{
    transferProductsLoading = false;
  }
  return transferProductsCache;
}
function transferProductPageKey(){
  return [transferProductPage, transferInvKw.trim(), transferInvCat || '全部'].join('|');
}
async function loadTransferProductPage(force){
  if(!apiEnabled || !authToken){
    transferProductPageData = { key: transferProductPageKey(), products: [], rows: [], stores: TRANSFER_STORES_FE.slice(), categories: [], total: 0, lowCount: 0, page: 1, pageCount: 1 };
    return transferProductPageData;
  }
  const key = transferProductPageKey();
  if(transferProductPageData && transferProductPageData.key===key && !force) return transferProductPageData;
  const reqId = ++transferProductPageReq;
  transferProductPageLoading = true;
  transferProductPageError = '';
  try{
    const params = new URLSearchParams();
    params.set('page', String(transferProductPage));
    params.set('limit', String(TRANSFER_PRODUCT_PAGE_SIZE));
    if(transferInvKw.trim()) params.set('q', transferInvKw.trim());
    if(transferInvCat && transferInvCat!=='全部') params.set('category', transferInvCat);
    const data = await apiFetch('/api/transfer/products?'+params.toString());
    if(reqId !== transferProductPageReq) return transferProductPageData;
    transferProductPage = Math.max(1, Number(data.page)||1);
    transferProductPageData = {
      key: transferProductPageKey(),
      products: Array.isArray(data.products) ? data.products : [],
      rows: Array.isArray(data.rows) ? data.rows : [],
      stores: Array.isArray(data.stores) && data.stores.length ? data.stores : TRANSFER_STORES_FE.slice(),
      categories: Array.isArray(data.categories) ? data.categories : [],
      total: Number(data.total)||0,
      lowCount: Number(data.lowCount)||0,
      page: transferProductPage,
      pageCount: Math.max(1, Number(data.pageCount)||1)
    };
    transferProductOptionsCache = {
      brands: Array.isArray(data.brands) ? data.brands : [],
      colors: Array.isArray(data.colors) ? data.colors : [],
      sizeOptions: Array.isArray(data.sizeOptions) && data.sizeOptions.length ? data.sizeOptions : TRANSFER_SIZE_PRESETS.slice(),
      categories: Array.isArray(data.categories) && data.categories.length ? data.categories : TRANSFER_CATEGORY_FALLBACK.slice()
    };
  }catch(e){
    if(reqId !== transferProductPageReq) return transferProductPageData;
    noteCloudError(e);
    transferProductPageError = e.message || String(e);
    throw e;
  }finally{
    if(reqId === transferProductPageReq) transferProductPageLoading = false;
  }
  return transferProductPageData;
}
function transferProductPagerHtml(page, pageCount, total){
  if(!total) return '';
  return '<div class="tp-pager">'
    +'<span>共 '+total+' 款 · 每頁 '+TRANSFER_PRODUCT_PAGE_SIZE+' 款 · 第 '+page+' / '+pageCount+' 頁</span>'
    +'<span class="tp-pager-actions">'
    +'<button type="button" class="btn gray sm" data-call="setTransferProductPage" data-arg0="'+(page-1)+'"'+(page<=1?' disabled':'')+'>上一頁</button>'
    +'<button type="button" class="btn gray sm" data-call="setTransferProductPage" data-arg0="'+(page+1)+'"'+(page>=pageCount?' disabled':'')+'>下一頁</button>'
    +'</span></div>';
}
function refreshTransferProducts(){
  transferProductsCache = null;
  transferInvCache = null;
  transferProductPageData = null;
  loadTransferProductPage(true).then(function(){ render(); }).catch(function(e){
    alert2('載入貨品失敗：'+(e.message||e));
    render();
  });
}
async function loadTransferProductChanges(force){
  if(!apiEnabled || !authToken){
    transferProductChangesCache = [];
    return transferProductChangesCache;
  }
  if(transferProductChangesCache && !force) return transferProductChangesCache;
  transferProductChangesLoading = true;
  try{
    const data = await apiFetch('/api/transfer/product-changes');
    transferProductChangesCache = Array.isArray(data.changes) ? data.changes : [];
  }catch(e){
    noteCloudError(e);
    transferProductChangesCache = transferProductChangesCache || [];
    throw e;
  }finally{
    transferProductChangesLoading = false;
  }
  return transferProductChangesCache;
}
function refreshTransferProductChanges(){
  transferProductChangesCache = null;
  loadTransferProductChanges(true).then(function(){ render(); }).catch(function(e){
    alert2('載入主檔變更記錄失敗：'+(e.message||e));
    render();
  });
}
function openAddTransferProductModal(prefillForm){
  if(!currentUser){ alert2('請先登入。'); return; }
  transferEditOriginalId = null;
  if(!prefillForm) transferProductImageDraft = null;
  resetTransferVariantDrafts(prefillForm||null);
  const colorPrefill = prefillForm
    ? (Array.isArray(prefillForm.colors) ? prefillForm.colors : (prefillForm.color||''))
    : [];
  const open = function(){
    showModal(
      '<h3>新增產品</h3>'
      +'<p style="font-size:13px;color:#666;margin:0 0 10px;line-height:1.55">顏色可多選：每種顏色會顯示獨立的 SKU、每尺碼 UPC 與多圖上傳。儲存時每個顏色各建立一筆產品（第一個顏色用上方型號，其餘自動加上顏色縮寫）。品牌／分類／顏色／尺碼可在各欄「＋ 添加」。</p>'
      +'<label>型號</label><input type="text" id="tp-id" placeholder="例如 WS-S002" maxlength="64" oninput="refreshTransferProductSkuPreview()">'
      +'<label>商品名</label><input type="text" id="tp-name" placeholder="商品名稱">'
      +'<label>英文</label><input type="text" id="tp-name-en" placeholder="English name">'
      +transferProductAttrFieldsHtml(prefillForm||{})
      +transferOptionFieldLabelHtml('產品分類', 'category')
      +transferCategorySelectHtml((prefillForm&&prefillForm.category)||'其他')
      +'<div id="tp-cat-custom-wrap" style="display:none"><label>自訂產品分類</label><input type="text" id="tp-cat-custom" placeholder="輸入新分類"></div>'
      +transferOptionFieldLabelHtml('顏色（可多選）', 'color')
      +transferColorSelectHtml(colorPrefill)
      +transferOptionFieldLabelHtml('商品選項（尺碼）', 'size')
      +transferSizeSelectHtml((prefillForm&&prefillForm.sizes)||[])
      +'<div id="tp-variant-panels"></div>'
      +'<label>安全存量</label><input type="number" id="tp-safety" min="0" step="1" value="0">'
      +'<div class="actions">'
      +'<button type="button" class="btn gray sm" data-action="close-modal">取消</button>'
      +'<button type="button" class="btn green" data-action="submit-transfer-product">建立產品</button>'
      +'</div>'
    , { closeOnBackdrop: false });
    const modalEl = document.getElementById('modal-content');
    if(modalEl) modalEl.classList.add('modal-wide');
    if(prefillForm) fillTransferProductFormFields(prefillForm);
    else refreshTransferProductSkuPreview();
    bindTransferProductNetPriceAuto();
  };
  loadTransferProductOptions(true).then(open).catch(open);
}
async function submitTransferProduct(){
  const form = collectTransferProductForm();
  if(!validateTransferProductForm(form)) return;
  try{
    const variants = await prepareTransferProductVariants(form);
    const created = [];
    for(let i=0;i<variants.length;i++){
      await apiFetch('/api/transfer/products', {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify(variants[i])
      });
      created.push(variants[i].id);
    }
    closeModal();
    transferVariantDrafts = {};
    invalidateTransferCaches();
    render();
    alert2('已建立 '+created.length+' 個產品：'+created.join('、')+'。庫存均為 0，可點擊該列展開後用「改庫存」填入數量。');
  }catch(e){
    alert2('建立失敗：'+(e.message||e));
  }
}
function openEditTransferProductModal(productId, prefillForm){
  if(!currentUser){ alert2('請先登入。'); return; }
  const p = findTransferProduct(productId);
  if(!p){ alert2('找不到該產品，請重新整理後再試。'); return; }
  transferEditOriginalId = transferProductUid(p);
  if(!prefillForm) transferProductImageDraft = null;
  resetTransferVariantDrafts(prefillForm||p);
  const sizes = Array.isArray(p.sizes) ? p.sizes : [];
  const cat = (prefillForm&&prefillForm.category)!=null ? String(prefillForm.category||'') : (p.category || '其他');
  const colorPrefill = prefillForm
    ? (Array.isArray(prefillForm.colors) ? prefillForm.colors : (prefillForm.color!=null?prefillForm.color:p.color||''))
    : (p.color||'');
  const open = function(){
    const catKnown = !cat || getTransferCategoryOptions().indexOf(cat)>=0;
    showModal(
      '<h3>編輯產品</h3>'
      +'<p style="font-size:13px;color:#666;margin:0 0 10px;line-height:1.55">可改型號與各商品屬性。改型號會一併更新庫存／調動／校正記錄中的編號。'
      +'若多選顏色，第一個顏色更新本產品，其餘顏色會另外建立新產品。每尺碼 UPC 不同，圖片可上傳多張。</p>'
      +'<label>型號</label><input type="text" id="tp-id" value="'+escHtml(String(p.id))+'" maxlength="64" oninput="refreshTransferProductSkuPreview()">'
      +'<label>商品名</label><input type="text" id="tp-name" value="'+escHtml(p.name||'')+'">'
      +'<label>英文</label><input type="text" id="tp-name-en" value="'+escHtml(p.nameEn||'')+'" placeholder="English name">'
      +transferProductAttrFieldsHtml(prefillForm||p)
      +transferOptionFieldLabelHtml('產品分類', 'category')
      +transferCategorySelectHtml(catKnown?cat:'__custom__')
      +'<div id="tp-cat-custom-wrap" style="'+(catKnown?'display:none':'')+'"><label>自訂產品分類</label><input type="text" id="tp-cat-custom" value="'+(catKnown?'':escHtml(cat))+'" placeholder="輸入新分類"></div>'
      +transferOptionFieldLabelHtml('顏色（可多選）', 'color')
      +transferColorSelectHtml(colorPrefill)
      +transferOptionFieldLabelHtml('商品選項（尺碼）', 'size')
      +transferSizeSelectHtml((prefillForm&&prefillForm.sizes)||sizes)
      +'<div id="tp-variant-panels"></div>'
      +'<label>安全存量</label><input type="number" id="tp-safety" min="0" step="1" value="'+escHtml(String(p.safetyStock!=null?p.safetyStock:0))+'">'
      +'<div class="actions">'
      +'<button type="button" class="btn gray sm" data-action="close-modal">取消</button>'
      +'<button type="button" class="btn green" data-action="submit-transfer-product-edit">儲存變更</button>'
      +'</div>'
    , { closeOnBackdrop: false });
    const modalEl = document.getElementById('modal-content');
    if(modalEl) modalEl.classList.add('modal-wide');
    if(!catKnown) onTransferProductCatChange();
    if(prefillForm) fillTransferProductFormFields(prefillForm);
    else refreshTransferProductSkuPreview();
    bindTransferProductNetPriceAuto();
  };
  loadTransferProductOptions(true).then(open).catch(open);
}
async function submitTransferProductEdit(){
  const originalId = transferEditOriginalId;
  if(!originalId){ alert2('找不到原產品編號。'); return; }
  const form = collectTransferProductForm();
  if(!validateTransferProductForm(form)) return;
  const extraColors = (form.colors||[]).length > 1;
  const original = findTransferProduct(originalId);
  if(original && form.id!==original.id){
    if(!confirm('確認將型號由「'+original.id+'」改為「'+form.id+'」？')) return;
  }
  if(extraColors){
    if(!confirm('已選 '+form.colors.length+' 種顏色：第一個顏色會更新本產品，其餘將另外建立新產品。確定繼續？')) return;
  }
  try{
    const variants = await prepareTransferProductVariants(form);
    const created = [];
    if(variants.length){
      await apiFetch('/api/transfer/products/'+encodeURIComponent(originalId), {
        method:'PUT',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify(variants[0])
      });
    }
    for(let i=1;i<variants.length;i++){
      await apiFetch('/api/transfer/products', {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify(variants[i])
      });
      created.push(variants[i].id);
    }
    closeModal();
    transferEditOriginalId = null;
    transferVariantDrafts = {};
    invalidateTransferCaches();
    if(currentView==='transferProductLog') await loadTransferProductChanges(true).catch(function(){});
    render();
    alert2('已更新產品。'+(created.length?' 並建立 '+created.join('、')+'。':''));
  }catch(e){
    alert2('更新失敗：'+(e.message||e));
  }
}
async function deleteTransferProductRow(productId){
  productId = String(productId||'').trim();
  if(!productId) return;
  if(!currentUser){ alert2('請先登入。'); return; }
  if(!apiEnabled){ alert2('需要連接 MongoDB 雲端。'); return; }
  const p = findTransferProduct(productId);
  const uid = p ? transferProductUid(p) : productId;
  const label = p ? transferProductModel(p) : productId;
  if(!confirm('確定刪除產品「'+label+'」？\n四店庫存須皆為 0，且無待審批調動。此操作會從貨品列表移除。')) return;
  try{
    await apiFetch('/api/transfer/products/'+encodeURIComponent(uid), { method:'DELETE' });
    invalidateTransferCaches();
    if(currentView==='transferProductLog') await loadTransferProductChanges(true).catch(function(){});
    render();
    alert2('已刪除產品 '+label);
  }catch(e){
    alert2('刪除失敗：'+(e.message||e));
  }
}
function openTransferStockEditModal(productId, size){
  if(!currentUser){ alert2('請先登入。'); return; }
  productId = String(productId||'');
  const p = findTransferProduct(productId);
  if(!p){ alert2('找不到該產品，請重新整理後再試。'); return; }
  const g = transferInvGroupForProduct(p);
  const sizes = sortTransferSizeValues((g.sizes||[]).map(function(r){ return r.size; }));
  if(!sizes.length){ alert2('此產品尚未設定尺碼。'); return; }
  const stores = (transferInvCache && transferInvCache.stores && transferInvCache.stores.length)
    ? transferInvCache.stores : TRANSFER_STORES_FE;
  const qtyBySize = {};
  (g.sizes||[]).forEach(function(r){ qtyBySize[String(r.size)] = r.qty || {}; });
  const focusSize = size!=null && size!=='' ? String(size) : '';
  const pidAttr = escHtml(transferProductUid(p));
  const storeBlocks = stores.map(function(store){
    const cells = sizes.map(function(sz){
      const q = (qtyBySize[sz] && qtyBySize[sz][store]!=null) ? qtyBySize[sz][store] : 0;
      const focus = focusSize && String(sz)===focusSize;
      return '<div style="flex:0 0 auto;min-width:72px'+(focus?';outline:2px solid #4fc3f7;border-radius:8px;padding:2px':'')+'">'
        +'<div style="font-size:11px;color:#607d8b;margin-bottom:4px">尺碼 '+escHtml(String(sz))+'</div>'
        +'<input type="number" class="tf-stock-qty" data-store="'+escHtml(store)+'" data-size="'+escHtml(String(sz))+'" min="0" step="1" value="'+escHtml(String(q))+'" style="width:100%;box-sizing:border-box">'
        +'</div>';
    }).join('');
    return '<div style="border:1px solid #e0e0e0;border-radius:10px;padding:10px 12px;margin:0 0 10px;background:#fff">'
      +'<div style="font-weight:700;margin:0 0 8px">'+escHtml(store)+'</div>'
      +'<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end">'+cells+'</div>'
      +'</div>';
  }).join('');
  showModal(
    '<h3>改庫存</h3>'
    +'<p style="font-size:13px;line-height:1.55;margin:0 0 10px">'
    +'<b>'+escHtml(p.id)+'</b> '+escHtml(p.name||'')
    +(p.color?'｜'+escHtml(p.color):'')
    +'<br><span style="color:#78909c;font-size:12px">按門市分類，尺碼由小到大由左至右。數量為整數 ≥ 0，儲存後寫入庫存校正記錄。</span></p>'
    +storeBlocks
    +'<label>調整原因（必填）</label>'
    +'<select id="tf-stock-reason" onchange="onTransferStockReasonChange()">'
    +'<option value="">請選擇</option>'
    +'<option value="一般校正">一般校正</option>'
    +'<option value="到貨入庫">到貨入庫</option>'
    +'<option value="盤點調整">盤點調整</option>'
    +'</select>'
    +'<div id="tf-receipt-fields" style="display:none">'
    +'<p style="font-size:12px;color:#666;margin:8px 0">合格數量會加到所選倉庫的現有庫存。同一採購單與運單不能重複入帳。</p>'
    +'<label>入庫倉庫</label><select id="tf-receipt-store">'+stores.filter(function(s){ return String(s).indexOf('倉')>=0; }).map(function(s){ return '<option>'+escHtml(s)+'</option>'; }).join('')+'</select>'
    +'<label>尺碼</label><select id="tf-receipt-size">'+sizes.map(function(sz){ return '<option'+(focusSize&&String(sz)===focusSize?' selected':'')+'>'+escHtml(String(sz))+'</option>'; }).join('')+'</select>'
    +'<label>採購單號</label><input id="tf-receipt-po" placeholder="例如 PO-2026-1201">'
    +'<label>運單</label><input id="tf-receipt-wb" placeholder="運單號碼">'
    +'<label>申報</label><input id="tf-receipt-declared" type="number" min="0" step="1" value="0">'
    +'<label>實收</label><input id="tf-receipt-received" type="number" min="0" step="1" value="0">'
    +'<label>合格</label><input id="tf-receipt-good" type="number" min="0" step="1" value="0">'
    +'<label>隔離</label><input id="tf-receipt-quar" type="number" min="0" step="1" value="0">'
    +'</div>'
    +'<div class="actions">'
    +'<button type="button" class="btn gray sm" data-action="close-modal">取消</button>'
    +'<button type="button" class="btn green" data-action="submit-transfer-stock" data-pid="'+pidAttr+'">儲存</button>'
    +'</div>'
  , { closeOnBackdrop: false });
}
function onTransferStockReasonChange(){
  const reason = (document.getElementById('tf-stock-reason')||{}).value || '';
  const box = document.getElementById('tf-receipt-fields');
  if(box) box.style.display = reason==='到貨入庫' ? '' : 'none';
}
function transferStockInt(id){
  const n = Number((document.getElementById(id)||{}).value);
  return Number.isFinite(n) && n>=0 && Math.floor(n)===n ? n : null;
}
async function submitTransferStockEdit(productId){
  productId = String(productId||'');
  const reason = ((document.getElementById('tf-stock-reason')||{}).value||'').trim();
  if(!reason){ alert2('請選擇調整原因。'); return; }
  const bySize = {};
  let ok = true;
  document.querySelectorAll('.tf-stock-qty').forEach(function(inp){
    const store = inp.getAttribute('data-store');
    const size = inp.getAttribute('data-size');
    const n = Number(inp.value);
    if(!store || !size) return;
    if(!Number.isFinite(n) || n<0 || Math.floor(n)!==n){ ok = false; return; }
    if(!bySize[size]) bySize[size] = {};
    bySize[size][store] = n;
  });
  if(!ok){ alert2('各店庫存須為 ≥ 0 的整數。'); return; }
  let receipt = null;
  if(reason==='到貨入庫'){
    const store = ((document.getElementById('tf-receipt-store')||{}).value||'').trim();
    const size = ((document.getElementById('tf-receipt-size')||{}).value||'').trim();
    const poNo = ((document.getElementById('tf-receipt-po')||{}).value||'').trim();
    const waybill = ((document.getElementById('tf-receipt-wb')||{}).value||'').trim();
    const declared = transferStockInt('tf-receipt-declared');
    const received = transferStockInt('tf-receipt-received');
    const good = transferStockInt('tf-receipt-good');
    const quarantine = transferStockInt('tf-receipt-quar');
    if(!store || !size || !poNo || !waybill){ alert2('到貨入庫須填寫倉庫、尺碼、採購單號與運單。'); return; }
    if(declared==null || received==null || good==null || quarantine==null){ alert2('申報、實收、合格、隔離須為 ≥ 0 的整數。'); return; }
    if(good + quarantine !== received){ alert2('合格與隔離的合計須等於實收。'); return; }
    if(!bySize[size]) bySize[size] = {};
    bySize[size][store] = (Number(bySize[size][store])||0) + good;
    receipt = { store, size, poNo, waybill, declared, received, good, quarantine };
  }
  const sizes = reason==='到貨入庫' ? [receipt.size] : Object.keys(bySize);
  if(!sizes.length){ alert2('沒有可儲存的庫存。'); return; }
  try{
    let changed = 0;
    for(let i=0;i<sizes.length;i++){
      const size = sizes[i];
      const body = { productId, size, qty: bySize[size], reason: reason==='到貨入庫' ? '到貨入庫' : reason };
      if(receipt && size===receipt.size){
        body.poNo = receipt.poNo;
        body.waybill = receipt.waybill;
        body.declared = receipt.declared;
        body.received = receipt.received;
        body.good = receipt.good;
        body.quarantine = receipt.quarantine;
      }
      try{
        await apiFetch('/api/transfer/inventory/qty', {
          method:'PUT',
          headers:{'Content-Type':'application/json'},
          body: JSON.stringify(body)
        });
        changed++;
      }catch(e){
        if(String(e && e.message||e).indexOf('數量沒有變更')>=0) continue;
        throw e;
      }
    }
    let followNote = '';
    if(receipt && (receipt.received < receipt.declared || receipt.quarantine > 0)){
      const short = receipt.received < receipt.declared;
      const broken = receipt.quarantine > 0;
      const title = short && broken ? '收貨短收及破損' : (broken ? '收貨破損' : '收貨短收');
      const unit = STORE_UNITS.indexOf(receipt.store)>=0 ? receipt.store : '國內倉';
      const content = '採購單 '+receipt.poNo+'\n運單 '+receipt.waybill+'\n倉庫 '+receipt.store+'｜尺碼 '+receipt.size
        +'\n申報 '+receipt.declared+'／實收 '+receipt.received+'／合格 '+receipt.good+'／隔離 '+receipt.quarantine;
      if(createAdhocWork({ title:title, content:content, dueDate:dailyTodayStr(), priority:'高', units:[unit], system:true }, currentUser)){
        await notifyAdhocWorkCreated({ title:title, content:content, dueDate:dailyTodayStr(), priority:'高', units:[unit], assigneeIds:[] });
        followNote = '已在今日工作建立突發，並發送通知。';
      }
    }
    closeModal();
    transferInvCache = null;
    transferAdjCache = null;
    transferProductPageData = null;
    if(currentView!=='transferProducts' && currentView!=='transferInventory'){
      await loadTransferInventory(true);
    }
    if(currentView==='transferStockLog') await loadTransferAdjustments(true).catch(function(){});
    render();
    alert2((changed ? '已更新庫存。' : '數量沒有變更。')+(followNote?('\n'+followNote):''));
  }catch(e){
    alert2('更新失敗：'+(e.message||e));
  }
}
function openTransferApplyPage(){
  if(!currentUser){ alert2('請先登入。'); return; }
  if(!apiEnabled){ alert2('需要連接 MongoDB 雲端。'); return; }
  resetTransferApplyState(false);
  go('transferApply');
  loadTransferInventory(true).then(function(){ render(); }).catch(function(){ render(); });
}
function transferApplyFromStoreQty(productId, size, store){
  const row = findTransferInvRow(productId, size);
  if(!row || !row.qty) return 0;
  const q = row.qty[store];
  return q!=null ? Number(q) : 0;
}
function transferApplyProductGroups(fromStore){
  const rows = ((transferInvCache && transferInvCache.rows) || []).filter(function(r){
    return transferApplyFromStoreQty(r.productId, r.size, fromStore) > 0;
  });
  const map = new Map();
  rows.forEach(function(r){
    const id = String(r.productId);
    let g = map.get(id);
    if(!g){
      g = {
        productId: id,
        model: r.model || id,
        name: r.name || '',
        category: r.category || '',
        color: r.color || '',
        sizes: []
      };
      map.set(id, g);
    }
    g.sizes.push({
      size: String(r.size),
      available: transferApplyFromStoreQty(r.productId, r.size, fromStore)
    });
  });
  return Array.from(map.values());
}
function setTransferApplyToStore(v){
  transferApplyState.toStore = v || '';
  render();
}
function setTransferApplyFromStore(v){
  const next = v || '';
  if(next === transferApplyState.fromStore) return;
  if(transferApplyState.cart.length){
    if(!confirm('更改調動點（調出）會清空已選清單，確定？')){
      render();
      return;
    }
  }
  transferApplyState.fromStore = next;
  transferApplyState.cart = [];
  transferApplyState.selectedProductId = null;
  transferApplyState.pickSize = '';
  transferApplyState.pickQty = 1;
  transferApplyState.page = 1;
  render();
}
function setTransferApplyKw(v){
  transferApplyState.kw = String(v||'');
  transferApplyState.page = 1;
  render();
}
function setTransferApplyPage(page){
  transferApplyState.page = Math.max(1, Number(page)||1);
  render();
}
function setTransferApplyRemark(v){
  transferApplyState.remark = String(v||'');
}
function setTransferApplyPickSize(v){
  transferApplyState.pickSize = String(v||'');
  const g = transferApplyProductGroups(transferApplyState.fromStore).find(function(x){
    return x.productId === transferApplyState.selectedProductId;
  });
  const sz = g && g.sizes.find(function(s){ return s.size === transferApplyState.pickSize; });
  const avail = sz ? sz.available : 0;
  if(transferApplyState.pickQty > avail) transferApplyState.pickQty = Math.max(1, avail);
  render();
}
function setTransferApplyPickQty(v){
  const n = Math.floor(Number(v));
  transferApplyState.pickQty = Number.isFinite(n) && n >= 1 ? n : 1;
}
function selectTransferApplyProduct(productId){
  transferApplyState.selectedProductId = String(productId||'');
  const g = transferApplyProductGroups(transferApplyState.fromStore).find(function(x){
    return x.productId === transferApplyState.selectedProductId;
  });
  transferApplyState.pickSize = g && g.sizes.length ? g.sizes[0].size : '';
  transferApplyState.pickQty = 1;
  render();
}
function addTransferApplyCartLine(){
  const st = transferApplyState;
  if(!st.toStore || !st.fromStore){ alert2('請選擇發起點與調動點。'); return; }
  if(st.toStore === st.fromStore){ alert2('發起點與調動點不可相同。'); return; }
  if(!st.selectedProductId){ alert2('請先選擇款號。'); return; }
  if(!st.pickSize){ alert2('請選擇尺碼。'); return; }
  const qty = Math.floor(Number(st.pickQty));
  if(!Number.isFinite(qty) || qty < 1){ alert2('調動數量須為正整數。'); return; }
  const available = transferApplyFromStoreQty(st.selectedProductId, st.pickSize, st.fromStore);
  if(available < 1){ alert2('調出點此尺碼無庫存。'); return; }
  const g = transferApplyProductGroups(st.fromStore).find(function(x){ return x.productId === st.selectedProductId; });
  if(!g){ alert2('找不到該商品或調出點無貨。'); return; }
  const existing = st.cart.find(function(c){
    return c.productId === st.selectedProductId && c.size === st.pickSize;
  });
  const nextQty = existing ? existing.quantity + qty : qty;
  if(nextQty > available){
    alert2('調動點（'+st.fromStore+'）庫存不足（現有 '+available+'，已選＋本次共 '+nextQty+'）。');
    return;
  }
  if(existing){
    existing.quantity = nextQty;
    existing.available = available;
    alert2('已在清單，數量改為 '+nextQty+'。');
  }else{
    st.cart.push({
      productId: g.productId,
      model: g.model || g.productId,
      productName: g.name || '',
      category: g.category || '',
      color: g.color || '',
      size: st.pickSize,
      quantity: qty,
      available: available
    });
  }
  st.pickQty = 1;
  render();
}
function removeTransferApplyCartLine(idx){
  if(idx < 0 || idx >= transferApplyState.cart.length) return;
  transferApplyState.cart.splice(idx, 1);
  render();
}
function setTransferApplyCartQty(idx, v){
  const line = transferApplyState.cart[idx];
  if(!line) return;
  const qty = Math.floor(Number(v));
  if(!Number.isFinite(qty) || qty < 1){ alert2('數量須為正整數。'); render(); return; }
  const available = transferApplyFromStoreQty(line.productId, line.size, transferApplyState.fromStore);
  if(qty > available){
    alert2('調動點庫存不足（現有 '+available+'）。');
    render();
    return;
  }
  line.quantity = qty;
  line.available = available;
  render();
}
async function submitTransferApplyCart(){
  const st = transferApplyState;
  if(!st.toStore || !st.fromStore){ alert2('請選擇發起點與調動點。'); return; }
  if(st.toStore === st.fromStore){ alert2('發起點與調動點不可相同。'); return; }
  if(!st.cart.length){ alert2('請先加入至少一項貨品。'); return; }
  // 提交前再驗一次庫存
  for(let i = 0; i < st.cart.length; i++){
    const line = st.cart[i];
    const available = transferApplyFromStoreQty(line.productId, line.size, st.fromStore);
    if(line.quantity > available){
      alert2('庫存不足：'+line.productId+' '+line.size+' 現有 '+available+'，申請 '+line.quantity);
      return;
    }
  }
  const remarkEl = document.getElementById('tf-apply-remark');
  if(remarkEl) st.remark = String(remarkEl.value || '').trim();
  try{
    const data = await apiFetch('/api/transfer/orders', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({
        toStore: st.toStore,
        fromStore: st.fromStore,
        remark: st.remark || '',
        items: st.cart.map(function(c){
          return { productId: c.productId, size: c.size, quantity: c.quantity };
        })
      })
    });
    resetTransferApplyState(false);
    transferOrdersCache = null;
    transferInvCache = null;
    transferProductPageData = null;
    await loadNotifications().catch(function(){});
    go('transferProducts');
    const id = data && data.order && data.order.id ? data.order.id : '';
    alert2('已送出調動申請'+(id?'（'+id+'）':'')+'，請等待調動點人員在信箱審批。');
  }catch(e){
    alert2('申請失敗：'+(e.message||e));
  }
}
function transferOrderItems(order){
  if(!order) return [];
  if(Array.isArray(order.items) && order.items.length) return order.items;
  if(order.productId && order.size){
    return [{
      productId: order.productId,
      productName: order.productName || '',
      size: order.size,
      quantity: order.quantity
    }];
  }
  return [];
}
function vTransferApply(){
  if(!currentUser){
    return '<div class="card"><h2>申請貨品調動</h2><p>請先登入。</p></div>';
  }
  if(!apiEnabled){
    return '<div class="card"><h2>申請貨品調動</h2><p style="color:#c62828">需要連接 MongoDB 雲端。</p></div>';
  }
  if(!transferInvCache && !transferInvLoading){
    loadTransferInventory(true).then(function(){ render(); }).catch(function(){ render(); });
    return '<div class="card"><h2>申請貨品調動</h2><p style="color:#888">正在載入庫存…</p></div>';
  }
  if(transferInvLoading && !transferInvCache){
    return '<div class="card"><h2>申請貨品調動</h2><p style="color:#888">正在載入庫存…</p></div>';
  }
  const st = transferApplyState;
  const groups = transferApplyProductGroups(st.fromStore);
  const kw = st.kw.trim().toLowerCase();
  const filtered = !kw ? groups : groups.filter(function(g){
    return String(g.model||g.productId).toLowerCase().indexOf(kw)>=0
      || String(g.productId).toLowerCase().indexOf(kw)>=0
      || String(g.name||'').toLowerCase().indexOf(kw)>=0
      || String(g.color||'').toLowerCase().indexOf(kw)>=0
      || String(g.category||'').toLowerCase().indexOf(kw)>=0;
  });
  const selected = filtered.find(function(g){ return g.productId === st.selectedProductId; })
    || groups.find(function(g){ return g.productId === st.selectedProductId; })
    || null;
  const sizeOpts = selected
    ? selected.sizes.map(function(s){
        return '<option value="'+escHtml(s.size)+'"'+(st.pickSize===s.size?' selected':'')+'>'
          +escHtml(s.size)+'（庫存 '+s.available+'）</option>';
      }).join('')
    : '';
  const pickAvail = selected
    ? (selected.sizes.find(function(s){ return s.size === st.pickSize; }) || {}).available || 0
    : 0;
  const applyPageCount = Math.max(1, Math.ceil(filtered.length / TRANSFER_PRODUCT_PAGE_SIZE) || 1);
  const applyPage = Math.min(Math.max(1, Number(st.page)||1), applyPageCount);
  const applyPageItems = filtered.slice((applyPage-1)*TRANSFER_PRODUCT_PAGE_SIZE, applyPage*TRANSFER_PRODUCT_PAGE_SIZE);
  const productList = !filtered.length
    ? '<p style="font-size:13px;color:#888;margin:8px 0">調出點「'+escHtml(st.fromStore||'—')+'」目前沒有可調庫存'+(kw?'（或不符合搜尋）':'')+'。</p>'
    : '<div class="tf-apply-products">'+applyPageItems.map(function(g){
        const active = st.selectedProductId === g.productId;
        const stockHint = g.sizes.map(function(s){ return s.size+':'+s.available; }).join(' · ');
        return '<button type="button" class="tf-apply-product'+(active?' active':'')+'" data-action="tf-apply-select-product" data-pid="'+escHtml(g.productId)+'">'
          +'<b>'+escHtml(g.model||g.productId)+'</b> '+escHtml(g.name||'')
          +(g.color?' <span style="color:#78909c">'+escHtml(g.color)+'</span>':'')
          +'<br><span style="font-size:12px;color:#78909c">'+escHtml(g.category||'')+'｜'+escHtml(stockHint)+'</span>'
          +'</button>';
      }).join('')+'</div>'
      +(filtered.length
        ? '<div class="tp-pager"><span>共 '+filtered.length+' 款 · 每頁 '+TRANSFER_PRODUCT_PAGE_SIZE+' 款 · 第 '+applyPage+' / '+applyPageCount+' 頁</span>'
          +'<span class="tp-pager-actions">'
          +'<button type="button" class="btn gray sm" data-call="setTransferApplyPage" data-arg0="'+(applyPage-1)+'"'+(applyPage<=1?' disabled':'')+'>上一頁</button>'
          +'<button type="button" class="btn gray sm" data-call="setTransferApplyPage" data-arg0="'+(applyPage+1)+'"'+(applyPage>=applyPageCount?' disabled':'')+'>下一頁</button>'
          +'</span></div>'
        : '');
  const cartHtml = !st.cart.length
    ? '<p style="font-size:13px;color:#888;margin:8px 0">尚未加入貨品。</p>'
    : '<div class="table-wrap"><table><tr><th>商品</th><th>尺碼</th><th>數量</th><th>調出庫存</th><th></th></tr>'
      + st.cart.map(function(c, idx){
          return '<tr>'
            +'<td><b>'+escHtml(c.model||c.productId)+'</b> '+escHtml(c.productName||'')+'</td>'
            +'<td>'+escHtml(c.size)+'</td>'
            +'<td><input type="number" min="1" step="1" value="'+escHtml(String(c.quantity))+'" style="width:72px" onchange="setTransferApplyCartQty('+idx+', this.value)"></td>'
            +'<td>'+escHtml(String(c.available!=null?c.available:transferApplyFromStoreQty(c.productId,c.size,st.fromStore)))+'</td>'
            +'<td><button type="button" class="btn sm gray" data-action="tf-apply-remove-cart" data-idx="'+idx+'">移除</button></td>'
            +'</tr>';
        }).join('')
      +'</table></div>';
  return '<div class="card">'
    +'<h2>貨存調動</h2>'
    +'<p style="font-size:13px;color:#666;margin:0 0 10px;line-height:1.55">先選發起點（調入）與調動點（調出），再點款號加入尺碼數量。一張單可多明細，整單審批。</p>'
    +'<div class="filters" style="align-items:flex-end">'
    +'<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:#546e7a">發起點（調入）'
    +'<select onchange="setTransferApplyToStore(this.value)">'+transferStoreOptions(st.toStore)+'</select></label>'
    +'<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:#546e7a">調動點（調出）'
    +'<select onchange="setTransferApplyFromStore(this.value)">'+transferStoreOptions(st.fromStore)+'</select></label>'
    +'<button type="button" class="btn gray sm" data-call="go" data-arg0="transferProducts">返回貨品</button>'
    +'</div>'
    +'</div>'
    +'<div class="card">'
    +'<h3 style="margin:0 0 8px;font-size:16px">選貨</h3>'
    +'<div class="filters">'
    +'<input type="text" placeholder="搜尋編號／名稱／顏色" value="'+escHtml(st.kw)+'" onchange="setTransferApplyKw(this.value)" onkeydown="if(event.key===\'Enter\'){setTransferApplyKw(this.value)}">'
    +'</div>'
    +productList
    +(selected
      ? '<div class="tf-apply-pick">'
        +'<div style="font-size:13px;margin-bottom:8px">已選：<b>'+escHtml(selected.productId)+'</b> '+escHtml(selected.name||'')+'</div>'
        +'<label>尺碼</label><select onchange="setTransferApplyPickSize(this.value)">'+sizeOpts+'</select>'
        +'<label>數量（調出點現有 '+pickAvail+'）</label>'
        +'<input type="number" min="1" step="1" max="'+pickAvail+'" value="'+escHtml(String(st.pickQty))+'" onchange="setTransferApplyPickQty(this.value)" oninput="setTransferApplyPickQty(this.value)">'
        +'<div class="actions" style="margin-top:10px">'
        +'<button type="button" class="btn green sm" data-action="tf-apply-add-cart">加入已選清單</button>'
        +'</div></div>'
      : '')
    +'</div>'
    +'<div class="card">'
    +'<h3 style="margin:0 0 8px;font-size:16px">已選清單（'+st.cart.length+'）</h3>'
    +cartHtml
    +'<label style="margin-top:12px;display:block">備註（選填）</label>'
    +'<textarea id="tf-apply-remark" rows="2" placeholder="例：急補、客人訂、活動" onchange="setTransferApplyRemark(this.value)">'+escHtml(st.remark)+'</textarea>'
    +'<div class="actions" style="margin-top:12px">'
    +'<button type="button" class="btn gray sm" data-call="go" data-arg0="transferProducts">取消</button>'
    +'<button type="button" class="btn green" data-action="submit-transfer-apply-cart"'+(st.cart.length?'':' disabled')+'>送出貨存調動</button>'
    +'</div>'
    +'<p style="font-size:12px;color:#666;margin:10px 0 0;line-height:1.5">送出後會通知調動點相關人員信箱審批；通過後立即扣出／調入。不可審批自己的申請。</p>'
    +'</div>';
}
function transferStatusLabel(st){
  if(st==='pending') return '<span class="tf-status-pending">未確認</span>';
  if(st==='approved') return '<span class="tf-status-approved">已確認</span>';
  if(st==='rejected') return '<span class="tf-status-rejected">已拒絕</span>';
  return escHtml(st||'—');
}
function toggleTransferHistoryExpand(id){
  transferHistoryExpandedId = (transferHistoryExpandedId===id) ? null : id;
  render();
}
function toggleTransferInvExpand(productId){
  productId = String(productId||'');
  transferInvExpandedId = (transferInvExpandedId===productId) ? null : productId;
  render();
}
function transferInventoryProductGroups(rows){
  const map = new Map();
  (rows||[]).forEach(function(r){
    const id = String(r.productId||'');
    if(!id) return;
    let g = map.get(id);
    if(!g){
      g = {
        productId: id,
        model: r.model || id,
        name: r.name || '',
        category: r.category || '',
        color: r.color || '',
        safetyStock: r.safetyStock!=null ? r.safetyStock : 0,
        sizes: [],
        total: 0,
        hasLow: false
      };
      map.set(id, g);
    }
    g.sizes.push(r);
    g.total += Number(r.total)||0;
    if(r.low){
      Object.keys(r.low).forEach(function(s){ if(r.low[s]) g.hasLow = true; });
    }
  });
  return Array.from(map.values()).map(function(g){
    g.sizes.sort(function(a,b){ return compareTransferSizes(a.size, b.size); });
    return g;
  });
}
function transferInvGroupMap(rows){
  rows = rows || (transferInvCache && transferInvCache.rows) || [];
  const map = {};
  transferInventoryProductGroups(rows).forEach(function(g){ map[g.productId] = g; });
  return map;
}
function transferInvGroupForProduct(p, invMap){
  invMap = invMap || transferInvGroupMap();
  const uid = transferProductUid(p);
  const hit = (uid && invMap[uid]) || (p && p.id && invMap[p.id]) || null;
  if(hit) return hit;
  const sizes = sortTransferSizeValues(Array.isArray(p && p.sizes) && p.sizes.length ? p.sizes : ['均碼']);
  const safetyStock = (p && p.safetyStock!=null) ? p.safetyStock : 0;
  return {
    productId: uid,
    model: transferProductModel(p),
    name: (p && p.name) || '',
    category: (p && p.category) || '',
    color: (p && p.color) || '',
    safetyStock: safetyStock,
    total: 0,
    hasLow: false,
    sizes: sizes.map(function(sz){
      const qty = {};
      const low = {};
      TRANSFER_STORES_FE.forEach(function(s){
        qty[s] = 0;
        low[s] = Number(safetyStock) > 0;
      });
      return { productId: uid, size: sz, qty: qty, low: low, total: 0 };
    })
  };
}
function transferProductTableVal(v){
  return (v==null || v==='') ? '—' : String(v);
}
function transferProductCardHtml(p, invMap, stores){
  const g = transferInvGroupForProduct(p, invMap);
  const sizes = Array.isArray(p.sizes) ? p.sizes.join('／') : '—';
  const lowMark = g.hasLow ? ' <span class="inv-low" style="font-size:12px">預警</span>' : '';
  return '<div class="tp-product-card">'
    +'<div style="display:flex;gap:12px;align-items:flex-start">'
    +transferProductListThumbHtml(p, 56)
    +'<div style="flex:1;min-width:0">'
    +'<div style="font-weight:bold;font-size:15px;line-height:1.35">'+escHtml(p.name||'')+lowMark+'</div>'
    +(p.nameEn?'<div style="font-size:12px;color:#888;margin-top:2px">'+escHtml(p.nameEn)+'</div>':'')
    +'<div style="font-size:12px;color:#78909c;margin-top:4px">'
    +escHtml(p.brand||'—')+'｜'+escHtml(p.color||'—')+'｜'+escHtml(p.id)+'｜'+escHtml(p.category||'')
    +'</div></div></div>'
    +'<div style="display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:#607d8b;margin:10px 0 8px">'
    +'<span>選項 <b>'+escHtml(sizes)+'</b></span>'
    +'<span>原價 '+escHtml(transferProductTableVal(p.priceOriginal))+'</span>'
    +'</div>'
    +'<div style="display:flex;justify-content:flex-end;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">'
    +'<span style="white-space:nowrap">'
    +'<button type="button" class="btn sm" data-call="openEditTransferProductModal" data-arg0="'+escHtml(transferProductUid(p))+'">編輯</button> '
    +'<button type="button" class="btn red sm" data-call="deleteTransferProductRow" data-arg0="'+escHtml(transferProductUid(p))+'">刪除</button>'
    +'</span></div>'
    +transferInvSizeCardsHtml(g, stores)
    +'</div>';
}
function transferProductsViewToggleHtml(){
  const tableOn = transferProductsViewMode!=='grid';
  return '<div class="view-toggle" role="group" aria-label="顯示格式">'
    +'<button type="button" class="'+(tableOn?'active':'')+'" data-call="setTransferProductsViewMode" data-arg0="table">表格</button>'
    +'<button type="button" class="'+(!tableOn?'active':'')+'" data-call="setTransferProductsViewMode" data-arg0="grid">卡片</button>'
    +'</div>';
}
function vTransferInventory(){
  return vTransferProducts();
}
function vTransferProducts(){
  if(!currentUser){
    return '<div class="card"><h2>🏷️ 貨品</h2><p>請先登入。</p></div>';
  }
  if(!apiEnabled){
    return '<div class="card"><h2>🏷️ 貨品</h2><p style="color:#c62828">需要連接 MongoDB 雲端。</p></div>';
  }
  const pageKey = transferProductPageKey();
  if((!transferProductPageData || transferProductPageData.key!==pageKey) && !transferProductPageLoading){
    loadTransferProductPage(false).then(function(){ render(); }).catch(function(){ render(); });
  }
  if(!transferProductPageData || transferProductPageData.key!==pageKey){
    if(transferProductPageError && !transferProductPageLoading){
      return '<div class="card"><h2>🏷️ 貨品</h2><p style="color:#c62828">載入貨品失敗：'+escHtml(transferProductPageError)+'</p>'
        +'<button type="button" class="btn gray sm" data-call="refreshTransferProducts">重新整理</button></div>';
    }
    return '<div class="card"><h2>🏷️ 貨品</h2><p style="color:#888">正在載入…</p></div>';
  }
  const data = transferProductPageData;
  const stores = data.stores || TRANSFER_STORES_FE;
  const cats = data.categories && data.categories.length ? data.categories : getTransferCategoryOptions();
  const products = data.products || [];
  const invMap = transferInvGroupMap(data.rows || []);
  const lowCount = Number(data.lowCount)||0;
  const total = Number(data.total)||0;
  const page = Number(data.page)||1;
  const pageCount = Math.max(1, Number(data.pageCount)||1);
  const catOpts = ['全部'].concat(cats).map(function(c){
    return '<option value="'+escHtml(c)+'"'+(transferInvCat===c?' selected':'')+'>'+escHtml(c)+'</option>';
  }).join('');
  const colSpan = 9;
  const head = '<tr><th style="width:56px">圖片</th><th>品牌</th><th>顏色</th><th>型號</th><th>商品名</th><th>產品分類</th><th>商品選項</th><th>原價</th><th></th></tr>';
  const body = !products.length
    ? '<tr><td colspan="'+colSpan+'" style="color:#888;text-align:center">'+(total || transferInvKw || (transferInvCat && transferInvCat!=='全部')?'沒有符合條件的商品。':'尚未有產品，請按「新增產品」。')+'</td></tr>'
    : products.map(function(p){
      const g = transferInvGroupForProduct(p, invMap);
      const expanded = transferInvExpandedId===transferProductUid(p);
      const sizes = Array.isArray(p.sizes) ? p.sizes.join('／') : '—';
      const lowMark = g.hasLow ? ' <span class="inv-low" style="font-size:12px">預警</span>' : '';
      return '<tr class="tf-inv-row" style="cursor:pointer'+(expanded?';background:#f5f9fc':'')+'" data-action="toggle-transfer-inv" data-pid="'+escHtml(transferProductUid(p))+'">'
        +'<td>'+transferProductListThumbHtml(p)+'</td>'
        +'<td>'+escHtml(p.brand||'—')+'</td>'
        +'<td>'+escHtml(p.color||'—')+'</td>'
        +'<td><b>'+(expanded?'▾ ':'▸ ')+escHtml(p.id)+'</b></td>'
        +'<td>'+escHtml(p.name||'')+(p.nameEn?'<div style="font-size:11px;color:#888">'+escHtml(p.nameEn)+'</div>':'')+lowMark+'</td>'
        +'<td>'+escHtml(p.category||'')+'</td>'
        +'<td><b>'+escHtml(sizes)+'</b></td>'
        +'<td>'+escHtml(transferProductTableVal(p.priceOriginal))+'</td>'
        +'<td style="white-space:nowrap">'
        +'<button type="button" class="btn sm" data-call="openEditTransferProductModal" data-arg0="'+escHtml(transferProductUid(p))+'">編輯</button> '
        +'<button type="button" class="btn red sm" data-call="deleteTransferProductRow" data-arg0="'+escHtml(transferProductUid(p))+'">刪除</button>'
        +'</td>'
        +'</tr>'
        +(expanded
          ? '<tr><td colspan="'+colSpan+'" style="background:#fafafa;padding:12px 14px">'
            +'<div style="font-size:12px;color:#78909c;margin:0 0 8px">尺碼為列、地點為行 · 點「改庫存」可一次改全部尺碼</div>'
            +transferInvSizeCardsHtml(g, stores)
            +'</td></tr>'
          : '');
    }).join('');
  return '<div class="card">'
    +'<h2>🏷️ 貨品</h2>'
    +'<p style="font-size:13px;color:#666;margin:0 0 10px;line-height:1.55">商品主檔與各門市／倉庫庫存同一頁，可用表格或卡片檢視。'
    +(transferProductsViewMode==='grid'
      ? '卡片展開各門市庫存（尺碼為列、地點為行），可「改庫存」或「貨存調動」。'
      : '點擊列展開庫存（尺碼為列、地點為行），可「改庫存」或「貨存調動」。')
    +'低於安全存量以<span class="inv-low">紅色</span>標示。篩選結果有 <b>'+lowCount+'</b> 款含預警。</p>'
    +'<div class="filters">'
    +'<input type="text" placeholder="搜尋型號／名稱／品牌／顏色／尺碼／SKU" value="'+escHtml(transferInvKw)+'" onchange="setTransferInvKw(this.value)" onkeydown="if(event.key===\'Enter\'){setTransferInvKw(this.value)}">'
    +'<select onchange="setTransferInvCat(this.value)">'+catOpts+'</select>'
    +transferProductsViewToggleHtml()
    +'<button type="button" class="btn green sm" data-call="openAddTransferProductModal">＋ 新增產品</button>'
    +'<button type="button" class="btn gray sm" data-call="refreshTransferProducts">重新整理</button>'
    +'<button type="button" class="btn green sm" data-call="openTransferApplyPage">貨存調動</button>'
    +'</div>'
    +transferProductPagerHtml(page, pageCount, total)
    +'</div>'
    +(transferProductsViewMode==='grid'
      ? (products.length
        ? '<div class="tp-product-grid">'+products.map(function(p){ return transferProductCardHtml(p, invMap, stores); }).join('')+'</div>'
        : '<div class="card"><p style="color:#888;text-align:center;margin:18px 0">'+(total || transferInvKw || (transferInvCat && transferInvCat!=='全部')?'沒有符合條件的商品。':'尚未有產品，請按「新增產品」。')+'</p></div>')
      : '<div class="card"><div class="table-wrap"><table>'+head+body+'</table></div></div>')
    +transferProductPagerHtml(page, pageCount, total);
}
function transferInvSizeCardsHtml(g, stores){
  stores = stores || TRANSFER_STORES_FE;
  const sizeRows = (g.sizes||[]).slice().sort(function(a,b){ return compareTransferSizes(a.size, b.size); });
  const pid = escHtml(String((g && g.productId) || (sizeRows[0] && sizeRows[0].productId) || ''));
  const head = '<tr><th style="text-align:left;white-space:nowrap">地點</th>'
    +sizeRows.map(function(r){ return '<th style="text-align:center;white-space:nowrap;font-weight:700">'+escHtml(String(r.size))+'</th>'; }).join('')
    +'<th style="text-align:center;white-space:nowrap;font-weight:700">合計</th></tr>';
  const body = stores.map(function(store){
    let total = 0;
    const cells = sizeRows.map(function(r){
      const q = (r.qty && r.qty[store]!=null) ? r.qty[store] : 0;
      total += Number(q)||0;
      const isLow = !!(r.low && r.low[store]);
      return '<td style="text-align:center" class="'+(isLow?'inv-low':'inv-ok')+'"><b>'+q+'</b></td>';
    }).join('');
    return '<tr>'
      +'<th style="text-align:left;font-weight:600;white-space:nowrap">'+escHtml(store)+'</th>'
      +cells
      +'<td style="text-align:center"><b class="inv-qty">'+total+'</b></td>'
      +'</tr>';
  }).join('');
  return '<div>'
    +'<div style="display:flex;justify-content:flex-end;margin:0 0 8px">'
    +'<button type="button" class="btn sm gray" data-call="openTransferStockEditModal" data-arg0="'+pid+'">改庫存</button>'
    +'</div>'
    +'<div class="table-wrap"><table style="width:100%;font-size:13px">'
    +head+body
    +'</table></div>'
    +'</div>';
}
function vTransferProductLog(){
  if(!currentUser){
    return '<div class="card"><h2>📑 主檔變更記錄</h2><p>請先登入。</p></div>';
  }
  if(!apiEnabled){
    return '<div class="card"><h2>📑 主檔變更記錄</h2><p style="color:#c62828">需要連接 MongoDB 雲端。</p></div>';
  }
  if(!transferProductChangesCache && !transferProductChangesLoading){
    loadTransferProductChanges(true).then(function(){ render(); }).catch(function(){ render(); });
    return '<div class="card"><h2>📑 主檔變更記錄</h2><p style="color:#888">正在載入…</p></div>';
  }
  if(transferProductChangesLoading && !transferProductChangesCache){
    return '<div class="card"><h2>📑 主檔變更記錄</h2><p style="color:#888">正在載入…</p></div>';
  }
  const rows = transferProductChangesCache || [];
  const head = '<tr><th>時間</th><th>操作人</th><th>動作</th><th>商品</th><th>變更明細</th></tr>';
  const body = !rows.length
    ? '<tr><td colspan="5" style="color:#888;text-align:center">尚無主檔變更記錄。</td></tr>'
    : rows.map(function(r){
      const changes = Array.isArray(r.changes) ? r.changes : [];
      const detail = changes.length
        ? changes.map(function(c){
            return '<div><b>'+escHtml(c.field||'')+'</b>：'
              +escHtml(String(c.before==null||c.before===''?'—':c.before))
              +' → '+escHtml(String(c.after==null||c.after===''?'—':c.after))+'</div>';
          }).join('')
        : '—';
      return '<tr>'
        +'<td style="white-space:nowrap;font-size:12px">'+escHtml(r.createdAt||'')+'</td>'
        +'<td>'+escHtml(r.createdByName||r.createdBy||'')+'</td>'
        +'<td>'+escHtml(r.action||'編輯')+'</td>'
        +'<td><b>'+escHtml(transferRefModel(r.productId))+'</b> '+escHtml(r.productName||'')+'</td>'
        +'<td style="font-size:12px;line-height:1.55">'+detail+'</td>'
        +'</tr>';
    }).join('');
  return '<div class="card">'
    +'<h2>📑 主檔變更記錄</h2>'
    +'<p style="font-size:13px;color:#666;margin:0 0 10px;line-height:1.55">建立／編輯貨品主檔的痕跡（含改款號、增刪尺碼）。主檔與庫存請到「貨品調動 → 貨品」。所有已登入可查看。</p>'
    +'<div class="filters"><button type="button" class="btn gray sm" data-call="refreshTransferProductChanges">重新整理</button></div>'
    +'<p style="font-size:12px;color:#888;margin:8px 0 0">共 '+rows.length+' 筆</p>'
    +'</div>'
    +'<div class="card"><div class="table-wrap"><table>'+head+body+'</table></div></div>';
}
function vTransferHistory(){
  if(!currentUser){
    return '<div class="card"><h2>📋 調動記錄</h2><p>請先登入。</p></div>';
  }
  if(!apiEnabled){
    return '<div class="card"><h2>📋 調動記錄</h2><p style="color:#c62828">需要連接 MongoDB 雲端。</p></div>';
  }
  if(!transferOrdersCache && !transferOrdersLoading){
    loadTransferOrders(true).then(function(){ render(); }).catch(function(){ render(); });
    return '<div class="card"><h2>📋 調動記錄</h2><p style="color:#888">正在載入…</p></div>';
  }
  if(transferOrdersLoading && !transferOrdersCache){
    return '<div class="card"><h2>📋 調動記錄</h2><p style="color:#888">正在載入…</p></div>';
  }
  const orders = transferOrdersCache || [];
  const colCount = 11;
  const head = '<tr><th>單號</th><th>時間</th><th>明細</th><th>合計</th><th>發起點（調入）</th><th>調動點（調出）</th><th>申請人</th><th>狀態</th><th>通過人／拒絕人</th><th>審批時間</th><th></th></tr>';
  const body = !orders.length
    ? '<tr><td colspan="'+colCount+'" style="color:#888;text-align:center">尚無調動記錄。</td></tr>'
    : orders.map(function(o){
      const expanded = transferHistoryExpandedId===o.id;
      const items = transferOrderItems(o);
      const itemsHtml = items.length
        ? items.map(function(it){
            return '<div><b>'+escHtml(it.model||it.productId)+'</b> '+escHtml(it.productName||'')
              +'｜'+escHtml(it.size)+' × '+escHtml(String(it.quantity))+'</div>';
          }).join('')
        : '<div>'+escHtml(o.model||o.productId||'')+' '+escHtml(o.productName||'')+'</div>';
      const totalQty = items.length
        ? items.reduce(function(s, it){ return s + (Number(it.quantity)||0); }, 0)
        : (o.quantity!=null ? o.quantity : 0);
      const remarkHtml = o.remark ? '<div style="margin-top:4px;color:#78909c;font-size:12px">備註：'+escHtml(o.remark)+'</div>' : '';
      const logs = Array.isArray(o.logs)?o.logs:[];
      const logHtml = logs.length
        ? '<ul class="tf-logs">'+logs.map(function(l){
            return '<li><b>'+escHtml(l.time||'')+'</b> '+escHtml(l.userName||'')+'｜'+escHtml(l.action||'')
              +(l.detail?' — '+escHtml(l.detail):'')+'</li>';
          }).join('')+'</ul>'
        : '<p style="font-size:12px;color:#888;margin:8px 0 0">無操作時間軸。</p>';
      const decided = o.status==='approved' || o.status==='rejected';
      const decidedName = decided ? (o.decidedByName || o.decidedBy || '—') : '—';
      const decidedAt = decided ? (o.decidedAt || '—') : '—';
      return '<tr>'
        +'<td><b>'+escHtml(o.id)+'</b></td>'
        +'<td style="white-space:nowrap;font-size:12px">'+escHtml(o.createdAt||'')+'</td>'
        +'<td style="font-size:12px;line-height:1.5">'+itemsHtml+remarkHtml+'</td>'
        +'<td>'+escHtml(String(totalQty))+(items.length>1?' <span style="color:#90a4ae;font-size:11px">('+items.length+'行)</span>':'')+'</td>'
        +'<td>'+escHtml(o.toStore)+'</td>'
        +'<td>'+escHtml(o.fromStore)+'</td>'
        +'<td>'+escHtml(o.createdByName||'')+'</td>'
        +'<td>'+transferStatusLabel(o.status)+'</td>'
        +'<td>'+escHtml(decidedName)+'</td>'
        +'<td style="white-space:nowrap;font-size:12px">'+escHtml(decidedAt)+'</td>'
        +'<td><button type="button" class="btn sm gray" data-action="toggle-transfer-timeline" data-tid="'+escHtml(String(o.id))+'">'+(expanded?'收合':'時間軸')+'</button></td>'
        +'</tr>'
        +(expanded?'<tr><td colspan="'+colCount+'" style="background:#fafafa">'+logHtml+'</td></tr>':'');
    }).join('');
  return '<div class="card">'
    +'<h2>📋 調動記錄</h2>'
    +'<p style="font-size:13px;color:#666;margin:0 0 10px;line-height:1.55">所有已登入人員可查看全部調動單與操作時間軸（申請／通過／拒絕）。</p>'
    +'<div class="filters"><button type="button" class="btn gray sm" data-call="refreshTransferOrders">重新整理</button></div>'
    +'<p style="font-size:12px;color:#888;margin:8px 0 0">共 '+orders.length+' 筆</p>'
    +'</div>'
    +'<div class="card"><div class="table-wrap"><table>'+head+body+'</table></div></div>';
}
function vTransferStockLog(){
  if(!currentUser){
    return '<div class="card"><h2>📝 庫存校正記錄</h2><p>請先登入。</p></div>';
  }
  if(!apiEnabled){
    return '<div class="card"><h2>📝 庫存校正記錄</h2><p style="color:#c62828">需要連接 MongoDB 雲端。</p></div>';
  }
  if(!transferAdjCache && !transferAdjLoading){
    loadTransferAdjustments(true).then(function(){ render(); }).catch(function(){ render(); });
    return '<div class="card"><h2>📝 庫存校正記錄</h2><p style="color:#888">正在載入…</p></div>';
  }
  if(transferAdjLoading && !transferAdjCache){
    return '<div class="card"><h2>📝 庫存校正記錄</h2><p style="color:#888">正在載入…</p></div>';
  }
  const rows = transferAdjCache || [];
  const head = '<tr><th>時間</th><th>類型</th><th>操作人</th><th>商品</th><th>尺碼</th><th>變更明細</th></tr>';
  const body = !rows.length
    ? '<tr><td colspan="6" style="color:#888;text-align:center">尚無庫存校正記錄。</td></tr>'
    : rows.map(function(a){
      const storeKeys = {};
      TRANSFER_STORES_FE.forEach(function(s){ storeKeys[s] = true; });
      if(a.before && typeof a.before==='object') Object.keys(a.before).forEach(function(s){ storeKeys[s] = true; });
      if(a.after && typeof a.after==='object') Object.keys(a.after).forEach(function(s){ storeKeys[s] = true; });
      const detail = Object.keys(storeKeys).map(function(s){
        const b = a.before && a.before[s]!=null ? a.before[s] : '—';
        const n = a.after && a.after[s]!=null ? a.after[s] : '—';
        if(String(b)===String(n)) return '';
        return '<b>'+escHtml(s)+' '+escHtml(String(b))+'→'+escHtml(String(n))+'</b>';
      }).filter(Boolean).join(' ｜ ') || '—';
      const typ = a.reason || a.type || '庫存校正';
      const typExtra = a.poNo ? ('｜'+a.poNo+(a.waybill?'／'+a.waybill:'')) : (a.posOrderNo ? ('｜'+a.posOrderNo) : '');
      return '<tr>'
        +'<td style="white-space:nowrap;font-size:12px">'+escHtml(a.createdAt||'')+'</td>'
        +'<td style="font-size:12px">'+escHtml(typ+typExtra)+'</td>'
        +'<td>'+escHtml(a.createdByName||a.createdBy||'')+'</td>'
        +'<td><b>'+escHtml(transferRefModel(a.productId))+'</b> '+escHtml(a.productName||'')+'</td>'
        +'<td>'+escHtml(a.size||'')+'</td>'
        +'<td style="font-size:12px;line-height:1.55">'+detail+'</td>'
        +'</tr>';
    }).join('');
  return '<div class="card">'
    +'<h2>📝 庫存校正記錄</h2>'
    +'<p style="font-size:13px;color:#666;margin:0 0 10px;line-height:1.55">手改庫存、<b>POS 銷售</b> 出庫、<b>POS 退貨</b> 回庫與 <b>POS 換貨</b>（回庫／出庫）痕跡：誰、何時、各店舊→新。所有已登入可查看。</p>'
    +'<div class="filters"><button type="button" class="btn gray sm" data-call="refreshTransferAdjustments">重新整理</button></div>'
    +'<p style="font-size:12px;color:#888;margin:8px 0 0">共 '+rows.length+' 筆</p>'
    +'</div>'
    +'<div class="card"><div class="table-wrap"><table>'+head+body+'</table></div></div>';
}

/* ═══════════ 個人設置（更改密碼） ═══════════ */
function vPersonalSettings(){
  if(!currentUser){
    return '<div class="card"><h2>⚙️ 個人設置</h2><p>請先登入。</p></div>';
  }
  const u = currentUser;
  const account = u.phone || u.login || u.id || '—';
  const units = (typeof userUnits==='function' ? userUnits(u) : (u.units||[])).join('、') || '—';
  // 與後端 canCreateEmployee 對齊：系統管理員／經理／主管
  const showDriveExport = !!(canCreateEmployee());
  return `<div class="card">
    <h2>⚙️ 個人設置</h2>
    <div class="table-wrap" style="margin-bottom:16px">
      <table>
        <tr><th style="width:120px">登入帳號</th><td>${escHtml(account)}</td></tr>
        <tr><th>姓名</th><td>${escHtml(u.name||'—')}</td></tr>
        <tr><th>身份</th><td>${escHtml(u.identity||'—')}</td></tr>
        <tr><th>職位</th><td>${escHtml((u.login==='admin'||u.id==='adm')?'—':(u.position||'—'))}</td></tr>
        <tr><th>地區／單位</th><td>${escHtml(units)}</td></tr>
      </table>
    </div>
  </div>
  <div class="card">
    <h2>🔑 更改密碼</h2>
    <p style="font-size:13px;color:#666;margin-bottom:10px">更改後請用新密碼登入。員工初始密碼多為電話末四位，建議首次登入後修改。</p>
    <label>目前密碼</label>
    <input type="password" id="set-pw-current" autocomplete="current-password" placeholder="輸入目前密碼">
    <label>新密碼</label>
    <input type="password" id="set-pw-new" autocomplete="new-password" placeholder="至少 4 個字元">
    <label>確認新密碼</label>
    <input type="password" id="set-pw-confirm" autocomplete="new-password" placeholder="再輸入一次新密碼">
    <div class="actions" style="margin-top:12px">
      <button type="button" class="btn" onclick="submitChangePassword()">儲存新密碼</button>
    </div>
  </div>`
  + (showDriveExport
    ? `<div class="card">
    <h2>☁ Google Drive 匯出</h2>
    <p style="font-size:13px;color:#666;margin:0 0 10px;line-height:1.55">將目前系統的用戶公開資料（不含密碼）寫入 Drive 的 <b>users.json</b>。<br>
    若出現 400／配額錯誤：請在 Railway 新增變數 <code>GOOGLE_DRIVE_USERS_FILE_ID</code>＝檔案 ID（網址 <code>/d/</code> 與 <code>/view</code> 中間那串），再重試。</p>
    <div class="actions">
      <button type="button" class="btn green sm" data-call="exportUsersToGoogleDrive">匯出用戶到 Drive</button>
    </div>
  </div>`
    : '');
}
async function exportUsersToGoogleDrive(){
  if(!currentUser){ alert2('請先登入。'); return; }
  if(!requireCloud('匯出用戶到 Drive')) return;
  if(!confirm('確定將用戶資料匯出到 Google Drive（users.json）？')) return;
  try{
    const data = await apiFetch('/api/drive/export-users', { method:'POST' });
    alert2('已匯出 '+(data.count!=null?data.count:'')+' 名用戶到 Drive（'+(data.fileName||'users.json')+'）。');
  }catch(e){
    alert2('匯出失敗：'+(e.message||e));
  }
}
async function submitChangePassword(){
  if(!currentUser){ alert2('請先登入。'); return; }
  if(!requireCloud('更改密碼')) return;
  const currentPw = ((document.getElementById('set-pw-current')||{}).value||'');
  const newPw = ((document.getElementById('set-pw-new')||{}).value||'');
  const confirmPw = ((document.getElementById('set-pw-confirm')||{}).value||'');
  if(!currentPw){ alert2('請輸入目前密碼。'); return; }
  if(newPw.length < 4){ alert2('新密碼至少 4 個字元。'); return; }
  if(newPw !== confirmPw){ alert2('兩次輸入的新密碼不一致。'); return; }
  if(newPw === currentPw){ alert2('新密碼不可與目前密碼相同。'); return; }
  try{
    await apiFetch('/api/auth/change-password', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ currentPw, newPw, confirmPw })
    });
    const local = users.find(function(x){ return x && x.id === currentUser.id; });
    if(local){ local.pw = newPw; saveUsersLocal(); }
    try{ addModuleLog('push','更改密碼', currentUser.login || currentUser.id || ''); }catch(e){}
    ['set-pw-current','set-pw-new','set-pw-confirm'].forEach(function(id){
      const el = document.getElementById(id); if(el) el.value = '';
    });
    alert2('密碼已更新。下次請用新密碼登入。');
  }catch(e){ alert2('更改失敗：'+(e.message||e)); }
}

var systemSettingsState = { loaded: false, loading: false, holidays: [], shiftPeriods: [], memberDiscounts: null, canEdit: false, error: '', today: null };

async function loadSystemSettings(force){
  if(systemSettingsState.loading) return systemSettingsState;
  if(systemSettingsState.loaded && !force) return systemSettingsState;
  systemSettingsState.loading = true;
  systemSettingsState.error = '';
  try{
    const res = await apiFetch('/api/system/settings');
    systemSettingsState.holidays = (res && res.settings && res.settings.holidays) || [];
    systemSettingsState.shiftPeriods = (res && res.settings && res.settings.shiftPeriods) || [];
    systemSettingsState.memberDiscounts = (res && res.settings && res.settings.memberDiscounts) || (res && res.memberDiscounts) || null;
    systemSettingsState.canEdit = !!(res && res.canEdit);
    systemSettingsState.today = (res && res.today) || null;
    systemSettingsState.loaded = true;
  }catch(e){
    systemSettingsState.error = (e && e.message) || String(e);
    systemSettingsState.loaded = true;
  }finally{
    systemSettingsState.loading = false;
  }
  return systemSettingsState;
}

function holidayWeekdayLabel(ymd){
  const p = String(ymd||'').split('-');
  if(p.length !== 3) return '';
  const d = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2])));
  const names = ['日','一','二','三','四','五','六'];
  return '星期' + names[d.getUTCDay()];
}

function vSystemSettings(){
  if(!currentUser){
    return '<div class="card"><h2>⚙️ 設置</h2><p>請先登入。</p></div>';
  }
  if(!systemSettingsState.loaded && !systemSettingsState.loading){
    loadSystemSettings().then(function(){ if(typeof render==='function') render(); });
  }
  const rows = systemSettingsState.holidays || [];
  const canEdit = !!systemSettingsState.canEdit;
  const today = systemSettingsState.today || {};
  const editHtml = canEdit
    ? ('<div class="actions" style="margin:12px 0 0;display:flex;flex-wrap:wrap;gap:8px;align-items:end">'
      +'<div><label>日期</label><input type="date" id="sys-holiday-date"></div>'
      +'<div style="flex:1;min-width:160px"><label>名稱（選填）</label><input type="text" id="sys-holiday-name" placeholder="例如 國慶日"></div>'
      +'<button type="button" class="btn sm" data-call="addSystemHoliday">加入紅日</button>'
      +'</div>')
    : '<p style="font-size:13px;color:#666">只有管理員／主管可新增或刪除紅日。</p>';
  return `<div class="card">
    <h2>⚙️ 系統設置</h2>
    <p style="font-size:13px;color:#666;line-height:1.6;margin:0 0 8px">此處設定全系統共用內容。紅日會影響<strong>長者會員</strong>折扣：平日 75 折，星期六日及紅日 85 折。</p>
    <p style="font-size:13px;color:#666;margin:0">今日（香港）：${escHtml(today.date||'—')}　${today.isWeekend||today.isRedDay?'紅日／週末':'平日'}　長者折扣 ${escHtml(today.fold||'—')}</p>
  </div>
  <div class="card">
    <h2>📅 紅日假期</h2>
    ${systemSettingsState.loading ? '<p>載入中…</p>' : ''}
    ${systemSettingsState.error ? '<p style="color:#c00">'+escHtml(systemSettingsState.error)+'</p>' : ''}
    ${rows.length
      ? '<div class="table-wrap"><table><tr><th>日期</th><th>星期</th><th>名稱</th>'+(canEdit?'<th></th>':'')+'</tr>'
        + rows.map(function(h){
          return '<tr><td>'+escHtml(h.date)+'</td><td>'+escHtml(holidayWeekdayLabel(h.date))+'</td><td>'+escHtml(h.name||'—')+'</td>'
            + (canEdit ? '<td><button type="button" class="btn gray sm" data-call="removeSystemHoliday" data-arg0="'+escHtml(h.date)+'">刪除</button></td>' : '')
            + '</tr>';
        }).join('')
        + '</table></div>'
      : '<p style="color:#888">尚未設定紅日。加入後，該日會按週末／紅日折扣計算。</p>'}
    ${editHtml}
  </div>`;
}

function discountRateInput(id, label, value){
  const shown = value==null ? '' : String(Math.round(Number(value)*1000)/10);
  return '<label style="display:flex;flex-direction:column;gap:4px;font-size:13px">'+escHtml(label)
    +'<input id="'+id+'" type="number" min="10" max="100" step="0.1" value="'+escHtml(shown)+'" style="width:120px"> <span style="font-size:12px;color:#78909c">填 85 代表 85 折</span></label>';
}
function vSystemDiscounts(){
  if(!currentUser) return '<div class="card"><h2>折扣設置</h2><p>請先登入。</p></div>';
  if(!systemSettingsState.loaded && !systemSettingsState.loading){
    loadSystemSettings().then(function(){ if(currentView==='systemDiscounts') render(); });
  }
  const d = systemSettingsState.memberDiscounts || { normal:0.95, vip:0.85, coach:0.85, senior:0.75, seniorRed:0.85, birthday:0.75 };
  const canEdit = !!systemSettingsState.canEdit;
  return '<div class="card"><h2>折扣設置</h2>'
    +'<p style="font-size:13px;color:#666;line-height:1.6">按會員類別設定結帳折扣。商品若已填折實價，結帳會取折實價與此折扣中較低的一個。新會員維持原價。</p>'
    +(canEdit
      ? '<div style="display:grid;gap:10px;margin-top:12px">'
        +discountRateInput('disc-normal','普通會員',d.normal)
        +discountRateInput('disc-vip','尊貴會員',d.vip)
        +discountRateInput('disc-coach','教練會員',d.coach)
        +discountRateInput('disc-senior','長者會員（平日）',d.senior)
        +discountRateInput('disc-senior-red','長者會員（星期六日／紅日）',d.seniorRed)
        +discountRateInput('disc-birthday','生日優惠',d.birthday)
        +'<div class="actions"><button type="button" class="btn" data-call="saveMemberDiscounts">儲存折扣</button></div></div>'
      : '<p>只有管理員／主管可修改折扣。</p>')
    +'</div>';
}
function readDiscountInput(id){
  const raw = Number((document.getElementById(id)||{}).value);
  if(!Number.isFinite(raw) || raw<10 || raw>100) return null;
  return Math.round(raw * 10) / 1000;
}
async function saveMemberDiscounts(){
  if(!systemSettingsState.canEdit){ alert2('只有管理員／主管可修改折扣。'); return; }
  const memberDiscounts = {
    normal: readDiscountInput('disc-normal'),
    vip: readDiscountInput('disc-vip'),
    coach: readDiscountInput('disc-coach'),
    senior: readDiscountInput('disc-senior'),
    seniorRed: readDiscountInput('disc-senior-red'),
    birthday: readDiscountInput('disc-birthday')
  };
  if(Object.keys(memberDiscounts).some(function(k){ return memberDiscounts[k]==null; })){
    alert2('折扣須介於 10 到 100（10 折到原價）。');
    return;
  }
  try{
    const data = await apiFetch('/api/system/settings', {
      method:'PUT',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ memberDiscounts: memberDiscounts })
    });
    systemSettingsState.memberDiscounts = (data.settings && data.settings.memberDiscounts) || memberDiscounts;
    alert2('折扣已更新。');
    render();
  }catch(e){
    alert2('儲存失敗：'+(e.message||e));
  }
}
var systemPromotionsState = { loaded: false, loading: false, promotions: [], canEdit: false, levels: [], error: '' };

async function loadSystemPromotions(force){
  if(systemPromotionsState.loading) return systemPromotionsState;
  if(systemPromotionsState.loaded && !force) return systemPromotionsState;
  systemPromotionsState.loading = true;
  systemPromotionsState.error = '';
  try{
    const res = await apiFetch('/api/promotions');
    systemPromotionsState.promotions = (res && res.promotions) || [];
    systemPromotionsState.canEdit = !!(res && res.canEdit);
    systemPromotionsState.levels = (res && res.levels) || [];
    systemPromotionsState.loaded = true;
  }catch(e){
    systemPromotionsState.error = (e && e.message) || String(e);
    systemPromotionsState.loaded = true;
  }finally{
    systemPromotionsState.loading = false;
  }
  return systemPromotionsState;
}

function vSystemPromotions(){
  if(!currentUser) return '<div class="card"><h2>優惠活動</h2><p>請先登入。</p></div>';
  if(!systemPromotionsState.loaded && !systemPromotionsState.loading){
    loadSystemPromotions().then(function(){ if(currentView==='systemPromotions') render(); });
  }
  const rows = systemPromotionsState.promotions || [];
  const canEdit = !!systemPromotionsState.canEdit;
  const body = !rows.length
    ? '<tr><td colspan="7" style="color:#888;text-align:center">尚未建立優惠活動。</td></tr>'
    : rows.map(function(p){
      return '<tr>'
        +'<td><b>'+escHtml(p.name||'')+'</b><div style="font-size:11px;color:#78909c">'+escHtml(p.id||'')+'</div></td>'
        +'<td style="font-size:12px">'+escHtml(promotionConditionLabel(p.condition))+'<br>'+escHtml(promotionTypeLabel(p.type))+'</td>'
        +'<td>'+escHtml((p.startDate||'')+' ~ '+(p.endDate||''))+'</td>'
        +'<td>'+escHtml((p.buyQty||0)+' 件／最少 '+(p.minDistinct||0)+' 款 → $'+(p.fixedTotal!=null?p.fixedTotal:''))+'</td>'
        +'<td>'+escHtml((p.memberLevels||[]).join('、')||'全部等級')+'</td>'
        +'<td>'+(p.active===false?'<span style="color:#c62828">停用</span>':'<span style="color:#2e7d32">啟用</span>')+'</td>'
        +'<td style="white-space:nowrap">'
        +(canEdit
          ? '<button type="button" class="btn sm gray" data-call="openPromotionEditor" data-arg0="'+escHtml(p.id)+'">編輯</button> '
            +'<button type="button" class="btn sm red" data-call="deletePromotionRow" data-arg0="'+escHtml(p.id)+'">刪除</button>'
          : '—')
        +'</td></tr>';
    }).join('');
  return '<div class="card"><h2>優惠活動</h2>'
    +'<p style="font-size:13px;color:#666;line-height:1.6">編輯時可選優惠條件與類型。目前結帳已支援：<b>商品群組達數量</b>＋<b>套裝固定價</b>。其他組合可先建檔，儲存時會提示尚未支援。</p>'
    +(canEdit ? '<div class="actions"><button type="button" class="btn" data-call="openPromotionEditor" data-arg0="">新增優惠活動</button></div>' : '<p style="font-size:13px;color:#666">只有管理員／主管可編輯。</p>')
    +(systemPromotionsState.loading ? '<p>載入中…</p>' : '')
    +(systemPromotionsState.error ? '<p style="color:#c00">'+escHtml(systemPromotionsState.error)+'</p>' : '')
    +'</div><div class="card"><div class="table-wrap"><table>'
    +'<tr><th>名稱</th><th>條件／類型</th><th>期間</th><th>條件設定</th><th>會員</th><th>狀態</th><th></th></tr>'
    +body+'</table></div></div>';
}

function promotionConditionLabel(v){
  if(v==='product_group_amount') return '(購物金額優惠) 在商品群組購買達到指定金額';
  return '(商品優惠) 在商品群組購買達到指定數量';
}
function promotionTypeLabel(v){
  if(v==='deduct_amount') return '(金額) 扣減指定金額';
  if(v==='percent_discount') return '(金額) 指定百分比折扣';
  if(v==='gift_product') return '(贈品) 獲贈指定商品';
  if(v==='per_item_deduct') return '(金額) 每件商品扣減指定金額';
  return '(捆綁優惠) 以指定金額購買群組商品';
}
function syncPromotionDetailFields(){
  const condition = ((document.getElementById('promo-condition')||{}).value||'product_group_qty');
  const type = ((document.getElementById('promo-type')||{}).value||'bundle_fixed');
  const qtyBox = document.getElementById('promo-qty-fields');
  const amountBox = document.getElementById('promo-amount-fields');
  const fixedBox = document.getElementById('promo-fixed-fields');
  const note = document.getElementById('promo-support-note');
  if(qtyBox) qtyBox.style.display = condition==='product_group_qty' ? '' : 'none';
  if(amountBox) amountBox.style.display = condition==='product_group_amount' ? '' : 'none';
  if(fixedBox) fixedBox.style.display = type==='bundle_fixed' ? '' : 'none';
  if(note){
    const ok = condition==='product_group_qty' && type==='bundle_fixed';
    note.style.display = ok ? 'none' : '';
    note.textContent = ok ? '' : '目前結帳只支援「達到指定數量」＋「以指定金額購買群組商品」。其他組合暫不能儲存。';
  }
}

async function openPromotionEditor(id){
  id = String(id||'');
  if(!systemPromotionsState.canEdit){ alert2('只有管理員／主管可編輯。'); return; }
  await loadTransferProducts(false).catch(function(){});
  const existing = (systemPromotionsState.promotions||[]).find(function(p){ return p.id===id; }) || null;
  const levels = systemPromotionsState.levels.length
    ? systemPromotionsState.levels
    : [{id:'新會員'},{id:'普通會員'},{id:'尊貴會員'},{id:'教練會員'},{id:'長者會員'}];
  const selected = {};
  (existing && existing.memberLevels || ['新會員','普通會員','尊貴會員','教練會員']).forEach(function(lv){ selected[lv]=true; });
  const picked = {};
  (existing && existing.productIds || []).forEach(function(pid){ picked[pid]=true; });
  const products = transferProductsCache || [];
  const levelChecks = levels.map(function(lv){
    const lid = lv.id || lv;
    return '<label style="display:inline-flex;gap:6px;align-items:center;margin:0 12px 8px 0">'
      +'<input type="checkbox" class="promo-level" value="'+escHtml(lid)+'"'+(selected[lid]?' checked':'')+'> '+escHtml(lv.label||lid)+'</label>';
  }).join('');
  const productChecks = products.slice(0, 400).map(function(p){
    const pid = String(p._id || p.id || '');
    const label = (p.id||pid)+' '+(p.name||'')+(p.color?'｜'+p.color:'');
    return '<label style="display:block;font-size:12px;margin:0 0 4px">'
      +'<input type="checkbox" class="promo-product" value="'+escHtml(pid)+'"'+(picked[pid]?' checked':'')+'> '
      +escHtml(label)+'</label>';
  }).join('') || '<p style="color:#888">尚未載入貨品，請先到貨品調動載入貨品。</p>';
  const condition = (existing && existing.condition) || 'product_group_qty';
  const type = (existing && existing.type) || 'bundle_fixed';
  showModal(
    '<h3>'+(existing?'編輯優惠活動':'新增優惠活動')+'</h3>'
    +'<label>名稱</label><input id="promo-name" value="'+escHtml(existing&&existing.name||'')+'">'
    +'<label>開始日期</label><input id="promo-start" type="date" value="'+escHtml(existing&&existing.startDate||'')+'">'
    +'<label>結束日期</label><input id="promo-end" type="date" value="'+escHtml(existing&&existing.endDate||'')+'">'
    +'<label>可與其他優惠同時使用</label><select id="promo-stack"><option value="0"'+(existing&&existing.stackable?'':' selected')+'>否</option><option value="1"'+(existing&&existing.stackable?' selected':'')+'>是</option></select>'
    +'<label>啟用</label><select id="promo-active"><option value="1"'+(existing&&existing.active===false?'':' selected')+'>是</option><option value="0"'+(existing&&existing.active===false?' selected':'')+'>否</option></select>'
    +'<label>適用會員等級</label><div>'+levelChecks+'</div>'
    +'<hr style="border:none;border-top:1px solid #eceff1;margin:14px 0">'
    +'<label>優惠條件 *</label><select id="promo-condition" onchange="syncPromotionDetailFields()">'
    +'<option value="product_group_qty"'+(condition==='product_group_qty'?' selected':'')+'>(商品優惠) 在商品群組購買達到指定數量</option>'
    +'<option value="product_group_amount"'+(condition==='product_group_amount'?' selected':'')+'>(購物金額優惠) 在商品群組購買達到指定金額</option>'
    +'</select>'
    +'<label>優惠類型 *</label><select id="promo-type" onchange="syncPromotionDetailFields()">'
    +'<option value="deduct_amount"'+(type==='deduct_amount'?' selected':'')+'>(金額) 扣減指定金額</option>'
    +'<option value="percent_discount"'+(type==='percent_discount'?' selected':'')+'>(金額) 指定百分比折扣</option>'
    +'<option value="bundle_fixed"'+(type==='bundle_fixed'?' selected':'')+'>(捆綁優惠) 以指定金額購買群組商品</option>'
    +'<option value="gift_product"'+(type==='gift_product'?' selected':'')+'>(贈品) 獲贈指定商品</option>'
    +'<option value="per_item_deduct"'+(type==='per_item_deduct'?' selected':'')+'>(金額) 每件商品扣減指定金額</option>'
    +'</select>'
    +'<label>優惠條件自動遞增 *</label><select id="promo-auto"><option value="0"'+(existing&&existing.autoIncrement?'':' selected')+'>否</option><option value="1"'+(existing&&existing.autoIncrement?' selected':'')+'>是</option></select>'
    +'<p id="promo-support-note" style="display:none;font-size:12px;color:#c62828;margin:8px 0 0"></p>'
    +'<div id="promo-qty-fields">'
    +'<label>購買數量</label><input id="promo-buy-qty" type="number" min="1" step="1" value="'+escHtml(String(existing&&existing.buyQty||3))+'">'
    +'<label>最少購買不同產品數量</label><input id="promo-min-distinct" type="number" min="1" step="1" value="'+escHtml(String(existing&&existing.minDistinct||3))+'">'
    +'</div>'
    +'<div id="promo-amount-fields" style="display:none">'
    +'<label>達到指定金額</label><input id="promo-min-amount" type="number" min="0" step="0.01" value="'+escHtml(String(existing&&existing.minAmount!=null?existing.minAmount:0))+'">'
    +'</div>'
    +'<div id="promo-fixed-fields">'
    +'<label>以此總金額購買（套裝價）</label><input id="promo-fixed" type="number" min="0" step="0.01" value="'+escHtml(String(existing&&existing.fixedTotal!=null?existing.fixedTotal:350))+'">'
    +'</div>'
    +'<label>指定商品群組</label><select id="promo-group" disabled><option>商品</option></select>'
    +'<label>指定商品（貨品主檔）</label>'
    +'<input type="text" id="promo-product-kw" placeholder="篩選編號／名稱" oninput="filterPromotionProductList(this.value)">'
    +'<div id="promo-product-list" style="max-height:220px;overflow:auto;border:1px solid #e0e0e0;border-radius:8px;padding:8px;margin-top:6px">'+productChecks+'</div>'
    +'<div class="actions">'
    +'<button type="button" class="btn gray sm" data-action="close-modal">取消</button>'
    +'<button type="button" class="btn green" data-call="savePromotionEditor" data-arg0="'+escHtml(id)+'">儲存</button>'
    +'</div>',
    { closeOnBackdrop: false }
  );
  syncPromotionDetailFields();
}

function filterPromotionProductList(kw){
  kw = String(kw||'').trim().toLowerCase();
  document.querySelectorAll('#promo-product-list label').forEach(function(lab){
    const t = (lab.textContent||'').toLowerCase();
    lab.style.display = !kw || t.indexOf(kw)>=0 ? '' : 'none';
  });
}

async function savePromotionEditor(id){
  id = String(id||'');
  const name = ((document.getElementById('promo-name')||{}).value||'').trim();
  const startDate = ((document.getElementById('promo-start')||{}).value||'').trim();
  const endDate = ((document.getElementById('promo-end')||{}).value||'').trim();
  const condition = ((document.getElementById('promo-condition')||{}).value||'').trim();
  const type = ((document.getElementById('promo-type')||{}).value||'').trim();
  const buyQty = Number((document.getElementById('promo-buy-qty')||{}).value);
  const minDistinct = Number((document.getElementById('promo-min-distinct')||{}).value);
  const fixedTotal = Number((document.getElementById('promo-fixed')||{}).value);
  const minAmount = Number((document.getElementById('promo-min-amount')||{}).value);
  const memberLevels = [];
  document.querySelectorAll('.promo-level:checked').forEach(function(el){ memberLevels.push(el.value); });
  const productIds = [];
  const productLabels = [];
  document.querySelectorAll('.promo-product:checked').forEach(function(el){
    productIds.push(el.value);
    productLabels.push((el.parentNode && el.parentNode.textContent || '').trim());
  });
  if(condition!=='product_group_qty' || type!=='bundle_fixed'){
    alert2('目前只支援「在商品群組購買達到指定數量」＋「以指定金額購買群組商品」。');
    return;
  }
  const body = {
    name: name,
    startDate: startDate,
    endDate: endDate,
    stackable: ((document.getElementById('promo-stack')||{}).value)==='1',
    active: ((document.getElementById('promo-active')||{}).value)!=='0',
    platforms: ['POS'],
    memberLevels: memberLevels,
    condition: condition,
    type: type,
    buyQty: buyQty,
    minDistinct: minDistinct,
    fixedTotal: fixedTotal,
    minAmount: minAmount,
    autoIncrement: ((document.getElementById('promo-auto')||{}).value)==='1',
    productIds: productIds,
    productLabels: productLabels
  };
  try{
    if(id){
      await apiFetch('/api/promotions/'+encodeURIComponent(id), { method:'PUT', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
    }else{
      await apiFetch('/api/promotions', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
    }
    closeModal();
    await loadSystemPromotions(true);
    render();
    alert2('已儲存優惠活動。');
  }catch(e){
    alert2('儲存失敗：'+(e.message||e));
  }
}

async function deletePromotionRow(id){
  id = String(id||'');
  if(!systemPromotionsState.canEdit) return;
  if(!confirm('確定刪除此優惠活動？')) return;
  try{
    await apiFetch('/api/promotions/'+encodeURIComponent(id), { method:'DELETE' });
    await loadSystemPromotions(true);
    render();
  }catch(e){
    alert2('刪除失敗：'+(e.message||e));
  }
}

function vSystemShiftPeriods(){
  if(!currentUser){
    return '<div class="card"><h2>時間段設置</h2><p>請先登入。</p></div>';
  }
  if(!canEditRoster()){
    return '<div class="card"><h2>時間段設置</h2><p>只有經理、主管或系統管理員可以設定更表時間段。</p></div>';
  }
  return shiftPeriodCard();
}
function shiftPeriodCard(){
  if(!canEditRoster()) return '';
  if(!systemSettingsState.loaded && !systemSettingsState.loading){
    loadSystemSettings().then(function(){ if(currentView==='systemShiftPeriods') render(); });
  }
  const rows = (systemSettingsState.shiftPeriods || []).map(function(item){
    const label = String(item.label || '');
    return '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #eee"><span>'+escHtml(label)+'</span>'
      +'<button type="button" class="btn gray sm" data-call="removeShiftPeriod" data-arg0="'+escHtml(label)+'">移除</button></div>';
  }).join('');
  return '<div class="card"><h2>更表時間段</h2>'
    +'<p class="clock-note">這裡加入的時間段，編更時可以選擇。全公司共用。</p>'
    +(systemSettingsState.loaded ? '' : '<p class="clock-note">載入中…</p>')
    +'<div class="shift-add"><input id="shift-start" type="time" aria-label="開始時間"><span>至</span><input id="shift-end" type="time" aria-label="結束時間">'
    +'<button type="button" class="btn sm" data-call="addShiftPeriod">加入</button></div>'
    +(rows || '<p class="clock-note">尚未加入時間段。</p>')
    +'</div>';
}
async function saveShiftPeriods(periods){
  const data = await apiFetch('/api/system/settings', {
    method:'PUT',
    headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ shiftPeriods: periods }),
  });
  systemSettingsState.holidays = Array.isArray(data.settings && data.settings.holidays) ? data.settings.holidays : systemSettingsState.holidays;
  systemSettingsState.shiftPeriods = Array.isArray(data.settings && data.settings.shiftPeriods) ? data.settings.shiftPeriods : periods;
  systemSettingsState.canEdit = !!data.canEdit;
  systemSettingsState.loaded = true;
  systemSettingsState.loading = false;
  systemSettingsState.error = '';
  if(currentView==='systemShiftPeriods') render();
}
async function addShiftPeriod(){
  const start = String((document.getElementById('shift-start') || {}).value || '').trim().slice(0, 5);
  const end = String((document.getElementById('shift-end') || {}).value || '').trim().slice(0, 5);
  if(!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)){
    alert2('請選擇開始和結束時間。');
    return;
  }
  if(start === end){
    alert2('開始和結束時間不能相同。');
    return;
  }
  const label = start + '-' + end;
  const periods = (systemSettingsState.shiftPeriods || []).map(function(item){ return { label: item.label }; });
  if(periods.some(function(item){ return item.label === label; })){
    alert2('這個時間段已經有了。');
    return;
  }
  if(periods.length >= 40){
    alert2('時間段最多 40 個。');
    return;
  }
  periods.push({ label: label });
  try{
    await saveShiftPeriods(periods);
  }catch(e){
    alert2(String(e.message || e));
  }
}
async function removeShiftPeriod(label){
  const periods = (systemSettingsState.shiftPeriods || [])
    .filter(function(item){ return item.label !== String(label || ''); })
    .map(function(item){ return { label: item.label }; });
  try{
    await saveShiftPeriods(periods);
  }catch(e){
    alert2(String(e.message || e));
  }
}
async function addSystemHoliday(){
  if(!systemSettingsState.canEdit){ alert2('只有管理員／主管可修改紅日。'); return; }
  const date = ((document.getElementById('sys-holiday-date')||{}).value||'').trim();
  const name = ((document.getElementById('sys-holiday-name')||{}).value||'').trim();
  if(!date){ alert2('請選擇日期。'); return; }
  const holidays = (systemSettingsState.holidays||[]).filter(function(h){ return h.date !== date; });
  holidays.push({ date, name });
  try{
    const res = await apiFetch('/api/system/settings', {
      method:'PUT',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ holidays })
    });
    systemSettingsState.holidays = (res && res.settings && res.settings.holidays) || holidays;
    systemSettingsState.canEdit = !!(res && res.canEdit);
    systemSettingsState.today = (res && res.today) || systemSettingsState.today;
    systemSettingsState.loaded = true;
    render();
  }catch(e){ alert2('儲存失敗：'+(e.message||e)); }
}

async function removeSystemHoliday(date){
  if(!systemSettingsState.canEdit){ alert2('只有管理員／主管可修改紅日。'); return; }
  if(!confirm('確定刪除 '+date+' 的紅日？')) return;
  const holidays = (systemSettingsState.holidays||[]).filter(function(h){ return h.date !== date; });
  try{
    const res = await apiFetch('/api/system/settings', {
      method:'PUT',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ holidays })
    });
    systemSettingsState.holidays = (res && res.settings && res.settings.holidays) || holidays;
    systemSettingsState.canEdit = !!(res && res.canEdit);
    systemSettingsState.today = (res && res.today) || systemSettingsState.today;
    systemSettingsState.loaded = true;
    render();
  }catch(e){ alert2('刪除失敗：'+(e.message||e)); }
}

/* ═══════════ 創建員工（電話 = 主鍵／登入） ═══════════ */
function passwordFromLogin(login){
  const phone = normalizePhone(login);
  if(phone) return passwordFromPhone(phone);
  const s = String(login||'');
  return s.length>=4 ? s.slice(-4) : '';
}
function staffListRowsHtml(){
  ensureAdminUser();
  return users.map(function(u){
    const sys = u.login==='admin' ? ' <span class="tag dept">系統帳</span>' : '';
    const units = userUnits(u);
    const phone = normalizePhone(u.phone) || normalizePhone(u.id) || '';
    const account = phone || u.login || u.id || '';
    const need = userNeedsPhoneBind(u);
    let actions = '—';
    if(u.login!=='admin' && canCreateEmployee()){
      if(need){
        actions = '<button class="btn sm" data-call="promptAssignPhone" data-arg0="'+escHtml(String(u.id))+'">補登電話</button>';
      } else if(phone){
        actions = '<button class="btn sm gray" data-call="promptChangePhone" data-arg0="'+escHtml(String(phone))+'">更換電話</button>';
      }
    }
    return '<tr>'+
      '<td>'+escHtml(account)+sys+(need?' <span class="tag s-fix">待補電話</span>':'')+'</td>'+
      '<td>'+escHtml(u.name||'')+'</td>'+
      '<td>'+escHtml(u.identity||'')+'</td>'+
      '<td>'+escHtml((u.login==='admin'||u.id==='adm')?'—':(u.position||''))+'</td>'+
      '<td>'+escHtml(units.length?units.join('、'):'—')+'</td>'+
      '<td>'+(u.active===false?'停用':'啟用')+'</td>'+
      '<td>'+actions+'</td>'+
      '</tr>';
  }).join('');
}
function vCreateStaff(){
  if(!canCreateEmployee()){
    return '<div class="card"><h2>👤 創建員工</h2><p>只有經理／主管／系統管理員可以創建員工。</p></div>';
  }
  const regionChecks = STAFF_REGIONS.map(function(r){
    return '<label class="rc-item"><input type="checkbox" class="staff-region" value="'+r+'"> '+r+'</label>';
  }).join('');
  const pending = users.filter(userNeedsPhoneBind);
  const pendingBox = pending.length
    ? `<div class="card" style="border-left:4px solid #ef6c00">
        <h3>⚠ 待補登電話（${pending.length}）</h3>
        <p style="font-size:13px;color:#666;margin-bottom:8px">舊賬號必須補上香港 8 位電話後，才能以電話登入；補登後密碼改為電話末四位，並自動改寫項目經手人等關聯。</p>
        <div class="table-wrap"><table>
          <thead><tr><th>舊賬號</th><th>名稱</th><th>操作</th></tr></thead>
          <tbody>${pending.map(function(u){
            return '<tr><td>'+escHtml(u.login||u.id)+'</td><td>'+escHtml(u.name||'')+'</td>'+
              '<td><button class="btn sm" data-call="promptAssignPhone" data-arg0="'+escHtml(String(u.id))+'">補登電話</button></td></tr>';
          }).join('')}</tbody>
        </table></div>
      </div>`
    : '';
  return pendingBox+`<div class="card">
    <h2>👤 創建員工</h2>
    <p style="font-size:13px;color:#666;margin-bottom:8px">以<strong>香港 8 位電話</strong>為登入 ID；初始密碼自動為電話最後四位。系統帳 admin 除外。</p>
    <label>電話號碼（必填）</label>
    <input type="tel" id="staff-phone" placeholder="例如 91234567" autocomplete="off" oninput="staffPreviewPw()">
    <label>顯示名稱（選填）</label>
    <input type="text" id="staff-name" placeholder="留空則使用電話號碼">
    <label>初始密碼（自動＝電話末四位）</label>
    <input type="text" id="staff-pw-preview" value="" readonly style="background:#f5f5f5;color:#555">
    <p id="staff-pw-hint" style="font-size:12px;color:#888;margin:4px 0 0">輸入 8 位電話後顯示密碼。</p>
    <label>職位</label>
    <select id="staff-position">
      <option value="全職" selected>全職</option>
      <option value="兼職">兼職</option>
    </select>
    <label>身份</label>
    <select id="staff-identity">
      <option value="經理">經理（等同管理員權限，可創建員工）</option>
      <option value="主管">主管（第一版權限與經理相同）</option>
      <option value="員工" selected>員工</option>
    </select>
    <label>隸屬地區（可多選；身份為員工時至少選 1 個，經理／主管可不選）</label>
    <div class="recipient-box" style="max-height:180px">${regionChecks}</div>
    <button type="button" class="btn green" onclick="submitCreateStaff()">建立員工</button>
  </div>
  <div class="card">
    <h3>員工列表</h3>
    <p style="font-size:12px;color:#888;margin-bottom:8px">電話即為 ID。可補登／更換電話（管理員）。</p>
    <div class="table-wrap"><table>
      <thead><tr><th>電話／賬號</th><th>顯示名稱</th><th>身份</th><th>職位</th><th>地區</th><th>狀態</th><th>操作</th></tr></thead>
      <tbody id="staff-list-body">${staffListRowsHtml()}</tbody>
    </table></div>
  </div>`;
}
function staffPreviewPw(){
  const raw = ((document.getElementById('staff-phone')||document.getElementById('staff-login')||{}).value||'').trim();
  const phone = normalizePhone(raw);
  const pwEl = document.getElementById('staff-pw-preview');
  const hint = document.getElementById('staff-pw-hint');
  const pw = passwordFromPhone(phone);
  if(pwEl) pwEl.value = pw || '';
  if(hint){
    if(raw && !phone){
      hint.textContent = '請輸入有效的香港 8 位電話（可含 +852）。';
      hint.style.color = '#c62828';
    } else {
      hint.textContent = pw ? ('初始密碼將為：'+pw) : '輸入電話後顯示末四位。';
      hint.style.color = '#888';
    }
  }
}
function selectedStaffRegions(){
  return Array.from(document.querySelectorAll('.staff-region:checked')).map(function(cb){ return cb.value; })
    .filter(function(x,i,a){ return STAFF_REGIONS.indexOf(x)>=0 && a.indexOf(x)===i; });
}
function promptAssignPhone(userId){
  const u = users.find(function(x){ return String(x.id)===String(userId); });
  const prefill = u ? (normalizePhone(u.phone)||normalizePhone(u.login)||'') : '';
  showModal(`<h3>補登／遷移電話主鍵</h3>
    <p style="font-size:13px;color:#666">舊 ID：<b>${escHtml(userId)}</b>${u&&u.login?'（login：'+escHtml(u.login)+'）':''}。確認後主鍵改為電話，密碼改為末四位，並改寫經手人關聯。</p>
    <label>香港 8 位電話</label>
    <input type="tel" id="assign-phone-input" placeholder="91234567" value="${escHtml(prefill)}">
    <div class="actions">
      <button class="btn gray sm" onclick="closeModal()">取消</button>
      <button class="btn sm" data-call="submitAssignPhone" data-arg0="${escHtml(String(userId))}">確認補登</button>
    </div>`);
}
async function submitAssignPhone(userId){
  const phone = ((document.getElementById('assign-phone-input')||{}).value||'').trim();
  if(!normalizePhone(phone)){ alert2('請輸入有效的香港 8 位電話。'); return; }
  try{
    const res = await apiFetch('/api/users/'+encodeURIComponent(userId)+'/assign-phone', {
      method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ phone })
    });
    await loadCloudAppData();
    closeModal();
    alert2('已補登電話 '+normalizePhone(phone)+'，密碼為末四位。');
    if(currentView==='createStaff') render();
    else if(res && res.user){ /* ok */ }
  }catch(e){ alert2('補登失敗：'+(e.message||e)); }
}
function promptChangePhone(oldPhone){
  showModal(`<h3>更換電話</h3>
    <p style="font-size:13px;color:#666">目前電話：<b>${escHtml(oldPhone)}</b>。更換後密碼改為新電話末四位，並改寫全庫關聯。</p>
    <label>新電話（8 位）</label>
    <input type="tel" id="change-phone-input" placeholder="91234567">
    <div class="actions">
      <button class="btn gray sm" onclick="closeModal()">取消</button>
      <button class="btn sm" data-call="submitChangePhone" data-arg0="${escHtml(String(oldPhone))}">確認更換</button>
    </div>`);
}
async function submitChangePhone(oldPhone){
  const phone = ((document.getElementById('change-phone-input')||{}).value||'').trim();
  if(!normalizePhone(phone)){ alert2('請輸入有效的新電話。'); return; }
  try{
    await apiFetch('/api/users/'+encodeURIComponent(oldPhone)+'/change-phone', {
      method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ phone })
    });
    await loadCloudAppData();
    closeModal();
    alert2('已更換為 '+normalizePhone(phone)+'。');
    if(currentView==='createStaff') render();
  }catch(e){ alert2('更換失敗：'+(e.message||e)); }
}
function showBindPhoneGate(){
  showModal(`<h3>請綁定電話號碼</h3>
    <p style="font-size:13px;color:#666;line-height:1.6">此為舊賬號，必須綁定香港 8 位電話後才能使用系統。綁定後請用<strong>電話 + 末四位密碼</strong>登入。</p>
    <label>電話號碼</label>
    <input type="tel" id="bind-phone-input" placeholder="91234567">
    <div class="actions">
      <button class="btn gray sm" onclick="logout()">登出</button>
      <button class="btn sm" onclick="submitBindPhone()">確認綁定</button>
    </div>`);
}
async function submitBindPhone(){
  const phone = ((document.getElementById('bind-phone-input')||{}).value||'').trim();
  if(!normalizePhone(phone)){ alert2('請輸入有效的香港 8 位電話。'); return; }
  try{
    const res = await apiFetch('/api/auth/bind-phone', {
      method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ phone })
    });
    if(res && res.user){
      currentUser = normalizeUser(res.user);
      await loadCloudAppData();
      closeModal();
      alert2('已綁定電話。之後請用電話 '+normalizePhone(phone)+' 與末四位密碼登入。');
      enterAppAs(currentUser, { silent:true });
    }
  }catch(e){ alert2('綁定失敗：'+(e.message||e)); }
}
async function submitCreateStaff(){
  if(!canCreateEmployee()){ alert2('沒有權限創建員工。'); return; }
  if(!requireCloud('創建員工')) return;
  if(!authToken){ alert2('請先登入後再創建員工。'); return; }
  const phoneRaw = ((document.getElementById('staff-phone')||{}).value||'').trim();
  const phone = normalizePhone(phoneRaw);
  let name = ((document.getElementById('staff-name')||{}).value||'').trim();
  const employment = ((document.getElementById('staff-position')||{}).value||'全職').trim();
  const identity = ((document.getElementById('staff-identity')||{}).value||'員工').trim();
  const regions = selectedStaffRegions();
  if(!phone){ alert2('請輸入有效的香港 8 位電話號碼。'); return; }
  if(STAFF_EMPLOYMENT.indexOf(employment)<0){ alert2('請選擇職位：全職或兼職。'); return; }
  if(['經理','主管','員工'].indexOf(identity)<0){ alert2('請選擇有效身份。'); return; }
  if(identity==='員工' && !regions.length){ alert2('身份為員工時必須至少選擇 1 個隸屬地區。'); return; }
  ensureAdminUser();
  if(users.some(function(u){
    const up = normalizePhone(u.phone) || normalizePhone(u.id) || normalizePhone(u.login);
    return up === phone || String(u.login||'') === phone || String(u.id||'') === phone;
  })){
    alert2('此電話號碼已存在，請換一個。');
    return;
  }
  if(!name) name = phone;
  const pw = passwordFromPhone(phone);
  const role = identity==='員工' ? 'personal' : 'system_admin';
  const payload = {
    id: phone,
    login: phone,
    phone: phone,
    pw: pw,
    name: name,
    identity: identity,
    position: employment,
    employment: employment,
    role: role,
    units: regions,
    unit: regions[0]||null,
    dept: regions.join('、') || (identity==='員工'?'—':'管理層'),
    active: true
  };
  let syncNote = '';
  let nu = normalizeUser(payload);
  try{
    const res = await apiFetch('/api/users', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify(payload)
    });
    if(res && res.user) nu = normalizeUser(Object.assign({}, res.user, { pw: pw }));
    users.push(nu);
    saveUsersLocal();
    syncNote = '<br><span style="color:#2e7d32">已寫入 users collection（電話為 ID），其他裝置可用此電話登入。</span>';
    noteCloudOk();
  }catch(e){
    alert2('創建失敗：'+(e.message||e));
    return;
  }
  addModuleLog('push','創建員工', identity+'｜'+employment+'｜'+phone+'｜'+(regions.length?regions.join('、'):'無地區'));
  try{ await persistProjectsNow(); }catch(e){ noteCloudError(e); }
  const copyText = '電話：'+phone+'\n密碼：'+pw+'\n職位：'+employment+'\n身份：'+identity+'\n地區：'+(regions.length?regions.join('、'):'—');
  showModal(`<h3>✅ 已建立員工</h3>
    <p style="font-size:14px;line-height:1.7">
      電話／登入：<b>${escHtml(phone)}</b><br>
      初始密碼：<b>${escHtml(pw)}</b><br>
      職位：<b>${escHtml(employment)}</b><br>
      身份：<b>${escHtml(identity)}</b><br>
      地區：<b>${escHtml(regions.length?regions.join('、'):'—')}</b>
      ${syncNote}
    </p>
    <div class="actions">
      <button class="btn sm gray" onclick="closeModal()">關閉</button>
      <button class="btn sm green" data-call="copyStaffCreds" data-arg0="${escHtml(String(copyText))}">複製賬號與密碼</button>
    </div>`);
  const phoneEl = document.getElementById('staff-phone');
  const nameEl = document.getElementById('staff-name');
  if(phoneEl) phoneEl.value = '';
  if(nameEl) nameEl.value = '';
  document.querySelectorAll('.staff-region').forEach(function(cb){ cb.checked=false; });
  staffPreviewPw();
  const body = document.getElementById('staff-list-body');
  if(body) body.innerHTML = staffListRowsHtml();
  else render();
}
async function copyStaffCreds(text){
  try{
    if(navigator.clipboard && navigator.clipboard.writeText){
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    alert2('已複製到剪貼簿。');
  }catch(e){
    alert2('複製失敗，請手動選取密碼。');
  }
}

/* ═══════════ 員工資料（主管／經理／系統管理員） ═══════════ */
function vStaffDirectory(){
  if(!canCreateEmployee()){
    return '<div class="card"><h2>員工資料</h2><p>只有經理／主管／系統管理員可以查看。</p></div>';
  }
  ensureAdminUser();
  const rows = users.map(function(u){
    const phone = normalizePhone(u.phone) || normalizePhone(u.id) || '';
    const account = phone || u.login || u.id || '—';
    const units = userUnits(u);
    const id = escHtml(String(u.id||''));
    return '<tr>'+
      '<td>'+escHtml(u.name||'')+'</td>'+
      '<td>'+escHtml(account)+'</td>'+
      '<td>'+escHtml(units.length?units.join('、'):'—')+'</td>'+
      '<td>'+escHtml(u.hiredOn||'—')+'</td>'+
      '<td>'+escHtml(staffLeaveQuotaText(u))+'</td>'+
      '<td><button type="button" class="btn sm" data-call="promptEditStaffProfile" data-arg0="'+id+'">修改</button></td>'+
      '</tr>';
  }).join('');
  return '<div class="card"><h2>員工資料</h2>'+
    '<p style="font-size:13px;color:#666;margin-bottom:8px">假期額度顯示為今年剩餘／每年日數。AL 和已批准的年假會扣額度，上午／下午計 0.5 天。每年到入職日，已扣的假期不再計算，剩餘會回到每年日數。病假、事假不扣這額度。</p>'+
    '<div class="table-wrap"><table><thead><tr><th>姓名</th><th>電話</th><th>地區／單位</th><th>入職日期</th><th>假期額度</th><th>操作</th></tr></thead>'+
    '<tbody>'+(rows||'<tr><td colspan="6">尚無賬號</td></tr>')+'</tbody></table></div></div>';
}
function staffLeaveQuotaText(u){
  if(!u || u.login==='admin' || u.id==='adm' || !u.hiredOn) return '—';
  const remain = u.leaveRemaining==null ? '—' : String(u.leaveRemaining);
  return remain+'／'+(Number(u.annualLeaveDays)||0);
}
function promptEditStaffProfile(userId){
  if(!canCreateEmployee()){ alert2('沒有權限修改員工資料。'); return; }
  const u = users.find(function(x){ return String(x.id)===String(userId); });
  if(!u){ alert2('找不到此賬號。'); return; }
  const phone = normalizePhone(u.phone) || normalizePhone(u.id) || '';
  const selected = {};
  userUnits(u).forEach(function(r){ selected[r] = true; });
  const checks = STAFF_REGIONS.map(function(r){
    return '<label class="rc-item"><input type="checkbox" class="staff-edit-region" value="'+r+'"'+(selected[r]?' checked':'')+'> '+r+'</label>';
  }).join('');
  const admin = u.login==='admin' || u.id==='adm';
  showModal('<h3>修改員工資料</h3>'+
    '<p style="font-size:13px;color:#666">身份：<b>'+escHtml(u.identity||'—')+'</b>　職位：<b>'+escHtml(admin?'—':(u.position||'—'))+'</b></p>'+
    '<label>姓名</label><input type="text" id="staff-edit-name" value="'+escHtml(u.name||'')+'">'+
    (admin
      ? '<label>電話</label><input type="text" value="admin" readonly style="background:#f5f5f5">'
      : '<label>電話（8 位；更改後密碼改為新電話末四位）</label><input type="tel" id="staff-edit-phone" value="'+escHtml(phone)+'">')+
    '<label>地區／單位（點選，可多選）</label><div class="recipient-box" style="max-height:180px">'+checks+'</div>'+
    (admin ? '' :
      '<label>入職日期</label><input type="date" id="staff-edit-hired" value="'+escHtml(u.hiredOn||'')+'">'+
      '<label>每年假期額度（日）</label><input type="number" id="staff-edit-leave" min="0" max="366" step="1" value="'+(Number(u.annualLeaveDays)||0)+'">'+
      '<p style="font-size:12px;color:#888">到下一個入職日，剩餘年假重置為這個日數。目前剩餘：'+escHtml(staffLeaveQuotaText(u))+'</p>')+
    '<div class="actions">'+
      '<button type="button" class="btn gray sm" onclick="closeModal()">取消</button>'+
      '<button type="button" class="btn sm" data-call="submitEditStaffProfile" data-arg0="'+escHtml(String(u.id))+'">儲存</button>'+
    '</div>');
}
async function submitEditStaffProfile(userId){
  if(!canCreateEmployee()){ alert2('沒有權限修改員工資料。'); return; }
  const u = users.find(function(x){ return String(x.id)===String(userId); });
  if(!u){ alert2('找不到此賬號。'); return; }
  const name = ((document.getElementById('staff-edit-name')||{}).value||'').trim();
  const phoneEl = document.getElementById('staff-edit-phone');
  const phone = phoneEl ? String(phoneEl.value||'').trim() : '';
  const regions = Array.from(document.querySelectorAll('.staff-edit-region:checked')).map(function(cb){ return cb.value; })
    .filter(function(x,i,a){ return STAFF_REGIONS.indexOf(x)>=0 && a.indexOf(x)===i; });
  if(!name){ alert2('請填寫姓名。'); return; }
  if((u.identity==='員工') && !regions.length){ alert2('員工必須至少選擇 1 個地區／單位。'); return; }
  const body = { name: name, units: regions };
  if(phoneEl) body.phone = phone;
  const hiredEl = document.getElementById('staff-edit-hired');
  const leaveEl = document.getElementById('staff-edit-leave');
  if(hiredEl) body.hiredOn = String(hiredEl.value||'');
  if(leaveEl){
    const days = Math.floor(Number(leaveEl.value));
    if(!Number.isFinite(days) || days<0 || days>366){ alert2('每年假期額度須為 0 至 366 的整數。'); return; }
    body.annualLeaveDays = days;
  }
  try{
    const res = await apiFetch('/api/users/'+encodeURIComponent(userId), {
      method:'PUT', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body)
    });
    if(res && res.user){
      const nu = normalizeUser(res.user);
      const idx = users.findIndex(function(x){ return String(x.id)===String(userId) || String(x.id)===String(nu.id); });
      if(idx>=0) users[idx] = nu;
      else users.push(nu);
      if(currentUser && (String(currentUser.id)===String(userId) || String(currentUser.id)===String(nu.id))){
        currentUser = nu;
      }
      saveUsersLocal();
    } else {
      await loadCloudAppData();
    }
    closeModal();
    alert2('已更新員工資料。');
    render();
  }catch(e){ alert2('修改失敗：'+(e.message||e)); }
}

/* ═══════════ 工具 ═══════════ */
function hkNowParts(){
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone:'Asia/Hong_Kong',
    year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23'
  }).formatToParts(new Date());
  const g = function(t){
    const v = ((parts.find(function(p){ return p.type===t; })||{}).value) || '00';
    return (t==='hour' && v==='24') ? '00' : v;
  };
  return { y:Number(g('year')), m:Number(g('month')), d:Number(g('day')), hh:g('hour'), mm:g('minute') };
}
function hkYmd(offsetDays){
  const p = hkNowParts();
  const utc = new Date(Date.UTC(p.y, p.m-1, p.d+(offsetDays||0)));
  const y = utc.getUTCFullYear();
  const m = utc.getUTCMonth()+1;
  const d = utc.getUTCDate();
  return y+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');
}
function nowStr(){
  const p = hkNowParts();
  return p.y+'年'+p.m+'月'+p.d+'日 '+p.hh+':'+p.mm;
}
function todayStr(){
  const p = hkNowParts();
  return p.y+'年'+p.m+'月'+p.d+'日';
}
/** 解析「2026年8月6日」或帶時間的字串 → ms；失敗回 0 */
function parseZhDateMs(s){
  const m = String(s||'').match(/(\d{4})年(\d{1,2})月(\d{1,2})日(?:\s+(\d{1,2}):(\d{2}))?/);
  if(!m) return 0;
  const hh = m[4]!=null ? Number(m[4]) : 0;
  const mm = m[5]!=null ? Number(m[5]) : 0;
  return new Date(Number(m[1]), Number(m[2])-1, Number(m[3]), hh, mm).getTime();
}
function projIdSeq(p){
  const m = String(p&&p.id||'').match(/^[PR](\d+)$/i);
  return m ? parseInt(m[1], 10) : 0;
}
/** 項目建立時間（越新越大）；優先 createdAtMs，其次建立日誌／建立日期／編號序號 */
function projCreatedMs(p){
  if(!p) return 0;
  if(Number(p.createdAtMs)>0) return Number(p.createdAtMs);
  const createLog = Array.isArray(p.logs) ? p.logs.find(function(l){ return l && l.action==='建立項目'; }) : null;
  if(createLog && createLog.time){
    const t = parseZhDateMs(createLog.time);
    if(t) return t;
  }
  const day = parseZhDateMs(p.created);
  if(day) return day + projIdSeq(p);
  return projIdSeq(p);
}
function compareProjectsNewestFirst(a, b){
  const diff = projCreatedMs(b) - projCreatedMs(a);
  if(diff) return diff;
  const seq = projIdSeq(b) - projIdSeq(a);
  if(seq) return seq;
  return String(b&&b.id||'').localeCompare(String(a&&a.id||''));
}
function sortProjectsNewestFirst(list){
  return (Array.isArray(list) ? list.slice() : []).sort(compareProjectsNewestFirst);
}
function projectTypeLabel(type){
  if(type==='rep') return '補貨';
  if(type==='sec') return '次貨處理';
  if(type==='rev') return '新產品提案';
  return '開發及生產';
}
function stagesForType(type){
  if(type==='rep') return REP_STAGES;
  if(type==='sec') return SEC_STAGES;
  if(type==='rev') return REV_STAGES;
  return DEV_STAGES;
}
function listViewForType(type){
  if(type==='rep') return 'repList';
  if(type==='sec') return 'secList';
  if(type==='rev') return 'revList';
  return 'devList';
}
function moduleForType(type){
  if(type==='rep') return 'replenishment';
  if(type==='sec') return 'seconds';
  if(type==='rev') return 'reviews';
  return 'production';
}
function canEditReview(p){
  if(!p || p.type!=='rev' || !currentUser || isProjectLocked(p)) return false;
  if(isAdmin()) return true;
  if(String(p.owner||'')===String(currentUser.id)) return true;
  return (p.stages||[]).some(function(s){ return isStageHandler(s, currentUser.id); });
}
function listReviewOwners(){
  return users.filter(function(u){
    if(!u || u.active===false || userNeedsPhoneBind(u)) return false;
    if(isPartTimeAccount(u)) return false;
    return u.identity==='經理' || u.identity==='主管' || u.identity==='員工' || u.identity==='系統管理員' || u.login==='admin' || u.id==='adm';
  });
}
function reviewOwnerOpts(selectedId){
  const selected = selectedId ? String(selectedId) : (currentUser ? String(currentUser.id) : '');
  const pool = listReviewOwners();
  if(!pool.length) return '<option value="">（沒有可選的負責人）</option>';
  return pool.map(function(u){
    const phone = normalizePhone(u.phone)||normalizePhone(u.id)||'';
    const label = escHtml(u.name)+(phone?('｜'+phone):'')+'（'+escHtml((u.identity||'')+(u.position?'｜'+u.position:''))+'）';
    return '<option value="'+escHtml(u.id)+'"'+(String(u.id)===selected?' selected':'')+'>'+label+'</option>';
  }).join('');
}
function moduleForProject(p){ return moduleForType(p && p.type); }
function addModuleLog(mod, action, detail){
  if(!moduleLogs[mod]) moduleLogs[mod] = [];
  const snap = actorSnapshot(currentUser);
  moduleLogs[mod].unshift({
    time: nowStr(),
    user: snap.userLabel,
    userId: snap.userId,
    userName: snap.userName,
    userPhone: snap.userPhone,
    action,
    detail: detail || ''
  });
  persistProjects();
}
/** @deprecated use addModuleLog — kept for call sites; scopes to currentModule */
function addSysLog(action, detail){ addModuleLog(currentModule || 'daily', action, detail); }
function addProjLog(p, action, detail){
  const snap = actorSnapshot(currentUser);
  p.logs.unshift({
    time:nowStr(),
    user: snap.userLabel,
    userId: snap.userId,
    userName: snap.userName,
    userPhone: snap.userPhone,
    action,
    detail
  });
  addModuleLog(moduleForProject(p), action, p.code+'｜'+detail);
}

function stageDone(s){ return s.status==='已完成' || s.status==='直接下一階段' || s.status==='不適用'; }
function projProgress(p){
  const applicable = p.stages.filter(s=>s.status!=='不適用');
  const done = applicable.filter(s=>s.status==='已完成'||s.status==='直接下一階段').length;
  return applicable.length ? Math.round(done/applicable.length*100) : 0;
}
function currentStage(p){
  if(p && p.status==='草稿') return '草稿（未發佈）';
  const s = p.stages.find(x=>!stageDone(x));
  return s ? s.name : '全部完成';
}
function isProjectLocked(p){
  return !!(p && ['暫停','已取消','已封存','草稿'].indexOf(p.status)>=0);
}
function projStatus(p){
  if(p.status==='草稿') return '草稿';
  if(p.status==='已取消'||p.status==='暫停'||p.status==='已封存') return p.status;
  if(p.stages.every(stageDone)) return '已完成';
  if(p.stages.some(s=>s.status==='待確認')) return '待確認';
  if(p.stages.some(s=>s.status==='需要修改')) return '需要修改';
  return '進行中';
}
function typeTag(t){
  if(t==='sec') return '<span class="tag t-sec">次貨處理</span>';
  if(t==='rev') return '<span class="tag t-rev">新產品提案</span>';
  if(t==='rep') return '<span class="tag t-rep">補貨</span>';
  return '<span class="tag t-dev">開發及生產</span>';
}
function projectAssigneeOpts(selectedId){
  const pool = listAssignableStaff();
  const selected = selectedId ? String(selectedId) : '';
  const opts = pool.map(function(u){
    const phone = normalizePhone(u.phone)||normalizePhone(u.id)||'';
    const label = escHtml(u.name)+(phone?('｜'+phone):'')+'（'+escHtml((u.identity||'')+(u.position?'｜'+u.position:''))+'）';
    return `<option value="${u.id}"${u.id===selected?' selected':''}>${label}</option>`;
  }).join('');
  if(!opts) return `<option value="">（尚無經理／主管賬號，請先「創建員工」）</option>`;
  return `<option value="">— 未分配 —</option>`+opts;
}
/** 階段經手人多選 checkbox（僅經理／主管） */
function projectAssigneeChecksHtml(selectedIds, inputClass){
  const pool = listAssignableStaff();
  const selected = {};
  (Array.isArray(selectedIds)?selectedIds:(selectedIds?[selectedIds]:[])).forEach(function(id){
    if(id) selected[String(id)] = true;
  });
  const cls = inputClass || 'stage-handler-cb';
  if(!pool.length){
    return '<p style="font-size:12px;color:#c62828;margin:0">尚無經理／主管可選。請先創建身份為「經理」或「主管」的賬號。</p>';
  }
  return '<div class="recipient-box" style="max-height:160px;min-width:220px">'+
    pool.map(function(u){
      const phone = normalizePhone(u.phone)||normalizePhone(u.id)||'';
      const label = escHtml(u.name)+'（'+escHtml(u.identity||'')+(u.position?'｜'+escHtml(u.position):'')+(phone?'｜'+phone:'')+'）';
      const checked = selected[String(u.id)] ? ' checked' : '';
      return '<label class="rc-item"><input type="checkbox" class="'+cls+'" value="'+escHtml(u.id)+'"'+checked+'> '+label+'</label>';
    }).join('')+
    '</div>';
}
function readCheckedHandlerIds(rootSel, inputClass){
  const root = typeof rootSel==='string' ? document.querySelector(rootSel) : rootSel;
  if(!root) return [];
  const cls = inputClass || 'stage-handler-cb';
  return Array.from(root.querySelectorAll('input.'+cls+':checked')).map(function(cb){ return cb.value; }).filter(Boolean);
}
function projThumbHtml(p,size){
  size=size||44;
  const fs=size>=60?32:22;
  if(p&&p.coverUrl){
    let src = p.coverUrl;
    if(p.coverFileId) src = withFileToken(apiUrl('/api/files/'+p.coverFileId));
    else src = withFileToken(src);
    return `<div class="thumb" style="width:${size}px;height:${size}px"><img src="${src}" alt=""></div>`;
  }
  return `<div class="thumb" style="width:${size}px;height:${size}px;font-size:${fs}px">${p&&p.icon?p.icon:'🆕'}</div>`;
}
function canOperateStage(p, s){
  if(isProjectLocked(p)) return false;
  if(isAdmin()) return true; // 經理／主管／admin
  if(isManager()) return false;
  return !!(currentUser && isStageHandler(s, currentUser.id));
}
function fmtMention(text){
  return String(text||'').replace(/@([^\s@，,。]+)/g,'<span class="mention">@$1</span>');
}
function repairUtf8Filename(name){
  const raw = String(name||'');
  if(!raw || /[\u3400-\u9fff]/.test(raw)) return raw;
  const bytes = [];
  for(let i=0;i<raw.length;i++){
    const c = raw.charCodeAt(i);
    if(c>255) return raw;
    bytes.push(c);
  }
  try{
    const decoded = new TextDecoder('utf-8', { fatal:true }).decode(new Uint8Array(bytes));
    if(decoded && /[\u3400-\u9fff]/.test(decoded)) return decoded;
  }catch(e){}
  return raw;
}
function isVideoFile(f){
  const mime = String((f&&f.mimeType)||'').toLowerCase();
  if(mime.indexOf('video/')===0) return true;
  return /\.(mp4|webm|ogg|mov|m4v|mkv)$/i.test(String((f&&f.name)||''));
}
function ensureFilePayload(f){
  if(!f) return f;
  if(typeof f==='string') return {name:repairUtf8Filename(f)};
  if(f.name) f.name = repairUtf8Filename(f.name);
  var driveFileId = fileStorageId(f);
  if(driveFileId){
    f.driveFileId = driveFileId;
    if(!f.id) f.id = driveFileId;
    f.dataUrl = withFileToken(apiUrl('/api/files/'+driveFileId));
    return f;
  }
  return f;
}
function fileLinkHtml(fileOrName, label){
  const f = ensureFilePayload(typeof fileOrName==='string'?{name:fileOrName}:fileOrName);
  const name = f.name||'附件';
  const href = fileHref(f);
  if(isVideoFile(f) && href && href!=='#'){
    if(!window._dailyPreviewFiles) window._dailyPreviewFiles = {};
    const key = 'vid_'+String(f.driveFileId||f.id||name).replace(/[^a-zA-Z0-9_-]/g,'_');
    window._dailyPreviewFiles[key] = f;
    return `<a class="file-link" href="#" data-call="dailyPreviewAttachCached" data-arg0="${escHtml(key)}">▶ ${label||name}</a>`;
  }
  return `<a class="file-link" href="${href}" download="${name.replace(/"/g,'')}" target="_blank" rel="noopener">${label||('📎 '+name)}</a>`;
}
function mentionCandidates(q){
  const qq = (q||'').toLowerCase();
  return users.filter(u=>u.active && (!currentUser || u.id!==currentUser.id))
    .filter(u=>!qq || u.name.toLowerCase().includes(qq) || (u.login||'').toLowerCase().includes(qq) || (u.dept||'').toLowerCase().includes(qq));
}
function bindMentionInput(textareaId){
  const ta = document.getElementById(textareaId);
  if(!ta || ta.dataset.mentionBound==='1') return;
  ta.dataset.mentionBound='1';
  const wrap = document.createElement('div');
  wrap.className='mention-wrap';
  ta.parentNode.insertBefore(wrap, ta);
  wrap.appendChild(ta);
  const box = document.createElement('div');
  box.className='mention-box';
  box.id = textareaId+'-mention';
  wrap.appendChild(box);
  let activeIdx = 0;
  const hide = ()=> box.classList.remove('show');
  const insertMention = (name)=>{
    const val = ta.value, pos = ta.selectionStart||val.length;
    const before = val.slice(0,pos);
    const at = before.lastIndexOf('@');
    if(at<0) return;
    const after = val.slice(pos);
    ta.value = before.slice(0,at)+'@'+name+' '+after;
    const np = at+name.length+2;
    ta.focus(); ta.setSelectionRange(np,np);
    hide();
  };
  const renderBox = (list)=>{
    if(!list.length){ hide(); return; }
    box.innerHTML = list.slice(0,8).map((u,i)=>`
      <button type="button" class="mention-item${i===activeIdx?' active':''}" data-name="${u.name}">
        <b>@${u.name}</b><span class="mid">${u.dept||u.role||''}</span>
      </button>`).join('');
    box.classList.add('show');
    [...box.querySelectorAll('.mention-item')].forEach(btn=>{
      btn.onmousedown = (e)=>{ e.preventDefault(); insertMention(btn.dataset.name); };
    });
  };
  ta.addEventListener('input', ()=>{
    const pos = ta.selectionStart||0;
    const before = ta.value.slice(0,pos);
    const m = before.match(/@([^\s@]*)$/);
    if(!m){ hide(); return; }
    activeIdx = 0;
    renderBox(mentionCandidates(m[1]));
  });
  ta.addEventListener('keydown', (e)=>{
    if(!box.classList.contains('show')) return;
    const items = [...box.querySelectorAll('.mention-item')];
    if(!items.length) return;
    if(e.key==='ArrowDown'){ e.preventDefault(); activeIdx=(activeIdx+1)%items.length; renderBox(mentionCandidates((ta.value.slice(0,ta.selectionStart).match(/@([^\s@]*)$/)||['',''])[1])); }
    else if(e.key==='ArrowUp'){ e.preventDefault(); activeIdx=(activeIdx-1+items.length)%items.length; renderBox(mentionCandidates((ta.value.slice(0,ta.selectionStart).match(/@([^\s@]*)$/)||['',''])[1])); }
    else if(e.key==='Enter' || e.key==='Tab'){ e.preventDefault(); insertMention(items[activeIdx].dataset.name); }
    else if(e.key==='Escape'){ hide(); }
  });
  ta.addEventListener('blur', ()=> setTimeout(hide, 150));
}
function readFileAsDataUrl(file, onProgress){
  return new Promise((resolve,reject)=>{
    const r = new FileReader();
    r.onload = ()=> resolve(r.result);
    r.onerror = reject;
    if(typeof onProgress === 'function'){
      r.onprogress = function(e){
        if(!e.lengthComputable || !e.total) return;
        onProgress(Math.round((e.loaded / e.total) * 100));
      };
    }
    r.readAsDataURL(file);
  });
}
function afterProjectChatRender(){
  if(currentView==='project' && currentTab==='chat'){
    setTimeout(()=> bindMentionInput('c-text'), 0);
  }
}

/* ═══════════ 賬號所屬門市（頂欄，套用各功能） ═══════════ */
const WORKING_STORE_LS = 'store-web-pos-current-store-v1';
function isWarehouseStoreName(name){
  return String(name||'').indexOf('倉')>=0;
}
function retailStoreList(list){
  const src = Array.isArray(list) ? list : [];
  const out = src.filter(function(s){ return s && !isWarehouseStoreName(s); });
  return out.length ? out : ['觀塘','荔枝角','灣仔','屯門'];
}
function fillLoginStoreSelect(){
  const sel = document.getElementById('login-store');
  if(!sel) return;
  const stores = retailStoreList(typeof TRANSFER_STORES_FE!=='undefined' ? TRANSFER_STORES_FE : []);
  const cur = readWorkingStoreLs();
  const pick = stores.indexOf(cur)>=0 ? cur : '';
  sel.innerHTML = '<option value="">請選擇門市</option>'+stores.map(function(s){
    return '<option value="'+escHtml(s)+'"'+(s===pick?' selected':'')+'>'+escHtml(s)+'</option>';
  }).join('');
}
function accountStoreOptions(user){
  user = user || currentUser;
  if(!user) return [];
  const all = (typeof TRANSFER_STORES_FE!=='undefined' && TRANSFER_STORES_FE.length)
    ? TRANSFER_STORES_FE.slice()
    : (typeof STORE_UNITS!=='undefined' ? STORE_UNITS.slice() : STAFF_REGIONS.slice());
  const units = userUnits(user);
  const list = units.filter(function(u){ return all.indexOf(u)>=0 && !isWarehouseStoreName(u); });
  if(!list.length && (user.identity==='系統管理員' || user.identity==='經理' || user.identity==='主管' || user.role==='system_admin' || user.role==='manager')){
    return retailStoreList(all);
  }
  return list.length ? list : retailStoreList(all);
}
function readWorkingStoreLs(){
  try{ return String(localStorage.getItem(WORKING_STORE_LS)||'').trim(); }catch(e){ return ''; }
}
function writeWorkingStoreLs(store){
  try{
    if(store) localStorage.setItem(WORKING_STORE_LS, store);
    else localStorage.removeItem(WORKING_STORE_LS);
  }catch(e){}
}
function getWorkingStore(){
  const opts = accountStoreOptions();
  if(!opts.length) return '';
  let cur = '';
  if(typeof posSelectedStore==='string' && posSelectedStore) cur = posSelectedStore;
  if(!cur) cur = readWorkingStoreLs();
  if(opts.indexOf(cur)>=0) return cur;
  return opts[0];
}
function applyWorkingStoreToFeatures(store){
  store = String(store||'');
  if(typeof posSelectedStore!=='undefined') posSelectedStore = store;
  if(store){
    dailyUnitFilterSelected = [store];
    if(typeof ensureDailyUnitFilterDefaults==='function') ensureDailyUnitFilterDefaults(currentUser);
    if(typeof transferApplyState!=='undefined' && transferApplyState){
      transferApplyState.toStore = store;
    }
  }
}
function syncWorkingStoreToPosFrame(store){
  const frame = document.getElementById('pos-ui-iframe');
  if(frame && frame.contentWindow){
    try{ frame.contentWindow.postMessage({ type:'store-web-set-store', store: store }, '*'); }catch(e){}
  }
}
function refreshTopStoreSelect(){
  const wrap = document.getElementById('top-store-wrap');
  const sel = document.getElementById('top-store-select');
  if(!wrap || !sel) return;
  if(!currentUser){
    wrap.classList.add('hidden');
    sel.innerHTML = '';
    return;
  }
  const opts = accountStoreOptions();
  const cur = getWorkingStore();
  wrap.classList.toggle('hidden', !opts.length);
  const html = opts.map(function(s){
    return '<option value="'+escHtml(s)+'"'+(s===cur?' selected':'')+'>'+escHtml(s)+'</option>';
  }).join('');
  if(sel.innerHTML!==html) sel.innerHTML = html;
  else sel.value = cur;
  sel.disabled = opts.length<=1;
}
function setWorkingStore(store){
  const opts = accountStoreOptions();
  store = String(store||'');
  if(opts.indexOf(store)<0) store = opts[0] || '';
  writeWorkingStoreLs(store);
  applyWorkingStoreToFeatures(store);
  syncWorkingStoreToPosFrame(store);
  refreshTopStoreSelect();
  if(currentModule==='pos') return;
  if(typeof render==='function') render();
}

/* ═══════════ 登入/登出 ═══════════ */
function enterAppAs(user, opts){
  opts = opts || {};
  resetClockView();
  resetHoldView();
  currentUser = normalizeUser(user);
  if(userNeedsPhoneBind(currentUser)){
    document.getElementById('page-login').classList.add('hidden');
    document.getElementById('app').classList.add('hidden');
    refreshCloudSyncStatus();
    showBindPhoneGate();
    return;
  }
  document.getElementById('page-login').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');
  const idn = currentUser.identity || '';
  const emp = (currentUser.login==='admin' || currentUser.id==='adm') ? '' : (currentUser.position || '');
  const tag = [idn, emp].filter(Boolean).join('｜');
  const phone = normalizePhone(currentUser.phone) || normalizePhone(currentUser.id);
  if(currentUser.login==='admin' || currentUser.id==='adm'){
    document.getElementById('top-user').textContent = '👑 '+currentUser.name+'（'+(idn||'系統管理員')+'）';
  } else if(idn==='經理' || idn==='主管'){
    document.getElementById('top-user').textContent = '🧭 '+currentUser.name+'（'+(tag||idn)+'）';
  } else {
    document.getElementById('top-user').textContent = '👤 '+currentUser.name+(phone?'｜'+phone:'')+(tag?'（'+tag+'）':'');
  }
  refreshCloudSyncStatus();
  applyWorkingStoreToFeatures(getWorkingStore());
  refreshTopStoreSelect();
  currentModule = 'daily'; currentView='dailyToday'; currentProject=null;
  ensureDailySeed(); generateRecurringForToday();
  if(!opts.silent) addDailyOpLog('登入系統','進入每日工作流程');
  render();
  // 只同步每日工作。不可 flush 項目：載入為空時整包 PUT 曾清掉全部項目
  if(typeof persistDailyNow==='function'){
    persistDailyNow().catch(function(e){ if(typeof noteCloudError==='function') noteCloudError(e); });
  }
  setTimeout(function(){
    try{
      // 等通知載入後再彈出未讀突發任務／緊急通知信箱內容
      const run = async function(){
        if(apiEnabled && typeof loadNotifications==='function'){
          try{ await loadNotifications(); }catch(_e){}
        }
        await maybePromptUrgentNotices();
      };
      run();
    }catch(_e){}
  }, 500);
}
async function doLogin(){
  const u = document.getElementById('login-user').value.trim();
  const p = document.getElementById('login-pw').value;
  const loginStore = ((document.getElementById('login-store')||{}).value||'').trim();
  const err = document.getElementById('login-err');
  if(!loginStore){ err.style.color='#c62828'; err.textContent='請選擇門市。'; err.style.display='block'; return; }
  if(!apiReady){ err.style.color='#c62828'; err.textContent='資料儲存仍在初始化，請稍候再登入。'; err.style.display='block'; return; }
  if(!apiEnabled){
    err.style.color='#c62828';
    err.textContent='未連接 MongoDB 雲端，無法登入。所有裝置必須使用同一雲端資料庫。請確認 Railway 已設定 MONGODB_URI。';
    err.style.display='block';
    return;
  }
  err.style.color='#1565c0';
  err.textContent='正在驗證帳號…';
  err.style.display='block';
  try{
    const result = await apiFetch('/api/auth/login', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ login:u, pw:p })
    });
    if(!result || !result.token || !result.user){
      throw new Error('登入回應無效');
    }
    saveAuthToken(result.token);
    if(result.needsPhoneBind || userNeedsPhoneBind(result.user)){
      err.style.display='none';
      currentUser = normalizeUser(result.user);
      writeWorkingStoreLs(loginStore);
      showBindPhoneGate();
      return;
    }
    err.textContent='正在載入雲端資料…';
    await loadCloudAppData();
    err.style.display='none'; err.style.color='';
    writeWorkingStoreLs(loginStore);
    enterAppAs(result.user);
    // 登入後不再整包回寫項目：載入失敗時的空列表 PUT 曾清掉全部項目
    try{ await persistDailyNow(); }catch(e){ noteCloudError(e); }
  }catch(e){
    clearAuthToken();
    err.style.color='#c62828';
    err.textContent= (e && e.message) ? String(e.message) : '登入失敗';
    err.style.display='block';
  }
}
async function logout(){
  if(currentModule==='daily' && typeof addDailyOpLog==='function'){
    try{ addDailyOpLog('登出系統',''); }catch(e){ addModuleLog('daily','登出系統',''); }
  } else {
    addModuleLog(currentModule||'daily','登出系統','');
  }
  try{ await flushCloudSaves(); }catch(e){}
  projects = [];
  projectsHydrated = false;
  try{
    if(apiEnabled) await apiFetch('/api/auth/logout', { method:'POST', headers:{'Content-Type':'application/json'}, body:'{}' });
  }catch(e){}
  clearAuthToken();
  resetClockView();
  resetHoldView();
  rosterLoadedKey = '';
  rosterCells = [];
  rosterHiddenIds = {};
  rosterHiddenOpen = false;
  try{ sessionStorage.removeItem(ROSTER_HIDDEN_KEY); }catch(e){}
  leaveRows = [];
  leaveCanReview = false;
  leaveMessage = '';
  leaveQuota = null;
  try{
    for(let i = sessionStorage.length - 1; i >= 0; i--){
      const key = sessionStorage.key(i);
      if(key && key.indexOf('store-web-pos-cashier-session-v1:')===0) sessionStorage.removeItem(key);
    }
  }catch(e){}
  currentUser=null;
  pushUrgentPrompted = false;
  closeMailbox();
  closeAppSidebar();
  refreshMailboxUi();
  refreshTopStoreSelect();
  document.getElementById('app').classList.add('hidden');
  document.getElementById('page-login').classList.remove('hidden');
  document.getElementById('login-pw').value='';
  fillLoginStoreSelect();
}

/* ═══════════ 導航及渲染 ═══════════ */
function setModule(m){
  if(isPartTimeAccount() && m!=='daily' && m!=='push' && m!=='roster' && m!=='clockIn' && m!=='hold'){
    alert2('兼職賬號不能使用這個頁面。');
    m='daily';
  }
  // 員工職位不可進入開發及生產
  if(m==='production' && isPersonal()){
    alert2('員工賬戶無法使用「開發及生產」。');
    m='daily';
  }
  currentModule = m; currentProject=null;
  sidebarNavManual = false;
  sidebarOpenL1 = sidebarL1ForModule(m);
  sidebarOpenL2 = m;
  closeMailbox();
  if(m==='daily'){ currentView='dailyToday'; ensureDailySeed(); generateRecurringForToday(); }
  else if(m==='production'){
    currentView = isPersonal() ? 'myTasks' : 'home';
    listType='dev';
  }
  else if(m==='seconds'){
    currentView = isPersonal() ? 'myTasks' : 'home';
    listType='sec';
  }
  else if(m==='reviews'){
    currentView = 'reviews';
    listType='rev';
  }
  else if(m==='push'){ currentView='pushAll'; pushFilterCat='全部'; pushFilterRead='全部'; pushFilterKw=''; }
  else if(m==='roster'){ currentView='roster'; }
  else if(m==='clockIn'){ currentView='clockIn'; }
  else if(m==='hold'){ currentView='hold'; }
  else if(m==='createStaff'){ currentView='createStaff'; }
  else if(m==='staffDirectory'){ currentView='staffDirectory'; }
  else if(m==='settings'){ currentView='settings'; }
  else if(m==='systemSettings'){ currentView='systemSettings'; }
  else if(m==='transfer'){ currentView='transferProducts'; }
  else if(m==='pos'){ currentView='posCashier'; }
  else {
    currentView = isPersonal() ? 'myTasks' : 'home';
    listType='rep';
  }
  fCat='全部'; fStatus='全部'; fKw='';
  closeAppSidebar();
  render();
}
/** 側欄第一層 → 第二層模組 */
function getSidebarTree(){
  if(isPartTimeAccount()){
    return [{ id:'features', label:'功能', children: [
      { mod:'daily', label:'今日工作' },
      { mod:'roster', label:'更表' },
      { mod:'clockIn', label:'打卡' },
      { mod:'hold', label:'留貨' },
      { mod:'push', label:'推送通知' }
    ] }];
  }
  const features = [
    { mod:'daily', label:'今日工作' },
    { mod:'roster', label:'更表' },
    { mod:'clockIn', label:'打卡' },
    { mod:'hold', label:'留貨' },
    { mod:'push', label:'推送通知' }
  ];
  if(canCreateEmployee()) features.push({ mod:'staffDirectory', label:'員工資料' });
  if(canCreateEmployee()) features.push({ mod:'createStaff', label:'創建員工' });
  features.push({ mod:'settings', label:'個人設置' });
  features.push({ mod:'systemSettings', label:'設置' });
  const products = [];
  if(!isPersonal()) products.push({ mod:'production', label:'開發及生產' });
  products.push({ mod:'replenishment', label:'補貨' });
  products.push({ mod:'seconds', label:'次貨處理' });
  products.push({ mod:'reviews', label:'新產品提案' });
  products.push({ mod:'shopPages', label:'網店頁面' });
  return [
    { id:'features', label:'功能', children: features },
    { id:'pos', label:'POS', children: [
      { mod:'pos', label:'POS 收銀' },
      { mod:'transfer', label:'貨品調動' }
    ] },
    { id:'products', label:'產品', children: products }
  ];
}
/** @deprecated 保留給舊呼叫；改走 getSidebarTree */
function getSidebarModules(){
  const out = [];
  getSidebarTree().forEach(function(l1){
    (l1.children||[]).forEach(function(c){ out.push([c.mod, c.label]); });
  });
  return out;
}
function sidebarL1ForModule(mod){
  const tree = getSidebarTree();
  for(var i=0;i<tree.length;i++){
    var kids = tree[i].children||[];
    for(var j=0;j<kids.length;j++){
      if(kids[j].mod===mod) return tree[i].id;
    }
  }
  return 'features';
}
function getDefaultViewForModule(mod){
  var items = getSidebarItemsForModule(mod)||[];
  return items.length ? items[0][0] : 'dailyToday';
}
function ensureSidebarNavOpen(){
  if(!sidebarNavManual){
    sidebarOpenL1 = sidebarL1ForModule(currentModule);
    sidebarOpenL2 = currentModule||'';
  }
}
function toggleSidebarL1(id){
  sidebarNavManual = true;
  id = String(id||'');
  sidebarOpenL1 = (sidebarOpenL1===id) ? '' : id;
  if(sidebarOpenL1 && sidebarOpenL2){
    // 若展開的 L2 不屬於此 L1，清掉
    if(sidebarL1ForModule(sidebarOpenL2)!==sidebarOpenL1) sidebarOpenL2 = '';
  }
  render();
}
function toggleSidebarL2(mod){
  sidebarNavManual = true;
  mod = String(mod||'');
  sidebarOpenL1 = sidebarL1ForModule(mod);
  // 二等分類只展開／收合三級項目，不跳轉、不關閉選單
  sidebarOpenL2 = (sidebarOpenL2===mod) ? '' : mod;
  render();
}
/** 某模組下的第三層子頁 */
function getSidebarItemsForModule(mod){
  if(mod==='roster') return [['roster','更表']];
  if(mod==='clockIn') return [['clockIn','打卡']];
  if(mod==='hold') return [['hold','留貨']];
  if(mod==='daily'){
    if(isPartTimeAccount()) return [['dailyToday','今日工作']];
    const items = [['dailyToday','今日工作'],['dailyProgress','各單位進度'],['dailyHistory','歷史記錄'],['dailyRecords','我的記錄']];
    if(dailyCanCreateAdhoc(currentUser)) items.push(['dailyNew','新增突發']);
    if(isAdmin()||isManager()) items.push(['dailyRecurring','恆常任務'],['dailyOpLogs','操作記錄']);
    return items;
  }
  if(mod==='pos'){
    return [
      ['posCashier','POS 收銀'],
      ['posTransactions','銷售訂單'],
      ['posSettlement','每日結算'],
      ['posReport','銷售報表'],
      ['posMembers','會員管理'],
      ['posReset','示範資料']
    ];
  }
  if(mod==='production'){
    const items = isPersonal()
      ? [['myTasks','我的工作'],['devList','項目列表'],['home','首頁']]
      : [['home','首頁'],['devList','項目列表'],['myTasks','我的工作']];
    if(isAdmin()) items.push(['addProject','建立項目']);
    if(isAdmin()||isManager()) items.push(['sysLogs','操作記錄']);
    return items;
  }
  if(mod==='seconds'){
    const items = isPersonal()
      ? [['myTasks','我的工作'],['secList','項目列表'],['home','首頁']]
      : [['home','首頁'],['secList','項目列表'],['myTasks','我的工作']];
    if(isAdmin()) items.push(['addProject','建立項目']);
    if(isAdmin()||isManager()) items.push(['sysLogs','操作記錄']);
    return items;
  }
  if(mod==='reviews') return [['reviews','新產品提案']];
  if(mod==='shopPages') return [['shopPages','設計頁面'],['shopMedia','圖片庫']];
  if(mod==='push'){
    const unreadN = myUnreadAnnouncements().length;
    if(isPartTimeAccount()){
      const readN0 = myActiveAnnouncements().filter(function(n){ const s=myNoticeReader(n); return s&&s.status==='read'; }).length;
      const endedN0 = announcementList().filter(function(n){ return n.status!=='進行中' && (isNoticeRecipient(n)||String(n.fromUserId)===String(currentUser.id)); }).length;
      const allN0 = pushAllSourceList().length;
      return [
        ['pushAll','所有通知（'+allN0+'）'],
        ['pushUnread','未回覆／未閱讀'+(unreadN?'（'+unreadN+'）':'')],
        ['pushRead','已讀取（'+readN0+'）'],
        ['pushEnded','已完結（'+endedN0+'）']
      ];
    }
    const readN = myActiveAnnouncements().filter(function(n){ const s=myNoticeReader(n); return s&&s.status==='read'; }).length;
    const endedN = announcementList().filter(function(n){ return n.status!=='進行中' && (isNoticeRecipient(n)||String(n.fromUserId)===String(currentUser.id)||isAdmin()||isManager()); }).length;
    const mineN = pushAllSourceList().filter(function(n){ return String(n.fromUserId)===String(currentUser.id)||isAdmin()||isManager(); }).length;
    const allN = pushAllSourceList().length;
    const items = [
      ['pushAll','所有通知（'+allN+'）'],
      ['pushUnread','未回覆／未閱讀'+(unreadN?'（'+unreadN+'）':'')],
      ['pushRead','已讀取（'+readN+'）'],
      ['pushEnded','已完結（'+endedN+'）'],
      ['pushMine','我發布的（'+mineN+'）'],
      ['pushCreate','＋ 新增通知']
    ];
    if(isAdmin()||isManager()) items.push(['pushLogs','操作記錄']);
    return items;
  }
  if(mod==='createStaff') return [['createStaff','創建員工']];
  if(mod==='staffDirectory') return [['staffDirectory','員工資料']];
  if(mod==='settings') return [['settings','更改密碼']];
  if(mod==='systemSettings'){
    const items = [['systemSettings','紅日假期'],['systemDiscounts','折扣設置'],['systemPromotions','優惠活動']];
    if(canEditRoster()) items.push(['systemShiftPeriods','時間段設置']);
    return items;
  }
  if(mod==='transfer'){
    return [
      ['transferProducts','貨品'],
      ['transferApply','貨存調動'],
      ['transferHistory','調動記錄'],
      ['transferStockLog','庫存校正記錄'],
      ['transferProductLog','主檔變更記錄']
    ];
  }
  // replenishment
  const items = isPersonal()
    ? [['myTasks','我的工作'],['repList','項目列表'],['home','首頁']]
    : [['home','首頁'],['repList','項目列表'],['myTasks','我的工作']];
  if(isAdmin()) items.push(['addProject','建立項目']);
  if(isAdmin()||isManager()) items.push(['sysLogs','操作記錄']);
  return items;
}
function isSidebarItemActive(mod, viewKey){
  if(currentModule!==mod) return false;
  if(currentView===viewKey) return true;
  if(currentView==='project'){
    if(viewKey==='devList' && mod==='production') return true;
    if(viewKey==='repList' && mod==='replenishment') return true;
  }
  if(currentView==='dailyUnit' && viewKey==='dailyProgress') return true;
  if((currentView==='pushDetail' || currentView==='pushStats') && viewKey==='pushAll') return true;
  if(currentView==='transferInventory' && viewKey==='transferProducts') return true;
  if(currentView==='posReceipt' && mod==='pos' && viewKey==='posTransactions') return true;
  return false;
}
/** 僅手機殼層（≤900px）；桌面永遠走原本常駐側欄 UI */
function isMobileChrome(){
  try{
    return !!(window.matchMedia && window.matchMedia('(max-width: 900px)').matches);
  }catch(e){ return false; }
}
function syncSidebarToggleAria(){
  const toggle = document.getElementById('sidebar-toggle');
  const side = document.getElementById('app-sidebar');
  if(!toggle) return;
  const open = !!(side && side.classList.contains('open'));
  toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  toggle.setAttribute('aria-label', open ? '關閉選單' : '開啟選單');
  toggle.title = open ? '關閉選單' : '選單';
}
function closeAppSidebar(){
  const side = document.getElementById('app-sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  if(side) side.classList.remove('open');
  if(backdrop) backdrop.classList.remove('show');
  document.body.classList.remove('sidebar-open');
  syncSidebarToggleAria();
}
function openAppSidebar(){
  // 桌面不使用抽屜；避免誤加 sidebar-open 鎖捲動
  if(!isMobileChrome()){
    closeAppSidebar();
    return;
  }
  const side = document.getElementById('app-sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  if(side) side.classList.add('open');
  if(backdrop) backdrop.classList.add('show');
  document.body.classList.add('sidebar-open');
  syncSidebarToggleAria();
}
function toggleAppSidebar(){
  if(!isMobileChrome()){
    closeAppSidebar();
    return;
  }
  const side = document.getElementById('app-sidebar');
  if(side && side.classList.contains('open')) closeAppSidebar();
  else openAppSidebar();
}
function bindAppSidebarChrome(){
  const toggle = document.getElementById('sidebar-toggle');
  const backdrop = document.getElementById('sidebar-backdrop');
  if(toggle && toggle.dataset.bound!=='1'){
    toggle.dataset.bound = '1';
    toggle.setAttribute('aria-controls', 'app-sidebar');
    toggle.addEventListener('click', function(e){
      e.preventDefault();
      e.stopPropagation();
      toggleAppSidebar();
    });
  }
  if(backdrop && backdrop.dataset.bound!=='1'){
    backdrop.dataset.bound = '1';
    backdrop.addEventListener('click', function(){ closeAppSidebar(); });
  }
  if(!window.__mobileChromeBound){
    window.__mobileChromeBound = true;
    window.addEventListener('resize', function(){
      // 回到桌面寬度時強制關閉抽屜，還原原本側欄行為
      if(!isMobileChrome()) closeAppSidebar();
    });
    document.addEventListener('keydown', function(e){
      if(e.key==='Escape' && isMobileChrome() && document.body.classList.contains('sidebar-open')){
        closeAppSidebar();
      }
    });
  }
  // 非手機時清掉可能殘留的 open 狀態
  if(!isMobileChrome()) closeAppSidebar();
  else syncSidebarToggleAria();
}
function render(){
  bindAppSidebarChrome();
  // 若目前停在不該看的模組，導回每日
  if(isPartTimeAccount() && !partTimeAllowsView(currentView)){
    currentModule='daily';
    currentView='dailyToday';
  }
  if(isPersonal() && currentModule==='production'){
    currentModule='daily';
    currentView='dailyToday';
  }
  if(currentModule==='reviews') currentView='reviews';
  const sideNav = document.getElementById('side-nav');
  if(sideNav){
    ensureSidebarNavOpen();
    const tree = getSidebarTree();
    sideNav.innerHTML = tree.map(function(l1){
      const l1Open = sidebarOpenL1===l1.id;
      const l2Html = (l1.children||[]).map(function(c){
        const mod = c.mod;
        const l2Open = sidebarOpenL2===mod;
        const inMod = currentModule===mod;
        const items = getSidebarItemsForModule(mod)||[];
        const l3 = l2Open ? ('<div class="side-l3">'+items.map(function(it){
          const k = it[0], l = it[1];
          const active = isSidebarItemActive(mod, k);
          const needsMod = (k==='home'||k==='myTasks'||k==='sysLogs'||k==='addProject');
          if(needsMod){
            return '<button type="button" class="side-link'+(active?' active':'')+'" data-call="goInModule" data-arg0="'+escHtml(String(mod))+'" data-arg1="'+escHtml(String(k))+'">'+l+'</button>';
          }
          return '<button type="button" class="side-link'+(active?' active':'')+'" data-call="go" data-arg0="'+escHtml(String(k))+'">'+l+'</button>';
        }).join('')+'</div>') : '';
        return '<div class="side-l2">'+
          '<button type="button" class="side-l2-btn'+(l2Open?' open':'')+(inMod?' active-mod':'')+'" data-call="toggleSidebarL2" data-arg0="'+escHtml(String(mod))+'">'+
          '<span>'+escHtml(c.label)+'</span><span class="side-chevron">'+(l2Open?'▾':'▸')+'</span></button>'+
          l3+'</div>';
      }).join('');
      return '<div class="side-l1">'+
        '<button type="button" class="side-l1-btn'+(l1Open?' open':'')+'" data-call="toggleSidebarL1" data-arg0="'+escHtml(String(l1.id))+'">'+
        '<span>'+escHtml(l1.label)+'</span><span class="side-chevron">'+(l1Open?'▾':'▸')+'</span></button>'+
        (l1Open ? '<div class="side-l1-body">'+l2Html+'</div>' : '')+
        '</div>';
    }).join('');
  }
  const views = {
    home: ()=> currentModule==='replenishment' ? vHomeFiltered('rep') : currentModule==='seconds' ? vHomeFiltered('sec') : currentModule==='reviews' ? vReviewBoard() : vHomeFiltered('dev'),
    shopPages: ()=> '<iframe title="網店頁面" src="/shop-canvas/editor.html" style="position:fixed;inset:0;width:100vw;height:100vh;border:0;z-index:80;background:#fff"></iframe>',
    reviews: vReviewBoard,
    devList:()=>vList('dev'), repList:()=>vList('rep'), secList:()=>vList('sec'), revList:()=>vList('rev'), myTasks:vMyTasks, addProject:vAddProject, sysLogs:vSysLogs, project:vProject,
    dailyToday:()=>vDailyToday(currentUser), roster:vRoster, clockIn:vClockIn, hold:vHold, dailyProgress:()=>vDailyProgress(currentUser),
    dailyUnit:()=>vDailyUnit(currentUser), dailyHistory:()=>vDailyHistory(currentUser),
    dailyRecords:()=>vDailyRecords(currentUser),
    dailyNew:()=>vDailyNew(currentUser), dailyRecurring:()=>vDailyRecurring(currentUser),
    dailyOpLogs:()=>vDailyOpLogs(currentUser),
    pushNotify: vPushCreate,
    pushAll: vPushAll,
    pushUnread: vPushUnread,
    pushRead: vPushRead,
    pushEnded: vPushEnded,
    pushMine: vPushMine,
    pushCreate: vPushCreate,
    pushDetail: vPushDetail,
    pushStats: vPushStats,
    pushLogs: vPushLogs,
    createStaff: vCreateStaff,
    staffDirectory: vStaffDirectory,
    settings: vPersonalSettings,
    systemSettings: vSystemSettings,
    systemDiscounts: vSystemDiscounts,
    systemPromotions: vSystemPromotions,
    systemShiftPeriods: vSystemShiftPeriods,
    transferInventory: vTransferInventory,
    transferApply: vTransferApply,
    transferHistory: vTransferHistory,
    transferStockLog: vTransferStockLog,
    transferProducts: vTransferProducts,
    transferProductLog: vTransferProductLog,
    posCashier: typeof vPosCashier==='function' ? vPosCashier : function(){ return '<div class="card"><p>POS 模組載入中…</p></div>'; },
    posTransactions: typeof vPosTransactions==='function' ? vPosTransactions : function(){ return '<div class="card"><p>POS 模組載入中…</p></div>'; },
    posReceipt: typeof vPosReceipt==='function' ? vPosReceipt : function(){ return '<div class="card"><p>POS 模組載入中…</p></div>'; },
    posMembers: typeof vPosMembers==='function' ? vPosMembers : function(){ return '<div class="card"><p>POS 模組載入中…</p></div>'; },
    posSettlement: typeof vPosSettlement==='function' ? vPosSettlement : function(){ return '<div class="card"><p>POS 模組載入中…</p></div>'; },
    posReport: typeof vPosReport==='function' ? vPosReport : function(){ return '<div class="card"><p>POS 模組載入中…</p></div>'; },
    posReset: typeof vPosReset==='function' ? vPosReset : function(){ return '<div class="card"><p>POS 模組載入中…</p></div>'; }
  };
  document.getElementById('main').innerHTML = (views[currentView]||views.home)();
  try{
    document.body.classList.toggle('pos-module', currentModule==='pos' && currentView!=='posReset');
  }catch(e){}
  afterProjectChatRender();
  refreshMailboxUi();
  refreshCloudSyncStatus();
  refreshTopStoreSelect();
}
function goInModule(mod, v){
  if(mod==='production' && isPersonal()){
    alert2('員工賬戶無法使用「開發及生產」。');
    return;
  }
  sidebarNavManual = false;
  sidebarOpenL1 = sidebarL1ForModule(mod);
  sidebarOpenL2 = mod;
  currentModule = mod;
  if(mod==='production') listType='dev';
  if(mod==='replenishment') listType='rep';
  if(mod==='seconds') listType='sec';
  if(mod==='reviews') listType='rev';
  go(v);
}
function go(v){
  if(isPartTimeAccount() && !partTimeAllowsView(v)){
    alert2('兼職賬號只能使用今日工作與通知。');
    v='dailyToday';
  }
  if(v==='transferInventory') v='transferProducts';
  if(v==='posProducts') v='posCashier';
  currentView=v; currentProject=null;
  sidebarNavManual = false;
  if(v==='devList'){
    if(isPersonal()){ currentModule='daily'; currentView='dailyToday'; }
    else { listType='dev'; currentModule='production'; }
  }
  if(v==='repList'){ listType='rep'; currentModule='replenishment'; }
  if(v==='secList'){ listType='sec'; currentModule='seconds'; }
  if(v==='revList' || v==='reviews'){ listType='rev'; currentModule='reviews'; currentView='reviews'; }
  if(v==='shopPages'){
    location.href = '/shop-canvas/editor.html';
    return;
  }
  if(v==='shopMedia'){
    location.href = '/shop-canvas/media.html';
    return;
  }
  if(v==='pushNotify' || v==='pushAll' || v==='pushUnread' || v==='pushRead' || v==='pushEnded' || v==='pushMine' || v==='pushCreate' || v==='pushDetail' || v==='pushStats' || v==='pushLogs'){ currentModule='push'; }
  if(v==='createStaff'){ currentModule='createStaff'; }
  if(v==='staffDirectory'){ currentModule='staffDirectory'; }
  if(v==='settings'){ currentModule='settings'; }
  if(v==='systemSettings' || v==='systemShiftPeriods' || v==='systemDiscounts' || v==='systemPromotions'){ currentModule='systemSettings'; }
  if(v==='transferInventory' || v==='transferApply' || v==='transferHistory' || v==='transferStockLog' || v==='transferProductLog' || v==='transferProducts'){ currentModule='transfer'; }
  if(v==='dailyToday' || v==='dailyProgress' || v==='dailyUnit' || v==='dailyHistory' || v==='dailyRecords' || v==='dailyNew' || v==='dailyRecurring' || v==='dailyOpLogs'){ currentModule='daily'; }
  if(v==='roster'){ currentModule='roster'; }
  if(v==='clockIn'){ currentModule='clockIn'; }
  if(v==='hold'){ currentModule='hold'; }
  if(v==='posCashier' || v==='posTransactions' || v==='posReceipt' || v==='posMembers' || v==='posSettlement' || v==='posReport' || v==='posReset'){ currentModule='pos'; }
  fCat='全部'; fStatus='全部'; fKw='';
  closeAppSidebar();
  render();
}
function vHomeFiltered(type){
  const scoped = projects.filter(p=>p.type===type);
  const waitConfirm = scoped.filter(p=>Array.isArray(p.stages)&&p.stages.some(s=>s.status==='待確認')).length;
  const needFix = scoped.filter(p=>Array.isArray(p.stages)&&p.stages.some(s=>s.status==='需要修改')).length;
  const myTasks = getMyTasks().filter(t=>{ const p=projects.find(x=>x.id===t.pid); return p && p.type===type; });
  const allComments = scoped.flatMap(p=>(Array.isArray(p.comments)?p.comments:[]).filter(c=>!c.removed).map(c=>({...c, pname:p.name, pid:p.id}))).slice(0,3);
  const title = projectTypeLabel(type)+'首頁';
  const recorded = type==='rev' ? scoped.filter(function(p){
    return (p.stages||[]).some(function(s){ return String(s.content||'').trim() || (s.files||[]).length; });
  }).length : 0;
  const stats = type==='rev'
    ? `<div class="stat"><div class="num blue">${scoped.length}</div><div class="lbl">評價總數</div></div>
      <div class="stat"><div class="num green">${recorded}</div><div class="lbl">已有內容</div></div>
      <div class="stat"><div class="num orange">${scoped.length-recorded}</div><div class="lbl">尚未上傳</div></div>
      <div class="stat"><div class="num purple">${myTasks.length}</div><div class="lbl">我負責的</div></div>`
    : `<div class="stat"><div class="num blue">${scoped.length}</div><div class="lbl">項目總數</div></div>
      <div class="stat"><div class="num orange">${waitConfirm}</div><div class="lbl">待確認</div></div>
      <div class="stat"><div class="num red">${needFix}</div><div class="lbl">需要修改</div></div>
      <div class="stat"><div class="num green">${myTasks.length}</div><div class="lbl">我的待辦</div></div>`;
  return `<div class="card">
    <h2>🏭 ${title}｜${todayStr()}</h2>
    <div class="stats">
      ${stats}
    </div>
  </div>
  ${!isAdmin() ? `<div class="card"><h2>📌 我的待辦工作（${myTasks.length}）</h2>
    ${myTasks.length? `<div class="table-wrap"><table><tr><th>項目</th><th>產品編號</th><th>工作階段</th><th>期限</th><th>狀態</th></tr>
    ${myTasks.map(t=>`<tr class="clickable" data-call="openProject" data-arg0="${escHtml(String(t.pid))}" data-arg1="flow"><td>${t.pname}</td><td>${t.code}</td><td>${t.stage}</td><td>${t.deadline||'—'}</td><td>${stTag(t.status)}</td></tr>`).join('')}
    </table></div>` : '<p style="color:#888">暫時沒有待辦工作。</p>'}
  </div>`:''}
  <div class="card"><h2>💬 最新留言</h2>
    ${allComments.length? allComments.map(c=>`<div class="msg" style="cursor:pointer" data-call="openProject" data-arg0="${escHtml(String(c.pid))}" data-arg1="chat">
      <div class="mhead"><span class="mname">${userName(c.by)}</span><span class="tag dept">${userDept(c.by)}</span>
      <span class="mtime">${c.time}</span><span class="tag s-pending">${c.pname}</span></div>
      <div class="mbody">${fmtMention(c.text)}</div></div>`).join('') : '<p style="color:#888">暫無留言。</p>'}
  </div>
  <div class="card"><h2>📂 項目列表</h2>${projTable(scoped)}</div>`;
}
function openProject(pid, tab){
  const p=projects.find(x=>x.id===pid);
  if(!p) return;
  if(p.type==='rev'){
    currentModule='reviews';
    currentView='reviews';
    currentProject=null;
    closeAppSidebar();
    render();
    return;
  }
  if(p.type!=='rep' && p.type!=='sec' && isPersonal()){
    alert2('員工賬戶無法使用「開發及生產」。');
    return;
  }
  currentModule = moduleForProject(p);
  currentProject=pid; currentView='project'; currentTab=tab||'overview'; commentFilter='全部'; render();
}
function setTab(t){ currentTab=t; render(); }

/* ═══════════ 首頁 ═══════════ */
function vHome(){
  const dev = projects.filter(p=>p.type==='dev'), rep = projects.filter(p=>p.type==='rep');
  const waitConfirm = projects.filter(p=>p.stages.some(s=>s.status==='待確認')).length;
  const needFix = projects.filter(p=>p.stages.some(s=>s.status==='需要修改')).length;
  const myTasks = getMyTasks();
  const allComments = projects.flatMap(p=>p.comments.filter(c=>!c.removed).map(c=>({...c, pname:p.name, pid:p.id}))).slice(0,3);
  return `<div class="card">
    <h2>🏭 生產部首頁｜${todayStr()}</h2>
    <div class="stats">
      <div class="stat"><div class="num blue">${dev.length}</div><div class="lbl">開發及生產項目</div></div>
      <div class="stat"><div class="num purple">${rep.length}</div><div class="lbl">補貨項目</div></div>
      <div class="stat"><div class="num orange">${waitConfirm}</div><div class="lbl">待確認</div></div>
      <div class="stat"><div class="num red">${needFix}</div><div class="lbl">需要修改</div></div>
    </div>
  </div>
  ${!isAdmin() ? `<div class="card"><h2>📌 我的待辦工作（${myTasks.length}）</h2>
    ${myTasks.length? `<div class="table-wrap"><table><tr><th>項目</th><th>產品編號</th><th>工作階段</th><th>期限</th><th>狀態</th></tr>
    ${myTasks.map(t=>`<tr class="clickable" data-call="openProject" data-arg0="${escHtml(String(t.pid))}" data-arg1="flow"><td>${t.pname}</td><td>${t.code}</td><td>${t.stage}</td><td>${t.deadline||'—'}</td><td>${stTag(t.status)}</td></tr>`).join('')}
    </table></div>` : '<p style="color:#888">暫時沒有待辦工作。</p>'}
  </div>`:''}
  <div class="card"><h2>💬 最新留言</h2>
    ${allComments.length? allComments.map(c=>`<div class="msg" style="cursor:pointer" data-call="openProject" data-arg0="${escHtml(String(c.pid))}" data-arg1="chat">
      <div class="mhead"><span class="mname">${userName(c.by)}</span><span class="tag dept">${userDept(c.by)}</span>
      <span class="mtime">${c.time}</span><span class="tag s-pending">${c.pname}</span></div>
      <div class="mbody">${fmtMention(c.text)}</div></div>`).join('') : '<p style="color:#888">暫無留言。</p>'}
  </div>
  <div class="card"><h2>📂 全部項目</h2>${projTable(projects)}</div>`;
}
function getProjectTodosForUser(user){
  user=user||currentUser;
  if(!user) return [];
  // 員工（personal）看自己的經手階段；管理員也可在「我的工作」看到自己被指派的
  if(!(user.role==='personal' || user.identity==='員工' || user.role==='system_admin')) return [];
  const out=[];
  projects.forEach(p=>{
    if(isProjectLocked(p)) return;
    p.stages.forEach((s,idx)=>{
      if(!isStageHandler(s, user.id)||stageDone(s)) return;
      if(!['進行中','待處理','需要修改','待確認','未開始'].includes(s.status)) return;
      const prevDone=idx===0||p.stages.slice(0,idx).every(stageDone);
      if(!(prevDone||s.status!=='未開始')) return;
      out.push({
        pid:p.id, idx:idx, pname:p.name, code:p.code, stage:s.name,
        deadline:s.deadline, status:s.status, type:p.type,
        content:s.content||'', files:s.files||[]
      });
    });
  });
  return out;
}
function getMyTasks(){
  return getProjectTodosForUser(currentUser).map(t=>({
    pid:t.pid, pname:t.pname, code:t.code, stage:t.stage, deadline:t.deadline, status:t.status
  })).filter(function(t){
    // 員工職位不可見開發及生產項目
    if(!isPersonal()) return true;
    var p=projects.find(function(x){ return x.id===t.pid; });
    return p && (p.type==='rep' || p.type==='sec' || p.type==='rev');
  });
}

/* ═══════════ 項目列表 ═══════════ */
function projTable(list){
  const rows = sortProjectsNewestFirst(list);
  if(!rows.length) return '<p style="color:#888">沒有符合條件的項目。</p>';
  return `<div class="table-wrap"><table>
    <tr><th>建立日期</th><th>圖片</th><th>${listType==='rev'?'評價標題':'產品編號'}</th><th>${listType==='rev'?'評價摘要':'項目簡介'}</th><th>類別</th><th>類型</th><th>目前階段</th><th>狀態</th><th>完成進度</th></tr>
    ${rows.map(p=>{const pct=projProgress(p);return `<tr class="clickable" data-call="openProject" data-arg0="${escHtml(String(p.id))}">
      <td style="font-size:12px">${p.created}</td><td>${projThumbHtml(p,44)}</td>
      <td><b>${p.code}</b></td><td>${p.name}</td><td>${p.cat}</td><td>${typeTag(p.type)}</td>
      <td>${currentStage(p)}</td><td>${stTag(projStatus(p))}</td>
      <td style="min-width:100px"><div class="pbar"><div style="width:${pct}%"></div></div><div style="font-size:11px;text-align:right;color:#2e7d32">${pct}%</div></td>
    </tr>`;}).join('')}</table></div>`;
}
function reviewCardText(p){
  const stage = (p && p.stages && p.stages[0]) || {};
  const content = String(stage.content||'').trim();
  if(content) return content;
  const desc = String(p && p.desc || '').trim();
  if(desc) return desc;
  const name = String(p && p.name || '').trim();
  const code = String(p && p.code || '').trim();
  if(name && code && name!==code) return code+'\n'+name;
  return name || code || '（沒有內容）';
}
function reviewAuthorLabel(p){
  const id = String((p && (p.createdBy || p.owner)) || '');
  const name = userName(id);
  if(name && name!=='—') return name;
  const log = Array.isArray(p && p.logs) ? p.logs.find(function(l){ return l && l.userName; }) : null;
  return (log && log.userName) || '—';
}
function reviewTimeLabel(p){
  if(p && p.publishedAt) return String(p.publishedAt);
  const logs = Array.isArray(p && p.logs) ? p.logs : [];
  const published = logs.find(function(l){ return l && l.action==='發佈評價' && l.time; });
  if(published) return String(published.time);
  const created = logs.find(function(l){ return l && l.action==='建立項目' && l.time; });
  if(created) return String(created.time);
  const ms = Number(p && p.createdAtMs);
  if(ms>0){
    const parts = new Intl.DateTimeFormat('zh-HK', {
      timeZone:'Asia/Hong_Kong', year:'numeric', month:'numeric', day:'numeric',
      hour:'2-digit', minute:'2-digit', hour12:false
    }).formatToParts(new Date(ms));
    const g = function(type){ return (parts.find(function(x){ return x.type===type; })||{}).value || ''; };
    return g('year')+'年'+g('month')+'月'+g('day')+'日 '+g('hour')+':'+g('minute');
  }
  return String(p && p.created || '');
}
function vReviewBoard(){
  const list = sortProjectsNewestFirst(projects.filter(function(p){ return p && p.type==='rev'; }));
  const cards = list.map(function(p){
    const stage = (p.stages||[])[0] || {};
    const images = (stage.files||[]).length ? '<div style="margin-top:8px">'+secondsImageTiles(stage.files)+'</div>' : '';
    return '<div class="review-card">'
      +'<div class="review-body">'+escHtml(reviewCardText(p))+'</div>'
      +images
      +'<div class="review-meta">'+escHtml(reviewAuthorLabel(p))+'　'+escHtml(reviewTimeLabel(p))+'</div>'
      +'</div>';
  }).join('');
  return '<div class="card">'
    +'<div class="review-board-head"><h2>💡 新產品提案</h2>'
    +'<button type="button" class="btn sm" data-call="askAddReview">新增提案</button></div>'
    +(cards || '<p style="color:#888">還沒有新產品提案。</p>')
    +'</div>';
}
function askAddReview(){
  if(!canCreateProjectType('rev')){ alert2('無法新增提案。'); return; }
  showModal('<h3>新增提案</h3>'
    +'<label>提案內容</label><textarea id="rv-new-text" placeholder="輸入提案內容" style="min-height:140px"></textarea>'
    +'<div class="actions"><button class="btn gray sm" onclick="closeModal()">取消</button>'
    +'<button class="btn sm" data-call="saveNewReview">發佈</button></div>');
  setTimeout(function(){
    const el = document.getElementById('rv-new-text');
    if(el) el.focus();
  }, 0);
}
let reviewSaving = false;
async function saveNewReview(){
  if(reviewSaving) return;
  if(!canCreateProjectType('rev')){ alert2('無法新增提案。'); return; }
  if(!requireCloud('新增提案')) return;
  if(!projectsHydrated){ alert2('提案資料仍在載入，請稍候再發佈。'); return; }
  const text = String(((document.getElementById('rv-new-text')||{}).value)||'').trim();
  if(!text){ alert2('請輸入提案內容。'); return; }
  reviewSaving = true;
  const p = {
    id:'V'+String(revProjSeq++).padStart(3,'0'),
    type:'rev',
    code:text.slice(0, 24),
    name:text.slice(0, 40),
    cat:'',
    icon:'💬',
    owner:currentUser.id,
    createdBy:currentUser.id,
    created:todayStr(),
    createdAtMs:Date.now(),
    publishedAt:nowStr(),
    due:'',
    desc:text,
    status:'進行中',
    files:[],
    linkedProducts:[],
    stages:[mkStage('上傳評價內容', [currentUser.id], '進行中', { content:text })],
    comments:[],
    logs:[]
  };
  projects.unshift(p);
  addProjLog(p, '發佈評價', text.slice(0, 40));
  try{
    await persistProjectsNow();
  }catch(e){
    reviewSaving = false;
    noteCloudError(e);
    alert2('評價未能同步到雲端：'+(e.message||e));
    render();
    return;
  }
  reviewSaving = false;
  closeModal();
  currentModule = 'reviews';
  currentView = 'reviews';
  render();
}
function vMyReviewTasks(){
  const mine = projects.filter(function(p){
    if(!p || p.type!=='rev') return false;
    if(String(p.owner||'')===String(currentUser && currentUser.id)) return true;
    if(String(p.createdBy||'')===String(currentUser && currentUser.id)) return true;
    return (p.stages||[]).some(function(s){ return isStageHandler(s, currentUser && currentUser.id); });
  });
  return `<div class="card"><h2>📌 我的評價（${mine.length}）</h2>
    <p style="font-size:13px;color:#666;margin-bottom:10px">你建立的新產品提案。</p>
    ${mine.length?`<div class="table-wrap"><table><tr><th>評價標題</th><th>評價摘要</th><th>內容</th><th>操作</th></tr>
    ${mine.map(function(p){
      const s = (p.stages||[])[0] || {};
      const has = String(s.content||'').trim() || (s.files||[]).length;
      return '<tr><td><b>'+escHtml(p.code||'')+'</b></td><td>'+escHtml(p.name||'')+'</td><td>'+(has?'已有內容':'尚未上傳')+'</td>'
        +'<td><button class="btn sm" data-call="openProject" data-arg0="'+escHtml(String(p.id))+'" data-arg1="flow">查看／補內容</button></td></tr>';
    }).join('')}</table></div>`:'<p style="color:#888">你還沒有新產品提案。</p>'}
  </div>`;
}
function vList(type){
  if(type==='rev') return vReviewBoard();
  listType = type;
  let list = projects.filter(p=>p.type===type);
  if(fCat!=='全部') list = list.filter(p=>p.cat===fCat);
  if(fStatus!=='全部') list = list.filter(p=>projStatus(p)===fStatus);
  if(fKw) list = list.filter(p=>(p.code+p.name+p.desc+p.cat).toLowerCase().includes(fKw.toLowerCase()));
  return `<div class="card">
    <h2>${type==='rev'?'💡 新產品提案':type==='sec'?'🏷️ 次貨處理項目':type==='dev'?'📐 開發及生產項目':'🔄 補貨項目'}（${list.length}）</h2>
    <div class="filters">
      <select onchange="fCat=this.value;render()"><option ${fCat==='全部'?'selected':''}>全部</option>${CATEGORIES.map(c=>`<option ${fCat===c?'selected':''}>${c}</option>`).join('')}</select>
      <select onchange="fStatus=this.value;render()">${['全部','草稿','進行中','待確認','需要修改','已完成','暫停','已取消','已封存'].map(s=>`<option ${fStatus===s?'selected':''}>${s}</option>`).join('')}</select>
      <input type="text" placeholder="搜尋編號／名稱／內容" value="${fKw}" onchange="fKw=this.value;render()">
      ${(isAdmin()||type==='rev')?`<button class="btn sm" onclick="go('addProject')">${type==='rev'?'＋ 建立評價':'＋ 建立新項目'}</button>`:''}${isAdmin()?`<button class="btn gray sm" data-call="exportProjectsCsv" data-arg0="${escHtml(String(type))}">匯出資料</button>`:''}
    </div>
    ${projTable(list)}
  </div>`;
}

/* ═══════════ 我的工作 ═══════════ */
function vMyTasks(){
  if(currentModule==='reviews') return vMyReviewTasks();
  if(isAdmin() && !isPersonal()){
    // 純管理層：顯示待確認及各經手人概況
    const waits = [];
    projects.forEach(p=>p.stages.forEach(s=>{ if(s.status==='待確認') waits.push({p,s}); }));
    const staffRows = listAssignableStaff().map(u=>{
      let n=0; projects.forEach(p=>p.stages.forEach(s=>{ if(isStageHandler(s,u.id)&&!stageDone(s)) n++; }));
      return `<tr><td>${escHtml(u.name)}</td><td>${escHtml(u.position||u.dept||'')}</td><td><b>${n}</b></td></tr>`;
    }).join('');
    return `<div class="card"><h2>✅ 等待管理層確認（${waits.length}）</h2>
      ${waits.length?`<div class="table-wrap"><table><tr><th>項目</th><th>階段</th><th>經手人</th><th>操作</th></tr>
      ${waits.map(({p,s})=>`<tr><td>${p.code} ${p.name}</td><td>${s.name}</td><td>${escHtml(stageHandlersLabel(s))}</td>
        <td><button class="btn sm" data-call="openProject" data-arg0="${escHtml(String(p.id))}" data-arg1="flow">處理</button></td></tr>`).join('')}</table></div>`:'<p style="color:#888">沒有等待確認的階段。</p>'}
    </div>
    <div class="card"><h2>👥 各經手人待辦工作（經理／主管）</h2>
      <div class="table-wrap"><table><tr><th>經手人</th><th>職位</th><th>待辦階段數</th></tr>
      ${staffRows||'<tr><td colspan="3" style="color:#888">尚無經理／主管。請先創建職位為「經理」或「主管」的賬號並指派經手人。</td></tr>'}
      </table></div></div>`;
  }
  const tasks = getMyTasks();
  const doneList = [];
  projects.forEach(p=>{
    if(isPersonal() && p.type!=='rep' && p.type!=='sec' && p.type!=='rev') return;
    p.stages.forEach(s=>{ if(isStageHandler(s,currentUser.id)&&s.status==='已完成') doneList.push({p,s}); });
  });
  const emptyHint = '<p style="color:#888">暫時沒有待辦。請在項目工作流程把階段經手人指派後，即可在此處理。</p>';
  return `<div class="card"><h2>📌 我的待辦工作（${tasks.length}）</h2>
    <p style="font-size:13px;color:#666;margin-bottom:10px">${isPersonal()?'補貨及次貨處理中指派給你的階段會顯示於此，可點擊進入處理。':'開發及生產／補貨／次貨處理中指派給你的階段會顯示於此，可點擊進入處理。'}</p>
    ${tasks.length?`<div class="table-wrap"><table><tr><th>項目</th><th>產品編號</th><th>工作階段</th><th>完成期限</th><th>狀態</th><th>操作</th></tr>
    ${tasks.map(t=>`<tr><td>${t.pname}</td><td>${t.code}</td><td>${t.stage}</td><td>${t.deadline||'—'}</td><td>${stTag(t.status)}</td>
      <td><button class="btn sm" data-call="openProject" data-arg0="${escHtml(String(t.pid))}" data-arg1="flow">查看／處理</button></td></tr>`).join('')}</table></div>`:emptyHint}
  </div>
  <div class="card"><h2>✔️ 我已完成的階段（${doneList.length}）</h2>
    ${doneList.length?`<div class="table-wrap"><table><tr><th>項目</th><th>階段</th><th>完成日期</th></tr>
    ${doneList.map(({p,s})=>`<tr class="clickable" data-call="openProject" data-arg0="${escHtml(String(p.id))}" data-arg1="flow"><td>${p.code} ${p.name}</td><td>${s.name}</td><td>${s.completedAt||'—'}</td></tr>`).join('')}</table></div>`:'<p style="color:#888">暫無記錄。</p>'}
  </div>`;
}

/* ═══════════ 項目詳情 ═══════════ */
function vProject(){
  const p = projects.find(x=>x.id===currentProject);
  if(!p) return vHome();
  const pct = projProgress(p);
  const tabs = [['overview','項目概覽'],['flow','工作流程'],['files','文件及圖片'],['chat','項目對話'],['logs','操作記錄']];
  return `<div class="card">
    <button class="btn gray sm" data-call="go" data-arg0="${escHtml(listViewForType(p.type))}">← 返回列表</button>
    <div style="display:flex;gap:14px;align-items:center;margin-top:12px;flex-wrap:wrap">
      ${projThumbHtml(p,64)}
      <div style="flex:1;min-width:200px">
        <h2 style="margin-bottom:4px">${p.code}｜${p.name}</h2>
        <div style="font-size:13px;color:#777">${typeTag(p.type)} <span class="tag dept">${p.cat}</span> ${stTag(projStatus(p))}
          <span style="margin-left:6px">負責人：${userName(p.owner)}</span></div>
      </div>
      <div style="min-width:140px;text-align:right">
        <div style="font-size:22px;font-weight:bold;color:#2e7d32">${pct}%</div>
        <div class="pbar"><div style="width:${pct}%"></div></div>
        <div style="font-size:11px;color:#888;margin-top:2px">目前階段：${currentStage(p)}</div>
      </div>
    </div>
    <div class="tabs" style="margin-top:14px">
      ${tabs.map(([k,l])=>`<button class="${currentTab===k?'active':''}" data-call="setTab" data-arg0="${escHtml(String(k))}">${l}${k==='chat'?`（${p.comments.filter(c=>!c.removed).length}）`:''}</button>`).join('')}
    </div>
    ${{overview:tabOverview, flow:tabFlow, files:tabFiles, chat:tabChat, logs:tabLogs}[currentTab](p)}
  </div>`;
}

function groupedLinkedProductsHtml(items, opts){
  opts = opts || {};
  const editable = !!opts.editable;
  const list = Array.isArray(items) ? items : [];
  if(!list.length){
    return '<p style="color:#888;font-size:13px;margin:6px 0">尚未添加產品。</p>';
  }
  const groups = {};
  list.forEach(function(it){
    const cat = String(it.category || '其他').trim() || '其他';
    (groups[cat] = groups[cat] || []).push(it);
  });
  const cats = Object.keys(groups).sort(function(a,b){ return a.localeCompare(b,'zh-Hant'); });
  return cats.map(function(cat){
    const rows = groups[cat].map(function(it){
      const qty = it.qty!=null && it.qty!=='' ? String(it.qty) : '1';
      const qtyHtml = editable
        ? '<input type="number" min="1" step="1" value="'+escHtml(qty)+'" style="width:72px" data-product-id="'+escHtml(String(it.productId))+'" onchange="npSetRepProductQtyEl(this)">'
        : escHtml(qty);
      const removeHtml = editable
        ? '<button type="button" class="btn red sm" data-call="npRemoveRepProduct" data-arg0="'+escHtml(String(it.productId))+'">移除</button>'
        : '';
      return '<tr>'
        +'<td><b>'+escHtml(it.model||it.productId||'')+'</b></td>'
        +'<td>'+escHtml(it.name||'')+'</td>'
        +'<td>'+escHtml(it.color||'—')+'</td>'
        +'<td>'+qtyHtml+'</td>'
        +(editable?'<td>'+removeHtml+'</td>':'')
        +'</tr>';
    }).join('');
    return '<div style="border:1px solid #e0e0e0;border-radius:10px;padding:10px 12px;margin:0 0 10px;background:#fff">'
      +'<div style="font-weight:700;margin:0 0 8px">'+escHtml(cat)+'（'+groups[cat].length+'）</div>'
      +'<div class="table-wrap"><table><tr><th>型號</th><th>商品名</th><th>顏色</th><th>數量</th>'+(editable?'<th></th>':'')+'</tr>'
      +rows+'</table></div></div>';
  }).join('');
}

function tabOverview(p){
  const lockedNote = isProjectLocked(p)
    ? `<div class="info-banner" style="margin-bottom:12px">🔒 項目目前為「${escHtml(p.status)}」${p.statusReason?'：'+escHtml(p.statusReason):''}${p.statusChangedAt?'（'+escHtml(p.statusChangedAt)+'）':''}。${p.status==='草稿'?'請繼續編輯後建立項目，階段尚未開始。':'階段推進已鎖定。'}</div>`
    : '';
  const hist = Array.isArray(p.revisions) && p.revisions.length
    ? `<div style="margin-top:12px"><h3>修改紀錄（保留修改前版本）</h3>
        <div class="table-wrap"><table><tr><th>時間</th><th>人員</th><th>變更摘要</th></tr>
        ${p.revisions.slice(0,10).map(r=>`<tr><td style="font-size:11px;white-space:nowrap">${escHtml(r.time||'')}</td><td>${escHtml(r.byName||'')}</td><td style="font-size:12px">${escHtml(r.summary||'')}</td></tr>`).join('')}
        </table></div></div>`
    : '';
  const linked = Array.isArray(p.linkedProducts) ? p.linkedProducts : [];
  const linkedBlock = p.type==='rep'
    ? `<div style="margin-top:14px"><h3>補貨產品（按類型歸類）</h3>${groupedLinkedProductsHtml(linked)}</div>`
    : '';
  const draftBtns = (isAdmin() && p.status==='草稿')
    ? `<button class="btn green sm" data-call="continueReplenishmentDraft" data-arg0="${escHtml(String(p.id))}">繼續編輯草稿</button>`
    : '';
  return `${lockedNote}<div class="table-wrap"><table>
    <tr><th style="width:130px">項目編號</th><td>${p.id}</td></tr>
    <tr><th>建立工作日期</th><td>${p.created}</td></tr>
    <tr><th>項目類型</th><td>${typeTag(p.type)}</td></tr>
    <tr><th>產品編號</th><td><b>${escHtml(p.code)}</b></td></tr>
    <tr><th>項目簡介</th><td>${escHtml(p.name)}</td></tr>
    <tr><th>產品類別</th><td>${escHtml(p.cat)}</td></tr>
    <tr><th>項目負責人</th><td>${userName(p.owner)}（${userDept(p.owner)}）</td></tr>
    <tr><th>項目建立人</th><td>${userName(p.createdBy)}</td></tr>
    <tr><th>預計完成日期</th><td>${escHtml(p.due||'—')}</td></tr>
    <tr><th>目前階段</th><td>${currentStage(p)}</td></tr>
    <tr><th>整體狀態</th><td>${stTag(projStatus(p))}</td></tr>
    <tr><th>項目詳細</th><td style="white-space:pre-wrap">${escHtml(p.desc||'')}</td></tr>
  </table></div>
  ${linkedBlock}
  ${isAdmin()?`<div class="actions-row">
    ${draftBtns}
    <button class="btn warn sm" data-call="askEditProject" data-arg0="${escHtml(String(p.id))}">編輯項目資料</button>
    <button class="btn red sm" data-call="askProjectLifecycle" data-arg0="${escHtml(String(p.id))}">暫停／取消／封存</button>
    ${p.status==='暫停'?`<button class="btn green sm" data-call="resumeProject" data-arg0="${escHtml(String(p.id))}">恢復進行</button>`:''}
  </div>`:''}
  ${hist}`;
}

let epCoverDraft = null; // {name, dataUrl} | null
let epCoverRemove = false;

function epCoverSrc(p){
  if(!p || !p.coverUrl) return '';
  if(p.coverFileId) return withFileToken(apiUrl('/api/files/'+p.coverFileId));
  return withFileToken(p.coverUrl);
}
function epCoverPreviewHtml(p){
  if(epCoverDraft){
    return `<div style="display:flex;align-items:center;gap:10px;margin:8px 0">
      <div class="thumb" style="width:64px;height:64px"><img src="${epCoverDraft.dataUrl}" alt=""></div>
      <div style="font-size:13px">${escHtml(epCoverDraft.name||'新封面')}
        <div style="color:#888;font-size:12px;margin-top:2px">將於儲存時更新封面</div>
        <div><button type="button" class="btn gray sm" data-call="epClearCover" data-arg0="${escHtml(String(p.id))}">清除</button></div>
      </div></div>`;
  }
  if(epCoverRemove){
    return `<div style="margin:8px 0">
      <p style="font-size:12px;color:#888;margin:0 0 6px">已標記清除封面（儲存後使用預設圖示）。</p>
      <button type="button" class="btn gray sm" data-call="epUndoClearCover" data-arg0="${escHtml(String(p.id))}">取消清除</button>
    </div>`;
  }
  if(p && p.coverUrl){
    return `<div style="display:flex;align-items:center;gap:10px;margin:8px 0">
      <div class="thumb" style="width:64px;height:64px"><img src="${epCoverSrc(p)}" alt=""></div>
      <div style="font-size:13px">目前封面
        <div style="color:#888;font-size:12px;margin-top:2px">可重新上傳以更換</div>
        <div><button type="button" class="btn gray sm" data-call="epClearCover" data-arg0="${escHtml(String(p.id))}">清除封面</button></div>
      </div></div>`;
  }
  return '<p style="font-size:12px;color:#888;margin:6px 0">目前無封面（將使用預設圖示）。可上傳圖片作為封面。</p>';
}
function epRenderCoverPreview(pid){
  const p = projects.find(x=>x.id===pid);
  const el = document.getElementById('ep-cover-preview');
  if(el) el.innerHTML = epCoverPreviewHtml(p||{});
}
function epClearCover(pid){
  epCoverDraft = null;
  epCoverRemove = true;
  const input = document.getElementById('ep-cover');
  if(input) input.value = '';
  epRenderCoverPreview(pid);
}
function epUndoClearCover(pid){
  epCoverRemove = false;
  epRenderCoverPreview(pid);
}
async function epOnCoverPick(input, pid){
  const f = input.files && input.files[0];
  if(!f) return;
  if(!(f.type||'').startsWith('image/')){
    alert2('封面請選擇圖片檔（JPG／PNG／GIF／WebP）。');
    input.value = '';
    return;
  }
  try{
    epCoverDraft = { name:f.name, dataUrl: await readFileAsDataUrl(f) };
    epCoverRemove = false;
    epRenderCoverPreview(pid);
  }catch(e){
    alert2('讀取封面失敗，請重試。');
    input.value = '';
  }
}
function askEditProject(pid){
  if(!isAdmin()){ alert2('只有系統管理員可以編輯項目。'); return; }
  const p = projects.find(x=>x.id===pid);
  if(!p) return;
  epCoverDraft = null;
  epCoverRemove = false;
  showModal(`<h3>編輯項目資料</h3>
    <label>項目封面圖片</label>
    <input type="file" id="ep-cover" accept="image/*" onchange="epOnCoverPick(this,'${pid}')">
    <div id="ep-cover-preview">${epCoverPreviewHtml(p)}</div>
    <p style="font-size:12px;color:#888;margin:4px 0 10px">封面用於列表／標題縮圖，不會加入「文件及圖片」。</p>
    ${p.type==='sec'
      ? `<label>商品</label>
        <p style="font-size:12px;color:#888;margin:0 0 6px">從已輸入的商品選擇。可輸入編號、名稱或類型篩選。</p>
        <input type="text" id="ep-sec-kw" placeholder="輸入關鍵字篩選" oninput="npRenderEditSecPicker()">
        <select id="ep-sec-pick" data-selected=""></select>`
      : `<label>產品編號</label><input type="text" id="ep-code" value="${escHtml(p.code)}">
    <label>項目簡介</label><input type="text" id="ep-name" value="${escHtml(p.name)}">
    <label>產品類別</label><select id="ep-cat">${CATEGORIES.map(c=>`<option${c===p.cat?' selected':''}>${c}</option>`).join('')}</select>`}
    <label>項目負責人</label><select id="ep-owner">${projectAssigneeOpts(p.owner)}</select>
    <label>預計完成日期</label><input type="date" id="ep-due" value="${(p.due&&p.due!=='—')?p.due:''}">
    <label>項目詳細內容</label><textarea id="ep-desc">${escHtml(p.desc||'')}</textarea>
    <p style="font-size:12px;color:#888;margin-top:8px">儲存時會保留修改前版本摘要於「修改紀錄」。</p>
    <div class="actions">
      <button class="btn sm gray" onclick="closeModal()">取消</button>
      <button class="btn sm green" data-call="saveProjectEdit" data-arg0="${escHtml(String(pid))}">儲存變更</button>
    </div>`);
  if(p.type==='sec'){
    const linkedId = (p.linkedProducts && p.linkedProducts[0] && (p.linkedProducts[0].productId || p.linkedProducts[0].id)) || '';
    loadTransferProducts().then(function(){
      const sel = document.getElementById('ep-sec-pick');
      if(!sel) return;
      const matched = findTransferProduct(linkedId) || (transferProductsCache||[]).find(function(item){
        return transferProductModel(item)===String(p.code||'') || String(item.id)===String(p.code||'');
      });
      if(matched) sel.setAttribute('data-selected', transferProductUid(matched));
      npRenderEditSecPicker();
    }).catch(function(){ npRenderEditSecPicker(); });
  }
}
async function saveProjectEdit(pid){
  if(!isAdmin()){ alert2('只有系統管理員可以編輯項目。'); return; }
  const p = projects.find(x=>x.id===pid);
  if(!p) return;
  let code = ((document.getElementById('ep-code')||{}).value||'').trim();
  let name = ((document.getElementById('ep-name')||{}).value||'').trim();
  let cat = ((document.getElementById('ep-cat')||{}).value||p.cat);
  let secLinked = null;
  if(p.type==='sec'){
    const picked = findTransferProduct(((document.getElementById('ep-sec-pick')||{}).value)||'');
    if(!picked){ alert2('請選擇商品。'); return; }
    const fields = secProductFields(picked);
    code = fields.code;
    name = fields.name;
    cat = fields.cat;
    secLinked = fields.linked;
  }
  const owner = ((document.getElementById('ep-owner')||{}).value||p.owner);
  const due = ((document.getElementById('ep-due')||{}).value||'').trim() || '—';
  const desc = ((document.getElementById('ep-desc')||{}).value||'').trim();
  if(!code||!name){ alert2(p.type==='sec'?'請選擇商品。':'請輸入產品編號及項目簡介。'); return; }
  const coverChanged = !!(epCoverDraft || (epCoverRemove && p.coverUrl));
  if(coverChanged && !requireCloud('更新封面')) return;
  const before = {
    code:p.code, name:p.name, cat:p.cat, owner:p.owner, due:p.due, desc:p.desc||'',
    coverUrl:p.coverUrl||null, coverFileId:p.coverFileId||null
  };
  const changes = [];
  if(before.code!==code) changes.push('編號 '+before.code+' → '+code);
  if(before.name!==name) changes.push('簡介');
  if(before.cat!==cat) changes.push('類別 '+before.cat+' → '+cat);
  if(before.owner!==owner) changes.push('負責人 '+userName(before.owner)+' → '+userName(owner));
  if(before.due!==due) changes.push('完成日 '+before.due+' → '+due);
  if(before.desc!==desc) changes.push('詳細內容');
  if(epCoverDraft) changes.push('更新封面');
  else if(epCoverRemove && before.coverUrl) changes.push('清除封面');
  if(!changes.length){ closeModal(); alert2('沒有變更。'); return; }
  let nextCoverUrl = p.coverUrl || null;
  let nextCoverFileId = p.coverFileId || null;
  if(epCoverDraft){
    try{
      const up = await cloudUploadDataUrl(epCoverDraft.name, epCoverDraft.dataUrl, { title:'上傳封面' });
      nextCoverUrl = up.dataUrl;
      nextCoverFileId = up.driveFileId || null;
    }catch(_e){
      return;
    }
  } else if(epCoverRemove){
    nextCoverUrl = null;
    nextCoverFileId = null;
  }
  if(!Array.isArray(p.revisions)) p.revisions = [];
  p.revisions.unshift({
    time: nowStr(),
    by: currentUser.id,
    byName: currentUser.name,
    summary: changes.join('；'),
    snapshot: before
  });
  if(p.revisions.length>30) p.revisions = p.revisions.slice(0,30);
  p.code = code; p.name = name; p.cat = cat; p.owner = owner; p.due = due; p.desc = desc;
  if(secLinked) p.linkedProducts = [secLinked];
  p.coverUrl = nextCoverUrl;
  p.coverFileId = nextCoverFileId;
  addProjLog(p,'編輯項目資料', changes.join('；'));
  epCoverDraft = null;
  epCoverRemove = false;
  try{
    await persistProjectsNow();
  }catch(e){
    noteCloudError(e);
    alert2('已套用變更，但雲端同步失敗：'+(e.message||e));
    closeModal();
    render();
    return;
  }
  closeModal();
  render();
  alert2('已儲存項目資料，並保留修改前版本摘要。');
}
function askProjectLifecycle(pid){
  if(!isAdmin()){ alert2('只有系統管理員可以變更項目狀態。'); return; }
  const p = projects.find(x=>x.id===pid);
  if(!p) return;
  const cur = p.status||'進行中';
  showModal(`<h3>暫停／取消／封存項目</h3>
    <p style="font-size:13px;color:#666;margin-bottom:8px">目前狀態：<b>${escHtml(projStatus(p))}</b>。請選擇操作；原因可留空。</p>
    <label>操作</label>
    <select id="pl-act">
      <option value="暫停"${cur==='暫停'?' selected':''}>暫停（可稍後恢復）</option>
      <option value="已取消"${cur==='已取消'?' selected':''}>取消項目</option>
      <option value="已封存"${cur==='已封存'?' selected':''}>封存項目</option>
    </select>
    <label>原因（選填）</label>
    <textarea id="pl-reason" placeholder="可留空，例如：物料未到／客戶取消／已完成歸檔">${escHtml(p.statusReason||'')}</textarea>
    <div class="actions">
      <button class="btn sm gray" onclick="closeModal()">返回</button>
      <button class="btn sm red" data-call="applyProjectLifecycle" data-arg0="${escHtml(String(pid))}">確認變更</button>
    </div>`);
}
function applyProjectLifecycle(pid){
  if(!isAdmin()){ alert2('只有系統管理員可以變更項目狀態。'); return; }
  const p = projects.find(x=>x.id===pid);
  if(!p) return;
  const act = ((document.getElementById('pl-act')||{}).value||'').trim();
  const reason = ((document.getElementById('pl-reason')||{}).value||'').trim();
  if(['暫停','已取消','已封存'].indexOf(act)<0){ alert2('請選擇有效操作。'); return; }
  const prev = p.status || '進行中';
  p.status = act;
  p.statusReason = reason;
  p.statusChangedAt = nowStr();
  p.statusChangedBy = currentUser.id;
  addProjLog(p, act==='暫停'?'暫停項目':(act==='已取消'?'取消項目':'封存項目'), (prev!==act?(prev+' → '+act):'')+(reason?'｜'+reason:''));
  persistProjects();
  closeModal();
  render();
  alert2('項目已設為「'+act+'」。');
}
function resumeProject(pid){
  if(!isAdmin()){ alert2('只有系統管理員可以恢復項目。'); return; }
  const p = projects.find(x=>x.id===pid);
  if(!p) return;
  if(p.status!=='暫停'){ alert2('只有「暫停」中的項目可以恢復。'); return; }
  showModal(`<h3>恢復項目進行？</h3>
    <p style="font-size:14px">「${escHtml(p.code)}｜${escHtml(p.name)}」將由暫停恢復為可推進狀態。</p>
    <label>備註（選填）</label><textarea id="pl-resume-note" placeholder="可留空"></textarea>
    <div class="actions">
      <button class="btn sm gray" onclick="closeModal()">取消</button>
      <button class="btn sm green" data-call="confirmResumeProject" data-arg0="${escHtml(String(pid))}">確認恢復</button>
    </div>`);
}
function confirmResumeProject(pid){
  const p = projects.find(x=>x.id===pid);
  if(!p || !isAdmin()) return;
  const note = ((document.getElementById('pl-resume-note')||{}).value||'').trim();
  p.status = '進行中';
  p.statusReason = note || '';
  p.statusChangedAt = nowStr();
  p.statusChangedBy = currentUser.id;
  addProjLog(p,'恢復項目', note || '暫停 → 進行中');
  persistProjects();
  closeModal();
  render();
}
function exportProjectsCsv(type){
  const list = sortProjectsNewestFirst(projects.filter(p=>p.type===type));
  const header = ['建立日期','產品編號','項目簡介','類別','類型','目前階段','狀態','完成進度%','負責人','預計完成','項目詳細'];
  const rows = list.map(p=>[
    p.created||'', p.code||'', p.name||'', p.cat||'',
    projectTypeLabel(p.type),
    currentStage(p), projStatus(p), String(projProgress(p)),
    userName(p.owner), p.due||'', (p.desc||'').replace(/\r?\n/g,' ')
  ]);
  const esc = v=>{
    const s = String(v==null?'':v);
    if(/[",\n\r]/.test(s)) return '"'+s.replace(/"/g,'""')+'"';
    return s;
  };
  const csv = '\uFEFF'+[header].concat(rows).map(r=>r.map(esc).join(',')).join('\r\n');
  const blob = new Blob([csv], {type:'text/csv;charset=utf-8'});
  const a = document.createElement('a');
  const stamp = dailyTodayStr ? dailyTodayStr() : new Date().toISOString().slice(0,10);
  a.href = URL.createObjectURL(blob);
  a.download = projectTypeLabel(type)+'_項目_'+stamp+'.csv';
  document.body.appendChild(a);
  a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 500);
  addModuleLog(moduleForType(type),'匯出資料','CSV｜'+list.length+' 筆');
}

/* ── 工作流程分頁 ── */
function tabFlow(p){
  if(p && p.type==='rev') return tabReviewFlow(p);
  if(p && p.type==='sec') return tabSecondsFlow(p);
  const curName = currentStage(p);
  const lockedBanner = isProjectLocked(p)
    ? `<div class="info-banner" style="margin-bottom:12px">🔒 項目「${escHtml(p.status)}」中，無法推進階段。${p.status==='暫停'&&isAdmin()?' 可於概覽按「恢復進行」。':''}</div>`
    : '';
  return lockedBanner + p.stages.map((s,i)=>{
    const done = stageDone(s);
    const isCur = s.name===curName && !done;
    const mine = canOperateStage(p,s);
    let numCls = done?'done':isCur?'current':'';
    let actions = '';
    if(isProjectLocked(p)){
      // 鎖定時不顯示推進按鈕
    } else if(!isAdmin() && isStageHandler(s, currentUser.id)){
      if(['未開始','待處理'].includes(s.status)) actions += `<button class="btn sm" data-call="stageAction" data-arg0="${escHtml(String(p.id))}" data-arg1="${i}" data-arg2="start">開始處理</button>`;
      if(['進行中','需要修改'].includes(s.status)) actions += `<button class="btn green sm" data-call="stageAction" data-arg0="${escHtml(String(p.id))}" data-arg1="${i}" data-arg2="submit">提交確認</button>`;
      if(!done) actions += `<button class="btn purple sm" data-call="askUpload" data-arg0="${escHtml(String(p.id))}" data-arg1="${i}">上載文件／圖片</button>
        <button class="btn gray sm" data-call="askContent" data-arg0="${escHtml(String(p.id))}" data-arg1="${i}">填寫工作內容</button>`;
    }
    else if(isAdmin()){
      // 經理／主管被指派為經手人時，也可直接推進自己的階段
      if(isStageHandler(s, currentUser.id)){
        if(['未開始','待處理'].includes(s.status)) actions += `<button class="btn sm" data-call="stageAction" data-arg0="${escHtml(String(p.id))}" data-arg1="${i}" data-arg2="start">開始處理</button>`;
        if(['進行中','需要修改'].includes(s.status)) actions += `<button class="btn green sm" data-call="stageAction" data-arg0="${escHtml(String(p.id))}" data-arg1="${i}" data-arg2="submit">提交確認</button>`;
        if(!done) actions += `<button class="btn purple sm" data-call="askUpload" data-arg0="${escHtml(String(p.id))}" data-arg1="${i}">上載文件／圖片</button>
          <button class="btn gray sm" data-call="askContent" data-arg0="${escHtml(String(p.id))}" data-arg1="${i}">填寫工作內容</button>`;
      }
      if(s.status==='待確認') actions += `<button class="btn green sm" data-call="stageAction" data-arg0="${escHtml(String(p.id))}" data-arg1="${i}" data-arg2="confirm">✓ 確認完成</button>
        <button class="btn red sm" data-call="askReturn" data-arg0="${escHtml(String(p.id))}" data-arg1="${i}">退回修改</button>`;
      if(!done && s.status!=='待確認') actions += `<button class="btn purple sm" data-call="askSkip" data-arg0="${escHtml(String(p.id))}" data-arg1="${i}">跳過（直接下一階段）</button>`;
      actions += `<button class="btn gray sm" data-call="askReassign" data-arg0="${escHtml(String(p.id))}" data-arg1="${i}">重新分配經手人</button>`;
      if(s.status==='已完成') actions += `<button class="btn warn sm" data-call="stageAction" data-arg0="${escHtml(String(p.id))}" data-arg1="${i}" data-arg2="reopen">重新開啟</button>`;
    }
    return `<div class="stage ${isCur?'current-stage':''}">
      <div class="stage-head" onclick="this.nextElementSibling.classList.toggle('hidden')">
        <div class="stage-num ${numCls}">${done?'✓':i+1}</div>
        <div class="stage-name">${s.name}</div>
        <span class="tag dept">👤 ${escHtml(stageHandlersLabel(s))}</span>
        ${s.deadline?`<span style="font-size:12px;color:#888">⏰ ${s.deadline}</span>`:''}
        ${stTag(s.status)}
      </div>
      <div class="stage-body ${isCur||s.status==='待確認'?'':'hidden'}">
        ${s.content?`<div class="row">📋 工作內容：<span style="white-space:pre-wrap">${s.content}</span></div>`:''}
        ${s.completedAt?`<div class="row">✅ 完成日期：${s.completedAt}</div>`:''}
        ${s.skipReason?`<div class="row">⏭ 跳過原因：${s.skipReason}</div>`:''}
        ${s.returnReason?`<div class="row" style="color:#c62828">↩️ 退回原因：${s.returnReason}</div>`:''}
        ${s.files.length?`<div class="row">📎 文件：${s.files.map(f=>fileLinkHtml(f, f.name+(f.latest?' ✅':''))).join('、 ')}</div>`:''}
        ${!mine&&!isAdmin()?'<div class="row" style="color:#8d6e00">🔒 此階段由 '+escHtml(stageHandlersLabel(s))+' 負責，你只可查看。</div>':''}
        <div class="actions-row">${actions}${stageCommentBtnHtml(p,i)}</div>
      </div>
    </div>`;
  }).join('');
}

function tabReviewFlow(p){
  const s0 = (p.stages||[])[0];
  const locked = isProjectLocked(p);
  const editable = canEditReview(p);
  const banner = locked
    ? '<div class="info-banner" style="margin-bottom:12px">🔒 項目「'+escHtml(p.status)+'」中，無法再上傳評價。</div>'
    : '<div class="info-banner" style="margin-bottom:12px">上傳客戶評價：文字或圖片至少一項。之後仍可再補內容和留言。</div>';
  return banner + (p.stages||[]).map(function(s, i){
    const hasText = String(s.content||'').trim().length>0;
    const hasImg = (s.files||[]).length>0;
    const recorded = hasText || hasImg;
    let actions = '';
    if(!locked && editable){
      actions += '<button class="btn purple sm" data-call="askReviewContent" data-arg0="'+escHtml(String(p.id))+'" data-arg1="'+i+'">'+(recorded?'再補評價內容':'上傳評價內容')+'</button>';
    } else if(!locked && !editable){
      actions += '<span style="font-size:12px;color:#8d6e00;margin-right:8px">只可查看及留言</span>';
    }
    actions += stageCommentBtnHtml(p, i);
    const images = hasImg ? '<div class="row">評價圖片：<div style="margin-top:6px">'+secondsImageTiles(s.files)+'</div></div>' : '';
    return '<div class="stage">'
      +'<div class="stage-head">'
      +'<div class="stage-num '+(recorded?'done':'current')+'">'+(recorded?'✓':'1')+'</div>'
      +'<div class="stage-name">'+escHtml(s.name)+'</div>'
      +'<span class="tag dept">👤 '+escHtml(stageHandlersLabel(s))+'</span>'
      +stTag(recorded?'進行中':s.status)
      +'</div>'
      +'<div class="stage-body">'
      +(hasText?'<div class="row" style="white-space:pre-wrap">💬 '+escHtml(s.content)+'</div>':'<div class="row" style="color:#888">尚未填寫評價文字。</div>')
      +images
      +'<div class="actions-row">'+actions+'</div>'
      +'</div></div>';
  }).join('') + (s0 ? '' : '<p style="color:#888">這筆評價沒有上傳步驟。</p>');
}
function askReviewContent(pid, idx){
  const p = projects.find(function(x){ return x.id===pid; });
  const s = p && p.stages && p.stages[idx];
  if(!p || !s){ alert2('找不到此評價。'); return; }
  if(!canEditReview(p)){ alert2('只有負責人、建立者或管理層可以上傳評價內容。'); return; }
  showModal('<h3>上傳評價內容</h3><p style="font-size:13px">'+escHtml(p.code||'')+'｜'+escHtml(p.name||'')+'。文字或圖片至少保留一項。</p>'
    +'<label>評價文字</label><textarea id="rv-text" placeholder="貼上或輸入客戶評價">'+escHtml(s.content||'')+'</textarea>'
    +'<label>評價圖片（可多張，JPG、PNG、WEBP）</label><input type="file" id="rv-images" accept="image/*" multiple>'
    +'<div class="actions"><button class="btn gray sm" onclick="closeModal()">取消</button>'
    +'<button class="btn purple sm" data-call="saveReviewContent" data-arg0="'+escHtml(String(pid))+'" data-arg1="'+idx+'">儲存</button></div>');
}
async function saveReviewContent(pid, idx){
  const p = projects.find(function(x){ return x.id===pid; });
  const s = p && p.stages && p.stages[idx];
  if(!p || !s){ alert2('找不到此評價。'); return; }
  if(!canEditReview(p)){ alert2('只有負責人、建立者或管理層可以上傳評價內容。'); return; }
  const text = String(((document.getElementById('rv-text')||{}).value)||'').trim();
  const fi = document.getElementById('rv-images');
  const picked = fi && fi.files ? Array.from(fi.files) : [];
  if(picked.some(function(f){ return !String(f.type||'').startsWith('image/'); })){ alert2('請只上傳圖片檔。'); return; }
  if(!text && !picked.length && !(s.files||[]).length){ alert2('請輸入評價文字，或上傳至少一張圖片。'); return; }
  const names = [];
  try{
    for(let i=0;i<picked.length;i++){
      const uploaded = await cloudUploadFile(picked[i]);
      s.files.forEach(function(f){ f.latest=false; });
      s.files.push({
        name: uploaded.name||picked[i].name,
        by: currentUser.id,
        time: nowStr(),
        ver: 'V'+(s.files.length+1),
        latest: true,
        dataUrl: uploaded.dataUrl,
        driveFileId: uploaded.driveFileId,
        mimeType: uploaded.mimeType || picked[i].type
      });
      names.push(uploaded.name||picked[i].name);
    }
  }catch(_e){ return; }
  s.content = text;
  if(['未開始','待處理'].includes(s.status)) s.status = '進行中';
  addProjLog(p, '上傳評價內容', (text?text.slice(0,40):'圖片')+(names.length?'｜'+names.join('、'):''));
  closeModal();
  render();
}
function secondsImageTiles(files){
  return (files||[]).map(function(f){
    const id = fileStorageId(f);
    const src = id ? withFileToken(apiUrl('/api/files/'+id)) : (f.dataUrl||'');
    const label = escHtml(f.name||'圖片');
    if(src && isProjectImageFile(f)){
      return '<a class="file-link" href="'+src+'" target="_blank" rel="noopener" style="display:inline-block;margin:0 8px 8px 0">'
        +'<img src="'+src+'" alt="'+label+'" style="width:88px;height:88px;object-fit:cover;border-radius:8px;border:1px solid #e0e0e0;display:block">'
        +'<span style="display:block;font-size:11px;max-width:88px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+label+'</span></a>';
    }
    return '<span style="margin-right:8px">'+fileLinkHtml(f, f.name||'檔案')+'</span>';
  }).join('');
}
function tabSecondsFlow(p){
  const lockedBanner = isProjectLocked(p)
    ? '<div class="info-banner" style="margin-bottom:12px">🔒 項目「'+escHtml(p.status)+'」中，無法更新處理狀態。</div>'
    : '<div class="info-banner" style="margin-bottom:12px">次貨處理流程：上傳貨物圖片、檢查，再勾選是否已處理。每個步驟都可以留言。</div>';
  return lockedBanner + (p.stages||[]).map(function(s, i){
    const done = stageDone(s);
    const mine = canOperateStage(p, s);
    let actions = '';
    if(!isProjectLocked(p) && (mine || isAdmin())){
      if(s.name==='上傳貨物圖片'){
        actions += '<button class="btn purple sm" data-call="askSecondsImages" data-arg0="'+escHtml(String(p.id))+'" data-arg1="'+i+'">上傳貨物圖片</button>';
        if(!done && (s.files||[]).length){
          actions += '<button class="btn green sm" data-call="completeSecondsStage" data-arg0="'+escHtml(String(p.id))+'" data-arg1="'+i+'">完成上傳</button>';
        }
      } else if(s.name==='檢查'){
        actions += done
          ? '<button class="btn warn sm" data-call="reopenSecondsStage" data-arg0="'+escHtml(String(p.id))+'" data-arg1="'+i+'">取消檢查</button>'
          : '<button class="btn green sm" data-call="completeSecondsStage" data-arg0="'+escHtml(String(p.id))+'" data-arg1="'+i+'">完成檢查</button>';
      } else if(s.name==='是否已處理'){
        actions += '<label class="rc-item" style="margin-right:8px"><input type="checkbox" data-call="toggleSecondsDone" data-arg0="'+escHtml(String(p.id))+'" data-arg1="'+i+'"'+(done?' checked':'')+'> 已處理</label>';
      }
      if(isAdmin()){
        actions += '<button class="btn gray sm" data-call="askReassign" data-arg0="'+escHtml(String(p.id))+'" data-arg1="'+i+'">重新分配經手人</button>';
      }
    }
    actions += stageCommentBtnHtml(p, i);
    const images = s.name==='上傳貨物圖片' && (s.files||[]).length
      ? '<div class="row">貨物圖片：<div style="margin-top:6px">'+secondsImageTiles(s.files)+'</div></div>'
      : ((s.files||[]).length ? '<div class="row">📎 文件：'+(s.files||[]).map(function(f){ return fileLinkHtml(f, f.name); }).join('、 ')+'</div>' : '');
    return '<div class="stage '+(done?'':'current-stage')+'">'
      +'<div class="stage-head" onclick="this.nextElementSibling.classList.toggle(\'hidden\')">'
      +'<div class="stage-num '+(done?'done':'current')+'">'+(done?'✓':i+1)+'</div>'
      +'<div class="stage-name">'+escHtml(s.name)+'</div>'
      +'<span class="tag dept">👤 '+escHtml(stageHandlersLabel(s))+'</span>'
      +stTag(s.status)
      +'</div>'
      +'<div class="stage-body">'
      +(s.content?'<div class="row">📋 '+escHtml(s.content)+'</div>':'')
      +(s.completedAt?'<div class="row">✅ '+(s.name==='是否已處理'?'處理日期：':'完成日期：')+escHtml(s.completedAt)+'</div>':'')
      +images
      +(!mine && !isAdmin()?'<div class="row" style="color:#8d6e00">🔒 此步驟由 '+escHtml(stageHandlersLabel(s))+' 負責，你只可查看及留言。</div>':'')
      +'<div class="actions-row">'+actions+'</div>'
      +'</div></div>';
  }).join('');
}
function askSecondsImages(pid, idx){
  const p = projects.find(function(x){ return x.id===pid; });
  const s = p && p.stages && p.stages[idx];
  if(!p || !s){ alert2('找不到此步驟。'); return; }
  if(isProjectLocked(p)){ alert2('項目已「'+p.status+'」，無法上傳圖片。'); return; }
  showModal('<h3>上傳貨物圖片</h3><p style="font-size:13px">步驟：<b>'+escHtml(s.name)+'</b>｜可一次選多張 JPG、PNG、WEBP</p>'
    +'<label>選擇圖片</label><input type="file" id="m-sec-images" accept="image/*" multiple>'
    +'<div class="actions"><button class="btn gray sm" onclick="closeModal()">取消</button>'
    +'<button class="btn purple sm" data-call="doSecondsImages" data-arg0="'+escHtml(String(pid))+'" data-arg1="'+idx+'">上傳</button></div>');
}
async function doSecondsImages(pid, idx){
  const p = projects.find(function(x){ return x.id===pid; });
  const s = p && p.stages && p.stages[idx];
  if(!p || !s){ alert2('找不到此步驟。'); return; }
  if(isProjectLocked(p)){ alert2('項目已「'+p.status+'」，無法上傳圖片。'); return; }
  const fi = document.getElementById('m-sec-images');
  const picked = fi && fi.files ? Array.from(fi.files) : [];
  if(!picked.length){ alert2('請選擇貨物圖片。'); return; }
  const bad = picked.filter(function(f){ return !String(f.type||'').startsWith('image/'); });
  if(bad.length){ alert2('請只上傳圖片檔。'); return; }
  const names = [];
  try{
    for(let i=0;i<picked.length;i++){
      const uploaded = await cloudUploadFile(picked[i]);
      s.files.forEach(function(f){ f.latest=false; });
      const ver = 'V'+(s.files.length+1);
      s.files.push({
        name: uploaded.name||picked[i].name,
        by: currentUser.id,
        time: nowStr(),
        ver: ver,
        latest: true,
        dataUrl: uploaded.dataUrl,
        driveFileId: uploaded.driveFileId,
        mimeType: uploaded.mimeType || picked[i].type
      });
      names.push(uploaded.name||picked[i].name);
    }
  }catch(_e){ return; }
  if(['未開始','待處理'].includes(s.status)) s.status = '進行中';
  addProjLog(p, '上傳貨物圖片', s.name+'｜'+names.join('、'));
  closeModal();
  render();
}
function completeSecondsStage(pid, idx){
  const p = projects.find(function(x){ return x.id===pid; });
  const s = p && p.stages && p.stages[idx];
  if(!p || !s){ alert2('找不到此步驟。'); return; }
  if(isProjectLocked(p)){ alert2('項目已「'+p.status+'」，無法更新。'); return; }
  if(!canOperateStage(p, s) && !isAdmin()){ alert2('此步驟由經手人負責。'); return; }
  if(s.name==='上傳貨物圖片' && !(s.files||[]).length){ alert2('請先上傳貨物圖片。'); return; }
  s.status = '已完成';
  s.completedAt = todayStr();
  addProjLog(p, s.name==='檢查'?'完成檢查':'完成上傳', s.name);
  const next = (p.stages||[]).find(function(x){ return !stageDone(x); });
  if(next){
    notifyProjectStageTurn(p, next.name, '上一步「'+s.name+'」已完成。').catch(function(e){ console.warn(e); });
  }
  render();
}
function reopenSecondsStage(pid, idx){
  const p = projects.find(function(x){ return x.id===pid; });
  const s = p && p.stages && p.stages[idx];
  if(!p || !s){ alert2('找不到此步驟。'); return; }
  if(isProjectLocked(p)){ alert2('項目已「'+p.status+'」，無法更新。'); return; }
  if(!canOperateStage(p, s) && !isAdmin()){ alert2('此步驟由經手人負責。'); return; }
  s.status = '進行中';
  s.completedAt = null;
  addProjLog(p, '取消檢查', s.name);
  render();
}
function toggleSecondsDone(pid, idx){
  const p = projects.find(function(x){ return x.id===pid; });
  const s = p && p.stages && p.stages[idx];
  if(!p || !s){ alert2('找不到此步驟。'); return; }
  if(isProjectLocked(p)){ alert2('項目已「'+p.status+'」，無法更新。'); return; }
  if(!canOperateStage(p, s) && !isAdmin()){ alert2('此步驟由經手人負責。'); return; }
  const next = !stageDone(s);
  s.status = next ? '已完成' : '待處理';
  s.completedAt = next ? todayStr() : null;
  addProjLog(p, next?'標記已處理':'取消已處理', s.name);
  render();
}
function stageCommentsOf(p, stageName){
  return (p && Array.isArray(p.comments) ? p.comments : []).filter(function(c){
    return c && !c.removed && String(c.stage||'')===String(stageName||'');
  });
}
function stageCommentBtnHtml(p, idx){
  const s = p && p.stages && p.stages[idx];
  if(!s) return '';
  const n = stageCommentsOf(p, s.name).length;
  return '<button type="button" class="btn gray sm" data-call="askStageComments" data-arg0="'+escHtml(String(p.id))+'" data-arg1="'+idx+'">留言'+(n?('（'+n+'）'):'')+'</button>';
}
function stageCommentsListHtml(p, stageName){
  const list = stageCommentsOf(p, stageName);
  if(!list.length) return '<p style="color:#888;font-size:13px;margin:0 0 12px">此階段暫無留言。</p>';
  return list.map(function(c){
    const replies = (c.replies||[]).filter(function(r){ return r && !r.removed; });
    return '<div class="msg" style="margin-bottom:10px">'
      +'<div class="mhead"><span class="mname">'+escHtml(userName(c.by))+'</span>'
      +'<span class="mtime">'+escHtml(c.time||'')+'</span></div>'
      +'<div class="mbody">'+fmtMention(c.text)+'</div>'
      +commentFileHtml(c.file)
      +replies.map(function(r){
        return '<div class="reply"><div class="mhead"><span class="mname">'+escHtml(userName(r.by))+'</span>'
          +'<span class="mtime">'+escHtml(r.time||'')+'</span></div>'
          +'<div class="mbody">'+fmtMention(r.text)+'</div></div>';
      }).join('')
      +'</div>';
  }).join('');
}
function stageCommentsModalHtml(pid, idx){
  const p = projects.find(function(x){ return x.id===pid; });
  const s = p && p.stages && p.stages[idx];
  if(!p || !s) return '<h3>留言</h3><p>找不到此階段。</p>';
  return '<h3>💬 留言｜'+escHtml(s.name)+'</h3>'
    +'<p style="font-size:12px;color:#888;margin:0 0 10px">'+escHtml(p.code||'')+' '+escHtml(p.name||'')+'</p>'
    +'<div style="max-height:40vh;overflow:auto;margin-bottom:12px">'+stageCommentsListHtml(p, s.name)+'</div>'
    +'<label>新留言</label>'
    +'<textarea id="sc-text" placeholder="輸入此階段的留言… 可用 @ 提及同事"></textarea>'
    +'<div class="actions">'
    +'<button type="button" class="btn gray sm" onclick="closeModal()">關閉</button>'
    +'<button type="button" class="btn sm" data-call="postStageComment" data-arg0="'+escHtml(String(p.id))+'" data-arg1="'+idx+'">發表留言</button>'
    +'</div>';
}
function askStageComments(pid, idx){
  showModal(stageCommentsModalHtml(pid, idx));
  setTimeout(function(){ bindMentionInput('sc-text'); }, 0);
}
function postStageComment(pid, idx){
  const p = projects.find(function(x){ return x.id===pid; });
  const s = p && p.stages && p.stages[idx];
  const ta = document.getElementById('sc-text');
  const text = ta ? String(ta.value||'').trim() : '';
  if(!p || !s){ alert2('找不到此階段。'); return; }
  if(!text){ alert2('請輸入留言內容。'); return; }
  if(!Array.isArray(p.comments)) p.comments = [];
  p.comments.unshift({by:currentUser.id, time:nowStr(), stage:s.name, text:text, file:null, removed:false, removedBy:null, replies:[]});
  addProjLog(p,'發表留言', s.name+'｜'+text.slice(0,30)+(text.length>30?'…':''));
  const mentions = text.match(/@([^\s@，,。]+)/g);
  if(mentions) addProjLog(p,'留言提及通知', mentions.join('、')+' 將收到系統通知');
  persistProjects();
  render();
  askStageComments(pid, idx);
}

function projectAllHandlerIds(p){
  const ids = [];
  (p && p.stages || []).forEach(function(s){
    stageHandlers(s).forEach(function(id){
      const sid = String(id||'');
      if(sid && ids.indexOf(sid)<0) ids.push(sid);
    });
  });
  return ids;
}
async function notifyProjectStageTurn(p, stageName, reason){
  if(!apiEnabled || !authToken || !currentUser || !p) return;
  const recipientIds = projectAllHandlerIds(p);
  if(!recipientIds.length) return;
  const typeLabel = projectTypeLabel(p.type);
  const title = typeLabel+'：'+(p.code||'')+'｜目前階段 '+(stageName||'');
  const body = (reason||'項目階段已更新')+'\n\n'
    +'類型：'+typeLabel+'\n'
    +'編號：'+(p.code||'')+'\n'
    +'項目：'+(p.name||'')+'\n'
    +'目前階段：'+(stageName||'')+'\n'
    +'操作人：'+(currentUser.name||currentUser.login||'')+'\n'
    +'時間：'+nowStr();
  try{
    await apiFetch('/api/notifications', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({
        cat: 'general',
        category: typeLabel,
        priority: '重要',
        title: title,
        summary: typeLabel+'｜'+(p.code||'')+'｜'+(stageName||''),
        content: body,
        contentSegments: [body],
        recipientIds: recipientIds,
        recipientDesc: '項目經手人 '+recipientIds.length+' 人',
        startDate: todayStr(),
        endDate: todayStr(),
        pinned: false,
        systemSource: true,
        cta: {
          mod: moduleForProject(p),
          view: listViewForType(p.type),
          projectId: p.id,
          label: '前往項目'
        }
      })
    });
    await loadNotifications();
    refreshMailboxUi();
  }catch(e){
    console.warn('notify project stage', e);
  }
}
function stageAction(pid, idx, act){
  if(isManager()){ alert2('一般管理層只可監督查看，不可推進階段。'); return; }
  if(['confirm','reopen'].includes(act) && !isAdmin()){ alert2('只有系統管理員可以確認或重開。'); return; }
  const p = projects.find(x=>x.id===pid), s = p.stages[idx];
  if(isProjectLocked(p)){ alert2('項目已「'+p.status+'」，無法推進階段。'); return; }
  if(act==='start'){ s.status='進行中'; addProjLog(p,'開始處理', s.name+' → 進行中'); }
  if(act==='submit'){ s.status='待確認'; s.returnReason=''; addProjLog(p,'提交確認', s.name+' → 待確認'); }
  if(act==='confirm'){
    s.status='已完成'; s.completedAt=todayStr();
    addProjLog(p,'確認完成', s.name+'｜經手人：'+stageHandlersLabel(s));
    const next = (p.stages||[]).find(function(x){ return !stageDone(x); });
    if(next){
      notifyProjectStageTurn(p, next.name, '上一階段「'+s.name+'」已確認完成，目前輪到新階段。')
        .catch(function(e){ console.warn(e); });
    }
  }
  if(act==='reopen'){ s.status='進行中'; s.completedAt=null; addProjLog(p,'重新開啟階段', s.name); }
  render();
}
function askReturn(pid, idx){
  if(!isAdmin()){ alert2('只有系統管理員可以退回修改。'); return; }
  const p0 = projects.find(x=>x.id===pid);
  if(isProjectLocked(p0)){ alert2('項目已「'+p0.status+'」，無法退回。'); return; }
  showModal(`<h3>退回修改</h3><label>退回原因（選填）</label><input type="text" id="m-reason" placeholder="可留空">
    <div class="actions"><button class="btn gray sm" onclick="closeModal()">取消</button>
    <button class="btn red sm" data-call="doReturn" data-arg0="${escHtml(String(pid))}" data-arg1="${idx}">確認退回</button></div>`);
}
function doReturn(pid, idx){
  const r = document.getElementById('m-reason').value.trim();
  const p = projects.find(x=>x.id===pid), s = p.stages[idx];
  if(isProjectLocked(p)){ alert2('項目已「'+p.status+'」，無法退回。'); return; }
  s.status='需要修改'; s.returnReason=r;
  addProjLog(p,'退回修改', s.name+(r?'｜原因：'+r:''));
  closeModal(); render();
}
function askSkip(pid, idx){
  if(!isAdmin()){ alert2('只有系統管理員可以跳過階段。'); return; }
  const p0 = projects.find(x=>x.id===pid);
  if(isProjectLocked(p0)){ alert2('項目已「'+p0.status+'」，無法跳過。'); return; }
  showModal(`<h3>跳過此階段（直接下一階段）</h3>
    <p style="font-size:13px;color:#888">例如：沿用上一批最終確認樣板，產品規格沒有修改。</p>
    <label>跳過原因（選填）</label><input type="text" id="m-reason" placeholder="可留空">
    <div class="actions"><button class="btn gray sm" onclick="closeModal()">取消</button>
    <button class="btn purple sm" data-call="doSkip" data-arg0="${escHtml(String(pid))}" data-arg1="${idx}">確認跳過</button></div>`);
}
function doSkip(pid, idx){
  const r = document.getElementById('m-reason').value.trim();
  const p = projects.find(x=>x.id===pid), s = p.stages[idx];
  if(isProjectLocked(p)){ alert2('項目已「'+p.status+'」，無法跳過。'); return; }
  s.status='直接下一階段'; s.skipReason=r; s.completedAt=todayStr();
  addProjLog(p,'跳過階段', s.name+(r?'｜原因：'+r:''));
  const next = (p.stages||[]).find(function(x){ return !stageDone(x); });
  if(next){
    notifyProjectStageTurn(p, next.name, '上一階段「'+s.name+'」已跳過，目前輪到新階段。')
      .catch(function(e){ console.warn(e); });
  }
  closeModal(); render();
}
function askReassign(pid, idx){
  if(!isAdmin()){ alert2('只有系統管理員可以重新分配經手人。'); return; }
  const p = projects.find(x=>x.id===pid), s = p.stages[idx];
  if(isProjectLocked(p)){ alert2('項目已「'+p.status+'」，無法重新分配。'); return; }
  showModal(`<h3>重新分配經手人（可多選）</h3>
    <p style="font-size:13px">階段：<b>${s.name}</b>｜現時：<b>${escHtml(stageHandlersLabel(s))}</b></p>
    <p style="font-size:12px;color:#888;margin:4px 0 8px">僅可選經理／主管，可同時勾選多人。</p>
    <label>經手人</label>
    <div id="m-handler-box">${projectAssigneeChecksHtml(stageHandlers(s), 'm-handler-cb')}</div>
    <label>更改原因（選填）</label><input type="text" id="m-reason" placeholder="可留空">
    <div class="actions"><button class="btn gray sm" onclick="closeModal()">取消</button>
    <button class="btn sm" data-call="doReassign" data-arg0="${escHtml(String(pid))}" data-arg1="${idx}">確認更改</button></div>`);
}
function doReassign(pid, idx){
  const r = document.getElementById('m-reason').value.trim();
  const nh = readCheckedHandlerIds('#m-handler-box', 'm-handler-cb');
  const p = projects.find(x=>x.id===pid), s = p.stages[idx];
  if(isProjectLocked(p)){ alert2('項目已「'+p.status+'」，無法重新分配。'); return; }
  const before = stageHandlersLabel(s);
  setStageHandlers(s, nh);
  addProjLog(p,'更改經手人', s.name+'：'+before+' → '+stageHandlersLabel(s)+(r?'｜原因：'+r:'')+'（系統已通知相關經手人）');
  persistProjects();
  closeModal(); render();
}
function askContent(pid, idx){
  const p = projects.find(x=>x.id===pid), s = p.stages[idx];
  if(isProjectLocked(p)){ alert2('項目已「'+p.status+'」，無法更新工作內容。'); return; }
  showModal(`<h3>填寫工作內容</h3><p style="font-size:13px">階段：<b>${s.name}</b></p>
    <label>工作內容</label><textarea id="m-content">${escHtml(s.content||'')}</textarea>
    <div class="actions"><button class="btn gray sm" onclick="closeModal()">取消</button>
    <button class="btn sm" data-call="doContent" data-arg0="${escHtml(String(pid))}" data-arg1="${idx}">儲存</button></div>`);
}
function doContent(pid, idx){
  const p = projects.find(x=>x.id===pid), s = p.stages[idx];
  if(isProjectLocked(p)){ alert2('項目已「'+p.status+'」，無法更新工作內容。'); return; }
  s.content = document.getElementById('m-content').value.trim();
  addProjLog(p,'更新工作內容', s.name);
  closeModal(); render();
}
function askUpload(pid, idx){
  const p = projects.find(x=>x.id===pid), s = p.stages[idx];
  if(isProjectLocked(p)){ alert2('項目已「'+p.status+'」，無法上載文件。'); return; }
  showModal(`<h3>上載文件／圖片</h3><p style="font-size:13px">階段：<b>${s.name}</b>｜支援 JPG、PNG、PDF、Word、Excel、ZIP 等</p>
    <label>選擇檔案</label><input type="file" id="m-file">
    <div class="actions"><button class="btn gray sm" onclick="closeModal()">取消</button>
    <button class="btn purple sm" data-call="doUpload" data-arg0="${escHtml(String(pid))}" data-arg1="${idx}">上載</button></div>`);
}
async function doUpload(pid, idx){
  const p = projects.find(x=>x.id===pid), s = p.stages[idx];
  if(isProjectLocked(p)){ alert2('項目已「'+p.status+'」，無法上載文件。'); return; }
  const fi = document.getElementById('m-file');
  const picked = fi.files && fi.files[0] ? fi.files[0] : null;
  if(!picked){ alert2('請選擇要上載的檔案。'); return; }
  let name = picked.name;
  let uploaded;
  try{
    uploaded = await cloudUploadFile(picked);
  }catch(_e){ return; }
  s.files.forEach(f=>f.latest=false);
  const ver = 'V'+(s.files.length+1);
  s.files.push({name:uploaded.name||name, by:currentUser.id, time:nowStr(), ver, latest:true, dataUrl:uploaded.dataUrl, driveFileId:uploaded.driveFileId, mimeType:uploaded.mimeType});
  addProjLog(p,'上載文件', s.name+'｜'+(uploaded.name||name)+'（'+ver+'）');
  closeModal(); render();
}

/* ── 文件分頁 ── */
function isProjectImageFile(f){
  if(typeof dailyIsImageFile==='function') return dailyIsImageFile(f, f&&f.name);
  var mime=String((f&&f.mimeType)||'').toLowerCase();
  if(mime.indexOf('image/')===0) return true;
  return /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(String((f&&f.name)||''));
}
function previewProjectFileCached(key){
  var f=window._projectPreviewFiles && window._projectPreviewFiles[key];
  if(!f){ alert2('找不到此檔案。'); return; }
  if(typeof dailyShowAttachPreview==='function') dailyShowAttachPreview(f, {});
  else {
    var href=fileHref(f);
    if(href && href!=='#') window.open(href, '_blank');
  }
}
function canDeleteProjectFile(p, f){
  if(!p || !f || !currentUser) return false;
  if(isProjectLocked(p)) return false;
  if(isAdmin()) return true;
  return f.by === currentUser.id;
}
function recomputeLatestInFileList(arr){
  if(!Array.isArray(arr) || !arr.length) return;
  arr.forEach(function(x){ if(x) x.latest = false; });
  arr[arr.length - 1].latest = true;
}
async function deleteProjectFile(pid, kind, a, b){
  const p = projects.find(x=>x.id===pid);
  if(!p){ alert2('找不到項目。'); return; }
  if(isProjectLocked(p)){ alert2('項目已「'+p.status+'」，無法刪除文件。'); return; }
  let arr = null;
  let idx = -1;
  let stageLabel = '建立項目';
  if(kind === 'project'){
    if(!Array.isArray(p.files)) p.files = [];
    arr = p.files;
    idx = Number(a);
  } else if(kind === 'stage'){
    const s = p.stages[Number(a)];
    if(!s){ alert2('找不到階段。'); return; }
    if(!Array.isArray(s.files)) s.files = [];
    arr = s.files;
    idx = Number(b);
    stageLabel = s.name || '階段';
  } else {
    alert2('無法刪除此檔案。');
    return;
  }
  if(idx < 0 || idx >= arr.length || !arr[idx]){ alert2('找不到此檔案。'); return; }
  const f = arr[idx];
  if(!canDeleteProjectFile(p, f)){
    alert2('只有上載人或系統管理員可以刪除此檔案。');
    return;
  }
  const fname = f.name || '附件';
  if(!confirm('確定刪除「'+fname+'」？此操作無法復原。')) return;
  const fileId = f.driveFileId || null;
  arr.splice(idx, 1);
  recomputeLatestInFileList(arr);
  addProjLog(p, '刪除文件', stageLabel+'｜'+fname);
  if(fileId) await cloudDeleteFile(fileId);
  render();
}
function tabFiles(p){
  const all = [];
  (p.files||[]).forEach((f, fi)=>all.push({...ensureFilePayload(f), stage:'建立項目', _kind:'project', _a:fi, _b:0}));
  p.stages.forEach((s, si)=>(s.files||[]).forEach((f, fi)=>all.push({...ensureFilePayload(f), stage:s.name, _kind:'stage', _a:si, _b:fi})));
  if(!window._projectPreviewFiles) window._projectPreviewFiles={};
  return `<div class="info-banner">📁 同一份文件可有多個版本，舊版本會保留，系統標示最新版本。點擊檔名或縮圖可開啟／預覽。上載人或系統管理員可刪除檔案。</div>
    ${all.length? all.map((f, idx)=>{
      const href = fileHref(f);
      const isImg = isProjectImageFile(f);
      const safeName = String(f.name||'file').replace(/"/g,'');
      const canDel = canDeleteProjectFile(p, f);
      let thumbHtml = '<span class="file-icon" aria-hidden="true">📎</span>';
      if(isImg && href && href!=='#'){
        const key='pf_'+String(f.driveFileId||f.name||'x')+'_'+idx;
        window._projectPreviewFiles[key]=f;
        const safeSrc = String(href).replace(/"/g,'&quot;');
        thumbHtml = `<a class="file-thumb-wrap" href="#" data-call="previewProjectFileCached" data-arg0="${escHtml(key)}" title="預覽圖片"><img class="file-thumb" src="${safeSrc}" alt="${escHtml(f.name||'圖片')}" loading="lazy"></a>`;
      }
      const delBtn = canDel
        ? `<button type="button" class="btn red sm" data-call="deleteProjectFile" data-arg0="${escHtml(String(p.id))}" data-arg1="${escHtml(String(f._kind))}" data-arg2="${escHtml(String(f._a))}" data-arg3="${escHtml(String(f._b))}">刪除</button>`
        : '';
      return `<div class="file-item${isImg?' is-image':''}">
      ${thumbHtml}
      <div class="file-item-main">
        ${fileLinkHtml(f, f.name)}
        <div class="file-item-tags">
          <span class="tag s-pending">${f.stage}</span><span class="tag dept">${f.ver||''}</span>
          ${f.latest?'<span class="latest-badge">最新版本</span>':''}
        </div>
        <span class="fmeta">上載人：${userName(f.by)}｜${f.time}</span>
      </div>
      <div class="file-item-actions">
        <a class="btn gray sm" style="display:inline-block;text-decoration:none;color:#fff" href="${href}" download="${safeName}" target="_blank" rel="noopener">下載</a>
        ${delBtn}
      </div>
    </div>`;
    }).join('') : '<p style="color:#888">此項目暫無文件。</p>'}`;
}

/* ── 留言板分頁 ── */
function commentFileHtml(file){
  if(!file) return '';
  const f = ensureFilePayload(typeof file==='string'?{name:file}:file);
  return `<div class="mfile">${fileLinkHtml(f, '📎 附件：'+f.name)}</div>`;
}
function tabChat(p){
  const stageOpts = ['整體項目', ...p.stages.map(s=>s.name)];
  let comments = p.comments;
  if(commentFilter!=='全部') comments = comments.filter(c=>c.stage===commentFilter);
  return `<div class="info-banner">💬 此留言板只顯示「${p.code} ${p.name}」的相關溝通。留言不代表工作完成，經手人仍需在工作流程更新狀態。輸入 @ 可選擇提及同事；自己的留言可刪除。</div>
    <div class="filters"><span style="font-size:13px;color:#888;align-self:center">按階段篩選：</span>
      <select onchange="commentFilter=this.value;render()">
        <option ${commentFilter==='全部'?'selected':''}>全部</option>
        ${stageOpts.map(s=>`<option ${commentFilter===s?'selected':''}>${s}</option>`).join('')}
      </select></div>
    ${comments.length? comments.map((c)=>{
      const realIdx = p.comments.indexOf(c);
      const canDelete = c.by===currentUser.id || isAdmin();
      const removedLabel = c.removedBy==='self'
        ? '此留言已由發表人刪除。'
        : '此留言已由管理層移除。（原始記錄保留供管理層查閱）';
      return `<div class="msg">
      ${c.removed? `<div class="removed">${removedLabel}</div>` : `
      <div class="mhead"><span class="mname">${userName(c.by)}</span><span class="tag dept">${userDept(c.by)}</span>
        <span class="mtime">${c.time}</span><span class="tag s-pending">${c.stage}</span></div>
      <div class="mbody">${fmtMention(c.text)}</div>
      ${commentFileHtml(c.file)}
      ${(c.replies||[]).map((r,ri)=>`<div class="reply"><div class="mhead"><span class="mname">${userName(r.by)}</span>
        <span class="mtime">${r.time}</span>
        ${(r.by===currentUser.id||isAdmin())&&!r.removed?`<button class="btn red sm" style="margin-left:auto" data-call="removeReply" data-arg0="${escHtml(String(p.id))}" data-arg1="${realIdx}" data-arg2="${ri}">刪除</button>`:''}
        </div>
        ${r.removed?'<div class="removed">此回覆已刪除。</div>':`<div class="mbody">${fmtMention(r.text)}</div>`}
      </div>`).join('')}
      <div class="actions-row">
        <button class="btn gray sm" data-call="askReply" data-arg0="${escHtml(String(p.id))}" data-arg1="${realIdx}">回覆</button>
        ${canDelete?`<button class="btn red sm" data-call="removeComment" data-arg0="${escHtml(String(p.id))}" data-arg1="${realIdx}">${c.by===currentUser.id?'刪除留言':'移除留言'}</button>`:''}
      </div>`}
    </div>`;}).join('') : '<p style="color:#888;margin-bottom:12px">暫無留言。</p>'}
    <div class="card" style="background:#f7f9fc;margin-top:14px">
      <h3>✏️ 發表新留言</h3>
      <label>相關工作階段</label>
      <select id="c-stage">${stageOpts.map(s=>`<option>${s}</option>`).join('')}</select>
      <label>留言內容（輸入 @ 選擇同事）</label>
      <textarea id="c-text" placeholder="輸入留言內容… 可用 @ 提及同事"></textarea>
      <label>附件（選填）</label>
      <input type="file" id="c-file">
      <button class="btn" data-call="postComment" data-arg0="${escHtml(String(p.id))}">發表留言</button>
    </div>`;
}
async function postComment(pid){
  const p = projects.find(x=>x.id===pid);
  const text = document.getElementById('c-text').value.trim();
  if(!text){ alert2('請輸入留言內容。'); return; }
  const stage = document.getElementById('c-stage').value;
  const fi = document.getElementById('c-file');
  let file = null;
  if(fi.files && fi.files[0]){
    const picked = fi.files[0];
    try {
      const up = await cloudUploadFile(picked);
      file = {name:up.name||picked.name, dataUrl:up.dataUrl, driveFileId:up.driveFileId, mimeType:up.mimeType};
    } catch(_e){ return; }
  }
  p.comments.unshift({by:currentUser.id, time:nowStr(), stage, text, file, removed:false, removedBy:null, replies:[]});
  addProjLog(p,'發表留言', stage+'｜'+text.slice(0,30)+(text.length>30?'…':''));
  const mentions = text.match(/@([^\s@，,。]+)/g);
  if(mentions) addProjLog(p,'留言提及通知', mentions.join('、')+' 將收到系統通知');
  render();
}
function askReply(pid, idx){
  showModal(`<h3>回覆留言</h3><label>回覆內容（輸入 @ 選擇同事）</label><textarea id="m-reply"></textarea>
    <div class="actions"><button class="btn gray sm" onclick="closeModal()">取消</button>
    <button class="btn sm" data-call="doReply" data-arg0="${escHtml(String(pid))}" data-arg1="${idx}">回覆</button></div>`);
  setTimeout(()=> bindMentionInput('m-reply'), 0);
}
function doReply(pid, idx){
  const text = document.getElementById('m-reply').value.trim();
  if(!text){ alert2('請輸入回覆內容。'); return; }
  const p = projects.find(x=>x.id===pid);
  p.comments[idx].replies.push({by:currentUser.id, time:nowStr(), text, removed:false});
  addProjLog(p,'回覆留言', text.slice(0,30));
  closeModal(); render();
}
function removeComment(pid, idx){
  const p = projects.find(x=>x.id===pid);
  const c = p.comments[idx];
  if(!c) return;
  if(c.by!==currentUser.id && !isAdmin()){ alert2('只能刪除自己的留言。'); return; }
  c.removed = true;
  c.removedBy = c.by===currentUser.id ? 'self' : 'admin';
  addProjLog(p, c.removedBy==='self'?'刪除自己的留言':'移除留言', '留言人：'+userName(c.by));
  render();
}
function removeReply(pid, cIdx, rIdx){
  const p = projects.find(x=>x.id===pid);
  const r = p.comments[cIdx] && p.comments[cIdx].replies[rIdx];
  if(!r) return;
  if(r.by!==currentUser.id && !isAdmin()){ alert2('只能刪除自己的回覆。'); return; }
  r.removed = true;
  addProjLog(p,'刪除回覆', '回覆人：'+userName(r.by));
  render();
}

/* ── 操作記錄分頁 ── */
function tabLogs(p){
  return `<div class="table-wrap"><table><tr><th>時間</th><th>操作人員</th><th>操作</th><th>詳情</th></tr>
    ${p.logs.map(l=>`<tr><td style="font-size:11px;white-space:nowrap">${l.time}</td><td>${l.user}</td><td><b>${l.action}</b></td><td style="font-size:12px">${l.detail}</td></tr>`).join('')}
  </table></div>`;
}

/* ═══════════ 建立項目（管理層） ═══════════ */
let npDraftFiles = []; // {name, dataUrl}
let npCoverDraft = null; // {name, dataUrl} | null
let npRepItems = []; // { productId, name, category, color, qty }
let npEditDraftId = null;
let npKeepForm = false;
let npDraftHandlers = [];

function npCoverPreviewHtml(){
  if(!npCoverDraft) return '<p style="font-size:12px;color:#888;margin:6px 0">未選擇封面（將使用預設圖示）。</p>';
  return `<div style="display:flex;align-items:center;gap:10px;margin:8px 0">
    <div class="thumb" style="width:64px;height:64px"><img src="${npCoverDraft.dataUrl}" alt=""></div>
    <div style="font-size:13px">${String(npCoverDraft.name||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
      <div><button type="button" class="btn gray sm" onclick="npClearCover()">清除封面</button></div>
    </div></div>`;
}
function npFileListHtml(){
  if(!npDraftFiles.length) return '<p style="font-size:12px;color:#888;margin:6px 0">尚未添加附件。</p>';
  return `<div style="margin:8px 0">${npDraftFiles.map((f,i)=>`
    <div class="file-item" style="margin-bottom:6px">
      <span>📎</span><span>${String(f.name||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}</span>
      <button type="button" class="btn red sm" onclick="npRemoveDraftFile(${i})">移除</button>
    </div>`).join('')}</div>`;
}
function npRenderCoverPreview(){
  const el=document.getElementById('np-cover-preview');
  if(el) el.innerHTML=npCoverPreviewHtml();
}
function npRenderFileList(){
  const el=document.getElementById('np-file-list');
  if(el) el.innerHTML=npFileListHtml();
}
function npClearCover(){
  npCoverDraft=null;
  const input=document.getElementById('np-cover');
  if(input) input.value='';
  npRenderCoverPreview();
}
function npRemoveDraftFile(i){
  npDraftFiles.splice(i,1);
  npRenderFileList();
}
async function npOnCoverPick(input){
  const f=input.files&&input.files[0];
  if(!f) return;
  if(!(f.type||'').startsWith('image/')){
    alert2('封面請選擇圖片檔（JPG／PNG／GIF／WebP）。');
    input.value='';
    return;
  }
  try{
    npCoverDraft={name:f.name, dataUrl:await readFileAsDataUrl(f)};
    npRenderCoverPreview();
  }catch(e){ alert2('讀取封面失敗，請重試。'); input.value=''; }
}
async function npOnFilesPick(input){
  const files=input.files;
  if(!files||!files.length) return;
  try{
    for(let i=0;i<files.length;i++){
      const f=files[i];
      npDraftFiles.push({name:f.name, dataUrl:await readFileAsDataUrl(f)});
    }
  }catch(e){ alert2('讀取附件失敗，請重試。'); }
  input.value='';
  npRenderFileList();
}
const ROSTER_STORES = ['觀塘','荔枝角','灣仔','屯門'];
const ROSTER_DUTY_TYPES = ['Do','Off','AL'];
const ROSTER_CHOICES = ROSTER_STORES.concat(['休息']);
const ROSTER_FILTERS = ROSTER_STORES.concat(['Do','Off','AL','休息','請假']);
const ROSTER_WEEKDAYS = ['日','一','二','三','四','五','六'];
let rosterMonth = '';
let rosterFilter = '全部';
let rosterCells = [];
const ROSTER_HIDDEN_KEY = 'store-web-roster-hidden-v1';
let rosterHiddenIds = {};
let rosterHiddenOpen = false;
function loadRosterHidden(){
  rosterHiddenIds = {};
  try{
    const raw = JSON.parse(sessionStorage.getItem(ROSTER_HIDDEN_KEY) || '[]');
    (Array.isArray(raw) ? raw : []).forEach(function(id){ rosterHiddenIds[String(id)] = true; });
  }catch(e){}
}
function saveRosterHidden(){
  try{ sessionStorage.setItem(ROSTER_HIDDEN_KEY, JSON.stringify(Object.keys(rosterHiddenIds))); }catch(e){}
}
function rosterHidePerson(userId){
  userId = String(userId||'');
  if(!userId) return;
  rosterHiddenIds[userId] = true;
  saveRosterHidden();
  render();
}
function rosterShowPerson(userId){
  delete rosterHiddenIds[String(userId||'')];
  if(!Object.keys(rosterHiddenIds).length) rosterHiddenOpen = false;
  saveRosterHidden();
  render();
}
function rosterShowAllHidden(){
  rosterHiddenIds = {};
  rosterHiddenOpen = false;
  saveRosterHidden();
  render();
}
function rosterToggleHiddenPanel(){
  if(!Object.keys(rosterHiddenIds).length) return;
  rosterHiddenOpen = !rosterHiddenOpen;
  render();
}
loadRosterHidden();
let rosterLoadedKey = '';
let rosterLoading = false;
let leaveRows = [];
let leaveCanReview = false;
let leaveMessage = '';
let leaveSaving = false;
let leaveQuota = null;
const LEAVE_TYPES = ['年假','病假','事假'];
function canEditRoster(){
  if(!currentUser || isPartTimeAccount()) return false;
  if(currentUser.login==='admin' || currentUser.id==='adm') return true;
  const idn = currentUser.identity;
  return idn==='經理' || idn==='主管' || idn==='系統管理員';
}
function isRosterPerson(u){
  if(!u) return false;
  if(u.login==='admin' || u.id==='adm' || u.identity==='系統管理員') return false;
  return true;
}
let rosterEditState = null;
const ROSTER_COLOR_OPTIONS = [
  { id:'red', label:'紅' },
  { id:'yellow', label:'黃' },
  { id:'black', label:'黑' },
  { id:'green', label:'綠' },
  { id:'blue', label:'藍' },
  { id:'orange', label:'橙' },
];
function rosterNormalizeColor(raw){
  const color = String(raw || '').trim().toLowerCase();
  return ROSTER_COLOR_OPTIONS.some(function(opt){ return opt.id === color; }) ? color : '';
}
function rosterDutyTypeOf(item){
  const typed = String(item && item.dutyType || '').trim();
  if(ROSTER_DUTY_TYPES.indexOf(typed)>=0) return typed;
  const value = String(item && item.value || '');
  if(value==='Off' || value==='休息') return 'Off';
  if(value==='AL' || value==='請假') return 'AL';
  if(ROSTER_STORES.indexOf(value)>=0) return 'Do';
  return value ? 'Do' : 'Off';
}
function rosterNormalizePeriod(raw){
  const period = String(raw || '').trim();
  if(period==='上午' || period==='下午') return period;
  return '全日';
}
function rosterLeavePeriodDays(period){
  return rosterNormalizePeriod(period)==='全日' ? 1 : 0.5;
}
function rosterNormalizeEntry(item){
  if(!item) return null;
  let value = String(item.value || '');
  const dutyType = rosterDutyTypeOf(item);
  if(dutyType==='Off' && value!=='休息') value = 'Off';
  if(dutyType==='AL' && value!=='請假') value = 'AL';
  if(dutyType==='Do' && ROSTER_STORES.indexOf(value)<0) return null;
  if(!value) return null;
  return {
    value: value,
    dutyType: dutyType,
    shift: dutyType==='Do' ? String(item.shift || '') : '',
    period: (dutyType==='AL' && value==='AL') ? rosterNormalizePeriod(item.period) : '',
    note: String(item.note || ''),
    color: rosterNormalizeColor(item.color),
  };
}
function rosterNormalizeEntries(cell){
  if(!cell) return [];
  if(Array.isArray(cell.entries) && cell.entries.length){
    return cell.entries.map(rosterNormalizeEntry).filter(Boolean);
  }
  const entry = rosterNormalizeEntry(cell);
  return entry ? [entry] : [];
}
function rosterEntryLabel(item){
  if(!item) return 'Off';
  if(item.value==='請假') return '請假';
  const duty = rosterDutyTypeOf(item);
  if(duty==='Off') return 'Off';
  if(duty==='AL') return 'AL';
  return item.value || 'Do';
}
function rosterDefaultDraft(item){
  if(!item) return { dutyType:'Off', value:'', shift:'', period:'全日', note:'', color:'' };
  return {
    dutyType: rosterDutyTypeOf(item),
    value: ROSTER_STORES.indexOf(item.value)>=0 ? item.value : '',
    shift: item.shift || '',
    period: item.period || '全日',
    note: item.note || '',
    color: item.color || '',
  };
}
function rosterCell(userId, date){
  const hit = rosterCells.find(function(c){ return c && String(c.userId)===String(userId) && c.date===date; }) || null;
  if(!hit) return null;
  const entries = rosterNormalizeEntries(hit);
  if(!entries.length) return null;
  return {
    userId: String(hit.userId),
    date: hit.date,
    value: entries[0].value,
    dutyType: entries[0].dutyType || '',
    shift: entries[0].shift,
    note: entries[0].note,
    color: entries[0].color || '',
    entries: entries,
  };
}
function rosterCellValue(userId, date){
  const hit = rosterCell(userId, date);
  return hit ? hit.value : '';
}
function rosterCellHasValue(cell, value){
  const entries = rosterNormalizeEntries(cell);
  if(value==='Off'){
    if(!entries.length) return true;
    return entries.some(function(item){ return rosterDutyTypeOf(item)==='Off'; });
  }
  if(value==='AL'){
    return entries.some(function(item){ return item.value==='AL' || rosterDutyTypeOf(item)==='AL' && item.value!=='請假'; });
  }
  if(value==='Do'){
    return entries.some(function(item){ return rosterDutyTypeOf(item)==='Do'; });
  }
  if(!cell) return false;
  return entries.some(function(item){ return item.value === value; });
}
function rosterCellTone(cell){
  const entries = rosterNormalizeEntries(cell);
  if(!entries.length) return ' roster-v-Off';
  if(entries[0].color) return ' roster-c-'+entries[0].color;
  if(entries.some(function(item){ return item.value === '請假'; })) return ' roster-v-請假';
  if(entries.some(function(item){ return rosterDutyTypeOf(item)==='AL'; })) return ' roster-v-AL';
  if(entries.every(function(item){ return rosterDutyTypeOf(item)==='Off'; })) return ' roster-v-Off';
  return ' roster-v-'+entries[0].value;
}
function rosterCellBody(cell, editable){
  const entries = rosterNormalizeEntries(cell);
  if(!entries.length) return '<div class="roster-entry"><div class="roster-entry-place">Off</div></div>';
  return entries.map(function(item){
    const colorCls = item.color ? ' roster-c-'+item.color : '';
    const duty = rosterDutyTypeOf(item);
    return '<div class="roster-entry'+colorCls+'">'
      +(duty==='Do' ? '<div class="roster-meta">Do</div>' : '')
      +'<div class="roster-entry-place">'+escHtml(rosterEntryLabel(item))+'</div>'
      +(item.shift ? '<div class="roster-meta">'+escHtml(item.shift)+'</div>' : '')
      +(item.period && item.period!=='全日' ? '<div class="roster-meta">'+escHtml(item.period)+'</div>' : '')
      +(item.note ? '<div class="roster-meta roster-note">'+escHtml(item.note)+'</div>' : '')
      +'</div>';
  }).join('');
}
function rosterCellTip(cell){
  const entries = rosterNormalizeEntries(cell);
  if(!entries.length) return 'Off';
  return entries.map(function(item){
    const duty = rosterDutyTypeOf(item);
    return [duty, rosterEntryLabel(item)===duty ? '' : rosterEntryLabel(item), item.period && item.period!=='全日' ? item.period : '', item.shift, item.note].filter(Boolean).join(' ');
  }).join('｜');
}
function rosterPeople(){
  const current = hkYmd().slice(0, 7);
  const past = rosterMonth < current;
  const scheduled = {};
  if(past){
    rosterCells.forEach(function(c){
      if(c && String(c.date||'').indexOf(rosterMonth+'-')===0) scheduled[String(c.userId)] = true;
    });
  }
  return users.filter(function(u){
    if(!isRosterPerson(u)) return false;
    if(u.active!==false) return true;
    return !!(past && scheduled[String(u.id)]);
  }).sort(function(a, b){
    return String(a.name||'').localeCompare(String(b.name||''), 'zh-HK');
  });
}
function rosterVisiblePeople(){
  const people = rosterPeople();
  if(rosterFilter==='全部') return people;
  return people.filter(function(u){
    if(rosterFilter==='Off'){
      return rosterDays(rosterMonth).some(function(day){
        return rosterCellHasValue(rosterCell(u.id, day.date), 'Off');
      });
    }
    return rosterCells.some(function(c){
      return String(c.userId)===String(u.id)
        && String(c.date||'').indexOf(rosterMonth+'-')===0
        && rosterCellHasValue(c, rosterFilter);
    });
  });
}
function rosterDays(month){
  const parts = String(month||'').split('-');
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  if(!y || !m) return [];
  const n = new Date(y, m, 0).getDate();
  const days = [];
  for(let d=1; d<=n; d++){
    const date = month+'-'+String(d).padStart(2,'0');
    days.push({ date: date, d: d, wd: new Date(y, m-1, d).getDay() });
  }
  return days;
}
function rosterShiftMonth(delta){
  const parts = String(rosterMonth||hkYmd().slice(0,7)).split('-');
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const next = new Date(y, m-1+Number(delta||0), 1);
  rosterSetMonth(next.getFullYear()+'-'+String(next.getMonth()+1).padStart(2,'0'));
}
function rosterSetMonth(value){
  value = String(value||'');
  if(!/^\d{4}-\d{2}$/.test(value) || value===rosterMonth) return;
  rosterMonth = value;
  rosterLoadedKey = '';
  rosterCells = [];
  leaveRows = [];
  leaveCanReview = false;
  leaveMessage = '';
  leaveQuota = null;
  render();
}
function rosterSetFilter(value){
  rosterFilter = ROSTER_FILTERS.indexOf(value)>=0 ? value : '全部';
  render();
}
async function loadRosterMonth(month){
  rosterLoading = true;
  try{
    const data = await apiFetch('/api/roster?month='+encodeURIComponent(month));
    const leave = await apiFetch('/api/leave-requests?month='+encodeURIComponent(month));
    if(rosterMonth!==month) return;
    rosterCells = (Array.isArray(data.cells) ? data.cells : []).map(function(cell){
      const entries = rosterNormalizeEntries(cell);
      if(!entries.length) return null;
      return {
        userId: String(cell.userId),
        date: cell.date,
        value: entries[0].value,
        dutyType: entries[0].dutyType || '',
        shift: entries[0].shift,
        note: entries[0].note,
        color: entries[0].color || '',
        entries: entries,
      };
    }).filter(Boolean);
    try{ await loadSystemSettings(); }catch(e){}
    leaveRows = Array.isArray(leave.rows) ? leave.rows : [];
    leaveCanReview = !!leave.canReview;
    leaveQuota = leave.quota || null;
    applyLeaveQuota(leave.quota);
    rosterLoadedKey = month;
  }catch(e){
    if(rosterMonth===month){
      rosterLoadedKey = month;
      alert2(e.message||'更表載入失敗');
    }
  }finally{
    rosterLoading = false;
    if(currentView==='roster' && rosterMonth===month) render();
  }
}
function rosterPickChoice(btn){
  const box = btn && btn.parentElement;
  if(!box) return;
  box.querySelectorAll('.roster-choice').forEach(function(el){ el.classList.remove('green'); });
  btn.classList.add('green');
}
function rosterShiftOptionsHtml(selected){
  const shifts = (systemSettingsState.shiftPeriods || []).map(function(item){ return String(item.label || ''); }).filter(Boolean);
  if(selected && shifts.indexOf(selected) < 0) shifts.unshift(selected);
  return '<option value="">不指定</option>' + shifts.map(function(label){
    return '<option'+(selected === label ? ' selected' : '')+'>'+escHtml(label)+'</option>';
  }).join('');
}
function rosterColorPickerHtml(idx, selected){
  return '<div class="roster-color-picker" title="選擇格子顏色">'
    + ROSTER_COLOR_OPTIONS.map(function(opt){
      const on = selected === opt.id ? ' on' : '';
      return '<button type="button" class="roster-color-swatch roster-c-'+opt.id+on+'" title="'+escHtml(opt.label)+'" data-call="rosterEditSetColor" data-arg0="'+idx+'" data-arg1="'+escHtml(opt.id)+'"></button>';
    }).join('')
    +'</div>';
}
function rosterEditListHtml(){
  const entries = (rosterEditState && rosterEditState.entries) || [];
  if(!entries.length) return '<p class="clock-note">此格默認為 Off。改為 Do 後才會出現時間段，可再加入。</p>';
  return '<div class="roster-edit-list">'+entries.map(function(item, idx){
    const editing = rosterEditState && rosterEditState.editIndex === idx;
    const colorCls = item.color ? ' roster-c-'+item.color : '';
    const duty = rosterDutyTypeOf(item);
    return '<div class="roster-edit-item'+(editing?' editing':'')+colorCls+'">'
      +'<div><b>'+escHtml(duty)+'</b>'
      +(duty==='Do' ? '　'+escHtml(rosterEntryLabel(item)) : (rosterEntryLabel(item)!==duty ? '　'+escHtml(rosterEntryLabel(item)) : ''))
      +(item.period && item.period!=='全日' ? '　'+escHtml(item.period) : '')
      +(item.shift ? '　'+escHtml(item.shift) : '')
      +(item.note ? '<div class="roster-meta">'+escHtml(item.note)+'</div>' : '')
      +'</div>'
      +'<div class="actions roster-edit-actions" style="margin:0">'
      +rosterColorPickerHtml(idx, item.color || '')
      +'<button type="button" class="btn gray sm" data-call="rosterEditBegin" data-arg0="'+idx+'">'+(editing?'取消改':'修改')+'</button>'
      +'<button type="button" class="btn red sm" data-call="rosterEditRemove" data-arg0="'+idx+'">刪除</button>'
      +'</div></div>';
  }).join('')+'</div>';
}
function rosterEditReadDraft(){
  const fallback = (rosterEditState && rosterEditState.draft) || rosterDefaultDraft(null);
  const dutyEl = document.getElementById('roster-edit-duty');
  if(!dutyEl) return fallback;
  const picked = document.querySelector('#modal-content .roster-choice.green');
  return {
    dutyType: String(dutyEl.value || 'Off'),
    value: picked ? String(picked.getAttribute('data-value') || '') : String(fallback.value || ''),
    shift: String((document.getElementById('roster-edit-shift') || {}).value || fallback.shift || ''),
    period: String((document.getElementById('roster-edit-period') || {}).value || fallback.period || '全日'),
    note: String((document.getElementById('roster-edit-note') || {}).value || ''),
    color: fallback.color || '',
  };
}
function rosterEditFormHtml(){
  const editing = rosterEditState && rosterEditState.editIndex >= 0;
  const draft = (rosterEditState && rosterEditState.draft) || rosterDefaultDraft(editing ? rosterEditState.entries[rosterEditState.editIndex] : null);
  const duty = ROSTER_DUTY_TYPES.indexOf(draft.dutyType)>=0 ? draft.dutyType : 'Off';
  const current = draft.value || '';
  const dutyOpts = ROSTER_DUTY_TYPES.map(function(name){
    return '<option value="'+name+'"'+(duty===name?' selected':'')+'>'+name+'</option>';
  }).join('');
  const buttons = duty==='Do' ? ROSTER_STORES.map(function(choice){
    const on = current===choice ? ' green' : '';
    return '<button type="button" class="btn sm roster-choice'+on+'" data-value="'+escHtml(choice)+'" onclick="rosterPickChoice(this)">'+escHtml(choice)+'</button>';
  }).join('') : '';
  return '<div class="roster-edit-form">'
    +'<p style="font-size:13px;color:#666;margin:0 0 8px">'+(editing?'正在修改第 '+(rosterEditState.editIndex+1)+' 段。改完後按「更新這段」。':'先選更類型。改為 Do 後才可選時間段。')+'</p>'
    +'<label>更類型</label><select id="roster-edit-duty" onchange="rosterEditSetDuty(this.value)">'+dutyOpts+'</select>'
    +(duty==='Do'
      ? '<div class="actions" style="flex-wrap:wrap;justify-content:flex-start;margin:8px 0">'+buttons+'</div>'
        +'<label>時間段</label><select id="roster-edit-shift">'+rosterShiftOptionsHtml(draft.shift || '')+'</select>'
      : '')
    +(duty==='AL'
      ? '<label>時段</label><select id="roster-edit-period"><option'+(draft.period==='全日'||!draft.period?' selected':'')+'>全日</option><option'+(draft.period==='上午'?' selected':'')+'>上午</option><option'+(draft.period==='下午'?' selected':'')+'>下午</option></select>'
      : '')
    +'<label>備注</label><textarea id="roster-edit-note" maxlength="200" placeholder="選填">'+escHtml(draft.note || '')+'</textarea>'
    +'<div class="actions" style="margin-top:10px">'
    +'<button type="button" class="btn sm" data-call="rosterEditCommit">'+(editing?'更新這段':'加入')+'</button>'
    +(editing?'<button type="button" class="btn gray sm" data-call="rosterEditBegin" data-arg0="-1">取消修改</button>':'')
    +'</div></div>';
}
function rosterEditSetDuty(value){
  if(!rosterEditState) return;
  const draft = rosterEditReadDraft();
  draft.dutyType = ROSTER_DUTY_TYPES.indexOf(value)>=0 ? value : 'Off';
  if(draft.dutyType!=='Do'){
    draft.shift = '';
    draft.value = '';
  }
  rosterEditState.draft = draft;
  refreshRosterEditModal(false);
}
function rosterEditModalHtml(){
  if(!rosterEditState) return '';
  const person = users.find(function(u){ return String(u.id)===String(rosterEditState.userId); });
  const count = rosterEditState.entries.length;
  return '<h3>編更</h3>'
    +'<p id="roster-edit-now" style="font-size:13px">'+escHtml(person?person.name:rosterEditState.userId)+'｜'+escHtml(rosterEditState.date)
    +(count ? '｜已有 '+count+' 段' : '｜Off')+'</p>'
    +'<p style="font-size:13px;color:#666">更類型為 Do、Off 或 AL。只有 Do 才需要選時間段。同一天可加入多段。</p>'
    +rosterEditListHtml()
    +rosterEditFormHtml()
    +'<div class="actions" style="flex-wrap:wrap">'
    +'<button type="button" class="btn sm" data-call="saveRosterCell" data-arg0="'+escHtml(rosterEditState.userId)+'" data-arg1="'+escHtml(rosterEditState.date)+'">儲存整天</button>'
    +'<button type="button" class="btn gray sm" data-call="saveRosterCell" data-arg0="'+escHtml(rosterEditState.userId)+'" data-arg1="'+escHtml(rosterEditState.date)+'" data-arg2="">清除整天</button>'
    +'<button type="button" class="btn gray sm" onclick="closeModal()">取消</button></div>';
}
function refreshRosterEditModal(keepDraft){
  if(!rosterEditState) return;
  if(keepDraft !== false && document.getElementById('roster-edit-duty')){
    rosterEditState.draft = rosterEditReadDraft();
  }
  const el = document.getElementById('modal-content');
  if(el){
    el.innerHTML = rosterEditModalHtml();
    el.classList.add('modal-wide');
  }
}
function askRosterCell(userId, date){
  if(!canEditRoster()) return;
  userId = String(userId||'');
  date = String(date||'');
  const cell = rosterCell(userId, date);
  rosterEditState = {
    userId: userId,
    date: date,
    entries: rosterNormalizeEntries(cell).map(function(item){
      return { value: item.value, dutyType: item.dutyType || rosterDutyTypeOf(item), shift: item.shift, period: item.period || '', note: item.note, color: item.color || '' };
    }),
    editIndex: -1,
    draft: rosterDefaultDraft(null),
  };
  if(!systemSettingsState.loaded && !systemSettingsState.loading){
    loadSystemSettings().then(function(){ if(rosterEditState) refreshRosterEditModal(); });
  }
  showModal(rosterEditModalHtml());
  try{
    const modalEl = document.getElementById('modal-content');
    if(modalEl) modalEl.classList.add('modal-wide');
  }catch(e){}
}
function rosterEditBegin(index){
  if(!rosterEditState) return;
  index = Number(index);
  if(!Number.isFinite(index) || index < 0){
    rosterEditState.editIndex = -1;
    rosterEditState.draft = rosterDefaultDraft(null);
  }else if(index >= rosterEditState.entries.length){
    return;
  }else if(rosterEditState.editIndex === index){
    rosterEditState.editIndex = -1;
    rosterEditState.draft = rosterDefaultDraft(null);
  }else{
    rosterEditState.editIndex = index;
    rosterEditState.draft = rosterDefaultDraft(rosterEditState.entries[index]);
  }
  refreshRosterEditModal(false);
}
function rosterEditRemove(index){
  if(!rosterEditState) return;
  index = Number(index);
  if(!Number.isFinite(index) || index < 0 || index >= rosterEditState.entries.length) return;
  rosterEditState.entries.splice(index, 1);
  if(rosterEditState.editIndex === index){
    rosterEditState.editIndex = -1;
    rosterEditState.draft = rosterDefaultDraft(null);
  }else if(rosterEditState.editIndex > index) rosterEditState.editIndex -= 1;
  refreshRosterEditModal(true);
}
function rosterEditSetColor(index, color){
  if(!rosterEditState) return;
  index = Number(index);
  if(!Number.isFinite(index) || index < 0 || index >= rosterEditState.entries.length) return;
  const next = rosterNormalizeColor(color);
  const cur = rosterEditState.entries[index];
  cur.color = cur.color === next ? '' : next;
  refreshRosterEditModal(true);
}
function rosterEditCommit(){
  if(!rosterEditState) return;
  const draft = rosterEditReadDraft();
  const dutyType = ROSTER_DUTY_TYPES.indexOf(draft.dutyType)>=0 ? draft.dutyType : 'Off';
  const note = String(draft.note || '').trim();
  const prev = rosterEditState.editIndex >= 0 ? rosterEditState.entries[rosterEditState.editIndex] : null;
  let entry = null;
  if(dutyType==='Do'){
    const picked = document.querySelector('#modal-content .roster-choice.green');
    const value = picked ? String(picked.getAttribute('data-value') || '') : '';
    if(!value){ alert2('Do 請先選擇門市。'); return; }
    entry = { dutyType:'Do', value: value, shift: String(draft.shift || ''), note: note, color: prev && prev.color ? prev.color : '' };
  }else if(dutyType==='AL'){
    entry = { dutyType:'AL', value:'AL', shift:'', period: rosterNormalizePeriod(draft.period), note: note, color: prev && prev.color ? prev.color : '' };
  }else{
    entry = { dutyType:'Off', value:'Off', shift:'', note: note, color: prev && prev.color ? prev.color : '' };
  }
  if(rosterEditState.editIndex >= 0){
    rosterEditState.entries[rosterEditState.editIndex] = entry;
    rosterEditState.editIndex = -1;
  }else{
    if(rosterEditState.entries.length >= 8){ alert2('同一天最多 8 段。'); return; }
    rosterEditState.entries.push(entry);
  }
  rosterEditState.draft = rosterDefaultDraft(null);
  refreshRosterEditModal(false);
}
function canApplyLeave(){
  return !!(currentUser && currentUser.active!==false && isRosterPerson(currentUser));
}
function leaveInclusiveDays(start, end){
  const a = String(start||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const b = String(end||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(!a || !b || end<start) return 0;
  const ms = Date.UTC(+b[1], +b[2]-1, +b[3]) - Date.UTC(+a[1], +a[2]-1, +a[3]);
  return Math.round(ms/86400000)+1;
}
function leaveRangeLabel(row){
  const start = row.startDate || row.date || '';
  const end = row.endDate || row.date || '';
  if(!start) return '—';
  return start===end ? start : start+' 至 '+end;
}
function applyLeaveQuota(quota){
  if(!quota || !quota.id) return;
  if(currentUser && String(currentUser.id)===String(quota.id)) leaveQuota = quota;
  const idx = users.findIndex(function(x){ return String(x.id)===String(quota.id); });
  if(idx>=0){
    users[idx] = normalizeUser(Object.assign({}, users[idx], {
      hiredOn: quota.hiredOn||'',
      annualLeaveDays: quota.annualLeaveDays||0,
      leaveRemaining: quota.leaveRemaining,
      leaveYearStart: quota.leaveYearStart||'',
      leaveYearEnd: quota.leaveYearEnd||''
    }));
  }
}
function leaveQuotaNote(){
  const q = leaveQuota;
  if(!q || !q.hiredOn) return '<p style="font-size:13px;color:#888">年假要先由主管在員工資料填入職日期和每年日數。AL 和已批准的年假會扣這額度。病假、事假不扣。</p>';
  const remain = q.leaveRemaining==null ? '—' : String(q.leaveRemaining);
  return '<p style="font-size:13px;color:#555">今年年假尚餘 <b>'+escHtml(remain)+'</b>／'+escHtml(String(q.annualLeaveDays||0))+' 日，由 '+escHtml(q.leaveYearStart||'')+' 起算，到下一個入職日重置。AL、已批准年假會扣額度。病假、事假不扣。</p>';
}
let leaveApplyState = null;
function leaveApplyCaptureFields(){
  if(!leaveApplyState) return;
  const typeEl = document.getElementById('leave-apply-type');
  const noteEl = document.getElementById('leave-apply-note');
  if(typeEl) leaveApplyState.leaveType = String(typeEl.value || '年假');
  if(noteEl) leaveApplyState.note = String(noteEl.value || '');
}
function leaveApplyEachDate(start, end){
  const out = [];
  if(!start || !end || end<start) return out;
  let cur = start;
  while(cur && cur<=end){
    out.push(cur);
    const parts = cur.split('-');
    const dt = new Date(Date.UTC(+parts[0], +parts[1]-1, +parts[2]+1));
    cur = dt.getUTCFullYear()+'-'+String(dt.getUTCMonth()+1).padStart(2,'0')+'-'+String(dt.getUTCDate()).padStart(2,'0');
  }
  return out;
}
function leaveApplySlots(){
  if(!leaveApplyState || !leaveApplyState.start || !leaveApplyState.end) return [];
  return leaveApplyEachDate(leaveApplyState.start, leaveApplyState.end).map(function(date){
    return { date: date, period: rosterNormalizePeriod(leaveApplyState.periods[date] || '全日') };
  });
}
function leaveApplyDays(){
  return leaveApplySlots().reduce(function(sum, slot){ return sum + rosterLeavePeriodDays(slot.period); }, 0);
}
function leaveApplyFillRange(start, end){
  const periods = {};
  leaveApplyEachDate(start, end).forEach(function(date){ periods[date] = '全日'; });
  leaveApplyState.periods = periods;
}
function leaveApplyCyclePeriod(date){
  const cur = rosterNormalizePeriod(leaveApplyState.periods[date] || '全日');
  leaveApplyState.periods[date] = cur==='全日' ? '上午' : (cur==='上午' ? '下午' : '全日');
}
function leaveApplyCalendarHtml(){
  const month = (leaveApplyState && leaveApplyState.month) || hkYmd().slice(0, 7);
  const days = rosterDays(month);
  const firstWd = days.length ? days[0].wd : 0;
  const blanks = [];
  for(let i=0;i<firstWd;i++) blanks.push('<div class="leave-cal-day empty"></div>');
  const start = leaveApplyState && leaveApplyState.start;
  const end = leaveApplyState && leaveApplyState.end;
  const cells = days.map(function(day){
    const inRange = !!(start && end && day.date>=start && day.date<=end);
    const pendingStart = !!(start && !end && day.date===start);
    const period = inRange ? rosterNormalizePeriod((leaveApplyState.periods||{})[day.date] || '全日') : '';
    const cls = 'leave-cal-day'
      +(inRange?' in-range':'')
      +(pendingStart?' start':'')
      +(inRange && day.date===start?' start':'')
      +(inRange && day.date===end?' end':'')
      +(day.wd===0 || day.wd===6?' weekend':'');
    return '<button type="button" class="'+cls+'" data-call="leaveApplyPickDate" data-arg0="'+escHtml(day.date)+'">'
      +'<span class="leave-cal-num">'+day.d+'</span>'
      +(period ? '<span class="leave-cal-period">'+escHtml(period)+'</span>' : '')
      +'</button>';
  }).join('');
  const parts = month.split('-');
  return '<div class="leave-cal">'
    +'<div class="leave-cal-bar">'
    +'<button type="button" class="btn gray sm" data-call="leaveApplyShiftMonth" data-arg0="-1">上一月</button>'
    +'<b>'+escHtml(parts[0]+'年'+Number(parts[1])+'月')+'</b>'
    +'<button type="button" class="btn gray sm" data-call="leaveApplyShiftMonth" data-arg0="1">下一月</button>'
    +'</div>'
    +'<div class="leave-cal-week">'+ROSTER_WEEKDAYS.map(function(name){ return '<div>'+name+'</div>'; }).join('')+'</div>'
    +'<div class="leave-cal-grid">'+blanks.join('')+cells+'</div>'
    +'</div>';
}
function leaveApplyDaysText(){
  if(!leaveApplyState || !leaveApplyState.start) return '請先點選開始日期';
  if(!leaveApplyState.end) return '開始日期：'+leaveApplyState.start+'。請再點選結束日期。';
  return leaveApplyState.start+' 至 '+leaveApplyState.end+'，共 '+leaveApplyDays()+' 天';
}
function leaveApplyModalHtml(){
  if(!leaveApplyState) return '';
  const typeOpts = LEAVE_TYPES.map(function(name){
    return '<option value="'+name+'"'+(leaveApplyState.leaveType===name?' selected':'')+'>'+name+'</option>';
  }).join('');
  return '<h3>申請請假</h3>'
    +'<p style="font-size:13px;color:#666">申請人：'+escHtml(currentUser.name||'')+'。第一次點擊為開始日期，第二次為結束日期。選好範圍後，再點日期會依次改為上午、下午、全日。上午／下午計 0.5 天，全日計 1 天。送出後由經理、主管或系統管理員審批。</p>'
    +leaveQuotaNote()
    +leaveApplyCalendarHtml()
    +'<p id="leave-apply-days" style="font-size:15px;font-weight:bold;margin:8px 0">'+escHtml(leaveApplyDaysText())+'</p>'
    +'<label>假期類型</label><select id="leave-apply-type">'+typeOpts+'</select>'
    +'<label>備注</label><textarea id="leave-apply-note" maxlength="200" placeholder="選填">'+escHtml(leaveApplyState.note || '')+'</textarea>'
    +'<div class="actions"><button type="button" class="btn gray sm" onclick="closeModal()">取消</button>'
    +'<button type="button" class="btn sm" data-call="submitLeaveApply">送出申請</button></div>';
}
function refreshLeaveApplyModal(){
  if(!leaveApplyState) return;
  leaveApplyCaptureFields();
  const el = document.getElementById('modal-content');
  if(!el) return;
  el.innerHTML = leaveApplyModalHtml();
  el.classList.add('modal-wide');
}
function openLeaveApply(){
  if(!canApplyLeave()){ alert2('這個賬號不能申請請假。'); return; }
  leaveApplyState = {
    month: rosterMonth || hkYmd().slice(0, 7),
    start: '',
    end: '',
    periods: {},
    leaveType: '年假',
    note: '',
  };
  showModal(leaveApplyModalHtml());
  try{
    const modalEl = document.getElementById('modal-content');
    if(modalEl) modalEl.classList.add('modal-wide');
  }catch(e){}
}
function leaveApplyShiftMonth(delta){
  if(!leaveApplyState) return;
  leaveApplyCaptureFields();
  const parts = String(leaveApplyState.month || hkYmd().slice(0, 7)).split('-');
  const next = new Date(Number(parts[0]), Number(parts[1])-1+Number(delta||0), 1);
  leaveApplyState.month = next.getFullYear()+'-'+String(next.getMonth()+1).padStart(2,'0');
  refreshLeaveApplyModal();
}
function leaveApplyPickDate(date){
  if(!leaveApplyState) return;
  leaveApplyCaptureFields();
  date = String(date||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  const start = leaveApplyState.start;
  const end = leaveApplyState.end;
  if(start && end && date>=start && date<=end){
    leaveApplyCyclePeriod(date);
  }else if(!start || (start && end)){
    leaveApplyState.start = date;
    leaveApplyState.end = '';
    leaveApplyState.periods = {};
    leaveApplyState.periods[date] = '全日';
  }else{
    let nextStart = start;
    let nextEnd = date;
    if(nextEnd<nextStart){
      nextStart = date;
      nextEnd = start;
    }
    leaveApplyState.start = nextStart;
    leaveApplyState.end = nextEnd;
    leaveApplyFillRange(nextStart, nextEnd);
  }
  refreshLeaveApplyModal();
}
async function submitLeaveApply(){
  if(leaveSaving) return;
  if(!canApplyLeave()){ alert2('這個賬號不能申請請假。'); return; }
  leaveApplyCaptureFields();
  const startDate = leaveApplyState && leaveApplyState.start || '';
  const endDate = leaveApplyState && leaveApplyState.end || '';
  const leaveType = String((leaveApplyState && leaveApplyState.leaveType) || ((document.getElementById('leave-apply-type')||{}).value) || '');
  const note = String((leaveApplyState && leaveApplyState.note) || ((document.getElementById('leave-apply-note')||{}).value) || '').trim();
  const slots = leaveApplySlots();
  if(!startDate || !endDate || !slots.length){ alert2('請在日曆上點選開始日期和結束日期。'); return; }
  if(endDate<startDate){ alert2('結束日期不能早於開始日期。'); return; }
  if(LEAVE_TYPES.indexOf(leaveType)<0){ alert2('請選擇假期類型。'); return; }
  const days = leaveApplyDays();
  if(leaveType==='年假' && leaveQuota && leaveQuota.leaveRemaining!=null && days>Number(leaveQuota.leaveRemaining)){
    alert2('無法扣除假期額度，尚餘 '+leaveQuota.leaveRemaining+' 日');
    return;
  }
  leaveSaving = true;
  try{
    const saved = await apiFetch('/api/leave-requests', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ startDate: startDate, endDate: endDate, leaveType: leaveType, note: note, slots: slots })
    });
    const request = saved && saved.request ? saved.request : saved;
    if(request && request.id){
      const overlaps = request.startDate && request.startDate.slice(0,7)===rosterMonth
        || request.endDate && request.endDate.slice(0,7)===rosterMonth
        || (request.startDate && request.endDate && request.startDate.slice(0,7)<rosterMonth && request.endDate.slice(0,7)>rosterMonth);
      if(overlaps || leaveCanReview){
        leaveRows = [request].concat(leaveRows.filter(function(row){ return row.id!==request.id; }));
      }
    }
    applyLeaveQuota(saved && saved.quota);
    leaveMessage = '已送出 '+startDate+' 至 '+endDate+'（'+days+' 天，'+leaveType+'）';
  }catch(e){
    leaveSaving = false;
    alert2(e.message||'申請失敗');
    return;
  }
  leaveSaving = false;
  leaveApplyState = null;
  closeModal();
  render();
}
async function decideLeaveRequest(id, decision){
  if(!canEditRoster()){ alert2('只有經理、主管或系統管理員可以審批。'); return; }
  id = String(id||'');
  decision = String(decision||'');
  try{
    const result = await apiFetch('/api/leave-requests/'+encodeURIComponent(id)+'/decision', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ decision: decision })
    });
    const request = result && result.request;
    if(request){
      leaveRows = leaveRows.map(function(row){ return row.id===request.id ? request : row; });
    }
    const cells = result && Array.isArray(result.cells) ? result.cells : (result && result.cell ? [result.cell] : []);
    cells.forEach(function(cell){
      if(!cell || !cell.userId || !cell.date) return;
      rosterCells = rosterCells.filter(function(c){ return !(String(c.userId)===String(cell.userId) && c.date===cell.date); });
      const entries = rosterNormalizeEntries(cell);
      if(entries.length){
        rosterCells.push({
          userId: String(cell.userId),
          date: cell.date,
          value: entries[0].value,
          dutyType: entries[0].dutyType || '',
          shift: entries[0].shift,
          note: entries[0].note,
          entries: entries,
        });
      }
    });
    applyLeaveQuota(result && result.quota);
  }catch(e){
    alert2(e.message||'審批失敗');
    return;
  }
  render();
}
function leaveRequestRowsHtml(){
  if(!leaveCanReview) return '';
  const rows = leaveRows.map(function(row){
    const pending = row.status==='待審';
    const actions = pending
      ? '<button type="button" class="btn green sm" data-call="decideLeaveRequest" data-arg0="'+escHtml(String(row.id))+'" data-arg1="同意">同意</button>'
        +'<button type="button" class="btn red sm" data-call="decideLeaveRequest" data-arg0="'+escHtml(String(row.id))+'" data-arg1="拒絕">拒絕</button>'
      : '';
    return '<tr><td>'+escHtml(row.userName||row.userId)+'</td><td>'+escHtml(leaveRangeLabel(row))+'</td><td>'+escHtml(String(row.days==null?'':row.days))+'</td><td>'+escHtml(row.leaveType||'—')+'</td><td>'+escHtml(row.note||'—')+'</td><td>'+escHtml(row.atLabel||'')+'</td><td>'+escHtml(row.status||'')+'</td><td class="actions-row">'+actions+'</td></tr>';
  }).join('');
  return '<h3 style="margin-top:16px">申請記錄</h3>'
    +(rows
      ? '<div class="table-wrap"><table><tr><th>員工</th><th>日期段</th><th>天數</th><th>類型</th><th>備注</th><th>申請時間</th><th>狀態</th><th>審批</th></tr>'+rows+'</table></div>'
      : '<p style="color:#888">這個月還沒有請假申請。</p>');
}
async function saveRosterCell(userId, date, value){
  if(!canEditRoster()){ alert2('只有經理、主管或系統管理員可以改更表。'); return; }
  userId = String(userId||'');
  date = String(date||'');
  let entries = [];
  if(arguments.length >= 3 && (value==null || value==='')){
    entries = [];
  }else if(rosterEditState && String(rosterEditState.userId)===userId && rosterEditState.date===date){
    entries = rosterEditState.entries.map(function(item){
      return { value: item.value, dutyType: item.dutyType || rosterDutyTypeOf(item), shift: item.shift || '', period: item.period || '', note: item.note || '', color: item.color || '' };
    });
  }else if(arguments.length >= 3 && value){
    entries = [{ value: String(value), dutyType: rosterDutyTypeOf({ value: value }), shift: '', note: '', color: '' }];
  }
  try{
    const data = await apiFetch('/api/roster', {
      method:'PUT',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ userId: userId, date: date, entries: entries })
    });
    rosterCells = rosterCells.filter(function(c){ return !(String(c.userId)===userId && c.date===date); });
    const saved = rosterNormalizeEntries(data);
    if(saved.length){
      rosterCells.push({
        userId: String(data.userId || userId),
        date: data.date || date,
        value: saved[0].value,
        dutyType: saved[0].dutyType || '',
        shift: saved[0].shift,
        period: saved[0].period || '',
        note: saved[0].note,
        color: saved[0].color || '',
        entries: saved,
      });
    }
    if(data && data.quota) applyLeaveQuota(data.quota);
  }catch(e){
    alert2(e.message||'儲存失敗');
    return;
  }
  rosterEditState = null;
  closeModal();
  render();
}
async function exportRosterPdf(){
  if(!rosterMonth) rosterMonth = hkYmd().slice(0, 7);
  if(rosterLoadedKey!==rosterMonth){
    alert2('更表仍在載入，請稍後再匯出。');
    return;
  }
  const hidden = Object.keys(rosterHiddenIds || {}).join(',');
  try{
    const r = await apiFetch('/api/roster/pdf?month='+encodeURIComponent(rosterMonth)
      +'&filter='+encodeURIComponent(rosterFilter || '全部')
      +(hidden ? '&hidden='+encodeURIComponent(hidden) : ''));
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const suffix = rosterFilter && rosterFilter!=='全部' ? '-'+rosterFilter : '';
    a.href = url;
    a.download = '更表-'+rosterMonth+suffix+'.pdf';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
  }catch(e){
    alert2(e.message||'匯出失敗');
  }
}
function vRoster(){
  if(!rosterMonth) rosterMonth = hkYmd().slice(0, 7);
  if(rosterLoadedKey!==rosterMonth && !rosterLoading){
    rosterLoading = true;
    const month = rosterMonth;
    setTimeout(function(){ loadRosterMonth(month); }, 0);
  }
  const days = rosterDays(rosterMonth);
  const hiddenPeople = rosterPeople().filter(function(u){ return rosterHiddenIds[String(u.id)]; });
  const people = rosterVisiblePeople().filter(function(u){ return !rosterHiddenIds[String(u.id)]; });
  const today = hkYmd();
  const editable = canEditRoster();
  const parts = rosterMonth.split('-');
  const title = parts[0]+'年'+Number(parts[1])+'月';
  const head = days.map(function(day){
    const weekend = day.wd===0 || day.wd===6 ? ' roster-weekend' : '';
    const isToday = day.date===today ? ' roster-today' : '';
    return '<th class="'+weekend+isToday+'">'+day.d+'<div style="font-weight:normal;color:#888">'+ROSTER_WEEKDAYS[day.wd]+'</div></th>';
  }).join('');
  const rows = people.map(function(u){
    const mine = currentUser && String(u.id)===String(currentUser.id) ? ' roster-mine' : '';
    const cells = days.map(function(day){
      const cell = rosterCell(u.id, day.date);
      const weekend = day.wd===0 || day.wd===6 ? ' roster-weekend' : '';
      const isToday = day.date===today ? ' roster-today' : '';
      const tone = rosterCellTone(cell);
      const cls = 'roster-cell'+weekend+isToday+tone+(editable?' editable':'');
      const tipText = rosterCellTip(cell);
      const tip = tipText ? ' title="'+escHtml(tipText)+'"' : '';
      const label = rosterCellBody(cell, editable);
      if(!editable) return '<td class="'+cls+'"'+tip+'>'+label+'</td>';
      return '<td class="'+cls+'"'+tip+' data-call="askRosterCell" data-arg0="'+escHtml(String(u.id))+'" data-arg1="'+escHtml(day.date)+'">'+label+'</td>';
    }).join('');
    const tag = u.active===false ? ' <span class="tag s-cancel">已停用</span>' : (isPartTimeAccount(u) ? ' <span class="tag dept">兼職</span>' : '');
    return '<tr class="'+mine+'"><th class="roster-name roster-hide" title="點擊隱藏這位員工" data-call="rosterHidePerson" data-arg0="'+escHtml(String(u.id))+'">'+escHtml(u.name||'')+tag+'</th>'+cells+'</tr>';
  }).join('');
  const filterOpts = ['全部'].concat(ROSTER_FILTERS).map(function(name){
    return '<option'+(rosterFilter===name?' selected':'')+'>'+name+'</option>';
  }).join('');
  const applyBtn = canApplyLeave()
    ? '<button type="button" class="btn green sm" data-call="openLeaveApply">申請請假</button>'
    : '';
  const hiddenBtn = '<button type="button" class="btn gray sm" data-call="rosterToggleHiddenPanel"'+(hiddenPeople.length?'':' disabled')+'>'
    +(rosterHiddenOpen && hiddenPeople.length ? '收起隱藏項' : '展開隱藏項')
    +'（'+hiddenPeople.length+'）</button>';
  const hiddenPanel = rosterHiddenOpen && hiddenPeople.length
    ? '<div class="roster-hidden-panel">'
      + hiddenPeople.map(function(u){
        return '<button type="button" class="btn sm" data-call="rosterShowPerson" data-arg0="'+escHtml(String(u.id))+'">'+escHtml(u.name||'')+'</button>';
      }).join('')
      + '<button type="button" class="btn gray sm" data-call="rosterShowAllHidden">全部顯示</button>'
      + '</div>'
    : '';
  return '<div class="card"><h2>🗓️ 更表｜'+title+'</h2>'
    +'<p style="font-size:13px;color:#666;margin:0 0 10px">'+(editable?'按「申請請假」送出自己的請假。格子默認為 Off。點日曆格子可編更，改為 Do 後才可選時間段。點員工名字可隱藏該列。':'按「申請請假」送出自己的請假。你可以查看所有同事的更表。點員工名字可隱藏該列。')+'</p>'
    +'<div class="roster-bar">'
    +applyBtn
    +hiddenBtn
    +'<button type="button" class="btn gray sm" data-call="rosterShiftMonth" data-arg0="-1">上一月</button>'
    +'<input type="month" value="'+escHtml(rosterMonth)+'" onchange="rosterSetMonth(this.value)">'
    +'<button type="button" class="btn gray sm" data-call="rosterShiftMonth" data-arg0="1">下一月</button>'
    +'<select onchange="rosterSetFilter(this.value)">'+filterOpts+'</select>'
    +'<button type="button" class="btn sm" data-call="exportRosterPdf">匯出PDF</button>'
    +'</div>'
    +hiddenPanel
    +(rosterLoading && rosterLoadedKey!==rosterMonth ? '<p style="color:#888">更表載入中…</p>' : '')
    +'<div class="roster-wrap"><table class="roster-table"><thead><tr><th class="roster-name">員工</th>'+head+'</tr></thead><tbody>'
    +(rows || '<tr><td class="roster-name" colspan="'+(days.length+1)+'">'+(hiddenPeople.length && rosterFilter==='全部'?'員工已隱藏，可按「展開隱藏項」找回。':(rosterFilter==='全部'?'沒有可顯示的員工。':'這個月沒有符合篩選的員工。'))+'</td></tr>')
    +'</tbody></table></div>'
    +(leaveMessage?'<p style="font-size:15px;font-weight:bold;color:#2e7d32;margin-top:10px">'+escHtml(leaveMessage)+'</p>':'')
    +leaveRequestRowsHtml()
    +'</div>';
}
let clockRows = [];
let clockCanManage = false;
let clockLoaded = false;
let clockLoading = false;
let clockBusy = false;
let clockMessage = '';
let clockLoadGen = 0;
function resetClockView(){
  clockRows = [];
  clockCanManage = false;
  clockLoaded = false;
  clockLoading = false;
  clockBusy = false;
  clockMessage = '';
  clockLoadGen++;
}
function clockGeoError(err){
  const code = err && err.code;
  if(code===1) return '請允許定位權限，才能打卡';
  if(code===3) return '定位逾時，請再到空曠一點的位置試一次';
  return '未能取得位置，請確認手機已開啟定位';
}
function readPhonePosition(){
  return new Promise(function(resolve, reject){
    if(!navigator.geolocation){
      reject(new Error('這部手機不支援定位'));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0
    });
  });
}
async function loadClockIns(){
  const gen = ++clockLoadGen;
  clockLoading = true;
  try{
    const data = await apiFetch('/api/clock-ins');
    if(gen!==clockLoadGen) return;
    clockRows = Array.isArray(data.rows) ? data.rows : [];
    clockCanManage = !!data.canManage;
    clockLoaded = true;
  }catch(e){
    clockLoaded = true;
    alert2(e.message||'打卡紀錄載入失敗');
  }finally{
    clockLoading = false;
    if(currentView==='clockIn') render();
  }
}
async function doClockIn(){
  if(!isMobileChrome()){ alert2('請用手機打卡'); return; }
  if(clockBusy) return;
  clockBusy = true;
  clockMessage = '正在定位…';
  render();
  let pos;
  try{
    pos = await readPhonePosition();
  }catch(e){
    clockBusy = false;
    clockMessage = '';
    alert2(e && e.code ? clockGeoError(e) : (e.message||'未能取得位置'));
    render();
    return;
  }
  const coords = pos.coords || {};
  try{
    const saved = await apiFetch('/api/clock-ins', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy })
    });
    clockLoadGen++;
    clockRows = [saved].concat(clockRows.filter(function(row){ return row.id!==saved.id; }));
    clockMessage = '已在'+saved.store+'打卡｜'+saved.atLabel;
  }catch(e){
    clockMessage = '';
    alert2(e.message||'打卡失敗');
  }finally{
    clockBusy = false;
    if(currentView==='clockIn') render();
  }
}
function vClockIn(){
  if(!clockLoaded && !clockLoading){
    clockLoading = true;
    setTimeout(function(){ loadClockIns(); }, 0);
  }
  const mobile = isMobileChrome();
  const rows = clockRows.map(function(row){
    const who = clockCanManage ? escHtml(row.userName||row.userId)+'｜' : '';
    const place = clockPlaceHtml(row);
    return '<tr><td>'+escHtml(row.atLabel||'')+'</td><td>'+who+escHtml(row.store||'')+'</td><td style="font-size:12px;line-height:1.45">'+place+'</td></tr>';
  }).join('');
  const punch = mobile
    ? '<button type="button" class="btn clock-btn" data-call="doClockIn"'+(clockBusy?' disabled':'')+'>'+(clockBusy?'正在定位…':'打卡')+'</button>'
    : '<div class="info-banner" style="margin-bottom:12px">請用手機打開這個頁面再打卡。電腦不能定位到門市。</div>';
  return '<div class="card"><h2>📍 打卡</h2>'
    +'<p class="clock-note">在觀塘、荔枝角、灣仔或屯門門市約 20 米內，用手機會記下你的打卡。</p>'
    +punch
    +(clockMessage?'<p style="font-size:15px;font-weight:bold;color:#2e7d32">'+escHtml(clockMessage)+'</p>':'')
    +'<h3 style="margin-top:8px">'+(clockCanManage?'今日全部打卡':'我的今日打卡')+'</h3>'
    +(clockLoading && !clockLoaded ? '<p style="color:#888">載入中…</p>' : (
      rows ? '<div class="table-wrap"><table><tr><th>時間</th><th>'+(clockCanManage?'員工｜門市':'門市')+'</th><th>具體位置</th></tr>'+rows+'</table></div>'
        : '<p style="color:#888">今日還沒有打卡。</p>'
    ))
    +'</div>';
}
function clockPlaceHtml(row){
  const lat = Number(row && row.lat);
  const lng = Number(row && row.lng);
  if(!Number.isFinite(lat) || !Number.isFinite(lng)) return '—';
  const parts = [];
  parts.push(lat.toFixed(6)+', '+lng.toFixed(6));
  if(row.distanceM!=null && row.distanceM!=='') parts.push('距門市針約 '+escHtml(String(row.distanceM))+' 米');
  if(row.accuracy!=null && row.accuracy!=='') parts.push('誤差約 '+escHtml(String(row.accuracy))+' 米');
  const mapUrl = 'https://www.google.com/maps?q='+encodeURIComponent(lat+','+lng);
  return parts.join('<br>')
    +'<br><a href="'+escHtml(mapUrl)+'" target="_blank" rel="noopener noreferrer">在地圖查看</a>';
}
const HOLD_STORES = ['觀塘','荔枝角','灣仔','屯門'];
const HOLD_STATUSES = ['留貨','已付','換貨'];
let holdRows = [];
let holdLoaded = false;
let holdLoading = false;
let holdSaving = false;
let holdPhone = '';
let holdDraft = null;
let holdLoadGen = 0;
let holdPhoneTimer = null;
let holdFilterFocus = false;
let holdSkipDraftRead = false;
function resetHoldView(){
  holdRows = [];
  holdLoaded = false;
  holdLoading = false;
  holdSaving = false;
  holdPhone = '';
  holdDraft = null;
  holdLoadGen++;
  holdFilterFocus = false;
  holdSkipDraftRead = false;
}
function holdHandlers(){
  return users.filter(function(u){
    if(!u || u.active===false) return false;
    if(u.login==='admin' || u.id==='adm' || u.identity==='系統管理員') return false;
    return true;
  }).sort(function(a, b){
    return String(a.name||'').localeCompare(String(b.name||''), 'zh-HK');
  });
}
function defaultHoldDraft(){
  const working = (typeof getWorkingStore==='function' ? getWorkingStore() : '') || '';
  const shop = HOLD_STORES.indexOf(working)>=0 ? working : '觀塘';
  const people = holdHandlers();
  const mine = currentUser && people.some(function(u){ return String(u.id)===String(currentUser.id); })
    ? String(currentUser.id) : (people[0] ? String(people[0].id) : '');
  return { name:'', phone:'', sku:'', size:'', status:'留貨', receive:shop, ship:shop, handler:mine };
}
function readHoldDraft(){
  if(holdSkipDraftRead){ holdSkipDraftRead = false; return; }
  if(!document.getElementById('hold-name')) return;
  const val = function(id){
    const el = document.getElementById(id);
    return el ? el.value : '';
  };
  holdDraft = {
    name: val('hold-name'),
    phone: val('hold-phone'),
    sku: val('hold-sku'),
    size: val('hold-size'),
    status: val('hold-status') || '留貨',
    receive: val('hold-receive'),
    ship: val('hold-ship'),
    handler: val('hold-handler')
  };
}
function restoreHoldFilterFocus(){
  if(!holdFilterFocus) return;
  holdFilterFocus = false;
  const el = document.getElementById('hold-phone-filter');
  if(!el) return;
  el.focus();
  const n = el.value.length;
  try{ el.setSelectionRange(n, n); }catch(e){}
}
async function loadHolds(){
  readHoldDraft();
  const gen = ++holdLoadGen;
  holdLoading = true;
  try{
    const digits = String(holdPhone||'').replace(/\D/g,'');
    const data = await apiFetch('/api/holds'+(digits ? '?phone='+encodeURIComponent(digits) : ''));
    if(gen!==holdLoadGen) return;
    holdRows = Array.isArray(data.rows) ? data.rows : [];
    holdLoaded = true;
  }catch(e){
    if(gen===holdLoadGen){
      holdLoaded = true;
      alert2(e.message||'留貨載入失敗');
    }
  }finally{
    if(gen===holdLoadGen) holdLoading = false;
    if(currentView==='hold' && gen===holdLoadGen){
      render();
      restoreHoldFilterFocus();
    }
  }
}
function holdSetPhone(value){
  holdPhone = String(value||'');
  holdFilterFocus = true;
  clearTimeout(holdPhoneTimer);
  holdPhoneTimer = setTimeout(function(){ loadHolds(); }, 300);
}
async function downloadHoldPdf(id, no){
  const r = await apiFetch('/api/holds/'+encodeURIComponent(id)+'/pdf');
  const blob = await r.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = (no||'留貨')+'.pdf';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
}
async function submitHold(){
  if(holdSaving) return;
  readHoldDraft();
  const d = holdDraft || defaultHoldDraft();
  if(!String(d.name||'').trim()){ alert2('請填寫客人名稱'); return; }
  if(!/^\d{8}$/.test(String(d.phone||'').replace(/\D/g,''))){ alert2('請輸入有效的香港 8 位電話號碼'); return; }
  if(!String(d.sku||'').trim()){ alert2('請填寫貨號'); return; }
  if(!String(d.size||'').trim()){ alert2('請填寫碼數'); return; }
  holdSaving = true;
  render();
  try{
    const saved = await apiFetch('/api/holds', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({
        customerName: String(d.name).trim(),
        phone: String(d.phone).replace(/\D/g,''),
        sku: String(d.sku).trim(),
        size: String(d.size).trim(),
        status: d.status,
        receiveStore: d.receive,
        shipStore: d.ship,
        handlerId: d.handler
      })
    });
    holdDraft = null;
    holdSkipDraftRead = true;
    await downloadHoldPdf(saved.id, saved.no);
    holdLoaded = false;
    await loadHolds();
  }catch(e){
    alert2(e.message||'儲存失敗');
  }finally{
    holdSaving = false;
    if(currentView==='hold') render();
  }
}
async function reprintHold(id, no){
  try{
    await downloadHoldPdf(id, no);
  }catch(e){
    alert2(e.message||'匯出失敗');
  }
}
async function saveHoldStatus(id, status){
  try{
    await apiFetch('/api/holds/'+encodeURIComponent(id), {
      method:'PATCH',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ status: status })
    });
    holdRows.forEach(function(row){ if(row.id===id) row.status = status; });
  }catch(e){
    alert2(e.message||'狀態更新失敗');
    loadHolds();
  }
}
async function deleteHold(id){
  if(!confirm('確定刪除這張留貨？刪了就不能再印。')) return;
  try{
    await apiFetch('/api/holds/'+encodeURIComponent(id), { method:'DELETE' });
    holdRows = holdRows.filter(function(row){ return row.id!==id; });
    if(currentView==='hold') render();
  }catch(e){
    alert2(e.message||'刪除失敗');
  }
}
function vHold(){
  if(!holdLoaded && !holdLoading){
    holdLoading = true;
    setTimeout(function(){ loadHolds(); }, 0);
  }
  const draft = holdDraft || defaultHoldDraft();
  const storeOpts = function(selected){
    return HOLD_STORES.map(function(name){
      return '<option'+(selected===name?' selected':'')+'>'+name+'</option>';
    }).join('');
  };
  const people = holdHandlers();
  const handlerOpts = people.map(function(u){
    return '<option value="'+escHtml(String(u.id))+'"'+(String(draft.handler)===String(u.id)?' selected':'')+'>'+escHtml(u.name||String(u.id))+'</option>';
  }).join('');
  const statusOpts = HOLD_STATUSES.map(function(name){
    return '<option'+(draft.status===name?' selected':'')+'>'+name+'</option>';
  }).join('');
  const rows = holdRows.map(function(row){
    const statusSelect = HOLD_STATUSES.map(function(name){
      return '<option'+(row.status===name?' selected':'')+'>'+name+'</option>';
    }).join('');
    const del = row.canDelete
      ? ' <button type="button" class="btn red sm" data-call="deleteHold" data-arg0="'+escHtml(row.id)+'">刪除</button>'
      : '';
    return '<tr><td>'+escHtml(row.no)+'</td><td>'+escHtml(row.atLabel)+'</td><td>'+escHtml(row.customerName)+'</td><td>'+escHtml(row.phone)+'</td><td>'+escHtml(row.sku)+'</td><td>'+escHtml(row.size)+'</td>'
      +'<td><select onchange="saveHoldStatus(\''+escHtml(row.id)+'\', this.value)">'+statusSelect+'</select></td>'
      +'<td>'+escHtml(row.receiveStore)+'</td><td>'+escHtml(row.shipStore)+'</td><td>'+escHtml(row.handlerName)+'</td>'
      +'<td><button type="button" class="btn sm" data-call="reprintHold" data-arg0="'+escHtml(row.id)+'" data-arg1="'+escHtml(row.no)+'">重印</button>'+del+'</td></tr>';
  }).join('');
  return '<div class="card"><h2>📦 留貨</h2>'
    +'<p class="clock-note">一張表一件貨。儲存後會下載 PDF，用來打印。印出之後只能改狀態。</p>'
    +'<div class="hold-grid">'
    +'<label>客人名稱</label><input id="hold-name" type="text" value="'+escHtml(draft.name)+'">'
    +'<label>客人電話</label><input id="hold-phone" type="text" inputmode="numeric" maxlength="8" value="'+escHtml(draft.phone)+'" placeholder="8 位數字">'
    +'<label>貨號</label><input id="hold-sku" type="text" value="'+escHtml(draft.sku)+'">'
    +'<label>碼數</label><input id="hold-size" type="text" value="'+escHtml(draft.size)+'">'
    +'<label>狀態</label><select id="hold-status">'+statusOpts+'</select>'
    +'<label>收貨門市</label><select id="hold-receive">'+storeOpts(draft.receive)+'</select>'
    +'<label>出貨門市</label><select id="hold-ship">'+storeOpts(draft.ship)+'</select>'
    +'<label>經手同事</label><select id="hold-handler">'+handlerOpts+'</select>'
    +'</div>'
    +'<div class="actions" style="margin-top:12px"><button type="button" class="btn green" data-call="submitHold"'+(holdSaving?' disabled':'')+'>'+(holdSaving?'正在儲存…':'儲存並列印')+'</button></div>'
    +'<div class="hold-bar"><label style="margin:0">電話</label><input id="hold-phone-filter" type="text" inputmode="numeric" value="'+escHtml(holdPhone)+'" placeholder="打幾位即可" oninput="holdSetPhone(this.value)"></div>'
    +'<h3 style="margin-top:4px">最新留貨</h3>'
    +(holdLoading && !holdLoaded ? '<p style="color:#888">載入中…</p>' : (
      rows ? '<div class="table-wrap"><table><tr><th>編號</th><th>時間</th><th>客人</th><th>電話</th><th>貨號</th><th>碼數</th><th>狀態</th><th>收貨</th><th>出貨</th><th>經手</th><th></th></tr>'+rows+'</table></div>'
        : '<p style="color:#888">'+(holdPhone?'沒有符合這個電話的留貨。':'還沒有留貨。')+'</p>'
    ))
    +'</div>';
}
function vAddProject(){
  const reviewCreate = currentModule==='reviews';
  if(!isAdmin() && !reviewCreate) return `<div class="card"><h2>➕ 建立新項目</h2><p>只有系統管理員可以建立項目。</p></div>`;
  if(reviewCreate && isPartTimeAccount()) return `<div class="card"><h2>建立提案</h2><p>兼職賬號不能建立新產品提案。</p></div>`;
  const draft = npEditDraftId ? projects.find(function(x){ return x.id===npEditDraftId; }) : null;
  const defaultType = reviewCreate ? 'rev' : ((draft && draft.type) || (currentModule==='replenishment' ? 'rep' : currentModule==='seconds' ? 'sec' : 'dev'));
  const staffOpts = defaultType==='rev'
    ? reviewOwnerOpts(draft && draft.owner ? draft.owner : (currentUser && currentUser.id))
    : projectAssigneeOpts(draft && draft.owner ? draft.owner : '');
  const staffHint = defaultType==='rev'
    ? ''
    : (listAssignableStaff().length
    ? '<p style="font-size:12px;color:#888;margin:4px 0 0">各階段經手人僅可選<strong>經理／主管</strong>，可多選；對方可在「我的工作」看到待辦。</p>'
    : '<p style="font-size:12px;color:#c62828;margin:4px 0 0">尚未有經理／主管賬號。請先到「創建員工」新增職位為「經理」或「主管」的賬號。</p>');
  const heading = draft && draft.status==='草稿' ? '✏️ 繼續編輯補貨草稿' : (defaultType==='rev' ? '💡 建立新產品提案' : '➕ 建立新項目');
  setTimeout(function(){ renderNpStages(); npRenderCoverPreview(); npRenderFileList(); npRenderRepItems(); },0);
  return `<div class="card"><h2>${heading}</h2>
    ${reviewCreate ? '' : `<label>項目封面圖片（選填）</label>
    <input type="file" id="np-cover" accept="image/*" onchange="npOnCoverPick(this)">
    <div id="np-cover-preview">${npCoverPreviewHtml()}</div>`}
    <label>項目類型</label>
    <select id="np-type" onchange="renderNpStages()"${draft && draft.status==='草稿' || reviewCreate?' disabled':''}>
      ${reviewCreate ? '<option value="rev" selected>新產品提案</option>' : `
      <option value="dev"${defaultType==='dev'?' selected':''}>開發及生產（7個階段）</option>
      <option value="rep"${defaultType==='rep'?' selected':''}>補貨（6個階段）</option>
      <option value="sec"${defaultType==='sec'?' selected':''}>次貨處理（上傳圖片、檢查、是否已處理）</option>`}
    </select>
    <div id="np-sec-product" style="${defaultType==='sec'?'':'display:none'}">
      <label>商品</label>
      <p style="font-size:12px;color:#888;margin:0 0 6px">從已輸入的商品選擇。可輸入編號、名稱或類型篩選。</p>
      <input type="text" id="np-sec-kw" placeholder="輸入關鍵字篩選" oninput="npRenderSecProductPicker()">
      <select id="np-sec-pick"></select>
    </div>
    <label id="np-code-label" style="${defaultType==='sec'?'display:none':''}">${defaultType==='rev'?'評價標題':'產品編號'}</label><input type="text" id="np-code" style="${defaultType==='sec'?'display:none':''}" placeholder="${defaultType==='rev'?'例如：陳小姐｜抓毛套裝':'例如：WS-666'}" value="${escHtml(draft&&draft.code?draft.code:'')}">
    <label id="np-name-label" style="${defaultType==='sec'?'display:none':''}">${defaultType==='rev'?'評價摘要':'項目簡介'}</label><input type="text" id="np-name" style="${defaultType==='sec'?'display:none':''}" placeholder="${defaultType==='rev'?'一句話寫出客戶怎麼說':'例如：成人抓毛套裝'}" value="${escHtml(draft&&draft.name?draft.name:'')}">
    <label id="np-cat-label" style="${defaultType==='sec'?'display:none':''}">產品類別</label><select id="np-cat" style="${defaultType==='sec'?'display:none':''}">${CATEGORIES.map(function(c){ return '<option'+(draft&&draft.cat===c?' selected':'')+'>'+c+'</option>'; }).join('')}</select>
    ${reviewCreate ? '' : `<label>項目詳細內容（支援分行）</label><textarea id="np-desc" placeholder="• 要求一&#10;• 要求二">${escHtml(draft&&draft.desc?draft.desc:'')}</textarea>`}
    <label id="np-owner-label">${defaultType==='rev'?'負責人（預設為建立者，可選員工）':'項目負責人（經理／主管）'}</label><select id="np-owner">${staffOpts}</select>
    ${reviewCreate ? '' : `<label>預計完成日期</label><input type="date" id="np-due" value="${(draft&&draft.due&&draft.due!=='—')?escHtml(draft.due):''}">`}
    <div id="np-rep-wrap" style="${defaultType==='rep'||defaultType==='sec'||defaultType==='rev'?'':'display:none'}">
      <h3 style="margin-top:16px">${defaultType==='rev'?'相關貨品（選填）':'添加產品（可多件）'}</h3>
      <p style="font-size:12px;color:#888;margin:0 0 8px">可加入多個貨品；相同類型會自動歸類顯示。草稿／補貨單亦按類型分組。</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 8px">
        <input type="text" id="np-rep-kw" placeholder="搜尋型號／名稱／顏色" oninput="npRenderRepPicker()" style="flex:1;min-width:180px">
        <select id="np-rep-pick" style="flex:1;min-width:220px"></select>
        <button type="button" class="btn green sm" data-call="npAddRepProductFromPick">加入產品</button>
      </div>
      <div id="np-rep-items">${groupedLinkedProductsHtml(npRepItems, { editable:true })}</div>
    </div>
    <label>項目附件（可多次添加、可多選）</label>
    <input type="file" id="np-files" multiple onchange="npOnFilesPick(this)">
    <p style="font-size:12px;color:#888;margin:4px 0 0">${defaultType==='rev'?'附件會顯示在評價的「文件及圖片」。評價圖片請在建立後於「上傳評價內容」加入。':'附件會顯示在項目「文件及圖片」，標籤為「建立項目」。封面只用於列表／標題縮圖，不進文件列表。'}</p>
    <div id="np-file-list">${npFileListHtml()}</div>
    <h3 id="np-stage-title" style="margin-top:16px">${defaultType==='rev'?'評價流程':'各階段經手人分配（經理／主管，可多選）'}</h3>
    ${staffHint}
    <div id="np-stages"></div>
    <div class="actions-row" style="margin-top:12px">
      <button class="btn" onclick="askCreateProject()">${defaultType==='rev'?'建立評價':'建立項目'}</button>
      <button type="button" class="btn gray" id="np-draft-btn" style="${defaultType==='rep'?'':'display:none'}" data-call="saveReplenishmentDraft">保存草稿</button>
    </div>
  </div>`;
}
function npRenderProductPicker(selectId, keywordId, emptyText){
  const sel = document.getElementById(selectId);
  if(!sel) return;
  const kw = String(((document.getElementById(keywordId)||{}).value)||'').trim().toLowerCase();
  const selected = sel.value || sel.getAttribute('data-selected') || '';
  const list = filterTransferProducts(kw);
  const shown = list.slice(0, 80);
  if(selected && !shown.some(function(p){ return transferProductUid(p)===selected; })){
    const current = findTransferProduct(selected);
    if(current && (!kw || secProductLabel(current).toLowerCase().indexOf(kw)>=0)) shown.unshift(current);
  }
  sel.innerHTML = '<option value="">'+(shown.length?emptyText:'沒有符合的商品')+'</option>'
    +shown.map(function(p){
      const id = transferProductUid(p);
      return '<option value="'+escHtml(id)+'"'+(id===selected?' selected':'')+'>'+escHtml(secProductLabel(p))+'</option>';
    }).join('');
  if(selected) sel.value = selected;
}
function npRenderSecProductPicker(){
  npRenderProductPicker('np-sec-pick', 'np-sec-kw', '選擇商品…');
}
function npRenderEditSecPicker(){
  npRenderProductPicker('ep-sec-pick', 'ep-sec-kw', '選擇商品…');
}
function npSyncSecProductFields(type){
  const sec = type==='sec';
  const box = document.getElementById('np-sec-product');
  if(box) box.style.display = sec ? '' : 'none';
  ['np-code-label','np-code','np-name-label','np-name','np-cat-label','np-cat'].forEach(function(id){
    const el = document.getElementById(id);
    if(el) el.style.display = sec ? 'none' : '';
  });
  if(sec){
    loadTransferProducts().then(function(){ npRenderSecProductPicker(); }).catch(function(){ npRenderSecProductPicker(); });
  }
}
function npRenderRepPicker(){
  const sel = document.getElementById('np-rep-pick');
  if(!sel) return;
  const kw = String(((document.getElementById('np-rep-kw')||{}).value)||'').trim().toLowerCase();
  const chosen = {};
  npRepItems.forEach(function(it){ chosen[String(it.productId)] = true; });
  const list = (transferProductsCache||[]).filter(function(p){
    if(!p || chosen[transferProductUid(p)]) return false;
    if(!kw) return true;
    return [p.id, p.name, p.color, p.category, p.brand].join(' ').toLowerCase().indexOf(kw)>=0;
  });
  sel.innerHTML = '<option value="">'+(list.length?'選擇要加入的產品…':'沒有可加入的產品')+'</option>'
    +list.slice(0,80).map(function(p){
      return '<option value="'+escHtml(transferProductUid(p))+'">'+escHtml(transferProductModel(p)+'｜'+(p.name||'')+(p.color?'｜'+p.color:'')+'｜'+(p.category||''))+'</option>';
    }).join('');
}
function npRenderRepItems(){
  const el = document.getElementById('np-rep-items');
  if(el) el.innerHTML = groupedLinkedProductsHtml(npRepItems, { editable:true });
  npRenderRepPicker();
}
function npAddRepProductFromPick(){
  const sel = document.getElementById('np-rep-pick');
  const id = sel ? String(sel.value||'').trim() : '';
  if(!id){ alert2('請先選擇要加入的產品。'); return; }
  npAddRepProduct(id);
}
function npAddRepProduct(productId){
  productId = String(productId||'').trim();
  if(!productId) return;
  if(npRepItems.some(function(it){ return String(it.productId)===productId; })){
    alert2('此產品已在清單中。'); return;
  }
  const p = findTransferProduct(productId);
  if(!p){ alert2('找不到該產品，請重新整理後再試。'); return; }
  npRepItems.push({
    productId: transferProductUid(p),
    model: transferProductModel(p),
    name: p.name||'',
    category: p.category||'其他',
    color: p.color||'',
    qty: 1
  });
  npRenderRepItems();
}
function npRemoveRepProduct(productId){
  productId = String(productId||'').trim();
  npRepItems = npRepItems.filter(function(it){ return String(it.productId)!==productId; });
  npRenderRepItems();
}
function npSetRepProductQtyEl(el){
  if(!el) return;
  npSetRepProductQty(el.getAttribute('data-product-id'), el.value);
}
function npSetRepProductQty(productId, qty){
  productId = String(productId||'').trim();
  const n = Math.max(1, Math.floor(Number(qty)||1));
  npRepItems.forEach(function(it){
    if(String(it.productId)===productId) it.qty = n;
  });
}
function continueReplenishmentDraft(pid){
  const p = projects.find(function(x){ return x.id===pid; });
  if(!p){ alert2('找不到該草稿。'); return; }
  npEditDraftId = p.id;
  npRepItems = Array.isArray(p.linkedProducts) ? p.linkedProducts.map(function(it){
    return {
      productId: it.productId || it.id || '',
      model: it.model || it.id || it.productId || '',
      name: it.name || '',
      category: it.category || '其他',
      color: it.color || '',
      qty: it.qty!=null ? it.qty : 1
    };
  }) : [];
  npDraftHandlers = (p.stages||[]).map(function(s){ return stageHandlers(s); });
  npDraftFiles = [];
  npCoverDraft = null;
  npKeepForm = true;
  currentModule = 'replenishment';
  go('addProject');
}
function npToggleRepSection(){
  const type = (document.getElementById('np-type')||{}).value;
  const wrap = document.getElementById('np-rep-wrap');
  const draftBtn = document.getElementById('np-draft-btn');
  if(wrap) wrap.style.display = (type==='rep' || type==='sec' || type==='rev') ? '' : 'none';
  if(draftBtn) draftBtn.style.display = type==='rep' ? '' : 'none';
  npSyncSecProductFields(type);
  if(type==='rep' || type==='sec' || type==='rev'){
    loadTransferProducts().then(function(){ npRenderRepItems(); }).catch(function(){ npRenderRepItems(); });
  }
}
function readNpHandlers(stages){
  const handlerBoxes = Array.prototype.slice.call(document.querySelectorAll('.np-handler-box'));
  return stages.map(function(_, i){
    const box = handlerBoxes.find(function(b){ return String(b.getAttribute('data-stage'))===String(i); }) || handlerBoxes[i];
    return box ? readCheckedHandlerIds(box, 'np-handler-cb') : [];
  });
}
function readNpFormFields(){
  const type = ((document.getElementById('np-type')||{}).value)||'dev';
  let code = ((document.getElementById('np-code')||{}).value||'').trim();
  let name = ((document.getElementById('np-name')||{}).value||'').trim();
  let cat = ((document.getElementById('np-cat')||{}).value)||CATEGORIES[0];
  let linkedProducts = (type==='rep' || type==='sec' || type==='rev') ? npRepItems.slice() : [];
  if(type==='sec'){
    const picked = findTransferProduct(((document.getElementById('np-sec-pick')||{}).value)||'');
    if(picked){
      const fields = secProductFields(picked);
      code = fields.code;
      name = fields.name;
      cat = fields.cat;
      if(!linkedProducts.some(function(it){ return String(it.productId)===fields.linked.productId; })){
        linkedProducts.unshift(fields.linked);
      }
    } else {
      code = '';
      name = '';
    }
  }
  return {
    type: type,
    code: code,
    name: name,
    cat: cat,
    desc: ((document.getElementById('np-desc')||{}).value||'').trim(),
    owner: ((document.getElementById('np-owner')||{}).value)||'',
    due: ((document.getElementById('np-due')||{}).value)||'—',
    stages: stagesForType(type),
    linkedProducts: linkedProducts
  };
}
async function npUploadNewAssets(existing){
  existing = existing || { coverUrl:null, coverFileId:null, files:[] };
  let coverUrl = existing.coverUrl || null;
  let coverFileId = existing.coverFileId || null;
  const files = (existing.files||[]).slice();
  if(npCoverDraft){
    const up = await cloudUploadDataUrl(npCoverDraft.name, npCoverDraft.dataUrl, { title:'上傳封面' });
    coverUrl = up.dataUrl; coverFileId = up.driveFileId || null;
  }
  if(npDraftFiles.length){
    const fileObjs = [];
    for(let i=0;i<npDraftFiles.length;i++){
      const f = npDraftFiles[i];
      const blob = await (await fetch(f.dataUrl)).blob();
      fileObjs.push(new File([blob], f.name || 'file.bin', { type: blob.type || 'application/octet-stream' }));
    }
    const uploaded = await cloudUploadFiles(fileObjs, { title:'上傳項目附件' });
    const startVer = files.length;
    for(let i=0;i<uploaded.length;i++){
      const up = uploaded[i];
      const f = npDraftFiles[i];
      files.push({
        name:up.name||f.name, dataUrl:up.dataUrl, driveFileId:up.driveFileId, mimeType:up.mimeType,
        by:currentUser.id, time:nowStr(), ver:'V'+(startVer+i+1), latest:true
      });
    }
    files.forEach(function(f, idx){ f.latest = idx===files.length-1; });
  }
  return { coverUrl, coverFileId, files };
}
function npClearAfterSave(){
  npDraftFiles=[]; npCoverDraft=null; npRepItems=[]; npEditDraftId=null; npDraftHandlers=[];
}
function renderNpStages(){
  const typeEl=document.getElementById('np-type');
  if(!typeEl) return;
  const type = typeEl.value;
  const stages = stagesForType(type);
  const host = document.getElementById('np-stages');
  if(!host) return;
  if(type==='rev'){
    host.innerHTML = '<p style="font-size:13px;color:#666;margin:0">建立後只有一步「上傳評價內容」。建立者會成為這一步的經手人，負責人與管理層之後也可以再補內容。</p>';
    npToggleRepSection();
    return;
  }
  host.innerHTML = stages.map(function(s,i){
    return '<div class="np-stage-row" style="display:flex;gap:12px;align-items:flex-start;margin-bottom:10px;flex-wrap:wrap">'
      +'<span style="min-width:140px;font-size:13px;padding-top:6px"><b>'+(i+1)+'. '+s+'</b></span>'
      +'<div class="np-handler-box" data-stage="'+i+'">'+projectAssigneeChecksHtml(npDraftHandlers[i]||[], 'np-handler-cb')+'</div>'
      +'</div>';
  }).join('');
  npToggleRepSection();
}
function canCreateProjectType(type){
  if(type==='rev') return !!(currentUser && !isPartTimeAccount());
  return isAdmin();
}
function askCreateProject(){
  const formPeek = readNpFormFields();
  if(!canCreateProjectType(formPeek.type)){ alert2(formPeek.type==='rev'?'無法建立新產品提案。':'只有系統管理員可以建立項目。'); return; }
  if(!requireCloud('建立項目')) return;
  const form = formPeek;
  if(!form.code||!form.name){ alert2(form.type==='sec'?'請選擇商品。':form.type==='rev'?'請輸入評價標題及評價摘要。':'請輸入產品編號及項目簡介。'); return; }
  const typeLabel = projectTypeLabel(form.type);
  const coverNote = npCoverDraft ? '已選封面' : '無封面';
  const fileNote = npDraftFiles.length ? ('附件 '+npDraftFiles.length+' 個') : '無附件';
  const prodNote = form.type==='rep' ? ('<li>產品 '+form.linkedProducts.length+' 件（按類型自動歸類）</li>') : '';
  showModal(
    '<h3>確認建立項目？</h3>'+
    '<p style="font-size:14px">即將建立：</p>'+
    '<ul style="font-size:13px;line-height:1.7;margin:8px 0 12px 18px">'+
      '<li>類型：'+typeLabel+'（'+form.stages.length+' 個階段）</li>'+
      '<li>編號／簡介：<b>'+escHtml(form.code)+'｜'+escHtml(form.name)+'</b></li>'+
      prodNote+
      '<li>'+coverNote+'｜'+fileNote+'</li>'+
    '</ul>'+
    ((form.type==='rep' || form.type==='sec' || form.type==='rev') && form.linkedProducts.length ? groupedLinkedProductsHtml(form.linkedProducts) : '')+
    '<div class="actions"><button class="btn gray sm" onclick="closeModal()">返回修改</button>'+
    '<button class="btn sm" onclick="createProject()">確認建立</button></div>'
  );
}
async function createProject(){
  const formPeek = readNpFormFields();
  if(!canCreateProjectType(formPeek.type)){ alert2(formPeek.type==='rev'?'無法建立新產品提案。':'只有系統管理員可以建立項目。'); return; }
  if(!requireCloud('建立項目')) return;
  const form = formPeek;
  if(!form.code||!form.name){ alert2(form.type==='sec'?'請選擇商品。':form.type==='rev'?'請輸入評價標題及評價摘要。':'請輸入產品編號及項目簡介。'); return; }
  let handlers = readNpHandlers(form.stages);
  if(form.type==='rev' && currentUser) handlers = [[currentUser.id]];
  const assignedN = handlers.filter(function(hs){ return hs && hs.length; }).length;
  const existing = npEditDraftId ? projects.find(function(x){ return x.id===npEditDraftId; }) : null;
  let assets;
  try{
    assets = await npUploadNewAssets(existing || {});
  }catch(_e){ return; }
  let p = existing;
  if(p){
    p.type = form.type;
    p.code = form.code;
    p.name = form.name;
    p.cat = form.cat;
    p.desc = form.desc;
    p.owner = form.owner||null;
    p.due = form.due;
    p.coverUrl = assets.coverUrl;
    p.coverFileId = assets.coverFileId;
    p.files = assets.files;
    p.linkedProducts = form.linkedProducts;
    p.status = '進行中';
    p.icon = form.type==='rev'?'💬':form.type==='sec'?'🏷️':form.type==='dev'?'🆕':'🔄';
    p.stages = form.stages.map(function(s,i){
      return mkStage(s, handlers[i]||[], i===0?'待處理':'未開始');
    });
    addProjLog(p,'發佈草稿','補貨單已建立｜'+form.code+'｜'+form.name+(form.linkedProducts.length?'｜產品 '+form.linkedProducts.length+' 件':''));
  } else {
    p = {
      id: form.type==='rep'
        ? ('R'+String(repProjSeq++).padStart(3,'0'))
        : form.type==='sec'
          ? ('C'+String(secProjSeq++).padStart(3,'0'))
          : form.type==='rev'
            ? ('V'+String(revProjSeq++).padStart(3,'0'))
            : ('P'+String(projSeq++).padStart(3,'0')),
      type: form.type, code: form.code, name: form.name, cat: form.cat, icon:form.type==='rev'?'💬':form.type==='sec'?'🏷️':form.type==='dev'?'🆕':'🔄',
      coverUrl: assets.coverUrl, coverFileId: assets.coverFileId,
      owner: form.owner|| (form.type==='rev' && currentUser ? currentUser.id : null), createdBy:currentUser.id, created:todayStr(), createdAtMs: Date.now(), due: form.due, desc: form.desc, status:'進行中',
      files: assets.files,
      linkedProducts: form.linkedProducts,
      stages: form.stages.map(function(s,i){ return mkStage(s, handlers[i]||[], i===0?'待處理':'未開始'); }),
      comments:[], logs:[]
    };
    projects.unshift(p);
    addProjLog(p,'建立項目',projectTypeLabel(form.type)+'｜'+form.code+'｜'+form.name+(p.coverUrl?'｜已設封面':'')+(assets.files.length?'｜附件 '+assets.files.length+' 個':'')+(form.linkedProducts.length?'｜產品 '+form.linkedProducts.length+' 件':''));
  }
  addProjLog(p,'分配經手人', form.type==='rev'
    ? '建立者為「上傳評價內容」經手人'
    : (assignedN
    ? ('已指派 '+assignedN+'／'+form.stages.length+' 個階段（經理／主管可於「我的工作」處理）')
    : '尚未指派經手人（請稍後在工作流程中更改經手人）'));
  if(npDraftFiles.length) addProjLog(p,'上載文件','建立項目｜'+npDraftFiles.map(function(f){ return f.name; }).join('、'));
  npClearAfterSave();
  try{
    await persistProjectsNow();
  }catch(e){
    noteCloudError(e);
    alert2('項目已建立於記憶體，但雲端同步失敗：'+(e.message||e));
    return;
  }
  const firstStage = p.stages && p.stages[0];
  if(firstStage){
    try{
      await notifyProjectStageTurn(p, firstStage.name, '項目已建立，目前為第一階段。');
    }catch(_e){}
  }
  showModal('<h3>✅ 已建立項目</h3><p>「'+escHtml(form.code)+'｜'+escHtml(form.name)+'」已建立並同步到雲端，共 '+form.stages.length+' 個階段'+(assets.files.length?'，附件 '+assets.files.length+' 個':'')+(form.linkedProducts.length?'，產品 '+form.linkedProducts.length+' 件':'')+'。</p>'
    +'<div class="actions"><button class="btn sm" onclick="closeModal();openProject(\''+p.id+'\',\'overview\')">查看項目</button>'
    +'<button class="btn gray sm" onclick="closeModal();openProject(\''+p.id+'\',\'flow\')">查看工作流程</button></div>');
}
async function saveReplenishmentDraft(){
  if(!isAdmin()){ alert2('只有系統管理員可以保存草稿。'); return; }
  if(!requireCloud('保存草稿')) return;
  const form = readNpFormFields();
  if(form.type!=='rep'){ alert2('只有補貨單可以保存草稿。'); return; }
  const code = form.code || ('草稿-'+String(todayStr()).replace(/[^\d]/g,''));
  const name = form.name || '未命名補貨單';
  const handlers = readNpHandlers(form.stages);
  const existing = npEditDraftId ? projects.find(function(x){ return x.id===npEditDraftId; }) : null;
  let assets;
  try{
    assets = await npUploadNewAssets(existing || {});
  }catch(_e){ return; }
  let p = existing;
  if(p){
    p.type = 'rep';
    p.code = code;
    p.name = name;
    p.cat = form.cat;
    p.desc = form.desc;
    p.owner = form.owner||null;
    p.due = form.due;
    p.coverUrl = assets.coverUrl;
    p.coverFileId = assets.coverFileId;
    p.files = assets.files;
    p.linkedProducts = form.linkedProducts;
    p.status = '草稿';
    p.icon = '🔄';
    p.stages = form.stages.map(function(s,i){ return mkStage(s, handlers[i]||[], '未開始'); });
    addProjLog(p,'保存草稿','補貨｜'+code+'｜'+name+(form.linkedProducts.length?'｜產品 '+form.linkedProducts.length+' 件':''));
  } else {
    p = {
      id: 'R'+String(repProjSeq++).padStart(3,'0'),
      type: 'rep', code: code, name: name, cat: form.cat, icon:'🔄',
      coverUrl: assets.coverUrl, coverFileId: assets.coverFileId,
      owner: form.owner||null, createdBy:currentUser.id, created:todayStr(), createdAtMs: Date.now(), due: form.due, desc: form.desc, status:'草稿',
      files: assets.files,
      linkedProducts: form.linkedProducts,
      stages: form.stages.map(function(s,i){ return mkStage(s, handlers[i]||[], '未開始'); }),
      comments:[], logs:[]
    };
    projects.unshift(p);
    addProjLog(p,'保存草稿','補貨｜'+code+'｜'+name+(form.linkedProducts.length?'｜產品 '+form.linkedProducts.length+' 件':''));
  }
  npClearAfterSave();
  try{
    await persistProjectsNow();
  }catch(e){
    noteCloudError(e);
    alert2('草稿已保存在此裝置，但雲端同步失敗：'+(e.message||e));
    return;
  }
  showModal('<h3>✅ 已保存草稿</h3><p>「'+escHtml(code)+'｜'+escHtml(name)+'」已存為草稿，可稍後繼續填寫。產品已按類型歸類。</p>'
    +'<div class="actions"><button class="btn sm" onclick="closeModal();openProject(\''+p.id+'\',\'overview\')">查看草稿</button>'
    +'<button class="btn gray sm" onclick="closeModal();go(\'repList\')">返回列表</button></div>');
}

/* ═══════════ 模組操作記錄（僅顯示當前模組） ═══════════ */
function vSysLogs(){
  const mod = currentModule === 'replenishment' ? 'replenishment' : currentModule === 'seconds' ? 'seconds' : currentModule === 'reviews' ? 'reviews' : 'production';
  const type = mod === 'replenishment' ? 'rep' : mod === 'seconds' ? 'sec' : mod === 'reviews' ? 'rev' : 'dev';
  const title = projectTypeLabel(type);
  const fromModule = (moduleLogs[mod] || []).slice();
  // 種子項目既有 logs：只併入本模組類型，避免跨模組混雜
  const fromProjects = projects
    .filter(p => p.type === type)
    .flatMap(p => (p.logs || []).map(l => ({
      time: l.time,
      user: l.user,
      action: l.action,
      detail: p.code + '｜' + (l.detail || ''),
      _seed: true
    })));
  // moduleLogs 已含執行期 addProjLog；種子用 fromProjects 補齊。去重：同時間+操作+詳情
  const seen = new Set();
  const all = [];
  [...fromModule, ...fromProjects].forEach(l => {
    const key = [l.time, l.user, l.action, l.detail].join('|');
    if (seen.has(key)) return;
    seen.add(key);
    all.push(l);
  });
  return `<div class="card"><h2>📜 ${title}｜操作記錄</h2>
    <p style="font-size:13px;color:#666;margin-bottom:10px">只顯示「${title}」模組內的操作，不含每日工作或其他模組。</p>
    ${all.length ? `<div class="table-wrap"><table><tr><th>時間</th><th>操作人員</th><th>操作</th><th>詳情</th></tr>
    ${all.map(l=>`<tr><td style="font-size:11px;white-space:nowrap">${l.time}</td><td>${l.user}</td><td><b>${l.action}</b></td><td style="font-size:12px">${l.detail}</td></tr>`).join('')}
    </table></div>` : '<p style="color:#888">此模組暫無操作記錄。</p>'}
  </div>`;
}

/* ═══════════ Part 1 每日工作流程（localStorage v2） ═══════════ */
var DAILY_KEY='store-web-daily-v6';
var DAILY_DIRTY_KEY='store-web-daily-v6-dirty';
var FIXED_UNITS=['觀塘','荔枝角','灣仔','屯門'];
var STORE_UNITS=['觀塘','荔枝角','灣仔','屯門','國內倉','屯門中轉倉','觀塘中轉倉','國內倉(秋冬)','國內倉(春夏)'];
var PRIORITIES=['高','中','低'];
var dailyUnitFilter='全部'; // 相容舊呼叫；實際篩選改用 dailyUnitFilterSelected
var dailyUnitFilterSelected=null; // null／空＝尚未初始化；陣列＝已勾選單位
var dailyHistoryUnit='全部';
var dailyHistoryStatus='全部';
var dailyHistoryKw='';
var dailyHistoryFrom='';
var dailyHistoryTo='';
var dailyProgressUnit=null;
var dailyStateCache=null;
var dailyPersistSeq=0;

function dailyMergeById(cloudArr, localArr){
  var m={};
  function prefer(a,b){
    if(!a) return b;
    if(!b) return a;
    // 已完成優先於未完成，避免雲端舊 open 蓋掉本機／較新的 done（剔選消失）
    if(a.status==='done' && b.status!=='done') return a;
    if(b.status==='done' && a.status!=='done') return b;
    var ta=String(a.updatedAt||a.completedAt||'');
    var tb=String(b.updatedAt||b.completedAt||'');
    return tb.localeCompare(ta)>=0 ? b : a;
  }
  (cloudArr||[]).forEach(function(x){
    if(!x||x.id==null) return;
    var id=String(x.id);
    m[id]=prefer(m[id], x);
  });
  (localArr||[]).forEach(function(x){
    if(!x||x.id==null) return;
    var id=String(x.id);
    m[id]=prefer(m[id], x);
  });
  return Object.keys(m).map(function(k){ return m[k]; });
}
/** 恆常／結算語意鍵：同日同單位同範本（或同標題）只留一筆 */
function dailyWorkSemanticKey(w){
  if(!w) return '';
  var unit=String(w.unit||'');
  var due=dailyParseDateYmd(w.dueDate)||String(w.dueDate||'');
  var kind=String(w.kind||'');
  if(kind==='recurring'){
    var tid=String(w.templateId||'');
    if(tid) return 'rec|'+tid+'|'+unit+'|'+due;
    return 'rec|'+String(w.title||'').trim()+'|'+unit+'|'+due;
  }
  if(kind==='settlement') return 'set|'+unit+'|'+due;
  return 'id|'+String(w.id||'');
}
function dailyTemplateSemanticKey(t){
  var units=(t&&Array.isArray(t.units)?t.units:[]).map(String).slice().sort().join(',');
  return String((t&&t.title)||'').trim()+'|'+units;
}
function dedupeDailyWorks(works){
  var byId={};
  function prefer(a,b){
    if(!a) return b;
    if(!b) return a;
    if(a.status==='done' && b.status!=='done') return a;
    if(b.status==='done' && a.status!=='done') return b;
    var ta=String(a.updatedAt||a.completedAt||'');
    var tb=String(b.updatedAt||b.completedAt||'');
    return tb.localeCompare(ta)>=0 ? b : a;
  }
  (works||[]).forEach(function(w){
    if(!w||w.id==null) return;
    var id=String(w.id);
    byId[id]=prefer(byId[id], w);
  });
  var bySem={};
  Object.keys(byId).forEach(function(id){
    var w=byId[id];
    var key=dailyWorkSemanticKey(w);
    // 同標題＋單位＋日的恆常（即使 templateId 不同）再壓一次
    if(w.kind==='recurring'){
      var titleKey='recTitle|'+String(w.title||'').trim()+'|'+String(w.unit||'')+'|'+(dailyParseDateYmd(w.dueDate)||String(w.dueDate||''));
      bySem[titleKey]=prefer(bySem[titleKey], w);
      return;
    }
    bySem[key]=prefer(bySem[key], w);
  });
  return Object.keys(bySem).map(function(k){ return bySem[k]; });
}
function dedupeDailyTemplates(templates){
  var byId={};
  (templates||[]).forEach(function(t){
    if(!t||t.id==null) return;
    byId[String(t.id)]=t;
  });
  var bySem={};
  var idMap={}; // droppedId -> keptId
  Object.keys(byId).forEach(function(id){
    var t=byId[id];
    var key=dailyTemplateSemanticKey(t);
    var prev=bySem[key];
    if(!prev){
      bySem[key]=t;
      return;
    }
    var keep=prev;
    var drop=t;
    if((!prev.active && t.active) || (prev.active===t.active && String(t.id).localeCompare(String(prev.id))>0)){
      keep=t; drop=prev;
    }
    bySem[key]=keep;
    idMap[String(drop.id)]=String(keep.id);
  });
  return { templates: Object.keys(bySem).map(function(k){ return bySem[k]; }), idMap: idMap };
}
function applyDailyTemplateIdMap(works, idMap){
  if(!works||!idMap) return works||[];
  var keys=Object.keys(idMap);
  if(!keys.length) return works;
  return works.map(function(w){
    if(!w||w.kind!=='recurring') return w;
    var tid=String(w.templateId||'');
    if(idMap[tid]) w.templateId=idMap[tid];
    return w;
  });
}
/** 清掉合併／雙端產生造成的重複恆常範本與同日實例 */
function dedupeDailyState(state){
  var s=dailyNormalizeState(state);
  var tpl=dedupeDailyTemplates(s.recurringTemplates);
  s.recurringTemplates=tpl.templates;
  s.works=applyDailyTemplateIdMap(s.works, tpl.idMap);
  s.works=dedupeDailyWorks(s.works);
  return s;
}
function dailyOpLogKey(l){
  return String((l&&l.time)||'')+'|'+String((l&&(l.userId||l.user))||'')+'|'+String((l&&l.action)||'')+'|'+String((l&&l.detail)||'');
}
function dailyMergeOpLogs(cloudArr, localArr){
  var m={};
  (cloudArr||[]).forEach(function(l){ m[dailyOpLogKey(l)]=l; });
  (localArr||[]).forEach(function(l){ m[dailyOpLogKey(l)]=l; });
  return Object.keys(m).map(function(k){ return m[k]; })
    .sort(function(a,b){ return String((b&&b.time)||'').localeCompare(String((a&&a.time)||'')); })
    .slice(0,500);
}
/** 合併雲端與本機：保留尚未成功同步的新建恆常／突發任務，並去除語意重複。 */
function mergeDailyStates(cloudRaw, localRaw){
  var cloud=dailyNormalizeState(cloudRaw);
  var local=dailyNormalizeState(localRaw);
  return dedupeDailyState({
    version:2,
    works:dailyMergeById(cloud.works, local.works),
    recurringTemplates:dailyMergeById(cloud.recurringTemplates, local.recurringTemplates),
    opLogs:dailyMergeOpLogs(cloud.opLogs, local.opLogs)
  });
}

function dailyTodayStr(){
  return typeof hkYmd==='function' ? hkYmd(0) : (function(){
    var d=new Date();
    return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  })();
}
function dailyNowStr(){ return typeof nowStr==='function'?nowStr():new Date().toLocaleString('zh-HK'); }
function dailyUserId(user){ user=user||currentUser; return user?String(user.id):'system'; }
function dailyUserName(user){ user=user||currentUser; return user?user.name:'系統'; }
function dailyUserUnits(user){ user=user||currentUser; return userUnits(user); }
function dailyUserUnit(user){ const us=dailyUserUnits(user); return us[0]||null; }
function dailyUserInUnit(user, unit){ return dailyUserUnits(user).indexOf(unit)>=0; }
function dailyCanManage(user){ user=user||currentUser; return !!(user&&(user.role==='system_admin'||user.role==='manager')); }
/** 全職賬號（員工／主管／經理／系統管理員）可建立突發；兼職除外 */
function dailyIsFullTimeAccount(user){
  user=user||currentUser;
  if(!user || user.active===false) return false;
  var pos=String(user.position||'');
  if(pos==='兼職') return false;
  return true;
}
function dailyCanCreateAdhoc(user){ return dailyIsFullTimeAccount(user||currentUser); }
function dailyIsWorkCreator(w, user){
  user=user||currentUser;
  if(!w || !user) return false;
  return String(w.createdBy||'')===String(dailyUserId(user));
}
function dailyCanAdminAdhoc(w, user){
  user=user||currentUser;
  if(dailyCanManage(user)) return true;
  return !!(w && dailyCanCreateAdhoc(user) && dailyIsWorkCreator(w, user));
}
function dailyId(prefix){ return prefix+'_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,7); }
function dailyEsc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c];}); }
function dailyBaseState(){ return {version:2,works:[],recurringTemplates:[],opLogs:[]}; }
function dailyNormalizeState(raw){
  var s=raw&&typeof raw==='object'?raw:dailyBaseState();
  s.version=2;
  s.works=Array.isArray(s.works)?s.works:[];
  s.recurringTemplates=Array.isArray(s.recurringTemplates)?s.recurringTemplates:[];
  s.opLogs=Array.isArray(s.opLogs)?s.opLogs:[];
  s.works.forEach(function(w){
    if(!w) return;
    var due=dailyParseDateYmd(w.dueDate);
    if(due) w.dueDate=due;
  });
  return s;
}
function addDailyOpLog(action, detail){
  var s=loadDailyState();
  var snap = actorSnapshot(currentUser);
  s.opLogs.unshift({
    time: dailyNowStr(),
    user: snap.userLabel || dailyUserName(currentUser),
    userId: snap.userId,
    userName: snap.userName,
    userPhone: snap.userPhone,
    action: action,
    detail: detail||''
  });
  if(s.opLogs.length>500) s.opLogs=s.opLogs.slice(0,500);
  saveDailyState(s);
  addModuleLog('daily', action, detail||'');
}
function saveDailyState(next){
  dailyStateCache=dedupeDailyState(next||dailyStateCache||dailyBaseState());
  dailyPersistSeq += 1;
  try{
    localStorage.setItem(DAILY_KEY,JSON.stringify(dailyStateCache));
    // dirty=1：雲端尚未確認寫入。刷新時若仍為 dirty，會與雲端合併以免新建任務消失。
    localStorage.setItem(DAILY_DIRTY_KEY, '1');
  }catch(e){}
  // 有雲端時寫入 MongoDB（localStorage 僅作快取）
  scheduleDailyCloudSave();
  return dailyStateCache;
}
function loadDailyState(){
  if(dailyStateCache) return dailyStateCache;
  try{
    var raw=localStorage.getItem(DAILY_KEY);
    dailyStateCache=raw?dailyNormalizeState(JSON.parse(raw)):dailyBaseState();
  }catch(e){ dailyStateCache=dailyBaseState(); }
  return dailyStateCache;
}
function mkWork(o){
  var assigneeIds=Array.isArray(o.assigneeIds)?o.assigneeIds.map(String).filter(Boolean).filter(function(id,i,a){ return a.indexOf(id)===i; }):[];
  var assigneeNames=Array.isArray(o.assigneeNames)?o.assigneeNames.slice():assigneeIds.map(function(id){ return userName(id); });
  return {
    id:o.id||dailyId(o.kind||'wrk'),
    title:o.title||'',
    content:o.content||'',
    unit:o.unit,
    kind:o.kind||'adhoc',
    status:o.status||'open',
    dueDate:o.dueDate||dailyTodayStr(),
    priority:o.priority||'中',
    templateId:o.templateId||null,
    requireAttachment:!!o.requireAttachment,
    attachments:Array.isArray(o.attachments)?o.attachments.slice():[],
    descImages:Array.isArray(o.descImages)?o.descImages.slice():[],
    assigneeIds:assigneeIds,
    assigneeNames:assigneeNames,
    completedAt:o.completedAt||null,
    completedBy:o.completedBy||null,
    completedByName:o.completedByName||null,
    createdBy:o.createdBy||'system',
    createdAt:o.createdAt||dailyNowStr(),
    createdDate:o.createdDate||dailyTodayStr(),
    updatedAt:o.updatedAt||dailyNowStr()
  };
}
function workAssigneeIds(w){
  return (w&&Array.isArray(w.assigneeIds))?w.assigneeIds.map(String).filter(Boolean):[];
}
function workAssigneesLabel(w){
  if(!w) return '整單位';
  var ids=workAssigneeIds(w);
  if(!ids.length) return '整單位';
  if(Array.isArray(w.assigneeNames)&&w.assigneeNames.length) return w.assigneeNames.join('、');
  return ids.map(function(id){ return userName(id); }).join('、');
}
/** 可指派完成工作的賬號（所有職位）；可依單位過濾。經理／主管無地區時仍可指派。 */
function listDailyStaffForUnits(units){
  units=Array.isArray(units)?units:[];
  return (users||[]).filter(function(u){
    if(!u || u.active===false) return false;
    if(String(u.login||'').toLowerCase()==='admin' || String(u.id)==='adm') return false;
    if(typeof userNeedsPhoneBind==='function' && userNeedsPhoneBind(u)) return false;
    if(!units.length) return true;
    var us=dailyUserUnits(u);
    if(!us.length) return true; // 未綁地區的管理層仍可出現在名單
    return us.some(function(unit){ return units.indexOf(unit)>=0; });
  }).sort(function(a,b){
    var pa=String(a.identity||a.position||a.role||'');
    var pb=String(b.identity||b.position||b.role||'');
    if(pa!==pb) return pa.localeCompare(pb,'zh-Hant');
    return String(a.name||'').localeCompare(String(b.name||''),'zh-Hant');
  });
}
function isStoreUnit(unit){ return FIXED_UNITS.indexOf(unit)>=0; }
function isActiveWork(w){ return w&&w.status!=='cancelled'; }
/**
 * 今日清單：
 * - 未完成：期限為今天或更早（跨日延續／逾期）
 * - 突發未完成：自建立日起至期限日都顯示（避免設未來期限後「前往今日工作」找不到）
 * - 已完成：期限為今天，或今日才剔選完成（含逾期後今日完成）
 */
function isDailyTodayWork(w){
  if(!isActiveWork(w)) return false;
  var due=dailyParseDateYmd(w.dueDate);
  if(!due) return false;
  var today = dailyTodayStr();
  if(w.status==='done'){
    if(due===today) return true;
    var completedDay=dailyParseDateYmd(w.completedAt);
    return completedDay===today;
  }
  if(due<=today) return true;
  // 突發：建立日≦今天≦期限 → 仍進今日清單（恆常「延期」不受影響）
  if(w.kind==='adhoc'){
    var created=workCreatedDate(w) || due;
    return created<=today;
  }
  return false;
}
function isOverdue(w){
  if(!isActiveWork(w)||w.status==='done') return false;
  var due=dailyParseDateYmd(w.dueDate);
  if(!due) return false;
  return due<dailyTodayStr();
}
function workCountsForUnit(unit){
  var items=loadDailyState().works.filter(function(w){ return isDailyTodayWork(w)&&w.unit===unit; });
  if(unit==='國內倉') items=items.filter(function(w){ return w.kind!=='settlement'; });
  var done=items.filter(function(w){ return w.status==='done'; }).length;
  var overdue=items.filter(isOverdue).length;
  var total=items.length;
  var pct=total?Math.round(done/total*100):0;
  return {unit:unit,total:total,done:done,open:total-done,overdue:overdue,pct:pct,items:items};
}
function generateRecurringForToday(){
  var s=dedupeDailyState(loadDailyState()), today=dailyTodayStr();
  var newlyCreated=[];
  // 不再自動植入「每日結算」示範工作
  s.works=(s.works||[]).filter(function(w){ return !isSampleDailyWork(w); });
  s.recurringTemplates=(s.recurringTemplates||[]).filter(function(t){ return !isSampleDailyTemplate(t); });
  s=dedupeDailyState(s);
  function recurringCovered(t, unit){
    return (s.works||[]).some(function(w){
      if(!w || w.status==='cancelled' || w.kind!=='recurring') return false;
      if(String(w.unit||'')!==String(unit)) return false;
      var sameTpl=String(w.templateId||'')===String(t.id);
      var sameTitle=String(w.title||'').trim()===String(t.title||'').trim();
      if(!sameTpl && !sameTitle) return false;
      if(w.status==='open') return true;
      var due=dailyParseDateYmd(w.dueDate)||String(w.dueDate||'');
      if(due===today) return true;
      // 今日才完成的逾期延續件也算已覆蓋，避免再開第二筆
      if(w.status==='done' && dailyParseDateYmd(w.completedAt)===today) return true;
      return false;
    });
  }
  s.recurringTemplates.forEach(function(t){
    if(!t||!t.active) return;
    (t.units||[]).forEach(function(unit){
      if(STORE_UNITS.indexOf(unit)<0) return;
      // 同一範本＋單位若仍有未完成實例：跨日延續，不另開第二筆
      var openExisting=s.works.find(function(w){
        return w.kind==='recurring'&&w.templateId===t.id&&w.unit===unit&&w.status==='open';
      });
      if(!openExisting){
        openExisting=s.works.find(function(w){
          return w.kind==='recurring'&&w.status==='open'&&w.unit===unit
            && String(w.title||'').trim()===String(t.title||'').trim();
        });
      }
      if(openExisting){
        // 未完成恆常：跨日延續時把逾期／舊期限滾到今天；已延期到未來的不要改回今天
        var openDue=dailyParseDateYmd(openExisting.dueDate)||String(openExisting.dueDate||'');
        if(openDue && openDue>today) return;
        if(openDue!==today){
          openExisting.dueDate=today;
          openExisting.updatedAt=dailyNowStr();
        }
        if(!openExisting.templateId) openExisting.templateId=t.id;
        return;
      }
      if(recurringCovered(t, unit)) return;
      var tplAssignees=Array.isArray(t.assigneeIds)?t.assigneeIds.map(String).filter(Boolean):[];
      var unitAssigneeIds=tplAssignees.filter(function(id){
        var u=(users||[]).find(function(x){ return String(x.id)===id; });
        if(!u) return false;
        var us=dailyUserUnits(u);
        return !us.length || us.indexOf(unit)>=0;
      });
      var w=mkWork({
        title:t.title, content:t.content||'', unit:unit, kind:'recurring',
        dueDate:today, priority:t.priority||'中', templateId:t.id,
        requireAttachment:!!t.requireAttachment, attachments:[],
        descImages:Array.isArray(t.descImages)?t.descImages.slice():[],
        createdBy:'system',
        assigneeIds:unitAssigneeIds,
        assigneeNames:unitAssigneeIds.map(function(id){ return userName(id); })
      });
      s.works.push(w);
      // 僅有指定人的新實例才排程信箱通知（跨日延續不會走到這裡）
      if(unitAssigneeIds.length) newlyCreated.push(w);
    });
  });
  s=dedupeDailyState(s);
  saveDailyState(s);
  if(newlyCreated.length) queueRecurringMailboxNotifies(newlyCreated);
  return newlyCreated;
}
var _pendingRecurringNotifies=[];
var _recurringNotifyTimer=null;
function queueRecurringMailboxNotifies(works){
  if(!works||!works.length) return;
  _pendingRecurringNotifies=_pendingRecurringNotifies.concat(works);
  if(_recurringNotifyTimer) return;
  _recurringNotifyTimer=setTimeout(function(){
    _recurringNotifyTimer=null;
    var batch=_pendingRecurringNotifies.splice(0);
    notifyRecurringInstancesCreated(batch).catch(function(e){ console.warn('notify recurring', e); });
  }, 400);
}
async function notifyRecurringInstancesCreated(works){
  if(!apiEnabled || !authToken || !currentUser || !works || !works.length) return;
  var seen={};
  var priMap={ '高':'緊急', '中':'重要', '低':'一般' };
  var any=false;
  for(var i=0;i<works.length;i++){
    var w=works[i];
    if(!w||!w.id||seen[w.id]) continue;
    seen[w.id]=true;
    var recipientIds=Array.from(new Set((w.assigneeIds||[]).map(String).filter(Boolean)));
    if(!recipientIds.length) continue;
    var priority=priMap[w.priority]||'重要';
    var title='恆常任務：'+(w.title||'');
    var body='你有今日恆常任務需要處理。\n\n'
      +'標題：'+(w.title||'')+'\n'
      +'單位：'+(w.unit||'')+'\n'
      +'期限：'+(w.dueDate||'')+'\n'
      +'優先級：'+(w.priority||'')+'\n'
      +(w.requireAttachment?'完成時需要上傳附件。\n':'')
      +'\n'+(w.content||'');
    try{
      await apiFetch('/api/notifications', {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({
          cat: priority==='緊急' ? 'urgent' : 'general',
          category: '恆常任務',
          priority: priority,
          title: title,
          summary: '恆常任務｜'+(w.unit||'')+'｜期限 '+(w.dueDate||''),
          content: body,
          contentSegments: [body],
          recipientIds: recipientIds,
          recipientDesc: '指定人員 '+recipientIds.length+' 人',
          startDate: dailyTodayStr(),
          endDate: w.dueDate || dailyTodayStr(),
          pinned: priority==='緊急',
          systemSource: true,
          cta: {
            mod: 'daily',
            view: 'dailyToday',
            unit: w.unit || '',
            workId: w.id || '',
            label: '前往今日工作'
          }
        })
      });
      any=true;
    }catch(e){
      console.warn('notify recurring one', e);
    }
  }
  if(any){
    try{ await loadNotifications(); refreshMailboxUi(); }catch(_e){}
  }
}
function syncOpenRecurringFromTemplate(t){
  var s=loadDailyState();
  var tplAssignees=Array.isArray(t.assigneeIds)?t.assigneeIds.map(String).filter(Boolean):[];
  s.works.forEach(function(w){
    if(w.kind==='recurring'&&w.templateId===t.id&&w.status==='open'){
      w.requireAttachment=!!t.requireAttachment;
      w.title=t.title;
      w.content=t.content||'';
      w.priority=t.priority||'中';
      var unitAssigneeIds=tplAssignees.filter(function(id){
        var u=(users||[]).find(function(x){ return String(x.id)===id; });
        if(!u) return false;
        var us=dailyUserUnits(u);
        return !us.length || us.indexOf(w.unit)>=0;
      });
      w.assigneeIds=unitAssigneeIds;
      w.assigneeNames=unitAssigneeIds.map(function(id){ return userName(id); });
      w.descImages=Array.isArray(t.descImages)?t.descImages.slice():[];
      w.updatedAt=dailyNowStr();
    }
  });
  saveDailyState(s);
}
function ensureDailySeed(){
  try{
    localStorage.removeItem('store-web-daily-v1');
    localStorage.removeItem('store-web-daily-v2');
    localStorage.removeItem('store-web-daily-v3');
    localStorage.removeItem('store-web-daily-v4');
    localStorage.removeItem('store-web-daily-v5');
  }catch(e){}
  var s=loadDailyState();
  purgeSampleDailyState(s);
  s.recurringTemplates.forEach(function(t){
    if(typeof t.requireAttachment==='undefined') t.requireAttachment=false;
    if(!Array.isArray(t.descImages)) t.descImages=[];
  });
  s.works.forEach(function(w){
    if(typeof w.requireAttachment==='undefined') w.requireAttachment=false;
    if(!Array.isArray(w.attachments)) w.attachments=[];
    if(!Array.isArray(w.descImages)) w.descImages=[];
    if(!Array.isArray(w.assigneeIds)) w.assigneeIds=[];
    if(!Array.isArray(w.assigneeNames)) w.assigneeNames=[];
    if(!w.createdDate){
      var d=workCreatedDate(w);
      if(d) w.createdDate=d;
    }
    if(!w.createdAt) w.createdAt=w.updatedAt||dailyNowStr();
  });
  saveDailyState(s);
  generateRecurringForToday();
  return loadDailyState();
}
function canTickWork(w,user){
  if(!w||!user||w.status==='cancelled') return false;
  // 每日結算只能經 POS 日結模組完成／重開
  if(w.kind==='settlement') return false;
  if(dailyCanManage(user)) return true;
  var ids=workAssigneeIds(w);
  if(ids.length) return ids.indexOf(String(user.id))>=0;
  // 未指定人員：所屬單位內任何職位皆可完成
  return dailyUserInUnit(user, w.unit);
}
function completeDailyWork(id,user,checked,opts){
  user=user||currentUser;
  opts=opts||{};
  var s=loadDailyState();
  var w=s.works.find(function(x){ return x.id===id; });
  if(!w||w.status==='cancelled') return false;
  if(w.kind==='settlement') return false;
  if(!Array.isArray(w.attachments)) w.attachments=[];
  if(checked){
    if(!canTickWork(w,user)) return false;
    if(w.status==='done') return true;
    if(w.requireAttachment){
      var incoming=Array.isArray(opts.attachments)?opts.attachments:[];
      if(incoming.length) w.attachments=w.attachments.concat(incoming);
      if(!w.attachments.length) return false;
    } else if(Array.isArray(opts.attachments)&&opts.attachments.length){
      w.attachments=w.attachments.concat(opts.attachments);
    }
    w.status='done';
    w.completedAt=dailyNowStr();
    w.completedBy=dailyUserId(user);
    w.completedByName=dailyUserName(user);
    // 正規化期限；逾期項今日完成時滾到今天，避免完成後從今日清單消失
    var dueNorm=dailyParseDateYmd(w.dueDate)||String(w.dueDate||'');
    var today=dailyTodayStr();
    if(!dueNorm || dueNorm<today) w.dueDate=today;
    else w.dueDate=dueNorm;
    w.updatedAt=dailyNowStr();
    saveDailyState(s);
    addDailyOpLog(w.kind==='settlement'?'完成結算':'完成工作', w.unit+'｜'+w.title+(w.attachments.length?'｜附件 '+w.attachments.length+' 個':''));
  }else{
    if(!canTickWork(w,user) && !dailyCanAdminAdhoc(w,user)) return false;
    w.status='open';
    w.completedAt=null;
    w.completedBy=null;
    w.completedByName=null;
    w.attachments=[];
    w.updatedAt=dailyNowStr();
    saveDailyState(s);
    addDailyOpLog('取消完成／重開工作', w.unit+'｜'+w.title+'｜已清空附件');
  }
  return true;
}
function dailyTomorrowStr(){
  if(typeof hkYmd==='function') return hkYmd(1);
  var d=new Date();
  d.setDate(d.getDate()+1);
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
/** 延期：改 dueDate，維持未完成；日期須嚴格晚於今天 */
function postponeDailyWork(id,newDueDate,user){
  user=user||currentUser;
  var s=loadDailyState();
  var w=s.works.find(function(x){ return x.id===id; });
  if(!w||w.status==='cancelled'||w.status==='done') return false;
  if(!canTickWork(w,user)) return false;
  var due=dailyParseDateYmd(newDueDate);
  var today=dailyTodayStr();
  if(!due||due<=today) return false;
  var prev=w.dueDate||'';
  w.dueDate=due;
  w.lastPostpone={
    fromDue:prev,
    toDue:due,
    byId:dailyUserId(user),
    byName:dailyUserName(user),
    at:dailyNowStr()
  };
  w.updatedAt=dailyNowStr();
  saveDailyState(s);
  addDailyOpLog('延期工作', w.unit+'｜'+w.title+'｜'+prev+' → '+due+'｜填寫人 '+dailyUserName(user));
  return true;
}
function addAttachmentsToWork(id,files,user){
  user=user||currentUser;
  var s=loadDailyState();
  var w=s.works.find(function(x){ return x.id===id; });
  if(!w||!canTickWork(w,user)) return false;
  if(!Array.isArray(w.attachments)) w.attachments=[];
  w.attachments=w.attachments.concat(files||[]);
  w.updatedAt=dailyNowStr();
  saveDailyState(s);
  addDailyOpLog('補傳附件', w.unit+'｜'+w.title+'｜+'+(files||[]).length);
  return true;
}
function cancelAdhocWork(id,user){
  user=user||currentUser;
  var s=loadDailyState();
  var w=s.works.find(function(x){ return x.id===id; });
  if(!w||w.kind==='settlement') return false;
  if(!dailyCanAdminAdhoc(w,user)) return false;
  w.status='cancelled';
  w.updatedAt=dailyNowStr();
  saveDailyState(s);
  addDailyOpLog('取消工作', w.unit+'｜'+w.title);
  return true;
}
function editWorkFields(id,data,user){
  user=user||currentUser;
  var s=loadDailyState();
  var w=s.works.find(function(x){ return x.id===id; });
  if(!w||w.status==='cancelled') return false;
  if(!dailyCanAdminAdhoc(w,user)) return false;
  if(data.title!=null) w.title=String(data.title).trim()||w.title;
  if(data.content!=null) w.content=String(data.content);
  if(data.dueDate!=null) w.dueDate=data.dueDate;
  if(data.priority!=null&&PRIORITIES.indexOf(data.priority)>=0) w.priority=data.priority;
  w.updatedAt=dailyNowStr();
  saveDailyState(s);
  addDailyOpLog('編輯工作', w.unit+'｜'+w.title);
  return true;
}
function createAdhocWork(data,user){
  user=user||currentUser;
  if(!data.system && !dailyCanCreateAdhoc(user)) return false;
  var title=(data.title||'').trim();
  var content=data.content||'';
  var dueDate=data.dueDate||dailyTodayStr();
  var priority=PRIORITIES.indexOf(data.priority)>=0?data.priority:'中';
  var units=(data.units||[]).filter(function(u,i,a){ return STORE_UNITS.indexOf(u)>=0&&a.indexOf(u)===i; });
  if(!title||!units.length) return false;
  var assigneeIds=(data.assigneeIds||[]).map(String).filter(Boolean).filter(function(id,i,a){ return a.indexOf(id)===i; });
  var validStaff=listDailyStaffForUnits(units);
  var validIds={};
  validStaff.forEach(function(u){ validIds[String(u.id)]=u; });
  assigneeIds=assigneeIds.filter(function(id){ return !!validIds[id]; });
  // 有指定員工時，只為「所選員工所屬單位」建立工作
  if(assigneeIds.length){
    units=units.filter(function(unit){
      return assigneeIds.some(function(id){ return dailyUserUnits(validIds[id]).indexOf(unit)>=0; });
    });
    if(!units.length) return false;
  }
  var s=loadDailyState();
  var requireAttachment=!!data.requireAttachment;
  var descImages=Array.isArray(data.descImages)?data.descImages.slice():[];
  units.forEach(function(unit){
    var unitAssigneeIds=assigneeIds.filter(function(id){
      return dailyUserUnits(validIds[id]).indexOf(unit)>=0;
    });
    s.works.push(mkWork({
      title:title, content:content, unit:unit, kind:'adhoc',
      dueDate:dueDate, priority:priority, createdBy:dailyUserId(user),
      requireAttachment:requireAttachment, attachments:[],
      descImages:descImages.slice(),
      assigneeIds:unitAssigneeIds,
      assigneeNames:unitAssigneeIds.map(function(id){ return validIds[id].name||userName(id); })
    }));
  });
  saveDailyState(s);
  var assignLabel=assigneeIds.length
    ?('｜指派：'+assigneeIds.map(function(id){ return (validIds[id]&&validIds[id].name)||userName(id); }).join('、'))
    :'｜整單位';
  addDailyOpLog('建立突發工作', title+'｜單位：'+units.join('、')+'｜期限 '+dueDate+assignLabel+(requireAttachment?'｜需附件':'')+(descImages.length?'｜說明圖 '+descImages.length:'') );
  return true;
}
function createRecurringTemplate(data,user){
  user=user||currentUser;
  if(!dailyCanManage(user)) return false;
  var title=(data.title||'').trim();
  var content=data.content||'';
  var priority=PRIORITIES.indexOf(data.priority)>=0?data.priority:'中';
  var units=(data.units||[]).filter(function(u,i,a){ return STORE_UNITS.indexOf(u)>=0&&a.indexOf(u)===i; });
  if(!title||!units.length) return false;
  var assigneeIds=(data.assigneeIds||[]).map(String).filter(Boolean).filter(function(id,i,a){ return a.indexOf(id)===i; });
  var validStaff=listDailyStaffForUnits(units);
  var validIds={};
  validStaff.forEach(function(u){ validIds[String(u.id)]=u; });
  assigneeIds=assigneeIds.filter(function(id){ return !!validIds[id]; });
  var s=loadDailyState();
  var descImages=Array.isArray(data.descImages)?data.descImages.slice():[];
  var t={
    id:dailyId('tpl'), title:title, content:content, units:units, priority:priority, active:true,
    requireAttachment:!!data.requireAttachment,
    descImages:descImages,
    assigneeIds:assigneeIds,
    assigneeNames:assigneeIds.map(function(id){ return validIds[id].name||userName(id); })
  };
  s.recurringTemplates.push(t);
  saveDailyState(s);
  generateRecurringForToday();
  var assignLabel=assigneeIds.length?('｜指派：'+t.assigneeNames.join('、')):'｜整單位';
  addDailyOpLog('建立恆常任務', title+'｜單位：'+units.join('、')+assignLabel+(t.requireAttachment?'｜需附件':'')+(descImages.length?'｜說明圖 '+descImages.length:''));
  return true;
}
function setTemplateActive(id,active,user){
  if(!dailyCanManage(user||currentUser)) return false;
  var s=loadDailyState();
  var t=s.recurringTemplates.find(function(x){ return x.id===id; });
  if(!t) return false;
  t.active=!!active;
  saveDailyState(s);
  // 停用：不再產生新的每日實例，但範本仍留在列表；未完成實例可繼續處理
  // 啟用：立刻為今日補齊各單位工作
  if(active) generateRecurringForToday();
  addDailyOpLog(active?'啟用恆常任務':'停用恆常任務', t.title+(active?'':'｜已停止每日產生'));
  return true;
}
function editTemplate(id,data,user){
  if(!dailyCanManage(user||currentUser)) return false;
  var s=loadDailyState();
  var t=s.recurringTemplates.find(function(x){ return x.id===id; });
  if(!t) return false;
  if(data.title!=null) t.title=String(data.title).trim()||t.title;
  if(data.content!=null) t.content=String(data.content);
  if(data.priority!=null&&PRIORITIES.indexOf(data.priority)>=0) t.priority=data.priority;
  if(Array.isArray(data.units)) t.units=data.units.filter(function(u){ return STORE_UNITS.indexOf(u)>=0; });
  if(typeof data.requireAttachment!=='undefined') t.requireAttachment=!!data.requireAttachment;
  if(Array.isArray(data.descImages)) t.descImages=data.descImages.slice();
  if(Array.isArray(data.assigneeIds)){
    var validStaff=listDailyStaffForUnits(t.units||[]);
    var validIds={};
    validStaff.forEach(function(u){ validIds[String(u.id)]=u; });
    t.assigneeIds=data.assigneeIds.map(String).filter(Boolean).filter(function(id,i,a){ return a.indexOf(id)===i && validIds[id]; });
    t.assigneeNames=t.assigneeIds.map(function(id){ return validIds[id].name||userName(id); });
  }
  saveDailyState(s);
  syncOpenRecurringFromTemplate(t);
  generateRecurringForToday();
  addDailyOpLog('編輯恆常任務', t.title+'｜單位：'+(t.units||[]).join('、')+(t.assigneeIds&&t.assigneeIds.length?('｜指派 '+(t.assigneeNames||[]).join('、')):'')+(t.requireAttachment?'｜需附件':'')+(t.descImages&&t.descImages.length?('｜說明圖 '+t.descImages.length):''));
  return true;
}
function deleteTemplate(id,user){
  if(!dailyCanManage(user||currentUser)) return false;
  var s=loadDailyState();
  var t=s.recurringTemplates.find(function(x){ return x.id===id; });
  if(!t) return false;
  var title=t.title;
  s.recurringTemplates=s.recurringTemplates.filter(function(x){ return x.id!==id; });
  s.works.forEach(function(w){
    if(w.kind==='recurring'&&w.templateId===id&&w.status==='open'){
      w.status='cancelled';
      w.updatedAt=dailyNowStr();
    }
  });
  saveDailyState(s);
  addDailyOpLog('刪除恆常任務', title);
  return true;
}
function getTodayWorksForUser(user){
  user=user||currentUser;
  ensureDailyUnitFilterDefaults(user);
  var list=loadDailyState().works.filter(isDailyTodayWork);
  if(dailyCanManage(user)){
    list=list.filter(function(w){ return isUnitInDailyFilter(w.unit); });
  }else{
    var units=dailyUserUnits(user);
    var uid=String(user.id);
    list=list.filter(function(w){
      if(!isUnitInDailyFilter(w.unit)) return false;
      var ids=workAssigneeIds(w);
      if(ids.length && ids.indexOf(uid)>=0) return true;
      if(units.indexOf(w.unit)<0) return false;
      if(ids.length) return false;
      return true;
    });
  }
  return list.sort(function(a,b){
    var po={高:0,中:1,低:2};
    return (po[a.priority]-po[b.priority])||a.unit.localeCompare(b.unit,'zh-Hant')||a.title.localeCompare(b.title,'zh-Hant');
  });
}
function getUnitProgress(){
  var out={};
  STORE_UNITS.forEach(function(unit){ out[unit]=workCountsForUnit(unit); });
  return out;
}
function priorityTag(p){
  var cls=p==='高'?'s-fix':(p==='低'?'s-notstart':'s-pending');
  return '<span class="tag '+cls+'">優先：'+dailyEsc(p||'中')+'</span>';
}
function dailyKindTag(w){
  var m={adhoc:['t-dev','突發'],recurring:['t-rep','恆常'],settlement:['dept','結算']}[w.kind]||['s-na',w.kind];
  return '<span class="tag '+m[0]+'">'+m[1]+'</span>';
}
function dailyStatusTag(w){
  if(w.status==='cancelled') return '<span class="tag s-cancelled">已取消</span>';
  if(isOverdue(w)) return '<span class="tag s-overdue">逾期</span>';
  if(w.status==='done') return '<span class="tag s-done">'+(w.kind==='settlement'?'已結算':'已完成')+'</span>';
  return '<span class="tag s-pending">'+(w.kind==='settlement'?'待結算':'未完成')+'</span>';
}
function goDailyView(v){
  currentModule='daily';
  var map={today:'dailyToday',progress:'dailyProgress',new:'dailyNew',recurring:'dailyRecurring',records:'dailyRecords',history:'dailyHistory',unit:'dailyUnit',logs:'dailyOpLogs'};
  currentView=map[v]||'dailyToday';
  if(v!=='unit') dailyProgressUnit=null;
  render();
}
function getDailyUnitFilterOptions(user){
  user=user||currentUser;
  if(dailyCanManage(user)) return STORE_UNITS.slice();
  return dailyUserUnits(user).slice();
}
function ensureDailyUnitFilterDefaults(user){
  var opts=getDailyUnitFilterOptions(user);
  if(!Array.isArray(dailyUnitFilterSelected)){
    const ws = typeof getWorkingStore==='function' ? getWorkingStore() : '';
    dailyUnitFilterSelected = (ws && opts.indexOf(ws)>=0) ? [ws] : opts.slice();
  } else {
    // 去掉已失效單位；允許「全不選」（空陣列＝不顯示任何單位工作）
    dailyUnitFilterSelected = dailyUnitFilterSelected.filter(function(u){ return opts.indexOf(u)>=0; });
  }
  // 同步舊字串欄位（部分 CTA／舊碼可能仍讀取）
  if(dailyUnitFilterSelected.length===opts.length) dailyUnitFilter='全部';
  else if(!dailyUnitFilterSelected.length) dailyUnitFilter='（未選）';
  else if(dailyUnitFilterSelected.length===1) dailyUnitFilter=dailyUnitFilterSelected[0];
  else dailyUnitFilter=dailyUnitFilterSelected.join('、');
}
function isUnitInDailyFilter(unit){
  if(!Array.isArray(dailyUnitFilterSelected)) return true;
  if(!dailyUnitFilterSelected.length) return false;
  return dailyUnitFilterSelected.indexOf(unit)>=0;
}
function setDailyUnitFilter(unit){
  // 相容舊 select：設成單一單位或全部
  if(!unit || unit==='全部'){
    dailyUnitFilterSelected = getDailyUnitFilterOptions(currentUser);
  } else {
    dailyUnitFilterSelected = [String(unit)];
  }
  ensureDailyUnitFilterDefaults(currentUser);
  render();
}
function toggleDailyUnitFilterCheck(unit, checked){
  unit=String(unit||'');
  ensureDailyUnitFilterDefaults(currentUser);
  var opts=getDailyUnitFilterOptions(currentUser);
  if(opts.indexOf(unit)<0) return;
  var i=dailyUnitFilterSelected.indexOf(unit);
  if(checked){
    if(i<0) dailyUnitFilterSelected.push(unit);
  } else {
    if(i>=0) dailyUnitFilterSelected.splice(i,1);
  }
  ensureDailyUnitFilterDefaults(currentUser);
  render();
}
function setDailyUnitFilterAll(on){
  var opts=getDailyUnitFilterOptions(currentUser);
  dailyUnitFilterSelected = on ? opts.slice() : [];
  // 全不選時仍允許空清單（顯示無工作）；不強制回填
  if(dailyUnitFilterSelected.length===opts.length) dailyUnitFilter='全部';
  else if(!dailyUnitFilterSelected.length) dailyUnitFilter='（未選）';
  else if(dailyUnitFilterSelected.length===1) dailyUnitFilter=dailyUnitFilterSelected[0];
  else dailyUnitFilter=dailyUnitFilterSelected.join('、');
  render();
}
function dailyUnitFilterChecksHtml(user){
  user=user||currentUser;
  ensureDailyUnitFilterDefaults(user);
  var opts=getDailyUnitFilterOptions(user);
  if(!opts.length){
    return '<span class="tag dept">所屬單位：—</span>';
  }
  if(!dailyCanManage(user) && opts.length===1){
    return '<span class="tag dept">所屬單位：'+dailyEsc(opts[0])+'</span>';
  }
  var checks=opts.map(function(u){
    var on=dailyUnitFilterSelected.indexOf(u)>=0;
    return '<label style="display:inline-flex;align-items:center;gap:6px;margin:4px 12px 4px 0;font-size:13px;color:#455a64;cursor:pointer">'
      +'<input type="checkbox" '+(on?'checked':'')+' onchange="toggleDailyUnitFilterCheck(\''+escHtml(u)+'\', this.checked)"> '
      +escHtml(u)+'</label>';
  }).join('');
  return '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:4px">'
    +'<span style="font-size:13px;color:#555;margin-right:4px">顯示單位</span>'
    +'<button type="button" class="btn gray sm" onclick="setDailyUnitFilterAll(true)">全選</button>'
    +'<button type="button" class="btn gray sm" onclick="setDailyUnitFilterAll(false)">全不選</button>'
    +'<div style="flex-basis:100%;height:0"></div>'
    +checks
    +'</div>';
}
function setDailyHistoryUnit(unit){ dailyHistoryUnit=unit||'全部'; render(); }
function setDailyHistoryStatus(st){ dailyHistoryStatus=st||'全部'; render(); }
function setDailyHistoryKw(v){ dailyHistoryKw=String(v||''); render(); }
function setDailyHistoryFrom(v){ dailyHistoryFrom=String(v||''); render(); }
function setDailyHistoryTo(v){ dailyHistoryTo=String(v||''); render(); }
/** 從各種時間字串抽出 YYYY-MM-DD */
function dailyParseDateYmd(v){
  if(v==null || v==='') return '';
  var s=String(v).trim();
  var m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if(m) return m[1]+'-'+String(m[2]).padStart(2,'0')+'-'+String(m[3]).padStart(2,'0');
  m=s.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日/);
  if(m) return m[1]+'-'+String(m[2]).padStart(2,'0')+'-'+String(m[3]).padStart(2,'0');
  m=s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})/);
  if(m) return m[1]+'-'+String(m[2]).padStart(2,'0')+'-'+String(m[3]).padStart(2,'0');
  return '';
}
/** 工作建立日：createdDate／createdAt → dueDate → updatedAt */
function workCreatedDate(w){
  if(!w) return '';
  var d=dailyParseDateYmd(w.createdDate);
  if(d) return d;
  d=dailyParseDateYmd(w.createdAt);
  if(d) return d;
  d=dailyParseDateYmd(w.dueDate);
  if(d) return d;
  return dailyParseDateYmd(w.updatedAt);
}
function getDailyHistoryWorks(){
  var today=dailyTodayStr();
  var list=(loadDailyState().works||[]).filter(function(w){
    if(!w) return false;
    // 過往：期限早於今天，或已完成／已取消（含今日已完成）
    var pastDue=String(w.dueDate||'') < today;
    var closed=w.status==='done' || w.status==='cancelled';
    return pastDue || closed;
  });
  if(dailyHistoryUnit && dailyHistoryUnit!=='全部'){
    list=list.filter(function(w){ return w.unit===dailyHistoryUnit; });
  }
  if(dailyHistoryStatus==='done') list=list.filter(function(w){ return w.status==='done'; });
  else if(dailyHistoryStatus==='cancelled') list=list.filter(function(w){ return w.status==='cancelled'; });
  else if(dailyHistoryStatus==='open') list=list.filter(function(w){ return w.status==='open'; });
  var from=dailyParseDateYmd(dailyHistoryFrom);
  var to=dailyParseDateYmd(dailyHistoryTo);
  if(from && to && from>to){ var tmp=from; from=to; to=tmp; }
  if(from || to){
    list=list.filter(function(w){
      var d=workCreatedDate(w);
      if(!d) return false;
      if(from && d<from) return false;
      if(to && d>to) return false;
      return true;
    });
  }
  var kw=String(dailyHistoryKw||'').trim().toLowerCase();
  if(kw){
    list=list.filter(function(w){
      return String(w.title||'').toLowerCase().indexOf(kw)>=0
        || String(w.content||'').toLowerCase().indexOf(kw)>=0
        || String(w.completedByName||'').toLowerCase().indexOf(kw)>=0
        || String(w.unit||'').toLowerCase().indexOf(kw)>=0;
    });
  }
  list.sort(function(a,b){
    var ca=workCreatedDate(a);
    var cb=workCreatedDate(b);
    if(ca!==cb) return String(cb).localeCompare(String(ca));
    var da=String(b.completedAt||b.dueDate||b.updatedAt||'');
    var db=String(a.completedAt||a.dueDate||a.updatedAt||'');
    var c=da.localeCompare(db);
    if(c) return c;
    return String(a.title||'').localeCompare(String(b.title||''),'zh-Hant');
  });
  return list;
}
function openDailyUnit(unit){ dailyProgressUnit=unit; currentModule='daily'; currentView='dailyUnit'; render(); }
function dailyToggle(id,el){
  var s=loadDailyState();
  var w=s.works.find(function(x){ return x.id===id; });
  if(!w){ el.checked=!el.checked; return; }
  if(w.kind==='settlement'){
    el.checked=w.status==='done';
    alert2('每日結算請到 POS「每日結算」提交或解除鎖定，不可在此剔選。');
    return;
  }
  if(el.checked){
    // 剔選＝完成；延期改走獨立按鈕，避免誤選延期後從今日清單消失
    el.checked=false;
    if(!canTickWork(w,currentUser)){
      alert2('無法更新此工作。你只能操作自己所屬單位的工作。');
      return;
    }
    dailyChooseComplete(id);
    return;
  }
  // 取消剔選：確認後清空全部附件並重開
  el.checked=true;
  showModal(
    '<h3>取消完成？</h3>'+
    '<p style="font-size:14px">將重開「'+dailyEsc(w.title)+'」，並<strong>刪除該工作上的全部附件</strong>。</p>'+
    '<div class="actions"><button class="btn gray sm" onclick="closeModal()">返回</button>'+
    '<button class="btn red sm" data-call="dailyConfirmUntick" data-arg0="'+escHtml(String(id))+'">確認取消完成</button></div>'
  );
}
function dailyAskTickAction(id){
  // 保留給舊呼叫；改為直接完成
  dailyChooseComplete(id);
}
function dailyChooseComplete(id){
  closeModal();
  var w=loadDailyState().works.find(function(x){ return x.id===id; });
  if(!w) return;
  if(!canTickWork(w,currentUser)){
    alert2('無法更新此工作。你只能操作自己所屬單位的工作。');
    return;
  }
  if(w.requireAttachment){
    dailyAskCompleteWithFiles(id);
    return;
  }
  var ok=completeDailyWork(id,currentUser,true);
  if(!ok){ alert2('無法完成此工作。'); return; }
  render();
  if(typeof flushCloudSaves==='function') flushCloudSaves().catch(function(){});
}
function dailyAskPostpone(id){
  var w=loadDailyState().works.find(function(x){ return x.id===id; });
  if(!w) return;
  if(!canTickWork(w,currentUser)){
    alert2('無法延期此工作。');
    return;
  }
  var minDue=dailyTomorrowStr();
  showModal(
    '<h3>延期工作</h3>'+
    '<p style="font-size:13px;color:#555;line-height:1.55">「'+dailyEsc(w.title)+'」將維持未完成，期限改為你指定的日期（須晚於今天）。</p>'+
    '<label>延期日期</label><input type="date" id="d-postpone-due" min="'+escHtml(minDue)+'" value="'+escHtml(minDue)+'">'+
    '<label>填寫人</label><input type="text" value="'+dailyEsc(dailyUserName(currentUser))+'" readonly style="background:#f5f5f5;color:#555">'+
    '<p style="font-size:12px;color:#888;margin-top:6px">填寫人固定為目前登入賬戶，不可更改。</p>'+
    '<div class="actions">'+
      '<button type="button" class="btn gray sm" onclick="closeModal()">取消</button>'+
      '<button type="button" class="btn sm" data-call="dailySubmitPostpone" data-arg0="'+escHtml(String(id))+'">確認延期</button>'+
    '</div>'
  );
}
function dailySubmitPostpone(id){
  var due=((document.getElementById('d-postpone-due')||{}).value||'').trim();
  if(!due){ alert2('請選擇延期日期。'); return; }
  if(due<=dailyTodayStr()){ alert2('延期日期必須晚於今天。'); return; }
  var ok=postponeDailyWork(id,due,currentUser);
  closeModal();
  if(!ok){ alert2('延期失敗：請確認日期晚於今天，且你有權限操作。'); return; }
  render();
  if(typeof flushCloudSaves==='function'){
    flushCloudSaves().catch(function(e){
      alert2('延期已保存在本機，但雲端同步失敗：'+(e&&e.message?e.message:e));
    });
  }
}
function dailyConfirmUntick(id){
  var ok=completeDailyWork(id,currentUser,false);
  closeModal();
  if(!ok){ alert2('無法取消完成。'); return; }
  render();
}

/** 上傳彈窗草稿：可多次選擇、逐項刪除，確認後才一次上傳 */
var modalUploadDraftFiles = [];
function clearModalUploadDraft(){ modalUploadDraftFiles = []; }
function modalUploadDraftListHtml(){
  if(!modalUploadDraftFiles.length){
    return '<p id="modal-upload-list" style="font-size:12px;color:#888;margin:8px 0">尚未選擇檔案。可多次點「添加檔案」累積。</p>';
  }
  return '<div id="modal-upload-list" style="margin:8px 0">'+modalUploadDraftFiles.map(function(f,i){
    return '<div class="file-item" style="display:flex;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap">'
      +'<span>📎 '+dailyEsc(f.name||('檔案'+(i+1)))+'</span>'
      +'<button type="button" class="btn red sm" data-call="modalUploadDraftRemove" data-arg0="'+i+'">刪除</button>'
      +'</div>';
  }).join('')+'</div>';
}
function modalUploadDraftRender(){
  var el=document.getElementById('modal-upload-list');
  if(!el) return;
  var wrap=document.createElement('div');
  wrap.innerHTML=modalUploadDraftListHtml();
  var next=wrap.firstChild;
  if(next) el.replaceWith(next);
}
function modalUploadDraftRemove(i){
  i=Number(i);
  if(!Number.isInteger(i) || i<0 || i>=modalUploadDraftFiles.length) return;
  modalUploadDraftFiles.splice(i,1);
  modalUploadDraftRender();
}
function modalUploadDraftOnPick(input){
  var files=input && input.files;
  if(!files || !files.length) return;
  for(var i=0;i<files.length;i++){
    modalUploadDraftFiles.push(files[i]);
  }
  input.value='';
  modalUploadDraftRender();
}
function modalUploadPickerHtml(){
  return '<label>選擇檔案</label>'
    +'<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0">'
    +'<button type="button" class="btn green sm" onclick="document.getElementById(\'modal-upload-input\').click()">📎 添加檔案</button>'
    +'<span style="font-size:12px;color:#888">可多選、可多次添加；上傳數量不限</span></div>'
    +'<input type="file" id="modal-upload-input" multiple onchange="modalUploadDraftOnPick(this)" style="position:absolute;width:1px;height:1px;opacity:0;pointer-events:none">'
    +modalUploadDraftListHtml();
}
async function modalUploadDraftToAttachments(){
  var list=modalUploadDraftFiles.slice();
  if(!list.length) return [];
  var uploaded=await cloudUploadFiles(list, { title:'上傳附件' });
  var out=[];
  for(var i=0;i<uploaded.length;i++){
    var up=uploaded[i];
    var f=list[i];
    out.push({
      name:up.name||f.name,
      dataUrl:up.dataUrl,
      driveFileId:up.driveFileId,
      mimeType:up.mimeType||f.type,
      by:dailyUserId(currentUser),
      time:dailyNowStr()
    });
  }
  return out;
}
function dailyAskCompleteWithFiles(id){
  var w=loadDailyState().works.find(function(x){ return x.id===id; });
  if(!w) return;
  clearModalUploadDraft();
  showModal(
    '<h3>上傳附件後完成</h3>'+
    '<p style="font-size:13px;color:#555">「'+dailyEsc(w.title)+'」需要上傳至少 1 個附件（格式不限）。可多次添加，確認前可刪除個別檔案。</p>'+
    modalUploadPickerHtml()+
    '<div class="actions"><button class="btn gray sm" onclick="closeModal()">取消</button>'+
    '<button class="btn sm" data-call="dailySubmitCompleteWithFiles" data-arg0="'+escHtml(String(id))+'">上傳並完成</button></div>'
  );
}
async function dailySubmitCompleteWithFiles(id){
  if(!modalUploadDraftFiles.length) return alert2('請至少選擇 1 個附件。');
  var files;
  try{ files=await modalUploadDraftToAttachments(); }
  catch(_e){ return; }
  clearModalUploadDraft();
  var ok=completeDailyWork(id,currentUser,true,{attachments:files});
  closeModal();
  if(!ok){ alert2('無法完成此工作。'); return; }
  render();
}
function dailyAskAddFiles(id){
  var w=loadDailyState().works.find(function(x){ return x.id===id; });
  if(!w) return;
  clearModalUploadDraft();
  showModal(
    '<h3>補傳附件</h3>'+
    '<p style="font-size:13px;color:#555">「'+dailyEsc(w.title)+'」已完成，可再補傳附件（不影響完成狀態）。可多次添加，確認前可刪除。</p>'+
    modalUploadPickerHtml()+
    '<div class="actions"><button class="btn gray sm" onclick="closeModal()">取消</button>'+
    '<button class="btn sm" data-call="dailySubmitAddFiles" data-arg0="'+escHtml(String(id))+'">上傳</button></div>'
  );
}
async function dailySubmitAddFiles(id){
  if(!modalUploadDraftFiles.length) return alert2('請選擇至少 1 個檔案。');
  var files;
  try{ files=await modalUploadDraftToAttachments(); }
  catch(_e){ return; }
  clearModalUploadDraft();
  var ok=addAttachmentsToWork(id,files,currentUser);
  closeModal();
  if(!ok){ alert2('無法補傳附件。'); return; }
  render();
}
function dailyReopen(id){
  var w=loadDailyState().works.find(function(x){ return x.id===id; });
  if(!w) return;
  if(!dailyCanAdminAdhoc(w,currentUser)){ alert2('只有管理層或建立人可以重新開啟此工作。'); return; }
  if(w.kind==='settlement'){
    alert2('每日結算請到 POS「每日結算」解除鎖定後重交，不可在此重開。');
    return;
  }
  showModal(
    '<h3>重新開啟工作？</h3>'+
    '<p style="font-size:14px">將重開「'+dailyEsc(w.title)+'」，並<strong>刪除該工作上的全部附件</strong>。</p>'+
    '<div class="actions"><button class="btn gray sm" onclick="closeModal()">返回</button>'+
    '<button class="btn red sm" data-call="dailyConfirmUntick" data-arg0="'+escHtml(String(id))+'">確認重開</button></div>'
  );
}
function dailyCancelWork(id){
  var w=loadDailyState().works.find(function(x){ return x.id===id; });
  if(!dailyCanAdminAdhoc(w,currentUser)) return alert2('只有管理層或建立人可以取消此工作。');
  cancelAdhocWork(id,currentUser);
  render();
}
function unitChecksHtml(selected){
  selected=selected||STORE_UNITS.slice();
  return STORE_UNITS.map(function(u){
    return '<label style="display:inline-flex;align-items:center;gap:4px;margin:4px 10px 4px 0"><input type="checkbox" class="d-unit" value="'+u+'" '+(selected.indexOf(u)>=0?'checked':'')+' onchange="typeof dailyRefreshAdhocStaffBox===\'function\'&&dailyRefreshAdhocStaffBox()"> '+u+'</label>';
  }).join('');
}
function staffChecksHtml(units, selected){
  selected=(selected||[]).map(String);
  var list=listDailyStaffForUnits(units);
  if(!list.length){
    return '<p style="color:#888;font-size:12px;margin:0">所選單位暫無可指派人員。不選則整單位任何人可完成。</p>';
  }
  return list.map(function(u){
    var labs=dailyUserUnits(u).join('、');
    var pos=(u.identity||'')+(u.position?('｜'+u.position):'')||roleLabel(u)||'';
    return '<label style="display:flex;align-items:center;gap:6px;margin:6px 0">'+
      '<input type="checkbox" class="d-staff" value="'+dailyEsc(String(u.id))+'" '+(selected.indexOf(String(u.id))>=0?'checked':'')+'> '+
      '<span>'+dailyEsc(u.name)
      +' <span style="color:#888;font-size:11px">（'+dailyEsc(pos)+(labs?'｜'+dailyEsc(labs):'')+'）</span>'
      +'</span></label>';
  }).join('');
}
function dailyRefreshAdhocStaffBox(){
  var box=document.getElementById('d-staff-box');
  if(!box) return;
  var units=[].slice.call(document.querySelectorAll('#modal-content .d-unit:checked')).map(function(x){return x.value;});
  var selected=[].slice.call(document.querySelectorAll('#modal-content .d-staff:checked')).map(function(x){return x.value;});
  box.innerHTML=staffChecksHtml(units, selected);
}
function prioritySelectHtml(val,id){
  id=id||'d-priority';
  return '<select id="'+id+'">'+PRIORITIES.map(function(p){ return '<option value="'+p+'" '+(p===(val||'中')?'selected':'')+'>'+p+'</option>'; }).join('')+'</select>';
}
var DAILY_DESC_IMAGE_MAX=0; // 0＝不限制張數
function dailyDescImagesFieldHtml(existing){
  existing=Array.isArray(existing)?existing:[];
  var keep=existing.length
    ?('<p style="font-size:12px;color:#555;margin:0 0 6px">現有說明圖 '+existing.length+' 張：'+existing.map(function(f){ return dailyEsc((f&&f.name)||'圖'); }).join('、')+'</p>'+
      '<label style="display:flex;align-items:center;gap:8px;margin:0 0 8px;font-size:13px"><input type="checkbox" id="d-desc-clear"> 清除全部現有說明圖</label>')
    :'';
  return keep+
    '<label>說明圖（可選，僅 JPG／PNG／WebP／GIF，數量不限）</label>'+
    '<input type="file" id="d-desc-images" accept="image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif" multiple>'+
    '<p style="font-size:12px;color:#888;margin-top:4px">參考圖／說明用，與「完成時需上傳附件」無關。可一次多選；新圖會加在現有圖之後。</p>';
}
function dailyIsAllowedDescImageFile(file){
  if(!file) return false;
  var mime=String(file.type||'').toLowerCase();
  if(mime.indexOf('image/')===0 && /jpeg|jpg|png|webp|gif/.test(mime)) return true;
  return /\.(jpe?g|png|webp|gif)$/i.test(String(file.name||''));
}
async function dailyUploadDescImagesFromInput(existingKeep){
  existingKeep=Array.isArray(existingKeep)?existingKeep.slice():[];
  var input=document.getElementById('d-desc-images');
  var clear=!!(document.getElementById('d-desc-clear')||{}).checked;
  var base=clear?[]:existingKeep;
  var files=input&&input.files?Array.prototype.slice.call(input.files):[];
  if(!files.length) return base;
  for(var i=0;i<files.length;i++){
    if(!dailyIsAllowedDescImageFile(files[i])) throw new Error('「'+files[i].name+'」不是允許的圖片格式。');
  }
  var uploaded=await cloudUploadFiles(files, { title:'上傳說明圖' });
  var out=base.slice();
  for(var j=0;j<uploaded.length;j++){
    var up=uploaded[j];
    var f=files[j];
    out.push({
      name:up.name||f.name,
      dataUrl:up.dataUrl,
      driveFileId:up.driveFileId,
      mimeType:up.mimeType||f.type||'image/jpeg',
      by:dailyUserId(currentUser),
      time:dailyNowStr()
    });
  }
  return out;
}
function dailyCreateAdhoc(preset){
  preset = preset || {};
  if(!dailyCanCreateAdhoc(currentUser)) return alert2('只有全職賬號可以建立突發工作。');
  if(!requireCloud('建立突發工作')) return;
  var mine=dailyUserUnits(currentUser);
  var defaultUnits=dailyCanManage(currentUser)||!mine.length?STORE_UNITS.slice():mine.slice();
  if(preset.units && preset.units.length) defaultUnits = preset.units.slice();
  showModal(
    '<h3>🛠️ 建立突發工作</h3>'+
    '<label>標題</label><input id="d-title" type="text" placeholder="例如：臨時補貨核對" value="'+escHtml(preset.title||'')+'">'+
    '<label>內容</label><textarea id="d-content" placeholder="'+(preset.contentHint||'工作說明')+'">'+escHtml(preset.content||'')+'</textarea>'+
    dailyDescImagesFieldHtml([])+
    '<label>完成期限</label><input id="d-due" type="date" value="'+dailyTodayStr()+'">'+
    '<label>優先級</label>'+prioritySelectHtml('中')+
    '<label>適用單位（可多選）</label><div class="card" style="padding:10px">'+unitChecksHtml(defaultUnits)+'</div>'+
    '<label>指定人員（可選，含員工／主管／經理）</label><div id="d-staff-box" class="card" style="padding:10px;max-height:180px;overflow:auto">'+staffChecksHtml(defaultUnits)+'</div>'+
    '<p style="font-size:12px;color:#888;margin-top:4px">不選＝該單位任何人可完成；有選則只有指定人員可剔選（管理層仍可操作）。</p>'+
    '<label style="display:flex;align-items:center;gap:8px;margin-top:12px"><input type="checkbox" id="d-require-attach"> 完成時需要上傳附件</label>'+
    '<p style="font-size:12px;color:#888;margin-top:4px">勾選後，員工剔選完成前必須先上傳至少 1 個附件（格式不限）。</p>'+
    '<div class="actions"><button class="btn gray sm" onclick="closeModal()">取消</button><button class="btn sm" onclick="dailySubmitAdhoc()">建立</button></div>'
  );
}
function resolveAdhocNotifyRecipients(units, assigneeIds){
  var me = currentUser ? String(currentUser.id) : '';
  var ids = [];
  if(assigneeIds && assigneeIds.length){
    ids = assigneeIds.map(String);
  } else {
    ids = listDailyStaffForUnits(units).map(function(u){ return String(u.id); });
  }
  return [...new Set(ids)].filter(function(id){ return id && id!==me; });
}
async function notifyAdhocWorkCreated(workMeta){
  if(!apiEnabled || !authToken || !currentUser) return;
  var recipientIds = resolveAdhocNotifyRecipients(workMeta.units||[], workMeta.assigneeIds||[]);
  if(!recipientIds.length) return;
  var priMap = { '高':'緊急', '中':'重要', '低':'一般' };
  var priority = priMap[workMeta.priority] || '重要';
  var title = '突發任務：'+(workMeta.title||'');
  var body = '你有新的突發任務需要處理。\n\n'
    +'標題：'+(workMeta.title||'')+'\n'
    +'單位：'+(workMeta.units||[]).join('、')+'\n'
    +'期限：'+(workMeta.dueDate||'')+'\n'
    +'優先級：'+(workMeta.priority||'')+'\n'
    +(workMeta.requireAttachment?'完成時需要上傳附件。\n':'')
    +'\n'+(workMeta.content||'');
  var summary = '突發任務｜'+(workMeta.units||[]).join('、')+'｜期限 '+(workMeta.dueDate||'');
  var attachments = [];
  var desc = Array.isArray(workMeta.descImages) ? workMeta.descImages : [];
  for(var i=0;i<desc.length;i++){
    var f = desc[i];
    if(!f) continue;
    attachments.push({
      name: f.name || ('說明圖'+(i+1)),
      driveFileId: f.driveFileId || f.id || f.fileId || undefined,
      dataUrl: f.dataUrl,
      mimeType: f.mimeType,
      by: f.by,
      time: f.time
    });
  }
  try{
    await apiFetch('/api/notifications', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({
        cat: priority==='緊急' ? 'urgent' : 'general',
        category: '突發任務',
        priority: priority,
        title: title,
        summary: summary,
        content: body,
        contentSegments: [body],
        attachments: attachments,
        recipientIds: recipientIds,
        recipientDesc: workMeta.assigneeIds && workMeta.assigneeIds.length
          ? ('指定員工 '+recipientIds.length+' 人')
          : ('單位：'+(workMeta.units||[]).join('、')),
        startDate: dailyTodayStr(),
        endDate: workMeta.dueDate || dailyTodayStr(),
        pinned: priority==='緊急',
        systemSource: true,
        cta: {
          mod: 'daily',
          view: 'dailyToday',
          unit: (workMeta.units&&workMeta.units[0])||'',
          label: '前往今日工作'
        }
      })
    });
    await loadNotifications();
    refreshMailboxUi();
  }catch(e){
    console.warn('notify adhoc', e);
  }
}
async function dailySubmitAdhoc(){
  var title=(document.getElementById('d-title').value||'').trim();
  var content=document.getElementById('d-content').value||'';
  var due=document.getElementById('d-due').value||dailyTodayStr();
  var priority=document.getElementById('d-priority').value;
  var requireAttachment=!!(document.getElementById('d-require-attach')||{}).checked;
  var units=[].slice.call(document.querySelectorAll('#modal-content .d-unit:checked')).map(function(x){return x.value;});
  var assigneeIds=[].slice.call(document.querySelectorAll('#modal-content .d-staff:checked')).map(function(x){return x.value;});
  if(!title||!units.length) return alert2('請輸入標題並選擇至少一個單位。');
  if(!requireCloud('建立突發工作')) return;
  var descImages=[];
  try{
    descImages=await dailyUploadDescImagesFromInput([]);
  }catch(e){
    var msg=e&&e.message?e.message:String(e);
    if(String(msg).indexOf('不是允許的圖片格式')>=0) return alert2(msg);
    return;
  }
  if(!createAdhocWork({title:title,content:content,dueDate:due,priority:priority,units:units,assigneeIds:assigneeIds,requireAttachment:requireAttachment,descImages:descImages},currentUser)){
    return alert2('建立失敗：請確認所選員工屬於已勾選的單位。');
  }
  closeModal();
  try{
    await flushCloudSaves();
    await notifyAdhocWorkCreated({ title:title, content:content, dueDate:due, priority:priority, units:units, assigneeIds:assigneeIds, requireAttachment:requireAttachment, descImages:descImages });
    render();
  }catch(e){
    render();
    alert2('工作已保存在本機，但雲端同步失敗：'+(e&&e.message?e.message:e)+'。請查看頂欄狀態；暫勿關閉分頁，稍後會自動重試。');
  }
}
function dailyCreateRecurring(){
  if(!dailyCanManage(currentUser)) return alert2('只有管理層可以建立恆常任務。');
  if(!requireCloud('建立恆常任務')) return;
  var defaultUnits=STORE_UNITS.slice();
  showModal(
    '<h3>🔁 建立恆常任務</h3>'+
    '<label>標題</label><input id="d-title" type="text" placeholder="輸入工作標題">'+
    '<label>內容</label><textarea id="d-content" placeholder="工作說明"></textarea>'+
    dailyDescImagesFieldHtml([])+
    '<label>優先級</label>'+prioritySelectHtml('中')+
    '<label>適用單位（可多選）</label><div class="card" style="padding:10px">'+unitChecksHtml(defaultUnits)+'</div>'+
    '<label>指定人員（可選，含員工／主管／經理）</label><div id="d-staff-box" class="card" style="padding:10px;max-height:180px;overflow:auto">'+staffChecksHtml(defaultUnits)+'</div>'+
    '<p style="font-size:12px;color:#888;margin-top:4px">不選＝該單位任何人可完成；有選則只有指定人員可剔選。</p>'+
    '<label style="display:flex;align-items:center;gap:8px;margin-top:12px"><input type="checkbox" id="d-require-attach"> 完成時需要上傳附件</label>'+
    '<p style="font-size:12px;color:#888;margin-top:4px">勾選後，員工剔選完成前必須先上傳至少 1 個附件（格式不限）。</p>'+
    '<div class="actions"><button class="btn gray sm" onclick="closeModal()">取消</button><button class="btn sm" onclick="dailySubmitRecurring()">建立</button></div>'
  );
}
async function dailySubmitRecurring(){
  var title=(document.getElementById('d-title').value||'').trim();
  var content=document.getElementById('d-content').value||'';
  var priority=document.getElementById('d-priority').value;
  var requireAttachment=!!(document.getElementById('d-require-attach')||{}).checked;
  var units=[].slice.call(document.querySelectorAll('#modal-content .d-unit:checked')).map(function(x){return x.value;});
  var assigneeIds=[].slice.call(document.querySelectorAll('#modal-content .d-staff:checked')).map(function(x){return x.value;});
  if(!title||!units.length) return alert2('請輸入標題並選擇至少一個單位。');
  if(!requireCloud('建立恆常任務')) return;
  var descImages=[];
  try{
    descImages=await dailyUploadDescImagesFromInput([]);
  }catch(e){
    var msg=e&&e.message?e.message:String(e);
    if(String(msg).indexOf('不是允許的圖片格式')>=0) return alert2(msg);
    return;
  }
  createRecurringTemplate({title:title,content:content,priority:priority,units:units,assigneeIds:assigneeIds,requireAttachment:requireAttachment,descImages:descImages},currentUser);
  closeModal();
  try{
    await flushCloudSaves();
    render();
  }catch(e){
    render();
    alert2('恆常任務已保存在本機，但雲端同步失敗：'+(e&&e.message?e.message:e)+'。請查看頂欄狀態；暫勿關閉分頁，稍後會自動重試。');
  }
}
function dailyEditWork(id){
  var w=loadDailyState().works.find(function(x){return x.id===id;});
  if(!w) return;
  if(!dailyCanAdminAdhoc(w,currentUser)) return alert2('只有管理層或建立人可以編輯此工作。');
  showModal(
    '<h3>✏️ 編輯工作</h3>'+
    '<label>標題</label><input id="d-title" type="text" value="'+dailyEsc(w.title)+'">'+
    '<label>內容</label><textarea id="d-content">'+dailyEsc(w.content)+'</textarea>'+
    '<label>完成期限</label><input id="d-due" type="date" value="'+dailyEsc(w.dueDate)+'">'+
    '<label>優先級</label>'+prioritySelectHtml(w.priority)+
    '<div class="actions"><button class="btn gray sm" onclick="closeModal()">取消</button><button class="btn sm" data-call="dailySubmitEditWork" data-arg0="'+escHtml(String(id))+'">儲存</button></div>'
  );
}
function dailySubmitEditWork(id){
  editWorkFields(id,{
    title:document.getElementById('d-title').value,
    content:document.getElementById('d-content').value,
    dueDate:document.getElementById('d-due').value,
    priority:document.getElementById('d-priority').value
  },currentUser);
  closeModal(); render();
}
function dailyEditTemplate(id){
  if(!dailyCanManage(currentUser)) return;
  var t=loadDailyState().recurringTemplates.find(function(x){return x.id===id;});
  if(!t) return;
  showModal(
    '<h3>✏️ 編輯恆常任務</h3>'+
    '<label>標題</label><input id="d-title" type="text" value="'+dailyEsc(t.title)+'">'+
    '<label>內容</label><textarea id="d-content">'+dailyEsc(t.content||'')+'</textarea>'+
    dailyDescImagesFieldHtml(t.descImages||[])+
    '<label>優先級</label>'+prioritySelectHtml(t.priority||'中')+
    '<label>適用單位</label><div class="card" style="padding:10px">'+unitChecksHtml(t.units||[])+'</div>'+
    '<label>指定人員（可選，含員工／主管／經理）</label><div id="d-staff-box" class="card" style="padding:10px;max-height:180px;overflow:auto">'+staffChecksHtml(t.units||[], t.assigneeIds||[])+'</div>'+
    '<p style="font-size:12px;color:#888;margin-top:4px">變更會同步到今日尚未完成的實例；已完成工作不受影響。</p>'+
    '<label style="display:flex;align-items:center;gap:8px;margin-top:12px"><input type="checkbox" id="d-require-attach" '+(t.requireAttachment?'checked':'')+'> 完成時需要上傳附件</label>'+
    '<div class="actions"><button class="btn gray sm" onclick="closeModal()">取消</button><button class="btn sm" data-call="dailySubmitEditTemplate" data-arg0="'+escHtml(String(id))+'">儲存</button></div>'
  );
}
async function dailySubmitEditTemplate(id){
  var units=[].slice.call(document.querySelectorAll('#modal-content .d-unit:checked')).map(function(x){return x.value;});
  var assigneeIds=[].slice.call(document.querySelectorAll('#modal-content .d-staff:checked')).map(function(x){return x.value;});
  var t=loadDailyState().recurringTemplates.find(function(x){return x.id===id;});
  var descImages=[];
  try{
    descImages=await dailyUploadDescImagesFromInput((t&&t.descImages)||[]);
  }catch(e){
    var msg=e&&e.message?e.message:String(e);
    if(String(msg).indexOf('不是允許的圖片格式')>=0) return alert2(msg);
    return;
  }
  editTemplate(id,{
    title:document.getElementById('d-title').value,
    content:document.getElementById('d-content').value,
    priority:document.getElementById('d-priority').value,
    units:units,
    assigneeIds:assigneeIds,
    requireAttachment:!!(document.getElementById('d-require-attach')||{}).checked,
    descImages:descImages
  },currentUser);
  closeModal();
  try{
    await flushCloudSaves();
  }catch(_e){}
  render();
}
function dailyToggleTemplate(id,active){
  setTemplateActive(id,active,currentUser);
  render();
}
function dailyIsImageFile(f,name){
  var mime=String((f&&f.mimeType)||'').toLowerCase();
  if(mime.indexOf('image/')===0) return true;
  return /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(String(name||''));
}
function dailyIsPdfFile(f,name){
  var mime=String((f&&f.mimeType)||'').toLowerCase();
  if(mime==='application/pdf') return true;
  return /\.pdf$/i.test(String(name||''));
}
function dailyIsVideoFile(f,name){
  if(typeof isVideoFile==='function' && isVideoFile(f)) return true;
  return /\.(mp4|webm|ogg|mov|m4v|mkv)$/i.test(String(name||(f&&f.name)||''));
}
function dailyShowAttachPreview(f, opts){
  opts=opts||{};
  f=ensureFilePayload(f);
  var name=(f&&f.name)?f.name:'附件';
  var href=fileHref(f);
  if(!href || href==='#'){ alert2('無法開啟此附件。'); return; }
  var safeHref=String(href).replace(/"/g,'&quot;');
  var body='';
  if(dailyIsImageFile(f,name)){
    body='<div style="text-align:center;background:#f5f7fa;border-radius:8px;padding:10px">'+
      '<img src="'+safeHref+'" alt="'+dailyEsc(name)+'" style="max-width:100%;max-height:70vh;object-fit:contain;border-radius:4px">'+
      '</div>';
  }else if(dailyIsPdfFile(f,name)){
    body='<iframe src="'+safeHref+'" title="'+dailyEsc(name)+'" style="width:100%;height:70vh;border:1px solid #e0e5ec;border-radius:8px;background:#fafafa"></iframe>';
  }else if(dailyIsVideoFile(f,name)){
    body='<video src="'+safeHref+'" controls playsinline autoplay preload="metadata" style="width:100%;max-height:70vh;background:#000;border-radius:8px"></video>';
  }else{
    body='<p style="font-size:14px;color:#555;line-height:1.6">此檔案類型無法在彈窗內直接預覽，請用下方按鈕開啟。</p>'+
      '<p style="margin-top:8px"><a class="file-link" href="'+safeHref+'" target="_blank" rel="noopener">在新分頁開啟／下載</a></p>';
  }
  var deleteBtn='';
  if(opts.canDelete && opts.workId!=null && opts.idx!=null && opts.kind){
    deleteBtn='<button type="button" class="btn red sm" data-call="dailyDeletePreviewAttach" data-arg0="'+escHtml(String(opts.workId))+'" data-arg1="'+escHtml(String(opts.idx))+'" data-arg2="'+escHtml(String(opts.kind))+'">刪除</button>';
  }
  var el=document.getElementById('modal-content');
  if(el) el.classList.add('modal-wide');
  showModal(
    '<h3>📎 '+dailyEsc(name)+'</h3>'+body+
    '<div class="actions">'+
      '<a class="btn gray sm" href="'+safeHref+'" target="_blank" rel="noopener" style="text-decoration:none;display:inline-flex;align-items:center">新分頁開啟</a>'+
      deleteBtn+
      '<button type="button" class="btn sm" onclick="closeModal()">關閉</button>'+
    '</div>'
  );
}
function dailyCanDeleteWorkAttach(w,user){
  user=user||currentUser;
  if(!w||!user||w.status==='cancelled') return false;
  return canTickWork(w,user) || dailyCanManage(user);
}
function dailyDeletePreviewAttach(workId,idx,kind){
  kind=kind||'attachments';
  var s=loadDailyState();
  var w=s.works.find(function(x){ return x.id===workId; });
  if(!w){ alert2('找不到此工作。'); return; }
  if(!dailyCanDeleteWorkAttach(w,currentUser)){
    alert2('你沒有權限刪除此附件。');
    return;
  }
  var arr=kind==='descImages' ? w.descImages : w.attachments;
  if(!Array.isArray(arr) || arr[idx]==null){
    alert2('找不到此附件。');
    return;
  }
  var fname=(arr[idx]&&arr[idx].name)?arr[idx].name:'附件';
  if(!confirm('確定刪除「'+fname+'」？此操作無法復原。')) return;
  arr.splice(idx,1);
  if(kind==='descImages') w.descImages=arr;
  else w.attachments=arr;
  w.updatedAt=dailyNowStr();
  saveDailyState(s);
  addDailyOpLog(kind==='descImages'?'刪除說明圖':'刪除附件', w.unit+'｜'+w.title+'｜'+fname);
  closeModal();
  if(typeof flushCloudSaves==='function'){
    flushCloudSaves().then(function(){ render(); }).catch(function(){ render(); });
  }else{
    render();
  }
}
function dailyPreviewAttach(workId,idx){
  var w=loadDailyState().works.find(function(x){ return x.id===workId; });
  if(!w||!Array.isArray(w.attachments)||w.attachments[idx]==null){
    alert2('找不到此附件。');
    return;
  }
  dailyShowAttachPreview(w.attachments[idx], {
    workId:workId,
    idx:idx,
    kind:'attachments',
    canDelete:dailyCanDeleteWorkAttach(w,currentUser)
  });
}
function dailyDownloadAttach(workId,idx){
  dailyPreviewAttach(workId,idx);
}
function dailyFileViewHtml(f,workId,idx){
  f=ensureFilePayload(f);
  var name=f&&f.name?f.name:'附件';
  if(f&&f.omitted){
    return '<span style="color:#c62828;margin:2px 8px 2px 0;display:inline-block;word-break:break-all">📎 '+dailyEsc(name)+'（未同步，請重新上傳）</span>';
  }
  var href=fileHref(f);
  if(!href || href==='#'){
    return '<span style="color:#999;margin:2px 8px 2px 0;display:inline-block;word-break:break-all">📎 '+dailyEsc(name)+'</span>';
  }
  if(workId!=null && idx!=null && idx!==''){
    return '<a class="file-link" href="#" style="word-break:break-all;white-space:normal" data-call="dailyPreviewAttach" data-arg0="'+escHtml(String(workId))+'" data-arg1="'+escHtml(String(idx))+'" title="點擊在彈窗檢視">📎 '+dailyEsc(name)+'</a>';
  }
  // 無工作上下文時仍開彈窗（暫存檔案物件）
  if(!window._dailyPreviewFiles) window._dailyPreviewFiles={};
  var key='p'+Date.now()+'_'+Math.random().toString(36).slice(2,8);
  window._dailyPreviewFiles[key]=f;
  return '<a class="file-link" href="#" style="word-break:break-all;white-space:normal" data-call="dailyPreviewAttachCached" data-arg0="'+escHtml(key)+'" title="點擊在彈窗檢視">📎 '+dailyEsc(name)+'</a>';
}
function dailyPreviewAttachCached(key){
  var f=window._dailyPreviewFiles && window._dailyPreviewFiles[key];
  if(!f){ alert2('找不到此附件。'); return; }
  dailyShowAttachPreview(f);
}
function dailyPreviewDescImage(workId,idx){
  var w=loadDailyState().works.find(function(x){ return x.id===workId; });
  if(!w||!Array.isArray(w.descImages)||w.descImages[idx]==null){
    alert2('找不到此說明圖。');
    return;
  }
  dailyShowAttachPreview(w.descImages[idx], {
    workId:workId,
    idx:idx,
    kind:'descImages',
    canDelete:dailyCanManage(currentUser)
  });
}
function dailyDescImagesHtml(w){
  var imgs=Array.isArray(w&&w.descImages)?w.descImages:[];
  if(!imgs.length) return '';
  return '<div style="margin-top:4px;font-size:12px;line-height:1.8">'+
    '<span style="color:#546e7a;margin-right:6px">說明圖：</span>'+
    imgs.map(function(f,i){
      f=ensureFilePayload(f);
      var name=f&&f.name?f.name:('圖'+(i+1));
      var href=fileHref(f);
      if(!href||href==='#'){
        return '<span style="color:#999;margin:2px 8px 2px 0;display:inline-block">🖼 '+dailyEsc(name)+'</span>';
      }
      return '<a class="file-link" href="#" data-call="dailyPreviewDescImage" data-arg0="'+escHtml(String(w.id))+'" data-arg1="'+escHtml(String(i))+'" title="點擊在彈窗檢視">🖼 '+dailyEsc(name)+'</a>';
    }).join(' ')+
    '</div>';
}
function dailyAttachHtml(w,user,readonly){
  var files=Array.isArray(w.attachments)?w.attachments:[];
  var can=canTickWork(w,user);
  var bits=[];
  var desc=dailyDescImagesHtml(w);
  if(desc) bits.push(desc);
  if(w.requireAttachment){
    bits.push('<span class="tag" style="background:#fff3e0;color:#e65100">需附件</span>');
  }
  if(files.length){
    bits.push('<div style="margin-top:4px;font-size:12px;line-height:1.8"><span style="color:#546e7a;margin-right:6px">完成附件：</span>'+files.map(function(f,i){
      return dailyFileViewHtml(f, w.id, i);
    }).join(' ')+'</div>');
  }else if(w.status==='done'){
    bits.push('<div style="font-size:11px;color:#aaa;margin-top:2px">無完成附件</div>');
  }
  if(!readonly&&can&&w.status==='done'){
    bits.push('<div style="margin-top:4px"><button type="button" class="btn gray sm" data-call="dailyAskAddFiles" data-arg0="'+escHtml(String(w.id))+'">補傳附件</button></div>');
  }
  return bits.length?'<div style="margin-top:6px">'+bits.join('')+'</div>':'';
}
function dailyWorkRows(list,user,opts){
  opts=opts||{};
  var readonly=!!opts.readonly;
  var mirrors=opts.mirrors||[];
  var pinAdhoc=opts.pinAdhoc!==false; // 今日工作等：突發置頂
  var showCreated=!!opts.showCreatedDate;
  if(!list.length&&!mirrors.length) return '<p style="color:#888">沒有工作。</p>';
  var showAdmin=dailyCanManage(user)&&!readonly;
  var sorted=(list||[]).slice();
  if(pinAdhoc){
    sorted.sort(function(a,b){
      var aa=a&&a.kind==='adhoc'?0:1;
      var bb=b&&b.kind==='adhoc'?0:1;
      if(aa!==bb) return aa-bb;
      return 0;
    });
  }
  var body=sorted.map(function(w){
      var can=canTickWork(w,user);
      var isAdhoc=w.kind==='adhoc';
      var isSettlement=w.kind==='settlement';
      var tick='';
      if(!readonly){
        if(isSettlement){
          tick=w.status==='done'
            ?'<input type="checkbox" checked disabled title="請經 POS「每日結算」解除鎖定">'
            :'<input type="checkbox" disabled title="請經 POS「每日結算」提交">';
        }else if(w.status==='done'){
          tick=can
            ?'<input type="checkbox" checked onchange="dailyToggle(\''+w.id+'\',this)" title="再點一下可取消完成">'
            :'<input type="checkbox" checked disabled title="已完成（不可操作其他單位）">';
        }else{
          tick=can
            ?'<input type="checkbox" onchange="dailyToggle(\''+w.id+'\',this)" title="剔選完成">'
            :'<input type="checkbox" disabled title="不可操作">';
        }
      }
      var doneInfo=w.status==='done'
        ? dailyEsc(w.completedByName||'—')+'<div style="font-size:11px;color:#888">'+dailyEsc(w.completedAt||'')+'</div>'
        : '—';
      var admin='';
      if(showAdmin){
        admin='<button class="btn gray sm" data-call="dailyEditWork" data-arg0="'+escHtml(String(w.id))+'">編輯</button> ';
        if(w.status==='done' && !isSettlement) admin+='<button class="btn warn sm" data-call="dailyReopen" data-arg0="'+escHtml(String(w.id))+'">重開</button> ';
        if(isSettlement) admin+='<button class="btn sm" data-call="go" data-arg0="posSettlement">去日結</button> ';
        if(w.kind!=='settlement'&&w.status!=='cancelled') admin+='<button class="btn red sm" data-call="dailyCancelWork" data-arg0="'+escHtml(String(w.id))+'">取消</button>';
      }
      var postponeBtn='';
      if(!readonly && !isSettlement && w.status==='open' && can){
        postponeBtn='<button type="button" class="btn warn sm" data-call="dailyAskPostpone" data-arg0="'+escHtml(String(w.id))+'" title="延期後會離開今日清單">延期</button> ';
      }
      var subColor=isAdhoc?'#e53935':'#777';
      var assignColor=isAdhoc?'#c62828':'#666';
      var postponeHint=w.lastPostpone
        ?('<div style="font-size:11px;color:#ef6c00;margin-top:4px">曾延期至 '+dailyEsc(w.lastPostpone.toDue||'')
          +'（'+dailyEsc(w.lastPostpone.byName||'')+(w.lastPostpone.at?'｜'+dailyEsc(w.lastPostpone.at):'')+'）</div>')
        :'';
      return '<tr class="'+(isAdhoc?'daily-adhoc-row':'')+'"'+(isAdhoc?' style="color:#c62828"':'')+'>'+
        (readonly?'':'<td>'+tick+'</td>')+
        '<td><b'+(isAdhoc?' style="color:#c62828"':'')+'>'+dailyEsc(w.title)+'</b>'+(w.content?'<div style="font-size:12px;color:'+subColor+';margin-top:2px;white-space:pre-wrap">'+dailyEsc(w.content)+'</div>':'')+
          (isAdhoc?'<div style="font-size:11px;color:'+assignColor+';margin-top:4px">指派：'+dailyEsc(workAssigneesLabel(w))+'</div>':'')+
          postponeHint+
          dailyAttachHtml(w,user,readonly)+'</td>'+
        '<td>'+dailyEsc(w.unit)+'</td><td>'+dailyKindTag(w)+'</td><td>'+priorityTag(w.priority)+'</td>'+
        (showCreated?'<td style="white-space:nowrap;font-size:12px">'+dailyEsc(workCreatedDate(w)||'—')+'</td>':'')+
        '<td>'+dailyEsc(w.dueDate||'—')+'</td><td>'+dailyStatusTag(w)+'</td><td>'+doneInfo+'</td>'+
        ((showAdmin||postponeBtn)?'<td><div class="actions-row">'+postponeBtn+admin+'</div></td>':'')+
        '</tr>';
    }).join('');
  body+=mirrors.map(function(t){ return dailyProjectMirrorRow(t,readonly,showCreated); }).join('');
  return '<div class="table-wrap"><table><thead><tr>'+
    (readonly?'':'<th style="width:40px">剔選</th>')+
    '<th>工作</th><th>單位</th><th>類型</th><th>優先</th>'+
    (showCreated?'<th>建立日</th>':'')+
    '<th>期限</th><th>狀態</th><th>完成資訊</th>'+
    ((showAdmin||!readonly)?'<th>操作</th>':'')+
    '</tr></thead><tbody>'+body+'</tbody></table></div>';
}
function dailyProjectMirrorRow(t,readonly,showCreated){
  var submitted=t.status==='待確認';
  var tick='';
  if(!readonly){
    tick=submitted
      ?'<input type="checkbox" checked onchange="dailyToggleProject(\''+t.pid+'\','+t.idx+',this)" title="取消剔選＝撤回提交">'
      :'<input type="checkbox" onchange="dailyToggleProject(\''+t.pid+'\','+t.idx+',this)" title="剔選＝上傳附件並提交確認">';
  }
  var typeLabel=t.type==='rep'?'補貨':'開發';
  var title='['+typeLabel+'] '+t.code+'｜'+t.stage;
  var extra=
    (t.content?'<div style="font-size:12px;color:#777;margin-top:2px;white-space:pre-wrap">'+dailyEsc(t.content)+'</div>':'')+
    '<div style="margin-top:6px" class="actions-row">'+
      '<button type="button" class="btn gray sm" data-call="askContent" data-arg0="'+escHtml(String(t.pid))+'" data-arg1="'+t.idx+'">填寫工作內容</button> '+
      '<button type="button" class="btn sm" data-call="openProject" data-arg0="'+escHtml(String(t.pid))+'" data-arg1="flow">查看項目</button>'+
    '</div>'+
    (t.files&&t.files.length?'<div style="font-size:11px;color:#888;margin-top:4px">已有附件 '+t.files.length+' 個（提交時仍須新上傳）</div>':'');
  return '<tr>'+
    (readonly?'':'<td>'+tick+'</td>')+
    '<td><b>'+dailyEsc(title)+'</b><div style="font-size:12px;color:#777;margin-top:2px">'+dailyEsc(t.pname)+'</div>'+extra+'</td>'+
    '<td>—</td><td>'+typeTag(t.type)+'</td><td>—</td>'+
    (showCreated?'<td>—</td>':'')+
    '<td>'+dailyEsc(t.deadline||'—')+'</td><td>'+stTag(t.status)+'</td><td>—</td>'+
    (readonly?'':'<td></td>')+
    '</tr>';
}
function dailyToggleProject(pid,idx,el){
  if(isManager()){ el.checked=!el.checked; alert2('一般管理層不可推進階段。'); return; }
  if(!isPersonal()&&!isAdmin()){ el.checked=!el.checked; return; }
  var p=projects.find(function(x){ return x.id===pid; });
  if(!p||!p.stages[idx]){ el.checked=!el.checked; return; }
  var s=p.stages[idx];
  if(!isStageHandler(s,currentUser.id)&&!isAdmin()){ el.checked=!el.checked; alert2('此階段不是你的待辦。'); return; }
  if(el.checked){
    el.checked=false;
    dailyAskProjectSubmit(pid,idx);
    return;
  }
  el.checked=true;
  showModal(
    '<h3>撤回提交？</h3>'+
    '<p style="font-size:14px">將「'+dailyEsc(p.code)+'｜'+dailyEsc(s.name)+'」由待確認撤回為進行中。</p>'+
    '<div class="actions"><button class="btn gray sm" onclick="closeModal()">返回</button>'+
    '<button class="btn red sm" data-call="dailyConfirmProjectWithdraw" data-arg0="'+escHtml(String(pid))+'" data-arg1="'+idx+'">確認撤回</button></div>'
  );
}
function dailyAskProjectSubmit(pid,idx){
  var p=projects.find(function(x){ return x.id===pid; });
  if(!p||!p.stages[idx]) return;
  var s=p.stages[idx];
  clearModalUploadDraft();
  showModal(
    '<h3>上傳附件後提交確認</h3>'+
    '<p style="font-size:13px;color:#555">「'+dailyEsc(p.code)+'｜'+dailyEsc(s.name)+'」提交前必須<strong>新上傳</strong>至少 1 個附件（格式不限）。可多次添加，確認前可刪除。</p>'+
    modalUploadPickerHtml()+
    '<div class="actions"><button class="btn gray sm" onclick="closeModal()">取消</button>'+
    '<button class="btn sm" data-call="dailySubmitProject" data-arg0="'+escHtml(String(pid))+'" data-arg1="'+idx+'">上傳並提交</button></div>'
  );
}
async function dailySubmitProject(pid,idx){
  if(isManager()) return alert2('一般管理層不可推進階段。');
  var p=projects.find(function(x){ return x.id===pid; });
  if(!p||!p.stages[idx]) return;
  var s=p.stages[idx];
  if(!isStageHandler(s,currentUser.id)&&!isAdmin()) return alert2('此階段不是你的待辦。');
  if(!modalUploadDraftFiles.length) return alert2('請至少選擇 1 個附件。');
  try{
    var list=modalUploadDraftFiles.slice();
    var uploaded=await cloudUploadFiles(list, { title:'上傳附件後提交' });
    for(var i=0;i<uploaded.length;i++){
      var up=uploaded[i];
      var f=list[i];
      s.files.forEach(function(x){ x.latest=false; });
      var ver='V'+(s.files.length+1);
      s.files.push({name:up.name||f.name, by:currentUser.id, time:nowStr(), ver:ver, latest:true, dataUrl:up.dataUrl, driveFileId:up.driveFileId, mimeType:up.mimeType});
      addProjLog(p,'上載文件', s.name+'｜'+(up.name||f.name)+'（'+ver+'）');
    }
  }catch(_e){ return; }
  clearModalUploadDraft();
  if(['未開始','待處理'].includes(s.status)){
    s.status='進行中';
    addProjLog(p,'開始處理', s.name+' → 進行中');
  }
  if(['進行中','需要修改'].includes(s.status)){
    s.status='待確認';
    s.returnReason='';
    addProjLog(p,'提交確認', s.name+' → 待確認');
  }else if(s.status!=='待確認'){
    return alert2('目前狀態無法提交確認：'+s.status);
  }
  closeModal(); render();
}
function dailyConfirmProjectWithdraw(pid,idx){
  if(isManager()){ closeModal(); return alert2('一般管理層不可推進階段。'); }
  var p=projects.find(function(x){ return x.id===pid; });
  if(!p||!p.stages[idx]){ closeModal(); return; }
  var s=p.stages[idx];
  if(!isStageHandler(s,currentUser.id)&&!isAdmin()){ closeModal(); return alert2('此階段不是你的待辦。'); }
  if(s.status!=='待確認'){ closeModal(); render(); return; }
  s.status='進行中';
  addProjLog(p,'撤回提交', s.name+'｜待確認 → 進行中');
  closeModal(); render();
}
function vDailyToday(user){
  ensureDailySeed();
  var list=getTodayWorksForUser(user);
  var mirrors=dailyCanManage(user)?[]:getProjectTodosForUser(user);
  var done=list.filter(function(w){return w.status==='done';}).length;
  var overdue=list.filter(isOverdue).length;
  var ws = typeof getWorkingStore==='function' ? getWorkingStore() : '';
  var filter = ws
    ? '<span class="tag dept">所屬門市：'+dailyEsc(ws)+'（頂欄可切換）</span>'
    : '<span class="tag dept">所屬門市：—</span>';
  return '<div class="card"><h2>🗓️ 今日工作｜'+dailyEsc(todayStr())+'</h2>'+
    '<div class="stats">'+
    '<div class="stat"><div class="num">'+list.length+'</div><div class="lbl">門市工作</div></div>'+
    '<div class="stat"><div class="num green">'+done+'</div><div class="lbl">已完成</div></div>'+
    '<div class="stat"><div class="num orange">'+(list.length-done)+'</div><div class="lbl">未完成</div></div>'+
    '<div class="stat"><div class="num red">'+overdue+'</div><div class="lbl">逾期</div></div>'+
    (mirrors.length?'<div class="stat"><div class="num blue">'+mirrors.length+'</div><div class="lbl">項目待辦</div></div>':'')+
    '</div><div class="filters" style="margin-top:12px">'+filter+'</div>'+
    (mirrors.length?'<p style="font-size:12px;color:#888;margin-top:8px">項目待辦（開發／補貨）顯示於下方清單，不計入上方門市完成統計。</p>':'')+
    '</div>'+
    '<div class="card"><h3>工作清單（剔選完成）</h3>'
    +'<p style="font-size:12px;color:#c62828;margin:0 0 8px">突發任務以紅色置頂顯示。</p>'
    +dailyWorkRows(list,user,{mirrors:mirrors,pinAdhoc:true})+'</div>';
}
function vDailyProgress(user){
  ensureDailySeed();
  var progress=getUnitProgress();
  var cards=STORE_UNITS.map(function(unit){
    var p=progress[unit];
    return '<div class="card" style="cursor:pointer" data-call="openDailyUnit" data-arg0="'+escHtml(String(unit))+'">'+
      '<h3>'+unit+'</h3>'+
      '<div class="stats">'+
      '<div class="stat"><div class="num">'+p.total+'</div><div class="lbl">總數</div></div>'+
      '<div class="stat"><div class="num green">'+p.done+'</div><div class="lbl">已完成</div></div>'+
      '<div class="stat"><div class="num orange">'+p.open+'</div><div class="lbl">未完成</div></div>'+
      '<div class="stat"><div class="num red">'+p.overdue+'</div><div class="lbl">逾期</div></div>'+
      '<div class="stat"><div class="num blue">'+p.pct+'%</div><div class="lbl">完成率</div></div>'+
      '</div><p style="margin-top:8px;font-size:12px;color:#888">點擊查看唯讀明細</p></div>';
  }).join('');
  return '<div class="card"><h2>📊 各單位進度</h2><p style="color:#666;font-size:13px">個人賬號可查看其他單位，但不可替其他單位剔選。</p></div>'+cards;
}
function vDailyUnit(user){
  ensureDailySeed();
  var unit=dailyProgressUnit||STORE_UNITS[0];
  var p=workCountsForUnit(unit);
  var mine=dailyUserInUnit(user, unit);
  var readonly=!dailyCanManage(user)&&!mine;
  return '<div class="card"><h2>📍 '+dailyEsc(unit)+' 工作明細</h2>'+
    '<div class="stats">'+
    '<div class="stat"><div class="num">'+p.total+'</div><div class="lbl">總數</div></div>'+
    '<div class="stat"><div class="num green">'+p.done+'</div><div class="lbl">已完成</div></div>'+
    '<div class="stat"><div class="num red">'+p.overdue+'</div><div class="lbl">逾期</div></div>'+
    '<div class="stat"><div class="num blue">'+p.pct+'%</div><div class="lbl">完成率</div></div></div>'+
    '<div class="filters" style="margin-top:12px"><button class="btn gray sm" data-call="goDailyView" data-arg0="progress">← 返回進度</button></div>'+
    (readonly?'<div class="info-banner" style="margin-top:10px">🔒 唯讀：非你所屬單位，不可剔選。</div>':'')+
    '</div><div class="card">'+dailyWorkRows(p.items,user,{readonly:readonly})+'</div>';
}
function vDailyNew(user){
  if(!dailyCanCreateAdhoc(user)) return '<div class="card"><h2>➕ 新增突發工作</h2><p>只有全職賬號可以新增突發工作。</p></div>';
  ensureDailySeed();
  var list=loadDailyState().works.filter(function(w){
    return w && w.kind==='adhoc' && w.status!=='cancelled';
  }).sort(function(a,b){
    return String(b.dueDate||'').localeCompare(String(a.dueDate||'')) ||
      String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')) ||
      String(a.title||'').localeCompare(String(b.title||''),'zh-Hant');
  });
  var rows=!list.length
    ?'<p style="color:#888">尚未建立突發工作。按上方按鈕新增後，會顯示於此。</p>'
    :('<div class="table-wrap"><table><thead><tr>'+
      '<th>工作</th><th>單位</th><th>指派</th><th>優先</th><th>期限</th><th>狀態</th><th>完成資訊</th><th>管理</th>'+
      '</tr></thead><tbody>'+
      list.map(function(w){
        var doneInfo=w.status==='done'
          ? dailyEsc(w.completedByName||'—')+'<div style="font-size:11px;color:#888">'+dailyEsc(w.completedAt||'')+'</div>'
          : '—';
        var admin='—';
        if(dailyCanAdminAdhoc(w,user)){
          admin='<button class="btn gray sm" data-call="dailyEditWork" data-arg0="'+escHtml(String(w.id))+'">編輯</button> ';
          if(w.status==='done') admin+='<button class="btn warn sm" data-call="dailyReopen" data-arg0="'+escHtml(String(w.id))+'">重開</button> ';
          admin+='<button class="btn red sm" data-call="dailyCancelWork" data-arg0="'+escHtml(String(w.id))+'">取消</button>';
        }
        var filesHtml=dailyAttachHtml(w,user,false);
        return '<tr>'+
          '<td><b>'+dailyEsc(w.title)+'</b>'+(w.content?'<div style="font-size:12px;color:#777;margin-top:2px;white-space:pre-wrap">'+dailyEsc(w.content)+'</div>':'')+filesHtml+'</td>'+
          '<td>'+dailyEsc(w.unit)+'</td>'+
          '<td style="font-size:12px">'+dailyEsc(workAssigneesLabel(w))+'</td>'+
          '<td>'+priorityTag(w.priority)+'</td>'+
          '<td>'+dailyEsc(w.dueDate||'—')+'</td>'+
          '<td>'+dailyStatusTag(w)+'</td>'+
          '<td>'+doneInfo+'</td>'+
          '<td><div class="actions-row">'+admin+'</div></td>'+
          '</tr>';
      }).join('')+
      '</tbody></table></div>');
  return '<div class="card"><h2>➕ 新增突發工作</h2>'+
    '<p style="color:#666;font-size:13px;margin-bottom:10px">可指定多個單位、員工、期限與優先級；建立後即出現在下方清單，並自建立日起出現在對應單位「今日工作」（直至期限／完成）。說明圖會一併帶入信箱通知。</p>'+
    '<button class="btn" onclick="dailyCreateAdhoc()">🛠️ 建立突發工作</button> '+
    '<button class="btn" onclick="dailyCreateAdhoc({title:\'追交期\',contentHint:\'廠商、原定交期、下次跟進日\'})">📞 追交期</button> '+
    (dailyCanManage(user)?'<button class="btn gray" data-call="goDailyView" data-arg0="recurring">前往恆常任務</button>':'')+'</div>'+
    '<div class="card"><h3>已建立的突發工作（'+list.length+'）</h3>'+rows+'</div>';
}
function askDeleteTemplate(id){
  if(!dailyCanManage(currentUser)) return alert2('只有管理層可以刪除恆常任務。');
  if(!requireCloud('刪除恆常任務')) return;
  var t=loadDailyState().recurringTemplates.find(function(x){return x.id===id;});
  if(!t) return;
  showModal('<h3>刪除恆常任務？</h3>'+
    '<p style="font-size:14px;line-height:1.6">確定刪除「<b>'+dailyEsc(t.title)+'</b>」？<br>'+
    '刪除後<strong>不會再每日出現</strong>於今日工作；尚未完成的相關工作會一併取消。<br>'+
    '若只想暫停，請用「停用」，不要刪除。</p>'+
    '<div class="actions">'+
    '<button class="btn sm gray" onclick="closeModal()">取消</button>'+
    '<button class="btn sm red" data-call="confirmDeleteTemplate" data-arg0="'+escHtml(String(id))+'">確認刪除</button>'+
    '</div>');
}
function confirmDeleteTemplate(id){
  closeModal();
  if(!requireCloud('刪除恆常任務')) return;
  if(!deleteTemplate(id,currentUser)) return alert2('刪除失敗。');
  flushCloudSaves().then(function(){ render(); alert2('已刪除恆常任務。'); }).catch(function(){ render(); alert2('已刪除（雲端同步可能失敗，請查看頂欄狀態）。'); });
}
function vDailyRecurring(user){
  ensureDailySeed();
  var list=loadDailyState().recurringTemplates;
  var rows=!list.length?'<p style="color:#888">暫無恆常任務。請按上方按鈕建立。</p>':
    '<div class="table-wrap"><table><thead><tr><th>任務</th><th>單位</th><th>指定人員</th><th>優先</th><th>附件</th><th>狀態</th>'+(dailyCanManage(user)?'<th>管理</th>':'')+'</tr></thead><tbody>'+
    list.map(function(t){
      var admin=dailyCanManage(user)
        ?('<button class="btn gray sm" data-call="dailyEditTemplate" data-arg0="'+escHtml(String(t.id))+'">編輯</button> '+
          (t.active
            ?'<button class="btn warn sm" data-call="dailyToggleTemplate" data-arg0="'+escHtml(String(t.id))+'" data-arg1="false">停用</button>'
            :'<button class="btn green sm" data-call="dailyToggleTemplate" data-arg0="'+escHtml(String(t.id))+'" data-arg1="true">啟用</button>')+
          ' <button class="btn red sm" data-call="askDeleteTemplate" data-arg0="'+escHtml(String(t.id))+'">刪除</button>')
        :'';
      var assignLabel=(t.assigneeIds&&t.assigneeIds.length)
        ? dailyEsc((t.assigneeNames&&t.assigneeNames.length?t.assigneeNames:t.assigneeIds.map(userName)).join('、'))
        : '<span style="color:#888">整單位</span>';
      return '<tr><td><b>'+dailyEsc(t.title)+'</b>'+(t.content?'<div style="font-size:12px;color:#777">'+dailyEsc(t.content)+'</div>':'')+'</td>'+
        '<td>'+dailyEsc((t.units||[]).join('、'))+'</td><td style="font-size:12px">'+assignLabel+'</td><td>'+priorityTag(t.priority||'中')+'</td>'+
        '<td>'+(t.requireAttachment?'<span class="tag" style="background:#fff3e0;color:#e65100">需上傳</span>':'<span class="tag s-na">否</span>')+'</td>'+
        '<td>'+(t.active?'<span class="tag s-done">啟用</span>':'<span class="tag s-na">停用</span>')+'</td>'+
        (dailyCanManage(user)?'<td><div class="actions-row">'+admin+'</div></td>':'')+'</tr>';
    }).join('')+'</tbody></table></div>';
  return '<div class="card"><h2>🔁 恆常任務</h2>'+
    '<p style="font-size:13px;color:#666;margin:0 0 10px;line-height:1.55">啟用中的恆常任務會<strong>每日</strong>出現在「今日工作」（未完成會跨日延續並標示逾期；完成後隔日再產生新一筆）。'+
    '只有在此列表按<strong>刪除</strong>才會永久停止並取消未完成工作；「停用」僅暫停產生。</p>'+
    (dailyCanManage(user)?'<button class="btn sm" onclick="dailyCreateRecurring()">＋ 建立恆常任務</button>':'')+
    '<div style="margin-top:12px">'+rows+'</div></div>';
}
function vDailyRecords(user){
  ensureDailySeed();
  var s=loadDailyState();
  var uid=dailyUserId(user);
  var list=s.works.filter(function(w){
    return w.status==='done' && w.completedBy===uid;
  }).sort(function(a,b){ return String(b.completedAt||'').localeCompare(String(a.completedAt||'')); });
  var rows=!list.length?'<p style="color:#888">暫無你的完成記錄。</p>':
    '<div class="table-wrap"><table><thead><tr><th>工作</th><th>單位</th><th>類型</th><th>完成時間</th><th>附件</th></tr></thead><tbody>'+
    list.map(function(w){
      var attach=Array.isArray(w.attachments)&&w.attachments.length
        ? w.attachments.map(function(f,i){ return dailyFileViewHtml(f, w.id, i); }).join(' ')
        : '<span style="color:#aaa">—</span>';
      return '<tr><td><b>'+dailyEsc(w.title)+'</b></td><td>'+dailyEsc(w.unit)+'</td><td>'+dailyKindTag(w)+'</td>'+
        '<td style="font-size:12px">'+dailyEsc(w.completedAt||'—')+'</td>'+
        '<td style="font-size:12px;line-height:1.8">'+attach+'</td></tr>';
    }).join('')+'</tbody></table></div>';
  return '<div class="card"><h2>📋 我的完成記錄</h2>'+
    '<p style="color:#666;font-size:13px;margin-bottom:10px">只顯示你本人剔選完成的工作。附件可點擊在彈窗內檢視。</p>'+rows+'</div>';
}
function vDailyHistory(user){
  ensureDailySeed();
  var list=getDailyHistoryWorks();
  var unitOpts=['全部'].concat(STORE_UNITS).map(function(u){
    return '<option value="'+escHtml(u)+'"'+(dailyHistoryUnit===u?' selected':'')+'>'+escHtml(u)+'</option>';
  }).join('');
  var statusOpts=[
    ['全部','全部狀態'],['done','已完成'],['open','未完成（含逾期）'],['cancelled','已取消']
  ].map(function(pair){
    return '<option value="'+pair[0]+'"'+(dailyHistoryStatus===pair[0]?' selected':'')+'>'+pair[1]+'</option>';
  }).join('');
  return '<div class="card">'+
    '<h2>📚 歷史記錄</h2>'+
    '<p style="font-size:13px;color:#666;margin:0 0 10px;line-height:1.55">顯示過往工作（期限早於今天，或已完成／已取消）。可依<strong>建立日</strong>起迄篩選（可只填一邊）。附件可點擊在彈窗內檢視。</p>'+
    '<div class="filters">'+
    '<input type="text" placeholder="搜尋標題／內容／完成人" value="'+escHtml(dailyHistoryKw)+'" onchange="setDailyHistoryKw(this.value)" onkeydown="if(event.key===\'Enter\'){setDailyHistoryKw(this.value)}">'+
    '<select onchange="setDailyHistoryUnit(this.value)">'+unitOpts+'</select>'+
    '<select onchange="setDailyHistoryStatus(this.value)">'+statusOpts+'</select>'+
    '<label style="display:inline-flex;align-items:center;gap:6px;margin:0;font-size:12px;color:#666">建立由'+
      '<input type="date" value="'+escHtml(dailyHistoryFrom)+'" onchange="setDailyHistoryFrom(this.value)" style="width:auto;min-width:140px">'+
    '</label>'+
    '<label style="display:inline-flex;align-items:center;gap:6px;margin:0;font-size:12px;color:#666">至'+
      '<input type="date" value="'+escHtml(dailyHistoryTo)+'" onchange="setDailyHistoryTo(this.value)" style="width:auto;min-width:140px">'+
    '</label>'+
    '</div>'+
    '<p style="font-size:12px;color:#888;margin:8px 0 0">共 '+list.length+' 筆</p>'+
    '</div>'+
    '<div class="card">'+
    (list.length
      ? dailyWorkRows(list,user,{readonly:true,pinAdhoc:false,showCreatedDate:true})
      : '<p style="color:#888">沒有符合條件的歷史記錄。</p>')+
    '</div>';
}
function vDailyOpLogs(user){
  if(!dailyCanManage(user)){
    return '<div class="card"><h2>📜 操作記錄</h2><p>只有管理層可以查看每日工作流程的操作記錄。</p></div>';
  }
  ensureDailySeed();
  var list=(loadDailyState().opLogs||[]).slice();
  var rows=!list.length?'<p style="color:#888">暫無操作記錄。</p>':
    '<div class="table-wrap"><table><thead><tr><th>時間</th><th>操作人員</th><th>操作</th><th>詳情</th></tr></thead><tbody>'+
    list.map(function(l){
      return '<tr><td style="font-size:11px;white-space:nowrap">'+dailyEsc(l.time)+'</td><td>'+dailyEsc(l.user)+'</td><td><b>'+dailyEsc(l.action)+'</b></td><td style="font-size:12px">'+dailyEsc(l.detail||'')+'</td></tr>';
    }).join('')+'</tbody></table></div>';
  return '<div class="card"><h2>📜 每日工作流程｜操作記錄</h2>'+
    '<p style="font-size:13px;color:#666;margin-bottom:10px">只顯示每日工作流程內的操作（完成、建立、編輯、停用等），不含開發及生產／補貨。</p>'+
    rows+'</div>';
}


/* ═══════════ Modal ═══════════ */
let modalCloseOnBackdrop = true;
function showModal(html, opts){
  opts = opts || {};
  modalCloseOnBackdrop = opts.closeOnBackdrop !== false;
  document.getElementById('modal-content').innerHTML=html;
  document.getElementById('modal-bg').classList.remove('hidden');
}
function closeModal(){
  modalCloseOnBackdrop = true;
  var el=document.getElementById('modal-content');
  if(el) el.classList.remove('modal-wide');
  document.getElementById('modal-bg').classList.add('hidden');
  rosterEditState = null;
  leaveApplyState = null;
  try{ clearModalUploadDraft(); }catch(e){}
}
function alert2(msg){ showModal(`<h3>提示</h3><p style="font-size:14px">${msg}</p><div class="actions"><button class="btn sm" onclick="closeModal()">確定</button></div>`); }
document.getElementById('modal-bg').addEventListener('click', e=>{ if(e.target.id==='modal-bg' && modalCloseOnBackdrop) closeModal(); });
document.getElementById('login-pw').addEventListener('keydown', e=>{ if(e.key==='Enter') doLogin(); });
document.addEventListener('keydown', function(e){
  if(e.key==='Escape' && mailboxOpen) closeMailbox();
});
// 建立項目頁初始化階段列表
const _go = go;
go = function(v){
  if(v==='addProject' && !npKeepForm){
    npEditDraftId = null;
    npRepItems = [];
    npDraftFiles = [];
    npCoverDraft = null;
    npDraftHandlers = [];
  }
  npKeepForm = false;
  _go(v);
  if(v==='addProject') setTimeout(function(){
    renderNpStages();
    npRenderCoverPreview();
    npRenderFileList();
    npRenderRepItems();
  }, 0);
};

(async function bootCloud(){
  fillLoginStoreSelect();
  const err = document.getElementById('login-err');
  if(err){
    err.style.display = 'block';
    err.textContent = '正在連接資料儲存（MongoDB）…';
  }
  loadUsersLocal();
  await initCloud();
  ensureAdminUser();
  if(!apiEnabled){
    loadUsersLocal();
    loadNotificationsLocal();
  }
  refreshMailboxUi();
  refreshCloudSyncStatus();
  if(err && !currentUser){
    if(apiEnabled){
      err.style.display = 'block';
      err.style.color = '#2e7d32';
      err.textContent = '已連接 MongoDB 雲端。請登入（帳號存於 users collection）。';
    } else {
      err.style.display = 'block';
      err.style.color = '#c62828';
      err.textContent = '未連接 MongoDB，無法使用正式系統。請在 Railway 設定 MONGODB_URI 後重新整理。';
    }
  } else if(err && currentUser){
    err.style.display = 'none';
  }
  document.addEventListener('visibilitychange', function(){
    if(document.visibilityState==='hidden') flushCloudSaves();
    if(document.visibilityState==='visible') checkAppVersion();
  });
  window.addEventListener('pagehide', function(){ flushCloudSaves(); });
  window.addEventListener('focus', function(){ checkAppVersion(); });
  bindStaticChrome();
  startAppVersionWatcher();
})();

/* ═══════════ 新版本提示／更新系統 ═══════════ */
let clientAppVersion = null;
let appUpdateDismissedFor = null;
let appVersionTimer = null;
const APP_VERSION_POLL_MS = 60 * 1000;

async function fetchAppVersion(){
  const r = await fetch(apiUrl('/api/version'), { cache: 'no-store', credentials: 'include' });
  if(!r.ok) throw new Error('version HTTP '+r.status);
  const text = await r.text();
  if(!text || !String(text).trim()) return {};
  return JSON.parse(text);
}
function showAppUpdateBanner(show){
  const el = document.getElementById('app-update-banner');
  if(!el) return;
  if(show) el.classList.remove('hidden');
  else el.classList.add('hidden');
}
async function checkAppVersion(){
  try{
    const info = await fetchAppVersion();
    const remote = info && info.version ? String(info.version) : '';
    if(!remote) return;
    if(!clientAppVersion){
      clientAppVersion = remote;
      return;
    }
    if(remote === clientAppVersion){
      if(appUpdateDismissedFor === remote) return;
      showAppUpdateBanner(false);
      return;
    }
    if(appUpdateDismissedFor === remote) return;
    showAppUpdateBanner(true);
  }catch(e){
    /* 離線或舊伺服器無此 API 時略過 */
  }
}
function dismissAppUpdate(){
  fetchAppVersion().then(function(info){
    if(info && info.version) appUpdateDismissedFor = String(info.version);
  }).catch(function(){});
  showAppUpdateBanner(false);
}
async function applyAppUpdate(){
  showAppUpdateBanner(false);
  try{ await flushCloudSaves(); }catch(e){}
  // Reload root; bootstrap in index.html loads /app.js?v=<build> so code cache is busted cleanly.
  window.location.replace('/?_v=' + encodeURIComponent(String(Date.now())));
}
function startAppVersionWatcher(){
  checkAppVersion();
  if(appVersionTimer) clearInterval(appVersionTimer);
  appVersionTimer = setInterval(checkAppVersion, APP_VERSION_POLL_MS);
}
