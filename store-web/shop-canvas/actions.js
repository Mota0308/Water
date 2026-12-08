(function (root) {
  function emit(name, detail) {
    root.dispatchEvent(new CustomEvent(name, { detail }));
    const handler = ShopActions.handlers[name];
    if (typeof handler === 'function') return handler(detail);
    return undefined;
  }
  function ensureModal() {
    let mask = document.getElementById('shop-modal');
    if (mask) return mask;
    mask = document.createElement('div');
    mask.id = 'shop-modal';
    mask.style.cssText = 'position:fixed;inset:0;background:rgba(16,24,40,.45);display:none;z-index:90;place-items:center';
    mask.innerHTML = '<div style="background:#fff;border-radius:16px;max-width:420px;width:calc(100% - 32px);padding:18px"><strong id="shop-modal-title"></strong><p id="shop-modal-body" style="white-space:pre-wrap"></p><button type="button" id="shop-modal-close">關閉</button></div>';
    mask.addEventListener('click', (ev) => { if (ev.target === mask || ev.target.id === 'shop-modal-close') mask.style.display = 'none'; });
    document.body.appendChild(mask);
    return mask;
  }
  const ShopActions = {
    handlers: {
      'shop:addToCart': null,
      'shop:selectVariant': null,
      'shop:submitForm': null,
    },
    addToCart(detail) { return emit('shop:addToCart', detail); },
    selectVariant(detail) { return emit('shop:selectVariant', detail); },
    submitForm(detail) { return emit('shop:submitForm', detail); },
    run(action, block) {
      const kind = action?.type || 'none';
      if (kind === 'none') return;
      if (kind === 'link' && action.href) {
        location.href = action.href;
        return;
      }
      if (kind === 'page' && action.pageSlug) {
        location.href = '/shop.html?page=' + encodeURIComponent(action.pageSlug);
        return;
      }
      if (kind === 'scrollTo' && action.targetId) {
        const target = document.querySelector('[data-block="' + action.targetId + '"]');
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      if (kind === 'modal') {
        const mask = ensureModal();
        document.getElementById('shop-modal-title').textContent = action.modalTitle || '說明';
        document.getElementById('shop-modal-body').textContent = action.modalBody || '';
        mask.style.display = 'grid';
        return;
      }
      if (kind === 'addToCart') {
        ShopActions.addToCart({
          productId: action.productId || block?.props?.sku || '',
          sku: block?.props?.sku || '',
          blockId: block?.id || '',
        });
      }
    },
  };
  root.ShopActions = ShopActions;
})(window);
