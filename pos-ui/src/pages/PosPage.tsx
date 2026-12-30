import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Barcode,
  Bookmark,
  CreditCard,
  FileText,
  Receipt,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  User,
  UserPlus,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { apiJson, fileUrl } from '@/lib/api'
import { compareProductSizes, formatHKDWhole } from '@/lib/format'
import { PaymentLogo } from '@/components/PaymentLogo'
import { cn } from '@/lib/utils'
import type { PosCartLine, PosMember, PosProduct, PointsSettings } from '@/lib/types'
import { PAYMENT_METHODS } from '@/lib/types'
import { discountInputFromRate, parseDiscountInput, resolveMemberUnitPrice } from '@/lib/pricing'
import { applyBundleFixedPromotions, type BundlePromotion } from '@/lib/promotions'
import { MEMBER_LEVELS, birthPayloadFromDate, memberLevelNote } from '@/lib/members'
import { usePosStore } from '@/store/PosStoreContext'

type PosDraft = {
  id: string
  store: string
  label?: string
  remark?: string
  paymentMethod?: string
  pointsToRedeem?: number
  memberId?: string
  memberName?: string
  memberPhone?: string
  discountInput?: string
  items: PosCartLine[]
  subtotal?: number
  itemCount?: number
  createdAt?: string
  createdById?: string
  createdByName?: string
  updatedAt?: string
  updatedAtMs?: number
}

type PosDraftListResponse = {
  drafts: PosDraft[]
  canManage: boolean
  me: { id: string; name: string }
}

function stockOf(p: PosProduct, store: string) {
  return Number(p.stock?.[store] || 0)
}

const STOCK_STORE_ORDER = ['觀塘', '荔枝角', '灣仔', '屯門', '屯門中轉倉', '觀塘中轉倉', '國內倉(秋冬)', '國內倉(春夏)']

function stockByLocation(p: PosProduct) {
  const stock = p.stock || {}
  const names = STOCK_STORE_ORDER.slice()
  for (const key of Object.keys(stock)) {
    if (!names.includes(key)) names.push(key)
  }
  return names.map((name) => ({ name, qty: Number(stock[name] || 0) }))
}

type PosProductGroup = {
  id: string
  name: string
  color: string
  brand: string
  category: string
  imageUrl?: string
  imageFileId?: string
  items: PosProduct[]
}

function groupThumbSrc(group: { imageFileId?: string; imageUrl?: string }) {
  if (group.imageFileId) return fileUrl(group.imageFileId)
  return group.imageUrl || ''
}

const emptyCreateMember = {
  name: '',
  phone: '',
  birthDate: '',
  level: '新會員',
}

const CASHIER_SESSION_PREFIX = 'store-web-pos-cashier-session-v1:'

type CashierSession = {
  store: string
  cart: PosCartLine[]
  member: PosMember | null
  memberPhone: string
  discountInput: string
  paymentMethod: string
  remark: string
  pointsToRedeem: number
  activeDraftId: string
}

function cashierSessionKey(store: string) {
  return CASHIER_SESSION_PREFIX + store
}

function isSavedCartLine(value: unknown): value is PosCartLine {
  if (!value || typeof value !== 'object') return false
  const line = value as PosCartLine
  return !!line.productId && !!line.name && Number.isFinite(Number(line.qty)) && Number(line.qty) > 0
}

function readCashierSession(store: string): CashierSession | null {
  if (!store) return null
  try {
    const raw = sessionStorage.getItem(cashierSessionKey(store))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<CashierSession>
    const cart = Array.isArray(parsed.cart) ? parsed.cart.filter(isSavedCartLine).map((line) => ({
      productId: String(line.productId),
      name: String(line.name),
      sku: String(line.sku || ''),
      size: String(line.size || ''),
      unitPrice: Number(line.unitPrice) || 0,
      qty: Math.floor(Number(line.qty)),
    })) : []
    if (!cart.length) return null
    const member = parsed.member && typeof parsed.member === 'object' ? parsed.member : null
    return {
      store,
      cart,
      member,
      memberPhone: String(parsed.memberPhone || member?.phone || ''),
      discountInput: String(parsed.discountInput || ''),
      paymentMethod: String(parsed.paymentMethod || 'cash'),
      remark: String(parsed.remark || ''),
      pointsToRedeem: Math.max(0, Math.floor(Number(parsed.pointsToRedeem) || 0)),
      activeDraftId: String(parsed.activeDraftId || ''),
    }
  } catch {
    return null
  }
}

function writeCashierSession(store: string, session: CashierSession | null) {
  if (!store) return
  try {
    if (!session?.cart.length) sessionStorage.removeItem(cashierSessionKey(store))
    else sessionStorage.setItem(cashierSessionKey(store), JSON.stringify(session))
  } catch {
    /* ignore private mode */
  }
}

