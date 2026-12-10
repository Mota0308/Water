(function (root) {
  function boxOf(block, viewport) {
    return viewport === 'mobile' ? block.mobile : block.desktop;
  }
  function imageDisplayWidth(props, box) {
    const w = Number(props?.contentWidth);
    return w > 0 ? w : Math.max(24, box.width || 320);
  }
  function styleImageContent(img, props, box) {
    const fit = props?.fit || 'frame';
    if (fit === 'cover' || fit === 'contain') {
      img.style.cssText = 'width:100%;height:100%;display:block;object-fit:' + fit;
      return;
    }
    const width = imageDisplayWidth(props, box);
    img.style.cssText = 'width:' + width + 'px;height:auto;max-width:none;display:block;position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);';
  }
  function paintBlock(block, viewport, mode) {
    const box = boxOf(block, viewport);
    const el = document.createElement('div');
    el.dataset.block = block.id;
    el.style.position = 'absolute';
    el.style.left = box.x + 'px';
    el.style.top = box.y + 'px';
    el.style.width = box.width + 'px';
    el.style.height = box.height + 'px';
    el.style.zIndex = String(block.zIndex || 1);
    el.style.boxSizing = 'border-box';
    el.style.overflow = 'hidden';
    el.style.opacity = String(block.style?.opacity ?? 1);
    el.style.borderRadius = (block.style?.borderRadius || 0) + 'px';
    el.style.background = block.style?.backgroundColor || 'transparent';
    el.style.color = block.style?.color || '#142033';
    el.style.display = block.visible === false ? 'none' : 'block';
    const p = block.props || {};
    if (block.type === 'text') {
      el.textContent = p.text || '';
      el.style.fontSize = ((block.layout && block.layout[viewport] && block.layout[viewport].fontSize) || p.fontSize || 18) + 'px';
      el.style.fontWeight = p.fontWeight || '500';
      el.style.textAlign = p.align || 'left';
      el.style.padding = '8px';
      el.style.whiteSpace = 'pre-wrap';
    } else if (block.type === 'image' && block.action?.type !== 'carousel') {
      if (p.src) {
        const img = document.createElement('img');
        img.src = p.src;
        img.alt = p.alt || '';
        img.draggable = false;
        styleImageContent(img, p, box);
        el.appendChild(img);
      }
    } else if (block.type === 'button') {
      el.textContent = p.label || '按鈕';
      el.style.display = block.visible === false ? 'none' : 'grid';
      el.style.placeItems = 'center';
      el.style.textDecoration = 'none';
      el.style.fontWeight = '650';
    } else if (block.type === 'productCard') {
      el.dataset.sku = p.sku || '';
      el.dataset.collection = p.collection || p.category || '';
      el.innerHTML = '';
      el.style.padding = (p.padding || 0) + 'px';
      const show = (key, fallback) => (typeof p[key] === 'boolean' ? p[key] : fallback);
      if (show('showImage', true) && p.src) {
        const img = document.createElement('img');
        img.src = p.src;
        img.alt = p.name || '';
        img.style.cssText = 'width:100%;height:58%;object-fit:cover;display:block';
        el.appendChild(img);
      }
      if (show('showTitle', true)) {
        const name = document.createElement('div');
        const head = p.bindMode === 'collection' ? (p.collection || p.category || '分類') : (p.name || '');
        name.textContent = head;
        name.style.cssText = 'padding:8px 10px 0;font-weight:700';
        el.appendChild(name);
      }
      if (show('showPrice', true)) {
        const price = document.createElement('div');
        price.textContent = p.price || '';
        price.style.padding = '4px 10px 0';
        el.appendChild(price);
      }
      if (show('showCompare', true) && p.compareAt) {
        const was = document.createElement('div');
        was.textContent = p.compareAt;
        was.style.cssText = 'padding:0 10px 8px;text-decoration:line-through;color:#8aa;font-size:13px';
        el.appendChild(was);
      }
      if (show('showCart', false)) {
        const cart = document.createElement('div');
        cart.textContent = '加入購物車';
        cart.style.cssText = 'margin:8px 10px 10px;background:#142033;color:#fff;text-align:center;border-radius:8px;padding:6px';
        el.appendChild(cart);
      }
    } else if (block.type === 'search') {
      el.style.border = '1px solid #d5deea';
      el.style.display = block.visible === false ? 'none' : 'grid';
      el.style.placeItems = 'center';
      el.style.padding = '0 8px';
      el.style.background = '#fff';
      const input = document.createElement('input');
      input.placeholder = p.label || '搜尋商品';
      input.style.cssText = 'width:100%;border:0;outline:none;background:transparent;font:inherit';
      if (mode !== 'live') input.readOnly = true;
      input.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Enter' || mode !== 'live') return;
        ev.preventDefault();
        ev.stopPropagation();
        root.dispatchEvent(new CustomEvent('shop:search', { detail: { q: input.value } }));
      });
      el.appendChild(input);
    } else if (block.type === 'image' && block.action?.type === 'carousel') {
      const slides = (Array.isArray(p.slides) ? p.slides : []).filter((slide) => slide.src);
      el.style.background = '#e8eef6';
      el.style.display = block.visible === false ? 'none' : 'grid';
      el.style.placeItems = 'center';
      if (!slides.length) {
        el.textContent = '輪播圖';
        el.style.color = '#5c6b80';
      } else {
        let index = 0;
        const img = document.createElement('img');
        img.alt = '';
        styleImageContent(img, p, box);
        const show = () => {
          const slide = slides[index];
          img.src = slide.src;
          img.alt = slide.alt || '';
        };
        show();
        el.appendChild(img);
        if (mode === 'live' && slides.length > 1) {
          const buttonStyle = 'position:absolute;top:50%;transform:translateY(-50%);border:0;background:rgba(255,255,255,.85);border-radius:999px;width:32px;height:32px;cursor:pointer';
          const prev = document.createElement('button');
          const next = document.createElement('button');
          prev.type = 'button';
          next.type = 'button';
          prev.textContent = '‹';
          next.textContent = '›';
          prev.style.cssText = buttonStyle + ';left:8px';
          next.style.cssText = buttonStyle + ';right:8px';
          const go = (step) => { index = (index + step + slides.length) % slides.length; show(); };
          prev.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); go(-1); });
          next.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); go(1); });
          el.appendChild(prev);
          el.appendChild(next);
          img.addEventListener('click', (ev) => {
            const href = slides[index]?.href;
            if (!href) return;
            ev.preventDefault();
            ev.stopPropagation();
            location.href = href;
          });
          if (p.autoplay !== false) {
            setInterval(go, Math.max(2, Number(p.interval) || 4) * 1000, 1);
          }
        }
      }
    } else if (block.type === 'module') {
      el.style.border = '1.5px dashed #0f6e56';
      el.style.display = block.visible === false ? 'none' : 'grid';
      el.style.placeItems = 'center';
      el.style.color = '#0f6e56';
      el.textContent = '點一下選擇類型';
    } else if (block.type === 'card') {
      el.style.boxShadow = '0 8px 24px rgba(20,32,51,.08)';
      el.style.border = '1px solid #e4eaf2';
      el.style.padding = '16px';
      const title = document.createElement('div');
      title.textContent = p.label || '';
      title.style.fontWeight = '700';
      title.style.marginBottom = '8px';
      const body = document.createElement('div');
      body.textContent = p.text || '';
      body.style.whiteSpace = 'pre-wrap';
      el.appendChild(title);
      el.appendChild(body);
    }
    if (mode === 'live' && block.type !== 'search' && block.action?.type !== 'carousel') {
      const action = block.action || { type: 'none', href: p.href || '' };
      const href = action.href || p.href || '';
      if (action.type === 'modal' || href) el.style.cursor = 'pointer';
      el.addEventListener('click', (ev) => {
        if (action.type === 'modal') {
          ev.preventDefault();
          ev.stopPropagation();
          if (window.ShopActions) window.ShopActions.run(action, block);
          return;
        }
        if (!href) return;
        ev.preventDefault();
        ev.stopPropagation();
        location.href = href;
      });
    }
    return el;
  }
  function render(host, page, viewport, options) {
    const width = viewport === 'mobile' ? 375 : 1200;
    host.innerHTML = '';
    const blocks = page.blocks || [];
    const bottom = Math.max(900, ...blocks.map((block) => {
      const box = boxOf(block, viewport);
      return (box?.y || 0) + (box?.height || 0);
    }), 0) + 48;
    host.style.width = width + 'px';
    host.style.minHeight = bottom + 'px';
    host.style.height = bottom + 'px';
    host.style.position = 'relative';
    host.style.background = page.canvas?.backgroundColor || '#fff';
    const mode = options?.mode === 'live' ? 'live' : 'edit';
    (page.blocks || []).slice().sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0)).forEach((block) => {
      host.appendChild(paintBlock(block, viewport, mode));
    });
  }
  root.ShopCanvas = { render, boxOf };
})(window);
