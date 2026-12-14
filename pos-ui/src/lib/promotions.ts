export type BundlePromotion = {
  id: string
  name: string
  type?: string
  active?: boolean
  stackable?: boolean
  autoIncrement?: boolean
  platforms?: string[]
  memberLevels?: string[]
  startDate?: string
  endDate?: string
  buyQty?: number
  minDistinct?: number
  fixedTotal?: number
  productIds?: string[]
}

export type PricedCartLine = {
  productId: string
  transferProductId?: string
  qty: number
  unitPrice: number
  lineTotal: number
  name?: string
  promotionId?: string
  promotionName?: string
}

function ymdHongKong(at = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at)
}

function activeOn(promo: BundlePromotion, ymd: string) {
  if (promo.active === false) return false
  const start = String(promo.startDate || '')
  const end = String(promo.endDate || '')
  return !!start && !!end && ymd >= start && ymd <= end
}

function matchesMember(promo: BundlePromotion, memberLevel?: string) {
  const levels = promo.memberLevels || []
  if (!levels.length) return true
  if (!memberLevel) return false
  return levels.includes(memberLevel)
}

function pickBundleUnits(
  units: { uid: string; itemIndex: number; productKey: string; unitPrice: number }[],
  buyQty: number,
  minDistinct: number,
) {
  if (units.length < buyQty) return null
  const byProduct = new Map<string, typeof units>()
  for (const u of units) {
    const list = byProduct.get(u.productKey) || []
    list.push(u)
    byProduct.set(u.productKey, list)
  }
  if (byProduct.size < minDistinct) return null
  const productOrder = [...byProduct.entries()]
    .map(([key, list]) => ({
      key,
      list: list.slice().sort((a, b) => b.unitPrice - a.unitPrice),
      maxPrice: Math.max(...list.map((x) => x.unitPrice)),
    }))
    .sort((a, b) => b.maxPrice - a.maxPrice)
  const picked: typeof units = []
  const used = new Set<string>()
  for (let i = 0; i < minDistinct; i++) {
    const u = productOrder[i]?.list.find((x) => !used.has(x.uid))
    if (!u) return null
    picked.push(u)
    used.add(u.uid)
  }
  const rest = units.filter((u) => !used.has(u.uid)).sort((a, b) => b.unitPrice - a.unitPrice)
  while (picked.length < buyQty && rest.length) {
    const u = rest.shift()!
    picked.push(u)
    used.add(u.uid)
  }
  return picked.length === buyQty ? picked : null
}

export function applyBundleFixedPromotions(
  pricedItems: PricedCartLine[],
  opts: {
    promotions?: BundlePromotion[]
    memberLevel?: string
    platform?: string
    at?: Date
    hasManualDiscount?: boolean
  } = {},
) {
  const items = pricedItems.map((it) => ({ ...it }))
  const platform = opts.platform || 'POS'
  const ymd = ymdHongKong(opts.at || new Date())
  const promotions = (opts.promotions || [])
    .filter((p) => p && (p.type || 'bundle_fixed') === 'bundle_fixed')
    .filter((p) => activeOn(p, ymd))
    .filter((p) => (p.platforms || ['POS']).includes(platform))
    .filter((p) => matchesMember(p, opts.memberLevel))
    .filter((p) => !(opts.hasManualDiscount && !p.stackable))

  if (!promotions.length || !items.length) {
    return { items, applied: null as null | Record<string, unknown>, promotionDiscount: 0 }
  }

  type Candidate = {
    promo: BundlePromotion
    items: PricedCartLine[]
    sets: number
    discount: number
  }
  const candidates: Candidate[] = []

  for (const promo of promotions) {
    const pool = new Set((promo.productIds || []).map(String))
    if (!pool.size) continue
    let working = items.map((it) => ({ ...it }))
    let sets = 0
    let totalDiscount = 0
    const buyQty = Math.floor(Number(promo.buyQty) || 0)
    const minDistinct = Math.floor(Number(promo.minDistinct) || 0)
    const fixed = Math.round(Number(promo.fixedTotal) * 100) / 100
    const maxSets = promo.autoIncrement ? 50 : 1
    if (buyQty < 1 || minDistinct < 1) continue

    while (sets < maxSets) {
      const units: { uid: string; itemIndex: number; productKey: string; unitPrice: number }[] = []
      working.forEach((it, itemIndex) => {
        const key = String(it.transferProductId || '')
        if (!pool.has(key)) return
        const unitPrice = Number(it.unitPrice) || 0
        const qty = Math.max(0, Math.floor(Number(it.qty) || 0))
        for (let i = 0; i < qty; i++) {
          units.push({ uid: `${itemIndex}:${i}:${sets}`, itemIndex, productKey: key, unitPrice })
        }
      })
      const picked = pickBundleUnits(units, buyQty, minDistinct)
      if (!picked) break
      const originalSum = picked.reduce((s, u) => s + u.unitPrice, 0)
      if (!(originalSum > fixed + 0.009)) break
      const discount = Math.round((originalSum - fixed) * 100) / 100
      const perItemCount = new Map<number, number>()
      picked.forEach((u) => perItemCount.set(u.itemIndex, (perItemCount.get(u.itemIndex) || 0) + 1))
      const weightSum = originalSum || 1
      let allocated = 0
      const shares = picked.map((u, idx) => {
        if (idx === picked.length - 1) return Math.round((fixed - allocated) * 100) / 100
        const share = Math.round(fixed * (u.unitPrice / weightSum) * 100) / 100
        allocated += share
        return share
      })
      const shareByItem = new Map<number, number>()
      picked.forEach((u, idx) => {
        shareByItem.set(u.itemIndex, (shareByItem.get(u.itemIndex) || 0) + shares[idx])
      })
      for (const [itemIndex, count] of perItemCount.entries()) {
        const it = working[itemIndex]
        const qty = Math.max(0, Math.floor(Number(it.qty) || 0))
        const remainQty = qty - count
        const oldUnit = Number(it.unitPrice) || 0
        const remainTotal = Math.round(oldUnit * remainQty * 100) / 100
        const bundlePart = Math.round((shareByItem.get(itemIndex) || 0) * 100) / 100
        const lineTotal = Math.round((remainTotal + bundlePart) * 100) / 100
        it.lineTotal = lineTotal
        it.unitPrice = qty > 0 ? Math.round((lineTotal / qty) * 100) / 100 : 0
        it.promotionId = promo.id
        it.promotionName = promo.name
      }
      totalDiscount += discount
      sets += 1
      if (!promo.autoIncrement) break
    }
    if (sets > 0) {
      candidates.push({
        promo,
        items: working,
        sets,
        discount: Math.round(totalDiscount * 100) / 100,
      })
    }
  }

  if (!candidates.length) return { items, applied: null, promotionDiscount: 0 }
  candidates.sort(
    (a, b) => b.discount - a.discount || String(b.promo.startDate || '').localeCompare(String(a.promo.startDate || '')),
  )
  const best = candidates[0]
  return {
    items: best.items,
    applied: {
      id: best.promo.id,
      name: best.promo.name,
      type: 'bundle_fixed',
      fixedTotal: best.promo.fixedTotal,
      buyQty: best.promo.buyQty,
      minDistinct: best.promo.minDistinct,
      sets: best.sets,
      discount: best.discount,
    },
    promotionDiscount: best.discount,
  }
}