export function PosPage() {
  const navigate = useNavigate()
  const barcodeRef = useRef<HTMLInputElement>(null)
  const { store, stores } = usePosStore()
  const [loading, setLoading] = useState(true)
  const [pageLoading, setPageLoading] = useState(false)
  const [error, setError] = useState('')
  const [products, setProducts] = useState<PosProduct[]>([])
  const [groups, setGroups] = useState<PosProductGroup[]>([])
  const [productTotal, setProductTotal] = useState(0)
  const [productPageCount, setProductPageCount] = useState(1)
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [productPage, setProductPage] = useState(1)
  const [reloadToken, setReloadToken] = useState(0)
  const [knownTick, setKnownTick] = useState(0)
  const knownProductsRef = useRef(new Map<string, PosProduct>())
  const [barcodeInput, setBarcodeInput] = useState('')
  const [cart, setCart] = useState<PosCartLine[]>([])
  const prevStoreRef = useRef(store)
  const cashierHydratedRef = useRef(false)
  const [member, setMember] = useState<PosMember | null>(null)
  const [memberPhone, setMemberPhone] = useState('')
  const [showMemberDialog, setShowMemberDialog] = useState(false)
  const [showCreateMemberDialog, setShowCreateMemberDialog] = useState(false)
  const [createMemberForm, setCreateMemberForm] = useState(emptyCreateMember)
  const [creatingMember, setCreatingMember] = useState(false)
  const [pointsSettings, setPointsSettings] = useState<PointsSettings>({
    pointsPerDollar: 1,
    redeemEnabled: true,
  })
  const [pointsToRedeem, setPointsToRedeem] = useState(0)
  const [discountInput, setDiscountInput] = useState('')
  const pendingDiscountRef = useRef<string | null>(null)
  const discountMemberKeyRef = useRef<string | null>(null)
  const [paymentMethod, setPaymentMethod] = useState('cash')
  const [onlinePay, setOnlinePay] = useState<{ id: string; checkoutUrl: string; amount: number } | null>(null)
  const [remark, setRemark] = useState('')
  const [skuPickGroup, setSkuPickGroup] = useState<PosProductGroup | null>(null)
  const [showPayDialog, setShowPayDialog] = useState(false)
  const [cashReceived, setCashReceived] = useState('')
  const [checkingOut, setCheckingOut] = useState(false)
  const [drafts, setDrafts] = useState<PosDraft[]>([])
  const [draftsLoading, setDraftsLoading] = useState(false)
  const [showDraftsDialog, setShowDraftsDialog] = useState(false)
  const [savingDraft, setSavingDraft] = useState(false)
  const [activeDraftId, setActiveDraftId] = useState('')
  const [draftAccess, setDraftAccess] = useState<{ canManage: boolean; me: { id: string; name: string } }>(
    { canManage: false, me: { id: '', name: '' } },
  )
  const [activePromotions, setActivePromotions] = useState<BundlePromotion[]>([])

  const rememberProducts = useCallback((list: PosProduct[]) => {
    if (!list.length) return
    for (const product of list) knownProductsRef.current.set(product.id, product)
    setKnownTick((n) => n + 1)
  }, [])

  const rememberIds = useCallback(
    async (ids: string[]) => {
      const missing = [...new Set(ids.map((id) => String(id || '').trim()).filter(Boolean))].filter(
        (id) => !knownProductsRef.current.has(id),
      )
      if (!missing.length) return
      const res = await apiJson<{ products: PosProduct[] }>(
        `/api/pos/products?ids=${encodeURIComponent(missing.slice(0, 200).join(','))}`,
      )
      rememberProducts(res.products || [])
    },
    [rememberProducts],
  )

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [pts, promos] = await Promise.all([
        apiJson<{ settings: PointsSettings }>('/api/pos/points-settings').catch(() => ({
          settings: { pointsPerDollar: 1, redeemEnabled: true },
        })),
        apiJson<{ promotions: BundlePromotion[] }>('/api/promotions/active?platform=POS').catch(() => ({
          promotions: [],
        })),
      ])
      if (pts.settings) setPointsSettings(pts.settings)
      setActivePromotions(promos.promotions || [])
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    barcodeRef.current?.focus()
  }, [load])

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(searchQuery.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [searchQuery])

  useEffect(() => {
    setProductPage(1)
  }, [debouncedQuery])

  useEffect(() => {
    let cancelled = false
    setPageLoading(true)
    void (async () => {
      try {
        const params = new URLSearchParams({ page: String(productPage) })
        if (debouncedQuery) params.set('q', debouncedQuery)
        const res = await apiJson<{
          groups?: PosProductGroup[]
          products?: PosProduct[]
          total?: number
          page?: number
          pageCount?: number
        }>(`/api/pos/products?${params.toString()}`)
        if (cancelled) return
        const nextProducts = res.products || []
        rememberProducts(nextProducts)
        setProducts(nextProducts)
        setGroups(
          (res.groups || []).map((group) => ({
            ...group,
            items: [...(group.items || [])].sort((a, b) => compareProductSizes(a.size, b.size)),
          })),
        )
        setProductTotal(Number(res.total) || 0)
        setProductPageCount(Math.max(1, Number(res.pageCount) || 1))
        if (res.page && res.page !== productPage) setProductPage(res.page)
        setError('')
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      } finally {
        if (!cancelled) {
          setPageLoading(false)
          setLoading(false)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [productPage, debouncedQuery, reloadToken, rememberProducts])

  useEffect(() => {
    if (!store) return
    const previousStore = prevStoreRef.current
    const switching = !!(previousStore && previousStore !== store)
    if (switching) {
      writeCashierSession(previousStore, null)
      prevStoreRef.current = store
      cashierHydratedRef.current = true
      setCart([])
      setActiveDraftId('')
      setMember(null)
      setMemberPhone('')
      setPointsToRedeem(0)
      setDiscountInput('')
      discountMemberKeyRef.current = ''
      setRemark('')
      return
    }
    if (!cashierHydratedRef.current) {
      cashierHydratedRef.current = true
      prevStoreRef.current = store
      const saved = readCashierSession(store)
      if (saved) {
        setCart(saved.cart)
        setMember(saved.member)
        setMemberPhone(saved.memberPhone)
        setDiscountInput(saved.discountInput)
        discountMemberKeyRef.current = saved.member?.id || ''
        setPaymentMethod(saved.paymentMethod)
        setPointsToRedeem(saved.pointsToRedeem)
        setRemark(saved.remark)
        setActiveDraftId(saved.activeDraftId)
        void rememberIds((saved.cart || []).map((line) => line.productId))
        return
      }
    }
    prevStoreRef.current = store
    writeCashierSession(store, {
      store,
      cart,
      member,
      memberPhone,
      discountInput,
      paymentMethod,
      remark,
      pointsToRedeem,
      activeDraftId,
    })
  }, [
    store,
    cart,
    member,
    memberPhone,
    discountInput,
    paymentMethod,
    remark,
    pointsToRedeem,
    activeDraftId,
    rememberIds,
  ])

  const loadDrafts = useCallback(async (targetStore: string) => {
    if (!targetStore) {
      setDrafts([])
      setDraftAccess({ canManage: false, me: { id: '', name: '' } })
      return
    }
    setDraftsLoading(true)
    try {
      const res = await apiJson<PosDraftListResponse>(
        `/api/pos/drafts?store=${encodeURIComponent(targetStore)}`,
      )
      setDrafts(res.drafts || [])
      setDraftAccess({
        canManage: !!res.canManage,
        me: res.me || { id: '', name: '' },
      })
    } catch (e) {
      setDrafts([])
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setDraftsLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadDrafts(store)
  }, [store, loadDrafts])

  useEffect(() => {
    if (!cashierHydratedRef.current) return
    const memberKey = member?.id || ''
    if (discountMemberKeyRef.current === memberKey) return
    discountMemberKeyRef.current = memberKey
    if (pendingDiscountRef.current != null) {
      setDiscountInput(pendingDiscountRef.current)
      pendingDiscountRef.current = null
      return
    }
    setDiscountInput(discountInputFromRate(member?.pricing?.rate))
  }, [member?.id, member?.pricing?.rate])

  const grouped = groups
  const safeProductPage = Math.min(productPage, productPageCount)
  const pagedGroups = groups

  const productById = useMemo(() => {
    const map = new Map(knownProductsRef.current)
    for (const product of products) map.set(product.id, product)
    return map
  }, [products, knownTick])
  const discountParsed = useMemo(() => parseDiscountInput(discountInput), [discountInput])
  const salePricing = useMemo(() => {
    if (!discountParsed.ok) return member?.pricing || null
    const autoRate = Number(member?.pricing?.rate ?? 1)
    if (Math.abs(discountParsed.rate - autoRate) <= 0.0005) return member?.pricing || null
    return {
      ...(member?.pricing || {}),
      rate: discountParsed.rate,
      fold: discountParsed.fold,
      manualRate: true,
    }
  }, [discountParsed, member])
  const lineSaleUnit = (line: PosCartLine) =>
    resolveMemberUnitPrice(productById.get(line.productId) || { price: line.unitPrice }, salePricing)
  const subtotal = useMemo(
    () => cart.reduce((s, l) => s + l.unitPrice * l.qty, 0),
    [cart],
  )
  const promoQuote = useMemo(() => {
    const priced = cart.map((l) => {
      const p = productById.get(l.productId)
      const unitPrice = resolveMemberUnitPrice(p || { price: l.unitPrice }, salePricing)
      return {
        productId: l.productId,
        transferProductId: String(p?.transferProductId || l.transferProductId || ''),
        qty: l.qty,
        unitPrice,
        lineTotal: Math.round(unitPrice * l.qty * 100) / 100,
        name: l.name,
      }
    })
    return applyBundleFixedPromotions(priced, {
      promotions: activePromotions,
      memberLevel: member?.level || member?.pricing?.level || '',
      platform: 'POS',
      hasManualDiscount: !!salePricing?.manualRate,
    })
  }, [cart, salePricing, productById, activePromotions, member])
  const memberSubtotal = useMemo(
    () => Math.round(promoQuote.items.reduce((s, l) => s + (Number(l.lineTotal) || 0), 0) * 100) / 100,
    [promoQuote],
  )
  const roundedSubtotal = Math.round(subtotal)
  const appliesDiscount = !!salePricing || !!promoQuote.applied
  const memberDue = appliesDiscount ? Math.round(memberSubtotal) : roundedSubtotal
  const memberDiscount = appliesDiscount ? Math.max(0, roundedSubtotal - memberDue) : 0
  const afterMember = appliesDiscount ? memberDue : subtotal
  const n = Math.max(1, pointsSettings.pointsPerDollar || 1)
  const pointsDiscount = pointsSettings.redeemEnabled ? pointsToRedeem / n : 0
  const grandTotal = Math.max(0, Math.round(afterMember - pointsDiscount))
  const cashRecv = Number(cashReceived)
  const change =
    paymentMethod === 'cash' && isFinite(cashRecv) ? Math.round((cashRecv - grandTotal) * 100) / 100 : 0
  const activeDraft = useMemo(
    () => drafts.find((draft) => draft.id === activeDraftId) || null,
    [drafts, activeDraftId],
  )

  const addProduct = (p: PosProduct, qty = 1) => {
    if (!store) {
      toast.error('請先選擇店舖')
      return false
    }
    const avail = stockOf(p, store)
    const existing = cart.find((x) => x.productId === p.id)
    const nextQty = (existing?.qty || 0) + qty
    if (nextQty > avail) {
      toast.error(`庫存不足，${store}僅剩 ${avail}`)
      return false
    }
    setCart((prev) => {
      const hit = prev.find((x) => x.productId === p.id)
      if (hit) return prev.map((x) => (x.productId === p.id ? { ...x, qty: nextQty } : x))
      return [
        ...prev,
        {
          productId: p.id,
          transferProductId: p.transferProductId,
          name: p.name,
          sku: p.sku,
          size: p.size,
          unitPrice: Number(p.price) || 0,
          qty,
        },
      ]
    })
    return true
  }

  const handleBarcode = async (e: React.FormEvent) => {
    e.preventDefault()
    const code = barcodeInput.trim()
    if (!code) return
    try {
      const res = await apiJson<{ product: PosProduct | null }>(
        `/api/pos/products?code=${encodeURIComponent(code)}`,
      )
      const hit = res.product
      if (!hit || hit.active === false) {
        toast.error('找不到商品，請檢查條碼／SKU')
      } else {
        rememberProducts([hit])
        if (addProduct(hit)) toast.success(`已加入：${hit.name} ${hit.size}`)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
    setBarcodeInput('')
    barcodeRef.current?.focus()
  }

  const updateQty = (productId: string, delta: number) => {
    const p = productById.get(productId)
    setCart((prev) =>
      prev
        .map((line) => {
          if (line.productId !== productId) return line
          const next = line.qty + delta
          if (next <= 0) return null
          const avail = p ? stockOf(p, store) : 9999
          if (next > avail) {
            toast.error(`庫存不足，僅剩 ${avail}`)
            return line
          }
          return { ...line, qty: next }
        })
        .filter(Boolean) as PosCartLine[],
    )
  }

  const findMember = useCallback(async (query: string) => {
    const q = query.trim()
    if (!q) return null
    const res = await apiJson<{ members: PosMember[] }>(
      `/api/pos/members?q=${encodeURIComponent(q)}&includeInactive=0`,
    )
    const list = res.members || []
    return (
      list.find((x) => x.id === q || x.phone === q || x.memberNo === q) ||
      list.find((x) => String(x.phone).includes(q)) ||
      list[0] ||
      null
    )
  }, [])

  const searchMember = async () => {
    const phone = memberPhone.trim()
    if (!phone) {
      toast.error('請輸入電話號碼')
      return
    }
    try {
      const m = await findMember(phone)
      if (!m) {
        toast.error('找不到會員')
        return
      }
      if (m.active === false) {
        toast.error('會員已停用')
        return
      }
      setMember(m)
      setPointsToRedeem(0)
      setShowMemberDialog(false)
      toast.success(`已登入會員：${m.name}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }

  const openCreateMember = () => {
    setCreateMemberForm({
      ...emptyCreateMember,
      phone: memberPhone.trim(),
    })
    setShowMemberDialog(false)
    setShowCreateMemberDialog(true)
  }

  const createMember = async () => {
    const name = createMemberForm.name.trim()
    const phone = createMemberForm.phone.trim()
    if (!name) {
      toast.error('請填寫姓名')
      return
    }
    if (!phone) {
      toast.error('請填寫電話')
      return
    }
    setCreatingMember(true)
    try {
      const res = await apiJson<{ member: PosMember }>('/api/pos/members', {
        method: 'POST',
        body: JSON.stringify({
          name,
          phone,
          ...birthPayloadFromDate(createMemberForm.birthDate),
          level: createMemberForm.level,
        }),
      })
      const created = res.member
      if (!created) throw new Error('新增會員失敗')
      setMember(created)
      setMemberPhone(created.phone || phone)
      setPointsToRedeem(0)
      setShowCreateMemberDialog(false)
      setCreateMemberForm(emptyCreateMember)
      toast.success(`已新增並登入：${created.name}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setCreatingMember(false)
    }
  }

  const maxRedeemable = useMemo(() => {
    if (!member || !pointsSettings.redeemEnabled) return 0
    const bal = Math.max(0, Number(member.points) || 0)
    const maxByTotal = Math.floor(afterMember) * n
    return Math.min(bal, maxByTotal - (maxByTotal % n))
  }, [member, pointsSettings.redeemEnabled, afterMember, n])

  const openPay = () => {
    if (!store) {
      toast.error('請先選擇店舖')
      return
    }
    if (!cart.length) {
      toast.error('購物車是空的')
      return
    }
    if (!discountParsed.ok) {
      toast.error(discountParsed.error)
      return
    }
    if (pointsToRedeem > 0) {
      if (pointsToRedeem % n !== 0) {
        toast.error(`折抵積分須為 ${n} 的倍數`)
        return
      }
      if (pointsToRedeem > maxRedeemable) {
        toast.error('折抵積分超出可用額度')
        return
      }
    }
    setCashReceived(String(grandTotal))
    setShowPayDialog(true)
  }

  const saveDraft = async () => {
    if (!store) {
      toast.error('請先選擇店舖')
      return
    }
    if (!cart.length) {
      toast.error('購物車是空的，無法保存草稿')
      return
    }
    const memberLabel = String(member?.name || '').trim()
    let label = memberLabel
    if (!label) {
      const labelInput = prompt('草稿暱稱（選填）', activeDraft?.label || '')
      if (labelInput === null) return
      label = labelInput.trim()
    }
    setSavingDraft(true)
    try {
      const res = await apiJson<{ draft: PosDraft }>('/api/pos/drafts', {
        method: 'POST',
        body: JSON.stringify({
          id: activeDraftId || undefined,
          store,
          label,
          remark,
          paymentMethod,
          pointsToRedeem,
          memberId: member?.id || '',
          memberName: member?.name || '',
          memberPhone: member?.phone || '',
          discountInput,
          items: cart.map((line) => ({
            productId: line.productId,
            name: line.name,
            sku: line.sku,
            size: line.size,
            unitPrice: line.unitPrice,
            qty: line.qty,
          })),
        }),
      })
      setActiveDraftId(res.draft?.id || activeDraftId)
      await loadDrafts(store)
      toast.success(activeDraftId ? '草稿已更新' : '草稿已保存')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setSavingDraft(false)
    }
  }

  const restoreDraft = async (draft: PosDraft) => {
    if (cart.length && !confirm('恢復草稿會覆蓋目前購物車，確定繼續？')) return
    try {
      await rememberIds((draft.items || []).map((item) => item.productId))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
    setCart(
      (draft.items || []).map((item) => ({
        productId: item.productId,
        name: item.name,
        sku: item.sku,
        size: item.size,
        unitPrice: Number(item.unitPrice) || 0,
        qty: Number(item.qty) || 0,
      })),
    )
    setRemark(draft.remark || '')
    const savedDiscount = draft.discountInput != null ? String(draft.discountInput) : null
    const nextMemberKey = String(draft.memberId || draft.memberPhone || '')
    if (savedDiscount != null && nextMemberKey === (member?.id || '')) {
      discountMemberKeyRef.current = nextMemberKey
      setDiscountInput(savedDiscount)
    } else {
      pendingDiscountRef.current = savedDiscount
    }
    setPaymentMethod(draft.paymentMethod || 'cash')
    setPointsToRedeem(Math.max(0, Math.floor(Number(draft.pointsToRedeem) || 0)))
    setMemberPhone(draft.memberPhone || '')
    if (draft.memberId || draft.memberName || draft.memberPhone) {
      setMember({
        id: draft.memberId || draft.memberPhone || draft.id,
        name: draft.memberName || '會員',
        phone: draft.memberPhone || '',
      })
      try {
        const freshMember = await findMember(draft.memberId || draft.memberPhone || '')
        if (freshMember) setMember(freshMember)
      } catch {
        /* keep saved member snapshot */
      }
    } else {
      setMember(null)
    }
    setActiveDraftId(draft.id)
    setShowDraftsDialog(false)
    toast.success('已恢復草稿')
  }

  const deleteDraft = async (draft: PosDraft) => {
    if (!confirm(`確定刪除草稿「${draft.label || draft.updatedAt || draft.id}」？`)) return
    try {
      await apiJson(`/api/pos/drafts/${encodeURIComponent(draft.id)}`, { method: 'DELETE' })
      if (draft.id === activeDraftId) setActiveDraftId('')
      await loadDrafts(store)
      toast.success('草稿已刪除')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }

  const checkoutBody = () => {
    const body: Record<string, unknown> = {
      store,
      paymentMethod,
      remark,
      memberId: member?.id || '',
      memberName: member?.name || '',
      memberPhone: member?.phone || '',
      items: cart.map((l) => ({ productId: l.productId, qty: l.qty })),
    }
    if (pointsToRedeem > 0) body.pointsToRedeem = pointsToRedeem
    if (discountParsed.ok && salePricing?.manualRate) body.discountRate = discountParsed.rate
    if (activeDraftId) body.draftId = activeDraftId
    return body
  }

  const finishPaid = async (tx: { id?: string; orderNo?: string } | null | undefined, label: string) => {
    toast.success(`${label}${tx?.orderNo ? `：${tx.orderNo}` : ''}`)
    setActiveDraftId('')
    setCart([])
    setMember(null)
    setPointsToRedeem(0)
    setDiscountInput('')
    discountMemberKeyRef.current = ''
    setRemark('')
    setShowPayDialog(false)
    setOnlinePay(null)
    setReloadToken((n) => n + 1)
    await load()
    await loadDrafts(store)
    if (tx?.id) navigate(`/receipt/${encodeURIComponent(tx.id)}`)
  }

  const checkout = async () => {
    if (checkingOut) return
    if (!discountParsed.ok) {
      toast.error(discountParsed.error)
      return
    }
    if (paymentMethod === 'cash' && isFinite(cashRecv) && cashRecv < grandTotal) {
      toast.error('收款金額不足')
      return
    }
    setCheckingOut(true)
    try {
      if (paymentMethod === 'online' || paymentMethod === 'alipayhk') {
        const startPath = paymentMethod === 'alipayhk' ? '/api/pos/payments/alipayhk' : '/api/pos/payments/online'
        const started = await apiJson<{ payment: { id: string; checkoutUrl: string; amount: number } }>(
          startPath,
          { method: 'POST', body: JSON.stringify(checkoutBody()) },
        )
        const payment = started.payment
        setOnlinePay(payment)
        if (payment.checkoutUrl) window.open(payment.checkoutUrl, '_blank', 'noopener,noreferrer')
        const startedAt = Date.now()
        const successLabel = paymentMethod === 'alipayhk' ? 'AlipayHK 付款成功' : '線上付款成功'
        while (Date.now() - startedAt < 180000) {
          await new Promise((r) => setTimeout(r, 2500))
          const polled = await apiJson<{ payment: { status: string; transactionId?: string; orderNo?: string; error?: string } }>(
            `/api/pos/payments/online/${encodeURIComponent(payment.id)}`,
          )
          const status = polled.payment?.status
          if (status === 'paid' && polled.payment.transactionId) {
            await finishPaid({ id: polled.payment.transactionId, orderNo: polled.payment.orderNo }, successLabel)
            return
          }
          if (status === 'paid_unfulfilled') {
            throw new Error(polled.payment.error || '已收款，但結賬入庫失敗，請聯絡主管')
          }
        }
        toast.message(paymentMethod === 'alipayhk'
          ? 'AlipayHK 付款頁已打開。客人掃碼付完後會自動完成結賬。'
          : '付款頁已打開。若已付款，請稍後在交易紀錄查看。')
        return
      }
      const res = await apiJson<{ transaction: { id: string; orderNo?: string } }>(
        '/api/pos/checkout',
        { method: 'POST', body: JSON.stringify(checkoutBody()) },
      )
      await finishPaid(res.transaction, '結帳成功')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
      setReloadToken((n) => n + 1)
      await load()
    } finally {
      setCheckingOut(false)
    }
  }

  if (loading) {
    return (
      <div className="flex h-[70vh] items-center justify-center text-slate-500">載入 POS 資料…</div>
    )
  }
  if (error) {
    return (
      <div className="flex h-[70vh] flex-col items-center justify-center gap-3 p-6">
        <p className="text-red-600">{error}</p>
        <button
          type="button"
          onClick={() => {
            setReloadToken((n) => n + 1)
            void load()
          }}
          className="rounded-md bg-slate-900 px-4 py-2 text-sm text-white"
        >
          重試
        </button>
      </div>
    )
  }
  if (!stores.length) {
    return (
      <div className="flex h-[70vh] items-center justify-center p-6 text-red-600">
        你的賬戶沒有港店所屬單位，無法使用 POS。
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 bg-slate-50 text-slate-900">
      {/* Left: products */}
      <div className="flex w-[420px] shrink-0 flex-col border-r border-slate-200 bg-white lg:w-[560px]">
        <div className="space-y-2 border-b border-slate-200 p-3">
          <form onSubmit={handleBarcode} className="flex gap-2">
            <div className="relative flex-1">
              <Barcode className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={barcodeRef}
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder="掃描／輸入條碼或 SKU"
                className="h-9 w-full rounded-md border border-slate-200 bg-slate-50 pr-3 pl-8 text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
              />
            </div>
            <button
              type="submit"
              className="h-9 rounded-md bg-slate-900 px-3 text-sm font-medium text-white"
            >
              加入
            </button>
          </form>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜尋商品名稱／SKU"
              className="h-9 w-full rounded-md border border-slate-200 bg-white pr-3 pl-8 text-sm outline-none focus:border-sky-500"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-3">
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
            {pagedGroups.map((group) => {
              const avail = group.items.reduce((sum, item) => sum + stockOf(item, store), 0)
              const thumb = groupThumbSrc(group)
              const prices = group.items.map((item) => resolveMemberUnitPrice(item, salePricing))
              const minPrice = prices.length ? Math.min(...prices) : 0
              const maxPrice = prices.length ? Math.max(...prices) : 0
              const priceLabel = minPrice === maxPrice ? formatHKDWhole(minPrice) : `${formatHKDWhole(minPrice)}起`
              return (
                <button
                  key={group.id}
                  type="button"
                  disabled={avail <= 0}
                  onClick={() => setSkuPickGroup(group)}
                  className={cn(
                    'group flex flex-col overflow-hidden rounded-md border border-slate-200 bg-white text-left transition-colors hover:border-sky-400',
                    avail <= 0 && 'cursor-not-allowed opacity-50',
                  )}
                >
                  <div className="flex aspect-[4/3] items-center justify-center overflow-hidden bg-slate-100 text-xs text-slate-400">
                    {thumb ? (
                      <img src={thumb} alt="" className="h-full w-full object-contain" />
                    ) : (
                      <span>{group.items.length} 個 SKU</span>
                    )}
                  </div>
                  <div className="space-y-1 p-2">
                    <p className="line-clamp-2 h-8 text-xs leading-tight font-medium">{group.name}</p>
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-sm font-bold text-sky-700">{priceLabel}</span>
                      <span
                        className={cn(
                          'text-[10px] tabular-nums',
                          avail <= 2 ? 'font-semibold text-red-600' : 'text-slate-500',
                        )}
                      >
                        庫存 {avail}
                      </span>
                    </div>
                    <p className="truncate text-[10px] text-slate-400">
                      {group.color || '—'} · {group.items.length} 個選項
                    </p>
                  </div>
                </button>
              )
            })}
          </div>
          {pageLoading && (
            <div className="py-6 text-center text-sm text-slate-500">載入商品…</div>
          )}
          {!pageLoading && !grouped.length && (
            <div className="py-12 text-center text-sm text-slate-500">找不到符合的商品</div>
          )}
          {productTotal > 0 && (
            <div className="mt-3 flex items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                共 {productTotal} 款 · 每頁 20 款 · 第 {safeProductPage} / {productPageCount} 頁
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={safeProductPage <= 1}
                  onClick={() => setProductPage((page) => Math.max(1, page - 1))}
                  className="rounded-md border border-slate-200 px-2 py-1 disabled:opacity-40"
                >
                  上一頁
                </button>
                <button
                  type="button"
                  disabled={safeProductPage >= productPageCount}
                  onClick={() => setProductPage((page) => Math.min(productPageCount, page + 1))}
                  className="rounded-md border border-slate-200 px-2 py-1 disabled:opacity-40"
                >
                  下一頁
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Middle: cart */}
      <div className="flex min-w-0 flex-1 flex-col bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 bg-white p-3">
          <h2 className="font-semibold">購物清單</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/receipt/sample')}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 px-2 text-sm text-slate-600 hover:bg-slate-50"
            >
              <Receipt className="size-3.5" />
              收據樣本
            </button>
            <button
              type="button"
              onClick={() => setShowDraftsDialog(true)}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 px-2 text-sm text-slate-600 hover:bg-slate-50"
            >
              <Bookmark className="size-3.5" />
              草稿 ({drafts.length})
            </button>
            <span className="text-sm text-slate-500">{cart.length} 項商品</span>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => setCart([])}
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-sm text-red-600 hover:bg-red-50"
              >
                <Trash2 className="size-3.5" />
                清空
              </button>
            )}
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          {!cart.length ? (
            <div className="flex h-full flex-col items-center justify-center text-slate-400">
              <ShoppingCart className="mb-3 size-16 opacity-20" />
              <p className="text-sm">購物車為空</p>
              <p className="text-xs">掃描條碼，或點擊商品後選擇 SKU 加入</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {cart.map((item) => (
                <div key={item.productId} className="flex gap-3 p-3 hover:bg-slate-50">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{item.name}</p>
                        <p className="text-xs text-slate-500">
                          {item.size} · {item.sku}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCart((prev) => prev.filter((x) => x.productId !== item.productId))}
                        className="shrink-0 p-1 text-slate-400 hover:text-red-600"
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                    <div className="mt-2 flex items-center justify-between">
                      <div className="flex items-center gap-1 rounded-md border border-slate-200">
                        <button
                          type="button"
                          onClick={() => updateQty(item.productId, -1)}
                          className="p-1.5 hover:bg-slate-100"
                        >
                          <Minus className="size-3.5" />
                        </button>
                        <span className="w-8 text-center text-sm font-medium tabular-nums">
                          {item.qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQty(item.productId, 1)}
                          className="p-1.5 hover:bg-slate-100"
                        >
                          <Plus className="size-3.5" />
                        </button>
                      </div>
                      <div className="text-right text-sm font-semibold tabular-nums">
                        {Math.abs(lineSaleUnit(item) - item.unitPrice) > 0.001 ? (
                          <div>
                            <div className="text-xs font-normal text-slate-400 line-through">
                              {formatHKDWhole(item.unitPrice * item.qty)}
                            </div>
                            <div>{formatHKDWhole(lineSaleUnit(item) * item.qty)}</div>
                          </div>
                        ) : (
                          formatHKDWhole(item.unitPrice * item.qty)
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right: summary */}
      <div className="flex w-72 shrink-0 flex-col border-l border-slate-200 bg-white lg:w-80">
        <div className="border-b border-slate-200 p-3">
          <h2 className="mb-2 font-semibold">交易摘要</h2>
          {member ? (
            <div className="rounded-lg border border-sky-200 bg-sky-50 p-3">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex size-8 items-center justify-center rounded-full bg-sky-100">
                    <User className="size-4 text-sky-700" />
                  </div>
                  <div>
                    <p className="text-sm font-medium">{member.name}</p>
                    <p className="text-xs text-slate-500">
                      {member.level || '新會員'} · {member.phone}
                    </p>
                    {member.pricing?.fold && member.pricing.rate !== 1 ? (
                      <p className="text-[11px] text-sky-700">今日 {member.pricing.fold}</p>
                    ) : null}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMember(null)
                    setPointsToRedeem(0)
                  }}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="size-4" />
                </button>
              </div>
              <div className="mt-2 border-t border-sky-100 pt-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">可用積分</span>
                  <span className="font-medium tabular-nums">
                    {(Number(member.points) || 0).toLocaleString()}
                  </span>
                </div>
                {pointsSettings.redeemEnabled && (Number(member.points) || 0) > 0 && (
                  <div className="mt-2 space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={pointsToRedeem || ''}
                        onChange={(e) => setPointsToRedeem(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                        className="h-9 min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 text-sm"
                        placeholder="輸入折抵積分"
                      />
                      <button
                        type="button"
                        disabled={!maxRedeemable}
                        onClick={() => setPointsToRedeem(maxRedeemable)}
                        className="shrink-0 rounded-md border border-slate-200 px-3 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                      >
                        用盡
                      </button>
                    </div>
                    <div className="space-y-1 text-[11px] text-slate-500">
                      <p>每 {n} 分＝$1，預估折抵 {formatHKDWhole(pointsDiscount)}</p>
                      <p>
                        須為 {n} 倍數，最多可用 {(Number(member.points) || 0).toLocaleString()} 分，本單最多折抵{' '}
                        {maxRedeemable.toLocaleString()} 分
                      </p>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">折抵積分</span>
                      <span className="font-medium text-sky-700 tabular-nums">
                        {pointsToRedeem.toLocaleString()} = -{formatHKDWhole(pointsDiscount)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowMemberDialog(true)}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 text-sm text-slate-500 transition-colors hover:border-sky-400 hover:text-sky-700"
              >
                <UserPlus className="size-4" />
                輸入會員電話
              </button>
              <button
                type="button"
                onClick={openCreateMember}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-md border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                新增會員
              </button>
            </div>
          )}
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-3 text-sm">
          <div className="flex justify-between">
            <span className="text-slate-500">商品小計</span>
            <span className="tabular-nums">{formatHKDWhole(subtotal)}</span>
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="pos-discount" className="text-slate-500">
                折扣
              </label>
              <div className="flex items-center gap-1">
                <input
                  id="pos-discount"
                  value={discountInput}
                  inputMode="decimal"
                  onChange={(e) => setDiscountInput(e.target.value)}
                  placeholder="原價"
                  className="h-8 w-16 rounded-md border border-slate-200 bg-white px-2 text-right text-sm"
                />
                <span className="text-slate-500">折</span>
              </div>
            </div>
            <div className={cn('flex justify-between', memberDiscount > 0 ? 'text-emerald-700' : 'text-slate-600')}>
              <span>
                {discountParsed.ok
                  ? `${discountParsed.fold}${salePricing?.manualRate ? '（手動）' : ''}`
                  : discountParsed.error}
              </span>
              <span className="tabular-nums">-{formatHKDWhole(discountParsed.ok ? memberDiscount : 0)}</span>
            </div>
            {promoQuote.applied ? (
              <div className="rounded-md bg-emerald-50 px-2 py-1.5 text-[12px] text-emerald-800">
                已套用套裝：{String(promoQuote.applied.name || '')}
                {`｜${Number(promoQuote.applied.buyQty) || ''}件 $${Math.round(Number(promoQuote.applied.fixedTotal)) || ''}`}
                {Number(promoQuote.applied.sets) > 1 ? ` ×${Number(promoQuote.applied.sets)}` : ''}
              </div>
            ) : null}
            <p className="text-[11px] leading-relaxed text-slate-400">
              留空是原價。8 是 8 折，85 是 85 折。
              {member?.pricing?.fold ? ` 會員預設 ${member.pricing.fold}。` : ''}
              {salePricing?.manualRate ? ' 手動折扣啟用時，不可疊加的套裝優惠不會套用。' : ''}
            </p>
          </div>
          {pointsDiscount > 0 && (
            <div className="flex justify-between text-red-600">
              <span>積分折抵</span>
              <span className="tabular-nums">-{formatHKDWhole(pointsDiscount)}</span>
            </div>
          )}
          <div className="flex justify-between border-t border-slate-100 pt-2 text-base font-semibold">
            <span>應收</span>
            <span className="tabular-nums text-sky-700">{formatHKDWhole(grandTotal)}</span>
          </div>
          {member && grandTotal > 0 && (
            <div className="space-y-1 text-xs text-slate-500">
              <div className="flex justify-between">
                <span>本單獲得積分（實收 5%）</span>
                <span className="tabular-nums">{Math.round(grandTotal * 0.05)}</span>
              </div>
              {member.referrerId ? (
                <div className="flex justify-between text-emerald-700">
                  <span>介紹人{member.referrerName ? ` ${member.referrerName}` : ''}同時獲得（實收 5%）</span>
                  <span className="tabular-nums">{Math.round(grandTotal * 0.05)}</span>
                </div>
              ) : null}
            </div>
          )}
          <label className="mt-2 block text-xs text-slate-500">備註</label>
          <input
            value={remark}
            onChange={(e) => setRemark(e.target.value)}
            className="h-9 w-full rounded-md border border-slate-200 px-2 text-sm"
            placeholder="選填"
          />
        </div>

        <div className="space-y-2 border-t border-slate-200 p-3">
          <button
            type="button"
            disabled={!cart.length}
            onClick={openPay}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-md bg-sky-600 text-base font-semibold text-white hover:bg-sky-700 disabled:opacity-40"
          >
            <CreditCard className="size-5" />
            結帳 {formatHKDWhole(grandTotal)}
          </button>
          <button
            type="button"
            disabled={!cart.length || savingDraft}
            onClick={() => void saveDraft()}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-md border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <FileText className="size-4" />
            {savingDraft ? '保存中…' : '保存草稿'}
          </button>
          {activeDraft && (
            <p className="text-[11px] text-slate-500">
              目前草稿：{activeDraft.label || activeDraft.updatedAt || activeDraft.id}
            </p>
          )}
        </div>
      </div>

      {/* SKU picker */}
      {skuPickGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-lg bg-white p-4 shadow-xl">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-semibold">{skuPickGroup.name}</h3>
                <p className="mt-1 text-xs text-slate-500">
                  {[skuPickGroup.brand, skuPickGroup.color, skuPickGroup.category].filter(Boolean).join(' · ') || '選擇 SKU 加入購物清單'}
                </p>
              </div>
              <button type="button" onClick={() => setSkuPickGroup(null)}>
                <X className="size-4" />
              </button>
            </div>
            <div className="max-h-[60vh] space-y-2 overflow-y-auto">
              {skuPickGroup.items.map((item) => {
                const avail = stockOf(item, store)
                const inCart = cart.find((line) => line.productId === item.id)?.qty || 0
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={avail <= 0}
                    onClick={() => {
                      if (!addProduct(item)) return
                      toast.success(`已加入：${item.name} ${item.size}`)
                      setSkuPickGroup(null)
                    }}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-3 text-left hover:border-sky-400 hover:bg-sky-50',
                      avail <= 0 && 'cursor-not-allowed opacity-50 hover:border-slate-200 hover:bg-white',
                    )}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium">
                        {item.size || '均碼'}
                        <span className="ml-2 font-mono text-xs text-slate-500">{item.sku}</span>
                      </p>
                      <p className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] leading-relaxed">
                        {stockByLocation(item).map((row) => (
                          <span
                            key={row.name}
                            className={cn(
                              row.name === store ? 'font-semibold text-slate-800' : 'text-slate-500',
                              row.qty <= 0 && 'text-slate-400',
                              row.qty > 0 && row.name !== store && 'text-slate-600',
                            )}
                          >
                            {row.name} {row.qty}
                          </span>
                        ))}
                        {inCart ? <span className="text-sky-700">購物車 {inCart}</span> : null}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-semibold text-sky-700">
                        {formatHKDWhole(resolveMemberUnitPrice(item, salePricing))}
                      </p>
                      <p className={cn('text-[11px]', avail <= 0 ? 'text-red-600' : 'text-slate-400')}>
                        {avail <= 0 ? '缺貨' : '點擊加入'}
                      </p>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* Member dialog */}
      {showMemberDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-lg bg-white p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-semibold">會員登入</h3>
              <button type="button" onClick={() => setShowMemberDialog(false)}>
                <X className="size-4" />
              </button>
            </div>
            <input
              value={memberPhone}
              onChange={(e) => setMemberPhone(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void searchMember()
              }}
              placeholder="電話號碼"
              className="mb-3 h-10 w-full rounded-md border border-slate-200 px-3 text-sm"
              autoFocus
            />
            <button
              type="button"
              onClick={() => void searchMember()}
              className="h-10 w-full rounded-md bg-slate-900 text-sm font-medium text-white"
            >
              搜尋並登入
            </button>
            <button
              type="button"
              onClick={openCreateMember}
              className="mt-2 h-10 w-full rounded-md border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              新增會員
            </button>
          </div>
        </div>
      )}

      {showCreateMemberDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-lg bg-white p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-semibold">新增會員</h3>
              <button
                type="button"
                onClick={() => {
                  setShowCreateMemberDialog(false)
                  setCreateMemberForm(emptyCreateMember)
                }}
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="space-y-3">
              <input
                value={createMemberForm.name}
                onChange={(e) => setCreateMemberForm((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="姓名"
                className="h-10 w-full rounded-md border border-slate-200 px-3 text-sm"
                autoFocus
              />
              <input
                value={createMemberForm.phone}
                onChange={(e) => setCreateMemberForm((prev) => ({ ...prev, phone: e.target.value }))}
                placeholder="電話號碼（8 位或以上）"
                className="h-10 w-full rounded-md border border-slate-200 px-3 text-sm"
              />
              <label className="block text-xs text-slate-500">
                生日
                <input
                  type="date"
                  value={createMemberForm.birthDate}
                  onChange={(e) => setCreateMemberForm((prev) => ({ ...prev, birthDate: e.target.value }))}
                  className="mt-1 h-10 w-full rounded-md border border-slate-200 px-3 text-sm"
                />
              </label>
              <select
                value={createMemberForm.level}
                onChange={(e) => setCreateMemberForm((prev) => ({ ...prev, level: e.target.value }))}
                className="h-10 w-full rounded-md border border-slate-200 px-3 text-sm"
              >
                {MEMBER_LEVELS.map((lv) => (
                  <option key={lv.id} value={lv.id}>
                    {lv.label}
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-500">{memberLevelNote(createMemberForm.level)}</p>
            </div>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowCreateMemberDialog(false)
                  setCreateMemberForm(emptyCreateMember)
                }}
                className="h-10 flex-1 rounded-md border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="button"
                disabled={creatingMember}
                onClick={() => void createMember()}
                className="h-10 flex-1 rounded-md bg-sky-600 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-40"
              >
                {creatingMember ? '新增中…' : '確認新增'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Drafts dialog */}
      {showDraftsDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-3xl rounded-lg bg-white p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="font-semibold">POS 草稿</h3>
                <p className="text-xs text-slate-500">{store}店草稿</p>
              </div>
              <button type="button" onClick={() => setShowDraftsDialog(false)}>
                <X className="size-4" />
              </button>
            </div>
            <div className="max-h-[70vh] overflow-y-auto">
              {draftsLoading ? (
                <div className="py-12 text-center text-sm text-slate-500">讀取草稿中…</div>
              ) : !drafts.length ? (
                <div className="py-12 text-center text-sm text-slate-500">此店舖暫時沒有草稿</div>
              ) : (
                <div className="space-y-2">
                  {drafts.map((draft) => {
                    const canDelete =
                      String(draft.createdById || '') === String(draftAccess.me.id || '') ||
                      draftAccess.canManage
                    return (
                      <div
                        key={draft.id}
                        className={cn(
                          'rounded-lg border border-slate-200 p-3',
                          draft.id === activeDraftId && 'border-sky-300 bg-sky-50/50',
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold">
                              {draft.label || draft.createdAt || draft.updatedAt || draft.id}
                            </p>
                            <p className="mt-1 text-xs text-slate-500">
                              {draft.createdByName || '未知建立者'} · {draft.store}店 · {(draft.itemCount || 0).toLocaleString()} 件
                              · {formatHKDWhole(draft.subtotal || 0)}
                            </p>
                            <p className="mt-1 text-xs text-slate-700">
                              會員電話：{draft.memberPhone || '未登入會員'}
                              {draft.memberName ? ` · ${draft.memberName}` : ''}
                            </p>
                            <p className="mt-1 text-xs text-slate-400">
                              更新時間：{draft.updatedAt || '未提供'}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void restoreDraft(draft)}
                              className="rounded-md bg-sky-600 px-3 py-2 text-sm font-medium text-white hover:bg-sky-700"
                            >
                              恢復
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => void deleteDraft(draft)}
                                className="rounded-md border border-red-200 px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50"
                              >
                                刪除
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Payment dialog */}
      {showPayDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-semibold">選擇付款方式</h3>
              <button type="button" onClick={() => setShowPayDialog(false)}>
                <X className="size-4" />
              </button>
            </div>
            <div className="mb-4 grid grid-cols-2 gap-2">
              {PAYMENT_METHODS.map((pm) => (
                <button
                  key={pm.id}
                  type="button"
                  onClick={() => setPaymentMethod(pm.id)}
                  className={cn(
                    'flex min-h-12 items-center gap-2 rounded-md border px-2 py-1.5 text-left text-sm font-medium',
                    paymentMethod === pm.id
                      ? 'border-sky-500 bg-sky-50 text-sky-800'
                      : 'border-slate-200 hover:bg-slate-50',
                  )}
                >
                  <PaymentLogo method={pm.id} />
                  <span className="min-w-0 leading-tight">{pm.name}</span>
                </button>
              ))}
            </div>
            <div className="mb-3 space-y-1 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>折扣</span>
                <span>
                  {discountParsed.ok ? discountParsed.fold : '—'}
                  {memberDiscount > 0 ? ` · -${formatHKDWhole(memberDiscount)}` : ''}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">應收金額</span>
                <span className="text-lg font-bold tabular-nums">{formatHKDWhole(grandTotal)}</span>
              </div>
            </div>
            {(paymentMethod === 'online' || paymentMethod === 'alipayhk') && (
              <p className="mb-3 text-xs leading-5 text-slate-500">
                {paymentMethod === 'alipayhk'
                  ? '會打開 AlipayHK 付款碼頁。客人用 AlipayHK 掃碼付完後，這裡會自動完成結賬並開出收據。金額由伺服器計算。'
                  : '會打開安全付款頁。客人付完後，這裡會自動顯示成功並開出收據。金額由伺服器計算。'}
                {onlinePay?.checkoutUrl ? (
                  <>
                    {' '}
                    <a className="text-sky-700 underline" href={onlinePay.checkoutUrl} target="_blank" rel="noreferrer">
                      再次打開付款頁
                    </a>
                  </>
                ) : null}
              </p>
            )}
            {paymentMethod === 'cash' && (
              <div className="mb-3 space-y-2">
                <label className="text-xs text-slate-500">實收現金</label>
                <input
                  type="number"
                  step="1"
                  value={cashReceived}
                  onChange={(e) => setCashReceived(e.target.value)}
                  className="h-10 w-full rounded-md border border-slate-200 px-3 text-sm"
                />
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">找續</span>
                  <span className={cn('font-semibold tabular-nums', change < 0 && 'text-red-600')}>
                    {formatHKDWhole(change)}
                  </span>
                </div>
              </div>
            )}
            <button
              type="button"
              disabled={checkingOut}
              onClick={() => void checkout()}
              className="h-11 w-full rounded-md bg-sky-600 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
            >
              {checkingOut
                ? (paymentMethod === 'online' || paymentMethod === 'alipayhk' ? '等待付款…' : '處理中…')
                : (paymentMethod === 'online' || paymentMethod === 'alipayhk' ? '建立付款碼' : '確認收款並完成')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
