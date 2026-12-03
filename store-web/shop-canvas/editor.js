const TOKEN_KEY = 'store-web-auth-token-v1';
let meta = { id: '', slug: 'home', isHome: true };
let page = ShopModel.blankPage();
let viewport = 'desktop';
let selected = null;
let undo = [];
let redo = [];
let preview = false;

function headers(json) {
  const h = {};
  const token = localStorage.getItem(TOKEN_KEY) || '';
  if (token) h.Authorization = 'Bearer ' + token;
  if (json) h['Content-Type'] = 'application/json';
  return h;
}
async function api(path, opts) {
  const res = await fetch(path, Object.assign({ credentials: 'include', headers: headers(true) }, opts || {}));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '請求失敗');
  return data;
}
function snapshot() {
  undo.push(JSON.stringify(page));
  if (undo.length > 60) undo.shift();
  redo = [];
}
function selectedBlock() {
  return page.blocks.find((b) => b.id === selected) || null;
}
function paint() {
  ShopCanvas.render(document.getElementById('canvas'), page, viewport, { mode: preview ? 'live' : 'edit' });
  document.getElementById('desk').classList.toggle('on', viewport === 'desktop');
  document.getElementById('phone').classList.toggle('on', viewport === 'mobile');
  if (!preview) decorate();
  renderLayers();
  renderInspector();
  if (preview) fitPreview();
}
function decorate() {
  const canvas = document.getElementById('canvas');
  canvas.querySelectorAll('[data-block]').forEach((el) => {
    const block = page.blocks.find((b) => b.id === el.dataset.block);
    if (!block || block.visible === false) return;
    el.addEventListener('pointerdown', (ev) => {
      if (ev.target.dataset.handle) return;
      startMove(ev, block);
    });
    if (block.id === selected) {
      el.classList.add('block-on');
      if (!block.locked) handles(el, block);
    }
  });
  canvas.addEventListener('pointerdown', (ev) => {
    if (ev.target === canvas) { selected = null; paint(); }
  }, { once: true });
}
function handles(el, block) {
  const names = ['nw','n','ne','e','se','s','sw','w'];
  names.forEach((name) => {
    const h = document.createElement('div');
    h.className = 'handle';
    h.dataset.handle = name;
    const pos = {
      nw: [0, 0], n: ['50%', 0], ne: ['100%', 0], e: ['100%', '50%'],
      se: ['100%', '100%'], s: ['50%', '100%'], sw: [0, '100%'], w: [0, '50%'],
    }[name];
    h.style.left = pos[0];
    h.style.top = pos[1];
    h.style.transform = 'translate(-50%,-50%)';
    h.addEventListener('pointerdown', (ev) => startResize(ev, block, name));
    el.appendChild(h);
  });
}
function guides(box, block) {
  const canvas = document.getElementById('canvas');
  canvas.querySelectorAll('.guide').forEach((n) => n.remove());
  const others = page.blocks.filter((b) => b.id !== block.id && b.visible !== false).map((b) => ShopCanvas.boxOf(b, viewport));
  const width = viewport === 'mobile' ? 375 : 1200;
  let x = box.x;
  let y = box.y;
  const xs = [0, width / 2 - box.width / 2, width - box.width];
  const ys = [0];
  others.forEach((o) => { xs.push(o.x, o.x + o.width - box.width); ys.push(o.y, o.y + o.height - box.height); });
  xs.forEach((target) => { if (Math.abs(target - x) < 6) x = target; });
  ys.forEach((target) => { if (Math.abs(target - y) < 6) y = target; });
  return { x, y };
}
function startMove(ev, block) {
  ev.preventDefault();
  ev.stopPropagation();
  selected = block.id;
  if (block.locked) { paint(); return; }
  snapshot();
  const box = ShopCanvas.boxOf(block, viewport);
  const sx = ev.clientX;
  const sy = ev.clientY;
  const ox = box.x;
  const oy = box.y;
  function move(e) {
    const next = guides({ x: ox + e.clientX - sx, y: oy + e.clientY - sy, width: box.width, height: box.height }, block);
    box.x = Math.round(next.x);
    box.y = Math.round(next.y);
    paint();
  }
  function up() {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
  }
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  paint();
}
function startResize(ev, block, name) {
  ev.preventDefault();
  ev.stopPropagation();
  snapshot();
  const box = ShopCanvas.boxOf(block, viewport);
  const sx = ev.clientX;
  const sy = ev.clientY;
  const orig = { ...box };
  function move(e) {
    const dx = e.clientX - sx;
    const dy = e.clientY - sy;
    if (name.includes('e')) box.width = Math.max(24, orig.width + dx);
    if (name.includes('s')) box.height = Math.max(24, orig.height + dy);
    if (name.includes('w')) { box.width = Math.max(24, orig.width - dx); box.x = orig.x + orig.width - box.width; }
    if (name.includes('n')) { box.height = Math.max(24, orig.height - dy); box.y = orig.y + orig.height - box.height; }
    paint();
  }
  function up() {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
  }
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}
function renderLayers() {
  const host = document.getElementById('layers');
  host.innerHTML = page.blocks.slice().sort((a, b) => b.zIndex - a.zIndex).map((b) => `
    <div class="layer${b.id === selected ? ' on' : ''}" data-id="${b.id}">
      <span>${ShopModel.TYPES[b.type]?.label || b.type}</span>
      <button type="button" data-eye="${b.id}">${b.visible === false ? '顯示' : '隱藏'}</button>
      <button type="button" data-lock="${b.id}">${b.locked ? '解鎖' : '鎖定'}</button>
    </div>`).join('');
}
function field(label, html) { return `<label>${label}</label>${html}`; }
function renderInspector() {
  const host = document.getElementById('inspector');
  const block = selectedBlock();
  let html = field('頁面標題', `<input id="title" value="${page.title || ''}">`) +
    field('畫布底色', `<input id="bg" value="${page.canvas.backgroundColor}">`);
  if (!block) { host.innerHTML = html + '<p>點選畫布上的模組。</p>'; bindPageFields(); return; }
  const action = block.action || { type: 'none', href: '', targetId: '', modalTitle: '', modalBody: '', productId: '' };
  block.action = action;
  html += field('點擊行為', `<select id="actionType"><option value="none">無動作</option><option value="link">開啟網址</option><option value="scrollTo">捲動至區塊</option><option value="modal">開啟彈窗</option><option value="addToCart">加入購物車</option></select>`) +
    field('網址', `<input id="actionHref" value="${action.href || ''}">`) +
    field('目標區塊 id', `<input id="actionTarget" value="${action.targetId || ''}">`) +
    field('彈窗標題', `<input id="actionModalTitle" value="${action.modalTitle || ''}">`) +
    field('彈窗內容', `<textarea id="actionModalBody">${action.modalBody || ''}</textarea>`) +
    field('購物車商品 id／貨號', `<input id="actionProduct" value="${action.productId || ''}">`);
  const s = block.style;
  html += field('底色', `<input id="backgroundColor" value="${s.backgroundColor}">`) +
    field('字色', `<input id="color" value="${s.color}">`) +
    field('圓角', `<input id="radius" type="number" value="${s.borderRadius}">`) +
    field('透明度', `<input id="opacity" type="number" min="0" max="1" step="0.05" value="${s.opacity}">`);
  const p = block.props;
  if (block.type === 'text') {
    html += field('文字', `<textarea id="text">${p.text || ''}</textarea>`) +
      field('字級', `<input id="fontSize" type="number" value="${p.fontSize}">`) +
      field('字重', `<select id="fontWeight"><option value="500">一般</option><option value="700">粗體</option></select>`) +
      field('對齊', `<select id="align"><option value="left">左</option><option value="center">中</option><option value="right">右</option></select>`);
  } else if (block.type === 'image') {
    html += field('圖片網址', `<input id="src" value="${p.src || ''}">`) +
      `<button type="button" id="pick">從圖片庫選擇</button>` +
      field('替代文字', `<input id="alt" value="${p.alt || ''}">`) +
      field('適配', `<select id="fit"><option value="cover">填滿</option><option value="contain">完整</option></select>`);
  } else if (block.type === 'button') {
    html += field('按鈕文字', `<input id="label" value="${p.label || ''}">`) +
      field('連結', `<input id="href" value="${p.href || ''}">`);
  } else {
    html += field('商品名稱', `<input id="name" value="${p.name || ''}">`) +
      field('價格', `<input id="price" value="${p.price || ''}">`) +
      field('貨號', `<input id="sku" value="${p.sku || ''}">`) +
      `<button type="button" id="fillSku">用貨號帶入</button>` +
      field('圖片網址', `<input id="src" value="${p.src || ''}">`) +
      field('連結', `<input id="href" value="${p.href || ''}">`);
  }
  host.innerHTML = html;
  bindPageFields();
  host.querySelectorAll('input,textarea,select').forEach((el) => {
    if (el.id === 'title' || el.id === 'bg') return;
    el.addEventListener('change', () => {
      snapshot();
      if (['backgroundColor', 'color', 'radius', 'opacity'].includes(el.id)) {
        if (el.id === 'radius') block.style.borderRadius = Number(el.value);
        else if (el.id === 'opacity') block.style.opacity = Number(el.value);
        else block.style[el.id] = el.value;
      } else if (el.id === 'fontSize') block.props.fontSize = Number(el.value);
      else block.props[el.id] = el.value;
      paint();
    });
  });
  const weight = host.querySelector('#fontWeight');
  if (weight) weight.value = p.fontWeight || '500';
  const align = host.querySelector('#align');
  if (align) align.value = p.align || 'left';
  const fit = host.querySelector('#fit');
  if (fit) fit.value = p.fit || 'cover';
  const actionType = host.querySelector('#actionType');
  if (actionType) actionType.value = block.action.type || 'none';
  ['actionHref', 'actionTarget', 'actionModalTitle', 'actionModalBody', 'actionProduct', 'actionType'].forEach((id) => {
    const el = host.querySelector('#' + id);
    if (!el) return;
    el.addEventListener('change', () => {
      snapshot();
      const map = { actionHref: 'href', actionTarget: 'targetId', actionModalTitle: 'modalTitle', actionModalBody: 'modalBody', actionProduct: 'productId', actionType: 'type' };
      block.action[map[id]] = el.value;
      paint();
    });
  });
  const pick = host.querySelector('#pick');
  if (pick) pick.onclick = pickImage;
  const fill = host.querySelector('#fillSku');
  if (fill) fill.onclick = fillFromSku;
}
function bindPageFields() {
  const title = document.getElementById('title');
  const bg = document.getElementById('bg');
  if (title) title.onchange = () => { snapshot(); page.title = title.value; };
  if (bg) bg.onchange = () => { snapshot(); page.canvas.backgroundColor = bg.value; paint(); };
}
async function pickImage() {
  const data = await api('/api/shop/media');
  const item = (data.items || [])[0];
  const block = selectedBlock();
  if (!block || !item) { document.getElementById('msg').textContent = '圖片庫是空的'; return; }
  const choice = prompt('輸入要使用的圖片網址，或直接確定使用最新一張\n' + (data.items || []).map((i) => i.url).join('\n'), item.url);
  if (!choice) return;
  snapshot();
  block.props.src = choice.trim();
  paint();
}
async function fillFromSku() {
  const block = selectedBlock();
  const catalog = await (await fetch('/api/shop/catalog')).json();
  const sku = String(block.props.sku || '').toLowerCase();
  const hit = (catalog.products || []).find((p) => String(p.sku || '').toLowerCase() === sku);
  if (!hit) { document.getElementById('msg').textContent = '找不到這個貨號'; return; }
  snapshot();
  block.props.name = hit.name;
  block.props.price = 'HK$' + Number(hit.price).toFixed(2);
  if (hit.imageUrl) block.props.src = hit.imageUrl;
  paint();
}
function add(type) {
  snapshot();
  const block = ShopModel.createBlock(type, page.blocks.length, viewport);
  page.blocks.push(block);
  selected = block.id;
  paint();
}
function order(dir) {
  const block = selectedBlock();
  if (!block) return;
  snapshot();
  const sorted = page.blocks.slice().sort((a, b) => a.zIndex - b.zIndex);
  const i = sorted.findIndex((b) => b.id === block.id);
  const j = i + dir;
  if (j < 0 || j >= sorted.length) return;
  const z = sorted[i].zIndex;
  sorted[i].zIndex = sorted[j].zIndex;
  sorted[j].zIndex = z;
  paint();
}
document.getElementById('library').innerHTML = Object.entries(ShopModel.TYPES).map(([type, spec]) =>
  `<button type="button" data-add="${type}" style="display:block;width:100%;margin:0 0 8px">${spec.label}</button>`).join('');
