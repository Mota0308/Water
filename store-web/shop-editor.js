const TOKEN_KEY = 'store-web-auth-token-v1';
let pages = [];
let page = null;
let selected = null;
let mediaFolderId = '';
let mediaFolders = [];
let mediaItems = [];

function authHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  const token = localStorage.getItem(TOKEN_KEY) || '';
  if (token) headers.Authorization = 'Bearer ' + token;
  return headers;
}
async function api(path, opts) {
  const res = await fetch(path, Object.assign({ credentials: 'include', headers: authHeaders() }, opts || {}));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '請求失敗');
  return data;
}
function blankFrame() {
  return { id: 'f' + Date.now().toString(36), x: 8, y: 24 + page.frames.length * 20, w: 36, h: 180, kind: 'text', link: '', text: '新框架', bold: false, align: 'left', fontSize: 18, imageUrl: '', slides: [], productIds: [] };
}
function paint(options = {}) {
  const canvas = document.getElementById('canvas');
  canvas.innerHTML = '';
  page.frames.forEach((frame) => {
    const el = document.createElement('div');
    el.className = 'frame' + (selected === frame.id ? ' on' : '');
    el.style.left = frame.x + '%';
    el.style.top = frame.y + 'px';
    el.style.width = frame.w + '%';
    el.style.height = frame.h + 'px';
    const preview = document.createElement('div');
    preview.className = 'preview';
    preview.style.fontWeight = frame.bold ? '700' : '500';
    preview.style.textAlign = frame.align;
    preview.style.fontSize = frame.fontSize + 'px';
    const labels = { image: '圖片', products: '商品目錄', carousel: '輪播', picks: '指定商品', categories: '分類入口' };
    preview.textContent = labels[frame.kind] || (frame.text || '空白');
    const handle = document.createElement('div');
    handle.className = 'handle';
    el.append(preview, handle);
    el.addEventListener('pointerdown', (ev) => startDrag(ev, frame, ev.target === handle));
    canvas.appendChild(el);
  });
  document.getElementById('title').value = page.title;
  document.getElementById('slug').value = page.slug;
  document.getElementById('isHome').checked = !!page.isHome;
  const notice = document.getElementById('notice');
  if (notice && document.activeElement !== notice) notice.value = page.notice || '';
  const sel = document.getElementById('pages');
  sel.innerHTML = pages.map((p) => `<option value="${p.id || ''}">${p.title}${p.isHome ? '（首頁）' : ''}</option>`).join('');
  if (page.id) sel.value = page.id;
  if (!options.keepInspector) renderInspector();
}
function renderInspector() {
  const box = document.getElementById('inspector');
  const frame = page.frames.find((f) => f.id === selected);
  if (!frame) {
    box.innerHTML = '<p>點選畫布上的框架以編輯內容。</p>';
    return;
  }
  box.innerHTML = `
    <label>內容</label>
    <select id="kind">
      <option value="text">文字</option>
      <option value="image">圖片</option>
      <option value="products">商品目錄</option>
      <option value="carousel">輪播</option>
      <option value="picks">指定商品</option>
      <option value="categories">分類入口</option>
      <option value="empty">空白</option>
    </select>
    <label>文字</label>
    <textarea id="text"></textarea>
    <label><input id="bold" type="checkbox" /> 粗體</label>
    <label>對齊</label>
    <select id="align"><option value="left">左</option><option value="center">中</option><option value="right">右</option></select>
    <label>字級</label>
    <input id="fontSize" type="number" min="12" max="64" />
    <label>圖片網址</label>
    <input id="imageUrl" type="text" />
    <label>輪播（每行：圖片網址 | 連結）</label>
    <textarea id="slides"></textarea>
    <label>指定商品（每行一個貨號）</label>
    <textarea id="productIds"></textarea>
    <label>超連結（/shop.html?page=代稱 或 https://）</label>
    <input id="link" type="text" />
    <button id="remove" type="button">刪除此框架</button>
  `;
  box.querySelector('#kind').value = frame.kind;
  box.querySelector('#text').value = frame.text;
  box.querySelector('#bold').checked = frame.bold;
  box.querySelector('#align').value = frame.align;
  box.querySelector('#fontSize').value = frame.fontSize;
  box.querySelector('#imageUrl').value = frame.imageUrl || '';
  box.querySelector('#slides').value = (frame.slides || []).map((s) => s.link ? `${s.imageUrl} | ${s.link}` : s.imageUrl).join('\n');
  box.querySelector('#productIds').value = (frame.productIds || []).join('\n');
  box.querySelector('#link').value = frame.link;
  box.querySelectorAll('input,select,textarea').forEach((el) => {
    el.addEventListener('input', () => {
      frame.kind = box.querySelector('#kind').value;
      frame.text = box.querySelector('#text').value;
      frame.bold = box.querySelector('#bold').checked;
      frame.align = box.querySelector('#align').value;
      frame.fontSize = Number(box.querySelector('#fontSize').value) || 18;
      frame.imageUrl = box.querySelector('#imageUrl').value.trim();
      frame.slides = box.querySelector('#slides').value.split('\n').map((line) => {
        const parts = line.split('|');
        return { imageUrl: (parts[0] || '').trim(), link: (parts[1] || '').trim() };
      }).filter((s) => s.imageUrl);
      frame.productIds = box.querySelector('#productIds').value.split('\n').map((s) => s.trim()).filter(Boolean);
      frame.link = box.querySelector('#link').value.trim();
      paint({ keepInspector: true });
    });
  });
  box.querySelector('#remove').onclick = () => {
    page.frames = page.frames.filter((f) => f.id !== frame.id);
    selected = null;
    paint();
  };
}
function startDrag(ev, frame, resize) {
  ev.preventDefault();
  selected = frame.id;
  const canvas = document.getElementById('canvas').getBoundingClientRect();
  const startX = ev.clientX;
  const startY = ev.clientY;
  const orig = { x: frame.x, y: frame.y, w: frame.w, h: frame.h };
  function move(e) {
    const dx = ((e.clientX - startX) / canvas.width) * 100;
    const dy = e.clientY - startY;
    if (resize) {
      frame.w = Math.max(8, orig.w + dx);
      frame.h = Math.max(48, orig.h + dy);
    } else {
      frame.x = Math.max(0, orig.x + dx);
      frame.y = Math.max(0, orig.y + dy);
    }
    paint({ keepInspector: true });
  }
  function up() {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
  }
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  paint();
}
function readPageFields() {
  page.title = document.getElementById('title').value.trim() || '未命名頁面';
  page.slug = document.getElementById('slug').value.trim().toLowerCase();
  page.isHome = document.getElementById('isHome').checked;
  page.notice = document.getElementById('notice').value.trim();
}
document.getElementById('addFrame').onclick = () => {
  page.frames.push(blankFrame());
  selected = page.frames[page.frames.length - 1].id;
  paint();
};
document.getElementById('addPage').onclick = () => {
  page = { id: '', title: '新頁面', slug: 'page' + Date.now().toString(36).slice(-4), isHome: pages.length === 0, notice: '', frames: [] };
  pages = pages.concat(page);
  selected = null;
  paint();
};
document.getElementById('pages').onchange = () => {
  page = pages.find((p) => p.id === document.getElementById('pages').value) || page;
  selected = null;
  paint();
};
document.getElementById('save').onclick = async () => {
  const msg = document.getElementById('msg');
  readPageFields();
  msg.textContent = '儲存中…';
  try {
    const data = await api('/api/shop/pages', { method: 'POST', body: JSON.stringify(page) });
    const saved = data.page;
    const idx = pages.findIndex((p) => p === page || p.id === saved.id);
    pages[idx < 0 ? pages.length : idx] = saved;
    if (saved.isHome) pages.forEach((p) => { if (p.id !== saved.id) p.isHome = false; });
    page = saved;
    msg.textContent = '已儲存';
    paint();
  } catch (err) {
    msg.textContent = err.message;
  }
};
function applyMediaUrl(url) {
  const frame = page.frames.find((f) => f.id === selected);
  if (!frame) {
    document.getElementById('mediaMsg').textContent = '請先點選一個框架，再選圖片。';
    return;
  }
  if (frame.kind === 'carousel') {
    frame.slides = frame.slides || [];
    frame.slides.push({ imageUrl: url, link: '' });
  } else {
    frame.kind = frame.kind === 'empty' ? 'image' : frame.kind;
    if (frame.kind !== 'image' && frame.kind !== 'text') frame.kind = 'image';
    frame.imageUrl = url;
  }
  document.getElementById('mediaMsg').textContent = '已套用圖片';
  paint();
}
async function loadMedia() {
  const data = await api('/api/shop/media?folderId=' + encodeURIComponent(mediaFolderId));
  mediaFolders = data.folders || [];
  mediaItems = data.items || [];
  const folders = document.getElementById('folders');
  folders.innerHTML = `<button type="button" class="${mediaFolderId === '' ? 'on' : ''}" data-folder="">全部</button>` +
    mediaFolders.map((f) => `<button type="button" class="${mediaFolderId === f.id ? 'on' : ''}" data-folder="${f.id}">${f.name}</button>`).join('');
  const grid = document.getElementById('mediaGrid');
  grid.innerHTML = mediaItems.map((item) => `
    <div class="media-card" data-url="${item.url}" data-id="${item.id}">
      <img alt="" src="${item.url}" />
      <div class="cap"><span>${item.name || '圖片'}</span><button type="button" data-del="${item.id}">刪</button></div>
    </div>
  `).join('') || '<p style="font-size:12px;color:#5c6b80">此資料夾尚無圖片。</p>';
}
document.getElementById('folders').addEventListener('click', async (e) => {
  const folder = e.target?.dataset?.folder;
  if (folder === undefined) return;
  mediaFolderId = folder;
  try { await loadMedia(); } catch (err) { document.getElementById('mediaMsg').textContent = err.message; }
});
document.getElementById('mediaGrid').addEventListener('click', async (e) => {
  const del = e.target?.dataset?.del;
  if (del) {
    e.stopPropagation();
    if (!confirm('刪除這張圖片？')) return;
    try {
      await api('/api/shop/media/' + encodeURIComponent(del), { method: 'DELETE' });
      await loadMedia();
    } catch (err) { document.getElementById('mediaMsg').textContent = err.message; }
    return;
  }
  const card = e.target.closest('[data-url]');
  if (card) applyMediaUrl(card.dataset.url);
});
document.getElementById('newFolder').onclick = async () => {
  const name = prompt('資料夾名稱');
  if (!name) return;
  try {
    const data = await api('/api/shop/media/folders', { method: 'POST', body: JSON.stringify({ name }) });
    mediaFolderId = data.folder.id;
    await loadMedia();
  } catch (err) { document.getElementById('mediaMsg').textContent = err.message; }
};
document.getElementById('uploadImg').onclick = () => document.getElementById('fileInput').click();
document.getElementById('fileInput').onchange = async (e) => {
  const files = [...(e.target.files || [])];
  e.target.value = '';
  if (!files.length) return;
  document.getElementById('mediaMsg').textContent = '上傳中…';
  try {
    for (const file of files) {
      const body = new FormData();
      body.append('file', file);
      if (mediaFolderId) body.append('folderId', mediaFolderId);
      const headers = {};
      const token = localStorage.getItem(TOKEN_KEY) || '';
      if (token) headers.Authorization = 'Bearer ' + token;
      const res = await fetch('/api/shop/media', { method: 'POST', credentials: 'include', headers, body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '上傳失敗');
    }
    await loadMedia();
    document.getElementById('mediaMsg').textContent = '上傳完成';
  } catch (err) {
    document.getElementById('mediaMsg').textContent = err.message;
  }
};
(async function init() {
  try {
    const data = await api('/api/shop/pages');
    pages = data.pages || [];
    if (!pages.length) page = { id: '', title: '首頁', slug: 'home', isHome: true, notice: '', frames: [] };
    else page = pages.find((p) => p.isHome) || pages[0];
    paint();
    await loadMedia();
  } catch (err) {
    document.getElementById('msg').textContent = err.message + '。請先登入員工網站。';
  }
})();
