const CART_KEY = 'shop_cart_v1';
const state = { products: [], category: '全部', q: '', freeShippingFrom: 300 };

function money(n) {
  return `HK$${Number(n || 0).toFixed(2)}`;
}
function cart() {
  try { return JSON.parse(localStorage.getItem(CART_KEY) || '[]'); } catch { return []; }
}
function saveCart(rows) {
  localStorage.setItem(CART_KEY, JSON.stringify(rows));
  renderCartButton();
  renderLines();
}
function flashAdded(button) {
  renderCartButton();
  const cartBtn = document.getElementById('cartBtn');
  const n = cart().reduce((s, r) => s + r.qty, 0);
  if (cartBtn) cartBtn.textContent = '已加入 · 購物車 (' + n + ')';
  clearTimeout(state.flashTimer);
  state.flashTimer = setTimeout(renderCartButton, 900);
  if (!button || button.disabled) return;
  const label = button.textContent;
  button.classList.add('added');
  button.textContent = '已加入';
  clearTimeout(button._addedTimer);
  button._addedTimer = setTimeout(() => {
    if (!button.isConnected) return;
    button.classList.remove('added');
    button.textContent = label === '已加入' ? '加入購物車' : label;
  }, 900);
}
function renderCartButton() {
  const n = cart().reduce((s, r) => s + r.qty, 0);
  document.getElementById('cartBtn').textContent = `購物車 (${n})`;
}
function filtered() {
  const q = state.q.trim().toLowerCase();
  return state.products.filter((p) => {
    if (state.category !== '全部' && p.category !== state.category) return false;
    if (!q) return true;
    return [p.name, p.nameEn, p.sku, p.brand, p.color, p.size].join(' ').toLowerCase().includes(q);
  });
}
function renderCats() {
  const cats = ['全部', ...new Set(state.products.map((p) => p.category))];
  document.getElementById('cats').innerHTML = cats.map((c) =>
    `<button type="button" class="${c === state.category ? 'on' : ''}" data-cat="${c}">${c}</button>`
  ).join('');
}
function renderGrid() {
  const rows = filtered();
  const grid = document.getElementById('grid');
  if (!rows.length) {
    grid.innerHTML = '<p class="empty">沒有符合的商品。</p>';
    return;
  }
  grid.innerHTML = rows.map((p) => `
    <article class="card">
      <div class="ph">${p.imageUrl ? `<img alt="" src="${p.imageUrl}">` : '無圖'}</div>
      <div class="body">
        <div class="sku">${p.sku || ''}</div>
        <div class="name">${p.name}</div>
        <div class="meta">${[p.brand, p.color, p.size].filter(Boolean).join(' · ')} · 庫存 ${p.stock}</div>
        <div class="price">${money(p.price)}${p.compareAt ? `<span class="was">${money(p.compareAt)}</span>` : ''}</div>
        <button class="add" type="button" data-id="${p.id}" ${p.stock < 1 ? 'disabled' : ''}>${p.stock < 1 ? '缺貨' : '加入購物車'}</button>
      </div>
    </article>
  `).join('');
}
function renderLines() {
  const rows = cart();
  const box = document.getElementById('lines');
  if (!rows.length) {
    box.innerHTML = '<p class="empty">購物車是空的。</p>';
    document.getElementById('sum').textContent = '';
    return;
  }
  box.innerHTML = rows.map((r) => `
    <div class="row">
      <div>
        <div>${r.name}</div>
        <div class="sku">${r.size} · ${money(r.price)}</div>
        <div class="qty">
          <button type="button" data-dec="${r.id}">−</button>
          <span>${r.qty}</span>
          <button type="button" data-inc="${r.id}">+</button>
        </div>
      </div>
      <div>${money(r.price * r.qty)}</div>
    </div>
  `).join('');
  const sub = rows.reduce((s, r) => s + r.price * r.qty, 0);
  const ship = document.getElementById('fulfillment').value === 'delivery' && sub < state.freeShippingFrom ? 40 : 0;
  document.getElementById('sum').textContent =
    `小計 ${money(sub)}　運費 ${money(ship)}　合計 ${money(sub + ship)}（滿 ${money(state.freeShippingFrom)} 送貨免運）`;
}
document.getElementById('grid').addEventListener('click', (e) => {
  const cat = e.target?.dataset?.shopCat;
  if (cat && state.page) {
    state.category = state.category === cat ? '全部' : cat;
    renderPublished(state.page);
    return;
  }
  const id = e.target?.dataset?.id;
  if (!id) return;
  const p = state.products.find((x) => x.id === id);
  if (!p) return;
  const rows = cart();
  const hit = rows.find((r) => r.id === id);
  if (hit) hit.qty = Math.min(p.stock, hit.qty + 1);
  else rows.push({ id: p.id, name: p.name, size: p.size, price: p.price, qty: 1 });
  saveCart(rows);
  flashAdded(e.target);
});
document.getElementById('cats').addEventListener('click', (e) => {
  const cat = e.target?.dataset?.cat;
  if (!cat) return;
  state.category = cat;
  renderCats();
  renderGrid();
});
document.getElementById('q').addEventListener('input', (e) => {
  state.q = e.target.value;
  if (state.page) renderPublished(state.page);
  else renderGrid();
});
document.getElementById('cartBtn').onclick = () => document.getElementById('mask').classList.add('open');
document.getElementById('close').onclick = () => document.getElementById('mask').classList.remove('open');
document.getElementById('mask').addEventListener('click', (e) => {
  if (e.target.id === 'mask') document.getElementById('mask').classList.remove('open');
});
document.getElementById('lines').addEventListener('click', (e) => {
  const dec = e.target?.dataset?.dec;
  const inc = e.target?.dataset?.inc;
  const id = dec || inc;
  if (!id) return;
  const rows = cart();
  const hit = rows.find((r) => r.id === id);
  const p = state.products.find((x) => x.id === id);
  if (!hit) return;
  hit.qty += inc ? 1 : -1;
  if (p) hit.qty = Math.min(hit.qty, p.stock);
  saveCart(hit.qty < 1 ? rows.filter((r) => r.id !== id) : rows);
});
document.getElementById('fulfillment').onchange = renderLines;
document.getElementById('place').onclick = async () => {
  const msg = document.getElementById('msg');
  const place = document.getElementById('place');
  if (place.disabled) return;
  place.disabled = true;
  place.classList.add('is-busy');
  place.textContent = '提交中…';
  msg.textContent = '提交中…';
  try {
    const res = await fetch('/api/shop/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: document.getElementById('name').value,
        phone: document.getElementById('phone').value,
        fulfillment: document.getElementById('fulfillment').value,
        address: document.getElementById('address').value,
        note: document.getElementById('note').value,
        items: cart().map((r) => ({ productId: r.id, qty: r.qty })),
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '下單失敗');
    saveCart([]);
    msg.textContent = `訂單已提交：${data.order.id}，合計 ${money(data.order.total)}。付款與出貨稍後由店員跟進。`;
  } catch (err) {
    msg.textContent = String(err.message || err);
  } finally {
    place.disabled = false;
    place.classList.remove('is-busy');
    place.textContent = '提交訂單';
  }
};

