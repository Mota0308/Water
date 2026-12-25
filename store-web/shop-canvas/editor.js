const TOKEN_KEY = 'store-web-auth-token-v1';
let meta = { id: '', slug: 'home', isHome: true };
let page = ShopModel.blankPage();
let viewport = 'desktop';
let selected = null;
let undo = [];
let redo = [];
let preview = false;
let drag = null;
let ready = false;
let saveTimer = null;
let pageChoices = [];
function pageHref(slug) {
  if (!slug || slug === 'home') return '/shop.html';
  return '/shop.html?page=' + encodeURIComponent(slug);
}
let categories = [];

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
function boxOf(block) { return viewport === 'mobile' ? block.mobile : block.desktop; }
function designWidth() { return viewport === 'mobile' ? 375 : 1200; }
function selectedBlock() { return page.blocks.find((b) => b.id === selected) || null; }
let dirty = false;
function snapshot() {
  dirty = true;
  undo.push(JSON.stringify(page));
  if (undo.length > 60) undo.shift();
  redo = [];
  if (!ready) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => persist(false, true), 1200);
}
function clearGuides() {
  document.querySelectorAll('.guide-v,.guide-h').forEach((n) => n.remove());
}
function snap(box, block) {
  clearGuides();
  const canvas = document.getElementById('canvas');
  const others = page.blocks.filter((b) => b.id !== block.id && b.visible !== false).map(boxOf);
  const width = designWidth();
  let x = box.x;
  let y = box.y;
  const xs = [0, (width - box.width) / 2, width - box.width];
  const ys = [0];
  others.forEach((o) => {
    xs.push(o.x, o.x + (o.width - box.width) / 2, o.x + o.width - box.width, o.x + o.width / 2 - box.width / 2, o.x + o.width);
    ys.push(o.y, o.y + (o.height - box.height) / 2, o.y + o.height - box.height, o.y + o.height / 2 - box.height / 2, o.y + o.height);
  });
  xs.forEach((target) => {
    if (Math.abs(target - x) <= 6) {
      x = target;
      const line = document.createElement('div');
      line.className = 'guide-v';
      line.style.left = (target === width - box.width ? target + box.width : target) + 'px';
      canvas.appendChild(line);
    }
  });
  ys.forEach((target) => {
    if (Math.abs(target - y) <= 6) {
      y = target;
      const line = document.createElement('div');
      line.className = 'guide-h';
      line.style.top = target + 'px';
      canvas.appendChild(line);
    }
  });
  return { x: Math.round(x), y: Math.round(y) };
}
function applyBox(block) {
  const el = document.querySelector('[data-block="' + block.id + '"]');
  if (!el) return;
  const box = boxOf(block);
  el.style.left = box.x + 'px';
  el.style.top = box.y + 'px';
  el.style.width = box.width + 'px';
  el.style.height = box.height + 'px';
  el.style.zIndex = String(block.zIndex || 1);
  el.style.display = block.visible === false ? 'none' : (block.type === 'button' ? 'grid' : 'block');
}
function mountChrome() {
  document.querySelectorAll('.handle').forEach((n) => n.remove());
  document.querySelectorAll('.block').forEach((n) => n.classList.remove('on'));
  const block = selectedBlock();
  if (!block || preview || block.visible === false) return;
  const el = document.querySelector('[data-block="' + block.id + '"]');
  if (!el) return;
  el.classList.add('on');
  el.classList.toggle('locked', !!block.locked);
  if (block.locked) {
    document.getElementById('msg').textContent = '此模塊已鎖定，不能拖曳、縮放或刪除';
    return;
  }
  ['nw','n','ne','e','se','s','sw','w'].forEach((name) => {
    const h = document.createElement('div');
    h.className = 'handle';
    h.dataset.handle = name;
    const pos = { nw:[0,0], n:['50%',0], ne:['100%',0], e:['100%','50%'], se:['100%','100%'], s:['50%','100%'], sw:[0,'100%'], w:[0,'50%'] }[name];
    h.style.left = pos[0];
    h.style.top = pos[1];
    h.style.transform = 'translate(-50%,-50%)';
    const cursor = { nw:'nwse-resize', se:'nwse-resize', ne:'nesw-resize', sw:'nesw-resize', n:'ns-resize', s:'ns-resize', e:'ew-resize', w:'ew-resize' }[name];
    h.style.cursor = cursor;
    el.appendChild(h);
  });
}
function renderAll() {
  const canvas = document.getElementById('canvas');
  ShopCanvas.render(canvas, page, viewport, { mode: preview ? 'live' : 'edit' });
  canvas.querySelectorAll('[data-block]').forEach((el) => el.classList.add('block'));
  document.getElementById('desk').classList.toggle('on', viewport === 'desktop');
  document.getElementById('phone').classList.toggle('on', viewport === 'mobile');
  renderLayers();
  renderInspector();
  mountChrome();
  if (preview) fitPreview();
}
function childrenOf(parentId) {
  return page.blocks
    .filter((block) => (block.parentId || '') === (parentId || ''))
    .sort((a, b) => (b.zIndex || 0) - (a.zIndex || 0) || (a.desktop?.y || 0) - (b.desktop?.y || 0));
}
function sectionRows(parentId, depth) {
  return childrenOf(parentId).map((block) => `
    <div class="tree-row${block.id === selected ? ' on' : ''}" data-section="${block.id}" draggable="true" style="margin-left:${depth * 14}px">
      <span class="tree-move" title="拖到另一列上成為其子元件">↕</span>
      <button type="button" class="tree-name" data-section="${block.id}">${ShopModel.TYPES[block.type]?.label || block.type}</button>
      <button type="button" class="tree-x" data-del-section="${block.id}" title="刪除區段">×</button>
    </div>${sectionRows(block.id, depth + 1)}`).join('');
}
let sectionsOpen = true;
function renderLayers() {
  const label = document.getElementById('page-label');
  if (label) label.textContent = page.title || '頁面';
  document.getElementById('pages').innerHTML = pageChoices.map((item) => {
    const open = item.slug === meta.slug && sectionsOpen;
    const sections = open ? `<div class="tree-nest" id="section-tree">${sectionRows('', 0) || '<p class="tree-empty">這個頁面還沒有區段</p>'}
      <button type="button" class="tree-add" data-add-section="1">＋ 區段</button></div>` : '';
    return `<div class="tree-row${item.slug === meta.slug ? ' on' : ''}">
      <button type="button" class="tree-name" data-page="${item.slug}">${open ? '▾' : '▸'} ${item.title}</button>
      <button type="button" class="tree-link" data-use-link="${pageHref(item.slug)}" title="${pageHref(item.slug)}">連結</button>
      <button type="button" class="tree-x" data-del-page="${item.id}" title="刪除頁面">×</button>
    </div>${sections}`;
  }).join('') || '<p class="tree-empty">還沒有頁面</p>';
}
function field(label, html) { return `<label>${label}</label>${html}`; }
function renderInspector() {
  const host = document.getElementById('inspector');
  const block = selectedBlock();
  let html = field('頁面標題', `<input id="title" value="${page.title || ''}">`) +
    field('畫布底色', `<input id="bg" type="color" value="${/^#[0-9a-fA-F]{6}$/.test(page.canvas.backgroundColor || '') ? page.canvas.backgroundColor : '#ffffff'}">`);
  if (!block) {
    host.innerHTML = html + '<p>點選畫布上的模組，或從上方／左側新增。</p>';
    bindPageFields();
    return;
  }
  const s = block.style;
  const p = block.props;
  const typeOptions = (block.type === 'module' ? '<option value="module">尚未選擇</option>' : '') +
    Object.entries(ShopModel.TYPES).filter(([type]) => type !== 'module')
      .map(([type, spec]) => `<option value="${type}">${spec.label}</option>`).join('');
  html += `<label class="check"><input id="visible" type="checkbox" ${block.visible !== false ? 'checked' : ''}> 顯示</label>` +
    `<label class="check"><input id="locked" type="checkbox" ${block.locked ? 'checked' : ''}> 鎖定</label>` +
    field('類型', `<select id="blockType">${typeOptions}</select>`) +
    field('分類', `<select id="category"><option value="">不指定</option>${categories.map((name) => `<option value="${name}">${name}</option>`).join('')}</select>`);
  const action = block.action || (block.action = { type: 'none', href: '', targetId: '', modalTitle: '', modalBody: '', productId: '' });
  html += field('底色', `<input id="backgroundColor" type="color" value="${/^#[0-9a-fA-F]{6}$/.test(s.backgroundColor || '') ? s.backgroundColor : '#ffffff'}">`) +
    field('字色', `<input id="color" type="color" value="${/^#[0-9a-fA-F]{6}$/.test(s.color || '') ? s.color : '#142033'}">`) +
    field('圓角', `<input id="radius" type="number" value="${s.borderRadius || 0}">`) +
    field('透明度', `<input id="opacity" type="number" min="0" max="1" step="0.05" value="${s.opacity ?? 1}">`);
  if (block.type === 'text' || block.type === 'card') {
    if (block.type === 'card') html += field('卡片標題', `<input id="label" value="${p.label || ''}">`);
    html += field(block.type === 'card' ? '卡片內容' : '文字', `<textarea id="text">${p.text || ''}</textarea>`) +
      field('字級', `<input id="fontSize" type="number" value="${p.fontSize || 18}">`) +
      field('字重', `<select id="fontWeight"><option value="500">一般</option><option value="700">粗體</option></select>`) +
      field('對齊', `<select id="align"><option value="left">左</option><option value="center">中</option><option value="right">右</option></select>`);
  } else if (block.type === 'image') {
    html += field('圖片網址', `<input id="src" value="${p.src || ''}">`) +
      `<button type="button" id="pick">從圖片庫選擇</button><div id="picker" class="picker"></div>` +
      field('替代文字', `<input id="alt" value="${p.alt || ''}">`) +
      field('適配', `<select id="fit"><option value="cover">填滿</option><option value="contain">完整</option></select>`);
    if (action.type === 'carousel') {
      if (!Array.isArray(p.slides)) p.slides = [];
      html += field('自動播放', `<select id="autoplay"><option value="1">開啟</option><option value="0">關閉</option></select>`) +
        field('間隔秒數', `<input id="interval" type="number" min="2" max="20" value="${p.interval || 4}">`) +
        `<button type="button" id="add-slide">新增一張</button>` +
        p.slides.map((slide, index) => `
          <div class="slide-edit">
            <label>第 ${index + 1} 張</label>
            <input data-slide="${index}" data-key="src" placeholder="圖片網址" value="${slide.src || ''}">
            <button type="button" data-pick-slide="${index}">從圖片庫選擇</button>
            <input data-slide="${index}" data-key="alt" placeholder="替代文字" value="${slide.alt || ''}">
            <input data-slide="${index}" data-key="href" placeholder="超連結" value="${slide.href || ''}">
            <button type="button" data-slide-up="${index}">上移</button>
            <button type="button" data-slide-del="${index}">刪除</button>
          </div>`).join('');
    }
  } else if (block.type === 'button' || block.type === 'search') {
    html += field(block.type === 'search' ? '提示文字' : '按鈕文字', `<input id="label" value="${p.label || ''}">`);
  } else if (block.type === 'productCard') {
    const collections = ['熱銷', '新品', ...categories.filter((name) => name !== '熱銷' && name !== '新品')];
    html += field('綁定模式', `<select id="bindMode"><option value="product">單一商品</option><option value="collection">分類集合</option></select>`) +
      field('貨號', `<input id="sku" value="${p.sku || ''}">`) +
      `<button type="button" id="fillSku">用貨號帶入</button>` +
      field('分類集合', `<select id="collection"><option value="">—</option>${collections.map((name) => `<option value="${name}">${name}</option>`).join('')}</select>`) +
      field('商品名稱', `<input id="name" value="${p.name || ''}">`) +
      field('價格', `<input id="price" value="${p.price || ''}">`) +
      field('原價', `<input id="compareAt" value="${p.compareAt || ''}">`) +
      field('圖片網址', `<input id="src" value="${p.src || ''}">`) +
      `<button type="button" id="pick">從圖片庫選擇</button><div id="picker" class="picker"></div>` +
      field('內距', `<input id="padding" type="number" min="0" max="48" value="${p.padding ?? 10}">`) +
      `<label><input id="showImage" type="checkbox" ${p.showImage !== false ? 'checked' : ''}> 顯示圖片</label>` +
      `<label><input id="showTitle" type="checkbox" ${p.showTitle !== false ? 'checked' : ''}> 顯示標題</label>` +
      `<label><input id="showPrice" type="checkbox" ${p.showPrice !== false ? 'checked' : ''}> 顯示價格</label>` +
      `<label><input id="showCompare" type="checkbox" ${p.showCompare !== false ? 'checked' : ''}> 顯示原價</label>` +
      `<label><input id="showCart" type="checkbox" ${p.showCart ? 'checked' : ''}> 顯示加入購物車</label>`;
  }
  html += field('超連結', `<input id="actionHref" value="${action.href || p.href || ''}">`) +
    field('填入頁面連結', `<select id="fillHref"><option value="">—</option>${pageChoices.map((item) => `<option value="${pageHref(item.slug)}">${item.title}</option>`).join('')}</select>`) +
    field('點擊行為', `<select id="actionType"><option value="none">無動作</option>${block.type === 'image' ? '<option value="carousel">輪播圖</option>' : ''}<option value="modal">開啟彈窗</option></select>`) +
    (action.type === 'modal' ? field('彈窗標題', `<input id="actionModalTitle" value="${action.modalTitle || ''}">`) +
      field('彈窗內容', `<textarea id="actionModalBody">${action.modalBody || ''}</textarea>`) : '') +
    (meta.slug === 'site-chrome' ? field('位置', `<select id="slot"><option value="header">頁首</option><option value="footer">頁尾</option></select>`) : '');
  host.innerHTML = html;
  bindPageFields();
  const set = (id, value) => { const el = host.querySelector('#' + id); if (el) el.value = value; };
  set('blockType', block.type);
  set('category', p.category || '');
  set('fontWeight', p.fontWeight || '500');
  set('bindMode', p.bindMode === 'collection' ? 'collection' : 'product');
  set('collection', p.collection || p.category || '');
  const viewSize = block.layout?.[viewport]?.fontSize || p.fontSize || 18;
  set('fontSize', viewSize);
  set('align', p.align || 'left');
  set('fit', p.fit === 'contain' ? 'contain' : 'cover');
  set('actionType', action.type || 'none');
  set('actionPage', action.pageSlug || '');
  set('slot', p.slot === 'footer' ? 'footer' : 'header');
  set('autoplay', p.autoplay === false ? '0' : '1');
  host.querySelectorAll('input,textarea,select').forEach((el) => {
    if (el.id === 'title' || el.id === 'bg') return;
    el.addEventListener('change', () => {
      if (el.id === 'blockType') { convertSelected(el.value); return; }
      if (el.id === 'fillHref') {
        if (!el.value) return;
        snapshot();
        block.action.href = el.value;
        block.props.href = el.value;
        renderAll();
        return;
      }
      if (el.dataset.slide != null && el.dataset.key) {
        snapshot();
        const slide = block.props.slides[Number(el.dataset.slide)];
        if (slide) slide[el.dataset.key] = el.value;
        renderAll();
        return;
      }
      if (el.id === 'visible') { snapshot(); block.visible = el.checked; renderAll(); return; }
      if (el.id === 'locked') { snapshot(); block.locked = el.checked; renderAll(); return; }
      snapshot();
      if (el.id === 'radius') block.style.borderRadius = Number(el.value);
      else if (el.id === 'opacity') block.style.opacity = Number(el.value);
      else if (el.id === 'backgroundColor' || el.id === 'color') block.style[el.id] = el.value;
      else if (el.id === 'fontSize') {
        const size = Math.max(viewport === 'mobile' ? 14 : 12, Number(el.value) || 18);
        block.layout = block.layout || { desktop: { fontSize: size }, mobile: { fontSize: size } };
        block.layout[viewport] = { fontSize: size };
        if (viewport === 'desktop') block.props.fontSize = size;
      } else if (el.type === 'checkbox') block.props[el.id] = el.checked;
      else if (el.id === 'padding') block.props.padding = Number(el.value);
      else if (el.id === 'autoplay') block.props.autoplay = el.value === '1';
      else if (el.id === 'interval') block.props.interval = Number(el.value);
      else if (el.id.startsWith('action')) {
        const map = { actionHref: 'href', actionTarget: 'targetId', actionModalTitle: 'modalTitle', actionModalBody: 'modalBody', actionProduct: 'productId', actionType: 'type', actionPage: 'pageSlug' };
        block.action[map[el.id]] = el.value;
        if (el.id === 'actionPage' && el.value) block.action.type = 'page';
        if (el.id === 'actionType' && el.value === 'carousel') {
          if (!Array.isArray(block.props.slides)) block.props.slides = [];
          if (!block.props.slides.length && block.props.src) block.props.slides.push({ src: block.props.src, alt: block.props.alt || '', href: '' });
        }
      } else block.props[el.id] = el.value;
      renderAll();
    });
  });
  const pick = host.querySelector('#pick');
  if (pick) pick.onclick = () => showPicker();
  host.querySelectorAll('[data-pick-slide]').forEach((button) => {
    button.onclick = () => showPicker(Number(button.dataset.pickSlide));
  });
  const addSlide = host.querySelector('#add-slide');
  if (addSlide) addSlide.onclick = () => {
    snapshot();
    block.props.slides.push({ src: '', alt: '', href: '' });
    renderAll();
  };
  host.querySelectorAll('[data-slide-del]').forEach((button) => {
    button.onclick = () => {
      snapshot();
      block.props.slides.splice(Number(button.dataset.slideDel), 1);
      renderAll();
    };
  });
  host.querySelectorAll('[data-slide-up]').forEach((button) => {
    button.onclick = () => {
      const index = Number(button.dataset.slideUp);
      if (index < 1) return;
      snapshot();
      const slides = block.props.slides;
      const current = slides[index];
      slides[index] = slides[index - 1];
      slides[index - 1] = current;
      renderAll();
    };
  });
  const fill = host.querySelector('#fillSku');
  if (fill) fill.onclick = fillFromSku;
}
function bindPageFields() {
  const title = document.getElementById('title');
  const bg = document.getElementById('bg');
  if (title) title.onchange = () => { snapshot(); page.title = title.value; };
  if (bg) bg.onchange = () => { snapshot(); page.canvas.backgroundColor = bg.value; renderAll(); };
}
async function showPicker(slideIndex) {
  const data = await api('/api/shop/media');
  const box = document.getElementById('picker');
  box.innerHTML = (data.items || []).map((item) => `<img alt="" data-src="${item.url}" src="${item.url}">`).join('') || '<p>圖片庫是空的</p>';
  box.onclick = (ev) => {
    const src = ev.target?.dataset?.src;
    if (!src) return;
    const current = selectedBlock();
    if (!current) return;
    snapshot();
    if (Number.isInteger(slideIndex) && current.props.slides?.[slideIndex]) current.props.slides[slideIndex].src = src;
    else current.props.src = src;
    renderAll();
  };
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
  renderAll();
}
function add(type, at) {
  document.getElementById('type-menu').hidden = true;
  snapshot();
  const block = ShopModel.createBlock(type, page.blocks.length, viewport);
  if (at) {
    const box = boxOf(block);
    box.x = at.x;
    box.y = at.y;
  }
  page.blocks.push(block);
  selected = block.id;
  renderAll();
}
function sectionList() {
  return childrenOf('');
}
function moveSection(id, dir) {
  const list = sectionList();
  const i = list.findIndex((block) => block.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  reorderSections(id, list[j].id);
}
function attachChild(dragId, parentId) {
  if (!dragId || !parentId || dragId === parentId) return;
  let cursor = parentId;
  while (cursor) {
    if (cursor === dragId) return;
    cursor = page.blocks.find((block) => block.id === cursor)?.parentId || '';
  }
  snapshot();
  const child = page.blocks.find((block) => block.id === dragId);
  const parent = page.blocks.find((block) => block.id === parentId);
  if (!child || !parent) return;
  child.parentId = parent.id;
  const siblingZ = page.blocks.filter((block) => block.parentId === parent.id).map((block) => block.zIndex || 1);
  child.zIndex = Math.max(parent.zIndex || 1, ...siblingZ, 1) + 1;
  selected = child.id;
  renderAll();
}
function reorderSections(dragId, dropId) {
  attachChild(dragId, dropId);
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
  renderAll();
}
function onPointerDown(ev) {
  if (preview) return;
  const handle = ev.target.closest?.('[data-handle]');
  const blockEl = ev.target.closest?.('[data-block]');
  if (!handle && !blockEl) {
    selected = null;
    mountChrome();
    renderLayers();
    renderInspector();
    return;
  }
  const id = (handle ? handle.parentElement : blockEl).dataset.block;
  const block = page.blocks.find((b) => b.id === id);
  if (!block) return;
  selected = block.id;
  mountChrome();
  renderLayers();
  if (block.locked) return;
  ev.preventDefault();
  const box = boxOf(block);
  drag = {
    id,
    mode: handle ? handle.dataset.handle : 'move',
    sx: ev.clientX,
    sy: ev.clientY,
    orig: { ...box },
    before: JSON.stringify(page),
    lx: ev.clientX,
    ly: ev.clientY,
  };
  ev.target.setPointerCapture?.(ev.pointerId);
}
function onPointerMove(ev) {
  if (!drag) return;
  drag.lx = ev.clientX;
  drag.ly = ev.clientY;
  const block = page.blocks.find((b) => b.id === drag.id);
  const box = boxOf(block);
  const dx = ev.clientX - drag.sx;
  const dy = ev.clientY - drag.sy;
  const o = drag.orig;
  const name = drag.mode;
  if (name === 'move') {
    const next = snap({ ...box, x: o.x + dx, y: o.y + dy }, block);
    box.x = next.x;
    box.y = next.y;
  } else if (block.type === 'image') {
    const ratio = o.width / Math.max(1, o.height);
    let w = o.width;
    let h = o.height;
    let x = o.x;
    let y = o.y;
    if (name === 'e' || name === 'w') {
      w = Math.max(24, name === 'e' ? o.width + dx : o.width - dx);
      h = Math.max(24, w / ratio);
      y = o.y + (o.height - h) / 2;
      if (name === 'w') x = o.x + o.width - w;
    } else if (name === 'n' || name === 's') {
      h = Math.max(24, name === 's' ? o.height + dy : o.height - dy);
      w = Math.max(24, h * ratio);
      x = o.x + (o.width - w) / 2;
      if (name === 'n') y = o.y + o.height - h;
    } else {
      const fromW = name.includes('w');
      const fromN = name.includes('n');
      const rawW = Math.max(24, fromW ? o.width - dx : o.width + dx);
      const rawH = Math.max(24, fromN ? o.height - dy : o.height + dy);
      if (Math.abs(dx) * o.height >= Math.abs(dy) * o.width) {
        w = rawW;
        h = Math.max(24, w / ratio);
      } else {
        h = rawH;
        w = Math.max(24, h * ratio);
      }
      if (fromW) x = o.x + o.width - w;
      if (fromN) y = o.y + o.height - h;
    }
    const next = snap({ ...box, x, y, width: w, height: h }, block);
    box.x = next.x;
    box.y = next.y;
    box.width = Math.round(w);
    box.height = Math.round(h);
  } else {
    if (name.includes('e')) box.width = Math.max(24, o.width + dx);
    if (name.includes('s')) box.height = Math.max(24, o.height + dy);
    if (name.includes('w')) { box.width = Math.max(24, o.width - dx); box.x = o.x + o.width - box.width; }
    if (name.includes('n')) { box.height = Math.max(24, o.height - dy); box.y = o.y + o.height - box.height; }
    const next = snap(box, block);
    if (name.includes('w')) {
      box.width = Math.max(24, box.width + (box.x - next.x));
      box.x = next.x;
    }
    if (name.includes('n')) {
      box.height = Math.max(24, box.height + (box.y - next.y));
      box.y = next.y;
    }
    if (name.includes('e')) {
      const right = box.x + box.width;
      const snapped = Math.abs(next.x + box.width - right) <= 6 ? next.x + box.width : right;
      box.width = Math.max(24, snapped - box.x);
    }
    if (name.includes('s')) {
      const bottom = box.y + box.height;
      const snapped = Math.abs(next.y + box.height - bottom) <= 6 ? next.y + box.height : bottom;
      box.height = Math.max(24, snapped - box.y);
    }
  }
  applyBox(block);
}
function onPointerUp() {
  if (!drag) return;
  const moved = Math.hypot((drag.lx || drag.sx) - drag.sx, (drag.ly || drag.sy) - drag.sy);
  const opened = drag.mode === 'move' && moved < 5;
  const openedId = drag.id;
  const lx = drag.lx || drag.sx;
  const ly = drag.ly || drag.sy;
  clearGuides();
  const changed = JSON.stringify(page) !== drag.before;
  if (changed) {
    undo.push(drag.before);
    if (undo.length > 60) undo.shift();
    redo = [];
  }
  drag = null;
  const openedBlock = page.blocks.find((b) => b.id === openedId);
  if (opened && openedBlock && openedBlock.type === 'module') showTypeMenu(lx, ly);
}
function hideMenus() {
  document.getElementById('context-menu').hidden = true;
  document.getElementById('type-menu').hidden = true;
}
function showTypeMenu(clientX, clientY) {
  const menu = document.getElementById('type-menu');
  menu.innerHTML = Object.entries(ShopModel.TYPES).filter(([type]) => type !== 'module').map(([type, spec]) =>
    `<button type="button" data-type="${type}">${spec.label}</button>`).join('');
  menu.hidden = false;
  menu.style.left = Math.min(clientX, window.innerWidth - 260) + 'px';
  menu.style.top = Math.min(clientY, window.innerHeight - 220) + 'px';
}
function convertSelected(type) {
  const block = selectedBlock();
  if (!block || !ShopModel.TYPES[type] || type === 'module') return;
  snapshot();
  const spec = ShopModel.TYPES[type];
  const href = block.action?.href || '';
  block.type = type;
  block.props = { ...spec.props, href };
  block.action = { type: href ? 'link' : 'none', href, targetId: '', modalTitle: '', modalBody: '', productId: '' };
  if (type === 'button') block.style.backgroundColor = '#142033';
  if (type === 'button') block.style.color = '#ffffff';
  hideMenus();
  renderAll();
}
function showBehaviorMenu(clientX, clientY) {
  const menu = document.getElementById('type-menu');
  const actions = [['none', '無動作'], ['carousel', '輪播圖'], ['modal', '開啟彈窗']];
  menu.innerHTML = actions.map(([type, label]) => `<button type="button" data-behavior="${type}">${label}</button>`).join('');
  menu.hidden = false;
  menu.style.left = Math.min(clientX, window.innerWidth - 260) + 'px';
  menu.style.top = Math.min(clientY, window.innerHeight - 280) + 'px';
}
function applyBehavior(kind) {
  const block = selectedBlock();
  if (!block || block.type !== 'image') return;
  snapshot();
  block.action = block.action || { type: 'none', href: '', targetId: '', modalTitle: '', modalBody: '', productId: '' };
  block.action.type = kind;
  if (kind === 'carousel') {
    if (!Array.isArray(block.props.slides)) block.props.slides = [];
    if (!block.props.slides.length && block.props.src) block.props.slides.push({ src: block.props.src, alt: block.props.alt || '', href: '' });
    if (block.props.autoplay == null) block.props.autoplay = true;
    if (!block.props.interval) block.props.interval = 4;
  }
  hideMenus();
  renderAll();
}
function showContextMenu(ev) {
  ev.preventDefault();
  hideMenus();
  const blockEl = ev.target.closest?.('[data-block]');
  const menu = document.getElementById('context-menu');
  const block = blockEl ? page.blocks.find((item) => item.id === blockEl.dataset.block) : null;
  menu.innerHTML = '<button type="button" data-cmd="add">添加模塊</button>' +
    (blockEl ? '<button type="button" data-cmd="type">選擇類型</button>' +
      (block?.type === 'image' ? '<button type="button" data-cmd="behavior">選擇行為</button>' : '') +
      '<button type="button" data-cmd="delete">刪除</button>' : '');
  menu.hidden = false;
  menu.style.left = ev.clientX + 'px';
  menu.style.top = ev.clientY + 'px';
  menu.dataset.x = String(ev.clientX);
  menu.dataset.y = String(ev.clientY);
  if (blockEl) selected = blockEl.dataset.block;
}
function fitPreview() {
  const canvas = document.getElementById('canvas');
  const stage = document.getElementById('stage');
  if (!preview) { canvas.style.transform = ''; return; }
  const scale = stage.clientWidth / designWidth();
  canvas.style.transformOrigin = 'top left';
  canvas.style.transform = 'scale(' + scale + ')';
}
const library = document.getElementById('library');
if (library) library.innerHTML = '<div class="lib">' + Object.entries(ShopModel.TYPES).map(([type, spec]) =>
  `<button type="button" draggable="true" data-add="${type}">${spec.label}</button>`).join('') + '</div>';
let dragSectionId = '';
document.getElementById('pages').addEventListener('dragstart', (ev) => {
  const row = ev.target.closest?.('[data-section][draggable]');
  if (!row) return;
  dragSectionId = row.dataset.section;
  row.classList.add('dragging');
  ev.dataTransfer.setData('text/plain', dragSectionId);
  ev.dataTransfer.effectAllowed = 'move';
});
document.getElementById('pages').addEventListener('dragend', (ev) => {
  dragSectionId = '';
  document.querySelectorAll('.tree-row.dragging,.tree-row.drop-on').forEach((node) => {
    node.classList.remove('dragging', 'drop-on');
  });
});
document.getElementById('pages').addEventListener('dragover', (ev) => {
  const row = ev.target.closest?.('[data-section][draggable]');
  if (!row || !dragSectionId || row.dataset.section === dragSectionId) return;
  ev.preventDefault();
  document.querySelectorAll('.tree-row.drop-on').forEach((node) => node.classList.remove('drop-on'));
  row.classList.add('drop-on');
});
document.getElementById('pages').addEventListener('drop', (ev) => {
  const row = ev.target.closest?.('[data-section][draggable]');
  if (row && dragSectionId) {
    ev.preventDefault();
    attachChild(dragSectionId, row.dataset.section);
    return;
  }
  if (ev.target.closest?.('[data-page]') && dragSectionId) {
    ev.preventDefault();
    const child = page.blocks.find((block) => block.id === dragSectionId);
    if (!child) return;
    snapshot();
    child.parentId = '';
    renderAll();
  }
});
document.body.addEventListener('click', (ev) => {
  const delSection = ev.target?.dataset?.delSection;
  if (delSection) {
    selected = delSection;
    document.getElementById('del').onclick();
    return;
  }
  const sectionId = ev.target?.closest?.('[data-section]')?.dataset?.section;
  if (sectionId && !ev.target.dataset.page) {
    selected = sectionId;
    mountChrome();
    renderLayers();
    renderInspector();
    return;
  }
  const useLink = ev.target?.dataset?.useLink;
  if (useLink) {
    const block = selectedBlock();
    if (!block) { document.getElementById('msg').textContent = '請先點選模塊，再把頁面連結填入超連結'; return; }
    snapshot();
    block.action = block.action || {};
    block.action.href = useLink;
    block.props.href = useLink;
    document.getElementById('msg').textContent = '已填入 ' + useLink;
    renderAll();
    return;
  }
  const delPage = ev.target?.dataset?.delPage;
  if (delPage) { deletePage(delPage); return; }
  if (ev.target?.dataset?.addSection) {
    ev.stopPropagation();
    const menu = document.getElementById('type-menu');
    menu.innerHTML = Object.entries(ShopModel.TYPES).filter(([type]) => type !== 'module').map(([type, spec]) =>
      `<button type="button" data-add="${type}">${spec.label}</button>`).join('');
    const rect = ev.target.getBoundingClientRect();
    menu.hidden = false;
    menu.style.left = rect.left + 'px';
    menu.style.top = (rect.bottom + 6) + 'px';
    return;
  }
  const pageSlug = ev.target?.dataset?.page;
  if (pageSlug && pageSlug === meta.slug) {
    sectionsOpen = !sectionsOpen;
    renderLayers();
    return;
  }
  if (pageSlug && pageSlug !== meta.slug) {
    sectionsOpen = true;
    persist(false, true).then(() => loadSlug(pageSlug));
    return;
  }
  const addType = ev.target?.dataset?.add;
  if (addType && !ev.target.closest('#canvas')) add(addType);
  const eye = ev.target?.dataset?.eye;
  const lock = ev.target?.dataset?.lock;
  const id = ev.target.closest?.('.layer')?.dataset?.id;
  if (eye) { snapshot(); const b = page.blocks.find((x) => x.id === eye); b.visible = b.visible === false; renderAll(); }
  else if (lock) { snapshot(); const b = page.blocks.find((x) => x.id === lock); b.locked = !b.locked; renderAll(); }
  else if (id) { selected = id; mountChrome(); renderLayers(); renderInspector(); }
});
library?.addEventListener('dragstart', (ev) => {
  const type = ev.target?.dataset?.add;
  if (type) ev.dataTransfer.setData('text/plain', type);
});
const canvas = document.getElementById('canvas');
canvas.addEventListener('dragover', (ev) => ev.preventDefault());
canvas.addEventListener('drop', (ev) => {
  ev.preventDefault();
  const type = ev.dataTransfer.getData('text/plain');
  if (!ShopModel.TYPES[type]) return;
  const rect = canvas.getBoundingClientRect();
  const scale = preview ? (canvas.getBoundingClientRect().width / designWidth()) : 1;
  add(type, { x: (ev.clientX - rect.left) / scale, y: (ev.clientY - rect.top) / scale });
});
canvas.addEventListener('pointerdown', onPointerDown);
window.addEventListener('pointermove', onPointerMove);
window.addEventListener('pointerup', onPointerUp);
document.getElementById('undo').onclick = () => {
  if (!undo.length) return;
  redo.push(JSON.stringify(page));
  page = JSON.parse(undo.pop());
  renderAll();
};
document.getElementById('redo').onclick = () => {
  if (!redo.length) return;
  undo.push(JSON.stringify(page));
  page = JSON.parse(redo.pop());
  renderAll();
};
document.getElementById('copy').onclick = () => {
  const block = selectedBlock();
  if (!block) return;
  snapshot();
  const copy = ShopModel.clone(block);
  copy.id = 'b' + Date.now().toString(36);
  copy.desktop.x += 16; copy.desktop.y += 16;
  copy.mobile.x += 16; copy.mobile.y += 16;
  copy.zIndex = Math.max(0, ...page.blocks.map((b) => b.zIndex || 0)) + 1;
  page.blocks.push(copy);
  selected = copy.id;
  renderAll();
};
document.getElementById('del').onclick = () => {
  const block = selectedBlock();
  if (!block) return;
  if (block.locked) {
    document.getElementById('msg').textContent = '此模塊已鎖定，不能刪除';
    return;
  }
  snapshot();
  page.blocks = page.blocks.filter((b) => b.id !== selected);
  page.blocks.forEach((block) => { if (block.parentId === selected) block.parentId = ''; });
  selected = null;
  renderAll();
};
document.getElementById('up').onclick = () => order(1);
document.getElementById('down').onclick = () => order(-1);
document.getElementById('desk').onclick = () => { viewport = 'desktop'; renderAll(); };
document.getElementById('phone').onclick = () => { viewport = 'mobile'; renderAll(); };
document.getElementById('stage').addEventListener('contextmenu', showContextMenu);
document.getElementById('context-menu').addEventListener('click', (ev) => {
  const cmd = ev.target?.dataset?.cmd;
  if (cmd === 'add') {
    const canvasEl = document.getElementById('canvas');
    const rect = canvasEl.getBoundingClientRect();
    const x = Number(document.getElementById('context-menu').dataset.x) - rect.left;
    const y = Number(document.getElementById('context-menu').dataset.y) - rect.top;
    add('module', { x: Math.max(0, x), y: Math.max(0, y) });
    showTypeMenu(Number(document.getElementById('context-menu').dataset.x), Number(document.getElementById('context-menu').dataset.y) + 8);
  } else if (cmd === 'type') {
    showTypeMenu(Number(document.getElementById('context-menu').dataset.x), Number(document.getElementById('context-menu').dataset.y));
  } else if (cmd === 'behavior') {
    showBehaviorMenu(Number(document.getElementById('context-menu').dataset.x), Number(document.getElementById('context-menu').dataset.y));
  } else if (cmd === 'delete') document.getElementById('del').onclick();
  document.getElementById('context-menu').hidden = true;
});
document.getElementById('type-menu').addEventListener('click', (ev) => {
  const type = ev.target?.dataset?.type;
  const behavior = ev.target?.dataset?.behavior;
  if (type) convertSelected(type);
  if (behavior) applyBehavior(behavior);
});
window.addEventListener('pointerdown', (ev) => {
  if (!ev.target.closest?.('#context-menu') && !ev.target.closest?.('#type-menu')) hideMenus();
});
document.getElementById('preview').onclick = () => {
  preview = !preview;
  document.body.classList.toggle('preview', preview);
  document.getElementById('preview').textContent = preview ? '離開預覽' : '預覽';
  document.getElementById('msg').textContent = preview ? '預覽中' : '';
  renderAll();
};
document.getElementById('export').onclick = () => {
  const blob = new Blob([JSON.stringify({ ...meta, viewport, draft: ShopModel.normalize({ ...page, viewport }) }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (meta.slug || 'storefront') + '.json';
  a.click();
};
async function persist(publish, silent) {
  const msg = document.getElementById('msg');
  const saveBtn = document.getElementById('save');
  const pubBtn = document.getElementById('publish');
  if (!silent) {
    if (saveBtn.disabled || pubBtn.disabled) return;
    saveBtn.disabled = true;
    pubBtn.disabled = true;
    saveBtn.textContent = publish ? '儲存草稿' : '儲存中…';
    pubBtn.textContent = publish ? '發布中…' : '發布';
    msg.textContent = publish ? '發布中…' : '儲存中…';
  }
  try {
    const data = await api('/api/shop/canvas', { method: 'POST', body: JSON.stringify({ ...meta, isHome: meta.slug === 'site-chrome' ? false : !!meta.isHome, draft: page, publish }) });
    meta = { id: data.page.id, slug: data.page.slug, isHome: data.page.isHome };
    page = ShopModel.normalize(data.page.draft);
    dirty = false;
    if (!silent) msg.textContent = publish ? '已發布' : '草稿已儲存';
    else msg.textContent = '已自動儲存';
    renderAll();
  } catch (err) { msg.textContent = err.message; }
  finally {
    if (!silent) {
      saveBtn.disabled = false;
      pubBtn.disabled = false;
      saveBtn.textContent = '儲存草稿';
      pubBtn.textContent = '發布';
    }
  }
}
async function loadSlug(slug) {
  const data = await api('/api/shop/canvas?slug=' + encodeURIComponent(slug || 'home'));
  if (!data.page) return;
  meta = { id: data.page.id, slug: data.page.slug, isHome: data.page.isHome };
  page = ShopModel.normalize(data.page.draft || ShopModel.blankPage());
  undo = [];
  redo = [];
  const live = document.getElementById('live');
  const draftLink = document.getElementById('draft-link');
  const q = meta.slug && meta.slug !== 'home' ? '?page=' + encodeURIComponent(meta.slug) : '';
  live.href = '/shop.html' + q;
  draftLink.href = '/shop.html' + (q ? q + '&draft=1' : '?draft=1');
  renderAll();
}
async function refreshPages() {
  const data = await api('/api/shop/pages');
  pageChoices = (data.pages || []).filter((item) => item.slug && item.slug !== 'site-chrome');
}
async function deletePage(id) {
  const item = pageChoices.find((pageItem) => pageItem.id === id);
  if (!item) return;
  if (pageChoices.length <= 1) {
    document.getElementById('msg').textContent = '至少要保留一個頁面';
    return;
  }
  if (!window.confirm('刪除「' + item.title + '」？')) return;
  await api('/api/shop/pages/' + encodeURIComponent(id), { method: 'DELETE' });
  await refreshPages();
  if (meta.slug === item.slug) await loadSlug(pageChoices[0].slug);
  else renderLayers();
}
window.addEventListener('beforeunload', (ev) => {
  if (!dirty) return;
  ev.preventDefault();
  ev.returnValue = '';
});
document.getElementById('save').onclick = () => persist(false);
document.getElementById('publish').onclick = () => persist(true);
document.getElementById('to-phone').onclick = () => {
  snapshot();
  ShopModel.copyDesktopToMobile(page);
  viewport = 'mobile';
  renderAll();
  document.getElementById('msg').textContent = '已按 343/1200 換算手機座標，字級最少 14px，桌面版沒有被改動';
};
document.getElementById('new-page').onclick = async () => {
  const title = window.prompt('新頁面名稱');
  if (!title) return;
  const slug = window.prompt('網址代稱（小寫英文）', 'page');
  if (!slug) return;
  ready = false;
  const data = await api('/api/shop/canvas', { method: 'POST', body: JSON.stringify({ id: 'page_' + Date.now().toString(36), slug, isHome: false, draft: { title, blocks: [] } }) });
  ready = true;
  await refreshPages();
  await loadSlug(data.page.slug);
  document.getElementById('msg').textContent = '頁面連結 ' + pageHref(data.page.slug);
};
document.getElementById('add-page').onclick = () => document.getElementById('new-page').click();
document.getElementById('chrome').onclick = async () => {
  await persist(false, true);
  const existing = await api('/api/shop/canvas?slug=site-chrome');
  if (!existing.page) {
    await api('/api/shop/canvas', { method: 'POST', body: JSON.stringify({ id: 'page_site_chrome', slug: 'site-chrome', isHome: false, draft: { title: '頁首頁尾', blocks: [] } }) });
  }
  await loadSlug('site-chrome');
  document.getElementById('msg').textContent = '正在編輯共用頁首與頁尾。模塊可在右側選頁首或頁尾。發布後才會出現在店面。';
};
window.addEventListener('keydown', (ev) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return;
  if (ev.key === 'Escape') {
    if (preview) {
      preview = false;
      document.body.classList.remove('preview');
      document.getElementById('preview').textContent = '預覽';
      document.getElementById('msg').textContent = '';
      renderAll();
      return;
    }
    selected = null; mountChrome(); renderLayers(); renderInspector();
  }
  if (ev.key === 'Delete' || ev.key === 'Backspace') document.getElementById('del').onclick();
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); document.getElementById('undo').onclick(); }
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'y') { ev.preventDefault(); document.getElementById('redo').onclick(); }
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'd') { ev.preventDefault(); document.getElementById('copy').onclick(); }
  const block = selectedBlock();
  if (!block || block.locked) return;
  const step = ev.shiftKey ? 10 : 1;
  const box = boxOf(block);
  if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(ev.key)) {
    ev.preventDefault();
    snapshot();
    if (ev.key === 'ArrowLeft') box.x -= step;
    if (ev.key === 'ArrowRight') box.x += step;
    if (ev.key === 'ArrowUp') box.y -= step;
    if (ev.key === 'ArrowDown') box.y += step;
    applyBox(block);
  }
});
(async function init() {
  try {
    await refreshPages();
    const catalog = await fetch('/api/shop/catalog').then((res) => res.json());
    categories = [...new Set((catalog.products || []).map((item) => item.category).filter(Boolean))];
    await loadSlug('home');
    ready = true;
  } catch (err) {
    document.getElementById('msg').textContent = err.message + '。請先登入。';
  }
  renderAll();
})();
