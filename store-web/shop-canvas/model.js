(function (root) {
  const TYPES = {
    text: { label: '文字方塊', w: 280, h: 80, props: { text: '文字', fontSize: 24, fontWeight: '500', align: 'left' } },
    image: { label: '圖片', w: 320, h: 200, props: { src: '', alt: '', fit: 'cover' } },
    button: { label: '按鈕', w: 180, h: 52, props: { label: '按鈕', href: '' } },
    productCard: { label: '商品卡片', w: 260, h: 320, props: { name: '商品名稱', price: 'HK$0', src: '', href: '', sku: '' } },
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
  root.ShopModel = { TYPES, blankPage, createBlock, clone };
})(window);