document.body.addEventListener('click', (ev) => {
  const addType = ev.target?.dataset?.add;
  if (addType) add(addType);
  const eye = ev.target?.dataset?.eye;
  const lock = ev.target?.dataset?.lock;
  const id = ev.target?.dataset?.id;
  if (eye) { snapshot(); const b = page.blocks.find((x) => x.id === eye); b.visible = b.visible === false; paint(); }
  if (lock) { snapshot(); const b = page.blocks.find((x) => x.id === lock); b.locked = !b.locked; paint(); }
  if (id && !eye && !lock) { selected = id; paint(); }
});
document.getElementById('undo').onclick = () => {
  if (!undo.length) return;
  redo.push(JSON.stringify(page));
  page = JSON.parse(undo.pop());
  paint();
};
document.getElementById('redo').onclick = () => {
  if (!redo.length) return;
  undo.push(JSON.stringify(page));
  page = JSON.parse(redo.pop());
  paint();
};
document.getElementById('copy').onclick = () => {
  const block = selectedBlock();
  if (!block) return;
  snapshot();
  const copy = ShopModel.clone(block);
  copy.id = 'b' + Date.now().toString(36);
  copy.desktop.x += 16; copy.desktop.y += 16;
  copy.mobile.x += 16; copy.mobile.y += 16;
  copy.zIndex = Math.max(...page.blocks.map((b) => b.zIndex), 0) + 1;
  page.blocks.push(copy);
  selected = copy.id;
  paint();
};
document.getElementById('del').onclick = () => {
  if (!selected) return;
  snapshot();
  page.blocks = page.blocks.filter((b) => b.id !== selected);
  selected = null;
  paint();
};
document.getElementById('up').onclick = () => order(1);
document.getElementById('down').onclick = () => order(-1);
document.getElementById('desk').onclick = () => { viewport = 'desktop'; paint(); };
document.getElementById('phone').onclick = () => { viewport = 'mobile'; paint(); };
function fitPreview() {
  const canvas = document.getElementById('canvas');
  const stage = document.getElementById('stage');
  if (!preview) {
    canvas.style.transform = '';
    return;
  }
  const design = viewport === 'mobile' ? 375 : 1200;
  const scale = stage.clientWidth / design;
  canvas.style.transformOrigin = 'top left';
  canvas.style.transform = 'scale(' + scale + ')';
  canvas.style.boxShadow = 'none';
}
document.getElementById('preview').onclick = () => {
  preview = !preview;
  document.body.classList.toggle('preview', preview);
  paint();
  fitPreview();
};
async function persist(publish) {
  const msg = document.getElementById('msg');
  msg.textContent = publish ? '發布中…' : '儲存中…';
  try {
    const data = await api('/api/shop/canvas', { method: 'POST', body: JSON.stringify({ ...meta, draft: page, publish }) });
    meta = { id: data.page.id, slug: data.page.slug, isHome: data.page.isHome };
    page = data.page.draft;
    msg.textContent = publish ? '已發布' : '草稿已儲存';
    paint();
  } catch (err) { msg.textContent = err.message; }
}
document.getElementById('save').onclick = () => persist(false);
document.getElementById('publish').onclick = () => persist(true);
window.addEventListener('keydown', (ev) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (ev.key === 'Escape') { selected = null; paint(); }
  if (ev.key === 'Delete' || ev.key === 'Backspace') document.getElementById('del').onclick();
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); document.getElementById('undo').onclick(); }
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'y') { ev.preventDefault(); document.getElementById('redo').onclick(); }
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'd') { ev.preventDefault(); document.getElementById('copy').onclick(); }
  const block = selectedBlock();
  if (!block || block.locked) return;
  const step = ev.shiftKey ? 10 : 1;
  const box = ShopCanvas.boxOf(block, viewport);
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(ev.key)) {
    ev.preventDefault();
    snapshot();
    if (ev.key === 'ArrowLeft') box.x -= step;
    if (ev.key === 'ArrowRight') box.x += step;
    if (ev.key === 'ArrowUp') box.y -= step;
    if (ev.key === 'ArrowDown') box.y += step;
    paint();
  }
});
(async function init() {
  try {
    const data = await api('/api/shop/canvas?slug=home');
    if (data.page) {
      meta = { id: data.page.id, slug: data.page.slug, isHome: data.page.isHome };
      page = data.page.draft || ShopModel.blankPage();
    }
  } catch (err) {
    document.getElementById('msg').textContent = err.message + '。請先登入。';
  }
  paint();
})();
