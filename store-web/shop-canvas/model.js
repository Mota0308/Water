(function (root) {
  const TYPES = {
    text: { label: '文字方塊', w: 280, h: 80, props: { text: '文字', fontSize: 24, fontWeight: '500', align: 'left' } },
    image: { label: '圖片', w: 320, h: 200, props: { src: '', alt: '', fit: 'frame', contentWidth: 320 } },
    button: { label: '按鈕', w: 180, h: 52, props: { label: '按鈕', href: '' } },
    productCard: { label: '商品卡片', w: 260, h: 320, props: { name: '商品名稱', price: 'HK$0', src: '', href: '', sku: '', bindMode: 'product', collection: '', compareAt: '', padding: 10, showImage: true, showTitle: true, showPrice: true, showCompare: true, showCart: false } },
    card: { label: '卡片框架', w: 320, h: 220, props: { label: '卡片標題', text: '在這裡寫卡片內容' } },
    search: { label: '搜尋欄', w: 280, h: 48, props: { label: '搜尋商品', href: '' } },
    module: { label: '空白模塊', w: 320, h: 180, props: { text: '點一下選擇類型' } },
  };
  function blankPage() {
    return {
      title: '店面首頁',
      canvas: { desktopWidth: 1200, mobileWidth: 375, backgroundColor: '#ffffff' },
      blocks: [],
    };
  }
  function createBlock(type, index, viewport) {
    const spec = TYPES[type] || TYPES.text;
    const box = { x: viewport === 'mobile' ? 16 : 48, y: 32 + index * 16, width: viewport === 'mobile' ? Math.min(343, spec.w) : spec.w, height: spec.h };
    const other = viewport === 'mobile'
      ? { x: 48, y: box.y, width: spec.w, height: spec.h }
      : { x: 16, y: box.y, width: Math.min(343, spec.w), height: spec.h };
    return {
      id: 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      type: spec === TYPES[type] ? type : 'text',
      zIndex: index + 1,
      locked: false,
      visible: true,
      parentId: '',
      desktop: viewport === 'mobile' ? other : { ...box },
      mobile: viewport === 'mobile' ? { ...box } : other,
      props: { ...spec.props },
      action: {
        type: type === 'button' ? 'link' : 'none',
        href: '',
        targetId: '',
        modalTitle: '',
        modalBody: '',
        productId: '',
      },
      style: {
        backgroundColor: type === 'button' ? '#142033' : (type === 'card' || type === 'module' || type === 'search' ? '#ffffff' : 'transparent'),
        color: type === 'button' ? '#ffffff' : '#142033',
        borderRadius: ['button', 'productCard', 'card', 'search', 'module'].includes(type) ? 12 : 0,
        opacity: 1,
      },
    };
  }
  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }
  function num(value, fallback, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }
  function normalizeBlock(raw, index) {
    if (raw?.type === 'carousel') {
      raw = { ...raw, type: 'image', action: { ...(raw.action || {}), type: 'carousel' } };
    }
    const type = TYPES[raw?.type] ? raw.type : 'text';
    const made = createBlock(type, index, 'desktop');
    const box = (source, fallback) => ({
      x: num(source?.x, fallback.x, -200, 4000),
      y: num(source?.y, fallback.y, -200, 8000),
      width: num(source?.width, fallback.width, 24, 2400),
      height: num(source?.height, fallback.height, 24, 2400),
    });
    const props = { ...made.props, ...(raw?.props || {}) };
    props.fontSize = num(props.fontSize, 18, 12, 96);
    props.padding = num(props.padding, 10, 0, 48);
    props.bindMode = props.bindMode === 'collection' ? 'collection' : 'product';
    props.autoplay = props.autoplay !== false;
    props.interval = num(props.interval, 4, 2, 20);
    props.fit = ['frame', 'cover', 'contain'].includes(props.fit) ? props.fit : 'frame';
    props.slides = (Array.isArray(props.slides) ? props.slides : []).slice(0, 8).map((slide) => ({
      src: String(slide?.src || ''),
      alt: String(slide?.alt || '').slice(0, 200),
      href: String(slide?.href || '').slice(0, 500),
    }));
    ['showImage', 'showTitle', 'showPrice', 'showCompare', 'showCart'].forEach((key) => {
      if (typeof props[key] !== 'boolean') props[key] = made.props[key] !== false;
    });
    const desktopBox = box(raw?.desktop, made.desktop);
    const mobileBox = box(raw?.mobile, made.mobile);
    if (type === 'image') {
      props.contentWidth = num(props.contentWidth, desktopBox.width, 24, 4000);
    }
    return {
      ...made,
      ...raw,
      id: String(raw?.id || made.id).slice(0, 40),
      type,
      zIndex: num(raw?.zIndex, index + 1, 1, 999),
      locked: !!raw?.locked,
      visible: raw?.visible !== false,
      parentId: String(raw?.parentId || ''),
      desktop: desktopBox,
      mobile: mobileBox,
      props,
      action: { ...made.action, ...(raw?.action || {}) },
      style: { ...made.style, ...(raw?.style || {}) },
      layout: {
        desktop: { fontSize: num(raw?.layout?.desktop?.fontSize, props.fontSize, 12, 96) },
        mobile: { fontSize: num(raw?.layout?.mobile?.fontSize, props.fontSize, 14, 96) },
      },
    };
  }
  function normalize(raw) {
    const page = raw && typeof raw === 'object' ? raw : blankPage();
    return {
      title: String(page.title || '店面頁面').slice(0, 80),
      viewport: page.viewport === 'mobile' ? 'mobile' : 'desktop',
      canvas: {
        desktopWidth: 1200,
        mobileWidth: 375,
        backgroundColor: /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(page.canvas?.backgroundColor || '') ? page.canvas.backgroundColor : '#ffffff',
      },
      blocks: (Array.isArray(page.blocks) ? page.blocks : []).slice(0, 80).map(normalizeBlock),
    };
  }
  function copyDesktopToMobile(page) {
    const desktopW = 1200;
    const mobileW = 375;
    const pad = 16;
    const inner = mobileW - pad * 2;
    const scale = inner / desktopW;
    page.blocks.forEach((block) => {
      const desk = block.desktop || {};
      const width = Math.max(24, Number(desk.width) || 24);
      const height = Math.max(24, Number(desk.height) || 24);
      let x = Math.round((Number.isFinite(Number(desk.x)) ? Number(desk.x) : 0) * scale) + pad;
      let y = Math.max(0, Math.round((Number.isFinite(Number(desk.y)) ? Number(desk.y) : 0) * scale));
      let w = Math.max(24, Math.round(width * scale));
      let h = Math.max(24, Math.round(height * scale));
      if (x < pad) x = pad;
      if (x + w > mobileW - pad) w = Math.max(24, mobileW - pad - x);
      if (w > inner) { w = inner; x = pad; }
      block.mobile = { x, y, width: w, height: h };
      const base = Number(block.layout?.desktop?.fontSize || block.props?.fontSize || 18);
      const next = Math.max(14, Math.min(96, Math.round((Number.isFinite(base) ? base : 18) * Math.max(scale, 0.55))));
      block.layout = block.layout || { desktop: { fontSize: base }, mobile: { fontSize: next } };
      block.layout.desktop = { fontSize: Number.isFinite(base) ? base : 18 };
      block.layout.mobile = { fontSize: next };
    });
    return page;
  }
  root.ShopModel = { TYPES, blankPage, createBlock, clone, normalize, copyDesktopToMobile };
})(window);