function productCard(p) {
  return `
    <article class="card">
      <div class="ph">${p.imageUrl ? `<img alt="" src="${p.imageUrl}">` : '無圖'}</div>
      <div class="body">
        <div class="sku">${p.sku || ''}</div>
        <div class="name">${p.name}</div>
        <div class="meta">${[p.brand, p.color, p.size].filter(Boolean).join(' · ')} · 庫存 ${p.stock}</div>
        <div class="price">${money(p.price)}${p.compareAt ? `<span class="was">${money(p.compareAt)}</span>` : ''}</div>
        <button class="add" type="button" data-id="${p.id}" ${p.stock < 1 ? 'disabled' : ''}>${p.stock < 1 ? '缺貨' : '加入購物車'}</button>
      </div>
    </article>`;
}
function pickedProducts(frame) {
  const wanted = new Set((frame.productIds || []).map((id) => String(id).toLowerCase()));
  if (!wanted.size) return [];
  return state.products.filter((p) => wanted.has(String(p.id).toLowerCase()) || wanted.has(String(p.sku || '').toLowerCase()));
}
function categoryNames() {
  return [...new Set(state.products.map((p) => p.category).filter(Boolean))];
}
function stopCarousels() {
  (state.timers || []).forEach((id) => clearInterval(id));
  state.timers = [];
}
function mountCarousel(el, frame) {
  const slides = frame.slides || [];
  if (!slides.length) {
    el.textContent = '輪播';
    return;
  }
  let index = 0;
  const img = document.createElement('img');
  img.alt = '';
  img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block';
  el.appendChild(img);
  function show() {
    const slide = slides[index % slides.length];
    img.src = slide.imageUrl;
    el.onclick = () => { if (slide.link) location.href = slide.link; };
    el.style.cursor = slide.link ? 'pointer' : 'default';
  }
  show();
  if (slides.length > 1) state.timers.push(setInterval(() => { index += 1; show(); }, 4000));
}
function renderPublished(page) {
  state.page = page;
  stopCarousels();
  document.querySelector('header h1').textContent = page.title || '網購';
  let bar = document.getElementById('notice-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'notice-bar';
    bar.style.cssText = 'background:#0f6e56;color:#fff;text-align:center;padding:8px 12px;font-size:14px';
    document.body.insertBefore(bar, document.querySelector('main'));
  }
  bar.textContent = page.notice || '';
  bar.style.display = page.notice ? 'block' : 'none';
  document.getElementById('cats').style.display = 'none';
  const main = document.querySelector('main');
  if (main) { main.style.maxWidth = 'none'; main.style.padding = '0'; main.style.margin = '0'; }
  const grid = document.getElementById('grid');
  grid.style.display = 'block';
  grid.innerHTML = '<div id="board" style="position:relative;width:100%;min-height:calc(100vh - 64px);background:#fff"></div>';
  const board = document.getElementById('board');
  const hasProducts = page.frames.some((frame) => frame.kind === 'products' || frame.kind === 'picks');
  document.getElementById('cartBtn').style.display = hasProducts ? '' : 'none';
  page.frames.forEach((frame) => {
    const linked = frame.link && !['products', 'picks', 'carousel', 'categories'].includes(frame.kind);
    const el = document.createElement(linked ? 'a' : 'div');
    if (linked) {
      el.href = frame.link;
      el.style.color = 'inherit';
      el.style.textDecoration = 'none';
    }
    el.style.position = 'absolute';
    el.style.left = frame.x + '%';
    el.style.top = frame.y + 'px';
    el.style.width = frame.w + '%';
    el.style.height = frame.h + 'px';
    el.style.overflow = 'auto';
    el.style.fontWeight = frame.bold ? '700' : '500';
    el.style.textAlign = frame.align || 'left';
    el.style.fontSize = (frame.fontSize || 18) + 'px';
    if (frame.kind === 'image' && frame.imageUrl) {
      el.innerHTML = `<img alt="" src="${frame.imageUrl}" style="width:100%;height:100%;object-fit:cover">`;
    } else if (frame.kind === 'carousel') {
      mountCarousel(el, frame);
    } else if (frame.kind === 'products') {
      el.innerHTML = `<div class="grid">${filtered().map(productCard).join('') || '<p class="empty">沒有符合的商品。</p>'}</div>`;
    } else if (frame.kind === 'picks') {
      const rows = pickedProducts(frame);
      el.innerHTML = `<div class="grid">${rows.map(productCard).join('') || '<p class="empty">尚未指定商品。</p>'}</div>`;
    } else if (frame.kind === 'categories') {
      el.innerHTML = `<div class="cats">${categoryNames().map((name) => `<button type="button" data-shop-cat="${name}">${name}</button>`).join('')}</div>`;
    } else {
      el.textContent = frame.text || '';
    }
    board.appendChild(el);
  });
}
(async function init() {
  const params = new URLSearchParams(location.search);
  const slug = params.get('page') || 'home';
  const draft = params.get('draft') === '1';
  const pageRes = await fetch(draft
    ? '/api/shop/canvas?slug=' + encodeURIComponent(slug)
    : '/api/shop/pages/' + encodeURIComponent(slug), { credentials: 'include' });
  const catalogRes = await fetch('/api/shop/catalog');
  const catalog = await catalogRes.json();
  if (!catalogRes.ok) throw new Error(catalog.error || '讀取商品失敗');
  state.products = catalog.products || [];
  state.freeShippingFrom = Number(catalog.freeShippingFrom) || 300;
  if (pageRes.ok) {
    const data = await pageRes.json();
    const canvas = draft ? data.page?.draft : data.page?.canvas;
    if (canvas && Array.isArray(canvas.blocks) && canvas.blocks.length && window.ShopCanvas) {
      document.querySelector('header h1').textContent = canvas.title || '網購';
      document.getElementById('cats').style.display = 'none';
      const main = document.querySelector('main');
      if (main) { main.style.maxWidth = 'none'; main.style.padding = '0'; }
      const grid = document.getElementById('grid');
      grid.innerHTML = '<div id="board" style="margin:0 auto"></div>';
      const viewport = window.innerWidth < 760 ? 'mobile' : 'desktop';
      if (window.ShopActions) {
        ShopActions.handlers['shop:addToCart'] = function (detail) {
          const key = String(detail.productId || detail.sku || '').toLowerCase();
          const product = state.products.find((item) => String(item.id).toLowerCase() === key || String(item.sku || '').toLowerCase() === key);
          if (!product) return;
          const rows = cart();
          const hit = rows.find((row) => row.id === product.id);
          if (hit) hit.qty = Math.min(product.stock, hit.qty + 1);
          else rows.push({ id: product.id, name: product.name, size: product.size, price: product.price, qty: 1 });
          saveCart(rows);
          flashAdded();
          document.getElementById('mask').classList.add('open');
        };
      }
      function productBySku(sku) {
        const key = String(sku || '').toLowerCase();
        if (!key) return null;
        return state.products.find((item) => String(item.sku || '').toLowerCase() === key);
      }
      function hydrateCards(root) {
        root.querySelectorAll('[data-sku]').forEach((el) => {
          const hit = productBySku(el.dataset.sku);
          if (!hit) return;
          const img = el.querySelector('img');
          if (img && hit.imageUrl) img.src = hit.imageUrl;
          const nodes = el.querySelectorAll('div');
          if (nodes[0]) nodes[0].textContent = hit.name || '';
          if (nodes[1]) nodes[1].textContent = 'HK$' + Number(hit.price).toFixed(2);
        });
      }
      function pageBottom(doc, mode) {
        const boxes = (doc?.blocks || []).map((block) => (mode === 'mobile' ? block.mobile : block.desktop));
        return Math.max(900, ...boxes.map((box) => (box?.y || 0) + (box?.height || 0)), 0) + 48;
      }
      function scaleBoard(board, mode, doc) {
        const design = mode === 'mobile' ? 375 : 1200;
        const scale = document.documentElement.clientWidth / design;
        board.style.zoom = '';
        board.style.transformOrigin = 'top left';
        board.style.transform = 'scale(' + scale + ')';
        board.style.margin = '0';
        board.style.height = Math.round(pageBottom(doc, mode) * scale) + 'px';
      }
      function showBoard() {
        const mode = window.innerWidth < 760 ? 'mobile' : 'desktop';
        const board = document.getElementById('board');
        ShopCanvas.render(board, canvas, mode, { mode: 'live' });
        hydrateCards(board);
        scaleBoard(board, mode, canvas);
        ['chrome-head', 'chrome-foot'].forEach((id) => {
          const node = document.getElementById(id);
          if (node && node.dataset.ready === '1') {
            const doc = JSON.parse(node.dataset.page);
            ShopCanvas.render(node, doc, mode, { mode: 'live' });
            scaleBoard(node, mode, doc);
          }
        });
      }
      showBoard();
      window.addEventListener('resize', showBoard);
      window.addEventListener('shop:search', (ev) => {
        state.q = ev.detail?.q || '';
        const board = document.getElementById('board');
        const rows = filtered();
        const box = document.createElement('div');
        box.className = 'grid';
        box.style.padding = '16px';
        box.innerHTML = rows.map((p) => `
          <article class="card">
            <div class="ph">${p.imageUrl ? `<img alt="" src="${p.imageUrl}">` : '無圖'}</div>
            <div class="body"><div class="name">${p.name}</div><div class="price">HK$${Number(p.price).toFixed(2)}</div>
            <button class="add" type="button" data-id="${p.id}" ${p.stock < 1 ? 'disabled' : ''}>加入購物車</button></div>
          </article>`).join('') || '<p class="empty">沒有符合的商品。</p>';
        board.replaceWith(box);
        box.id = 'board';
      });
      if (slug !== 'site-chrome') {
        const chromeRes = await fetch('/api/shop/pages/site-chrome');
        if (chromeRes.ok) {
          const chrome = (await chromeRes.json()).page?.canvas;
          if (chrome && Array.isArray(chrome.blocks) && chrome.blocks.length) {
            const head = { ...chrome, blocks: chrome.blocks.filter((b) => b.props?.slot !== 'footer') };
            const foot = { ...chrome, blocks: chrome.blocks.filter((b) => b.props?.slot === 'footer') };
            const grid = document.getElementById('grid');
            const top = document.createElement('div');
            top.id = 'chrome-head';
            top.dataset.ready = '1';
            top.dataset.page = JSON.stringify(head);
            const bottom = document.createElement('div');
            bottom.id = 'chrome-foot';
            bottom.dataset.ready = '1';
            bottom.dataset.page = JSON.stringify(foot);
            grid.prepend(top);
            grid.append(bottom);
            showBoard();
          }
        }
      }
      return;
    }
  }
  renderCats();
  renderGrid();
  renderCartButton();
  renderLines();
})().catch((e) => {
  document.getElementById('grid').innerHTML = `<p class="empty">${e.message || e}</p>`;
});
