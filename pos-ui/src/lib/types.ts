export type PosStore = string
export type PosPaymentMethod = 'cash' | 'credit_card' | 'octopus' | 'fps' | string

export interface PosTransactionItem {
  productId?: string
  transferProductId?: string
  name?: string
  sku?: string
  size?: string
  qty?: number
  returnedQty?: number
  unitPrice?: number
  lineTotal?: number
}

export interface PosProduct {
  id: string
  name: string
  sku: string
  size: string
  price: number
  transferProductId?: string
  active?: boolean
  stock?: Record<string, number>
  category?: string
  color?: string
  brand?: string
  nameEn?: string
  imageUrl?: string
  imageFileId?: string
  priceOriginal?: number | null
  priceRetail?: number | null
  priceSpecial?: number | null
  priceSale?: number | null
  priceNet?: number | null
  priceNetNew?: number | null
  priceNetNormal?: number | null
  priceNetVip?: number | null
  priceNetCoach?: number | null
  priceNetSenior?: number | null
  priceNetSeniorRed?: number | null
  priceNets?: {
    new: number
    normal: number
    vip: number
    coach: number
    senior: number
    seniorRed: number
  }
  tickiePoints?: number | null
  safetyStock?: number
  sizes?: string[]
  createdAt?: string
  updatedAt?: string
}

export interface MemberPricing {
  level?: string
  rate?: number
  fold?: string
  /** 收銀員改過折扣時，按這個折扣率計，不再跟會員價取較低。 */
  manualRate?: boolean
  isRedDay?: boolean
  isWeekend?: boolean
  isBirthday?: boolean
  date?: string
}

export interface PosMember {
  id: string
  memberNo?: string
  name: string
  phone: string
  level?: string
  points?: number
  active?: boolean
  remark?: string
  email?: string
  birthDate?: string
  birthDay?: string
  birthMonth?: string
  pricing?: MemberPricing
  referrerId?: string
  referrerName?: string
  referrerPhone?: string
  referrer?: string
  referredMembers?: PosReferredMember[]
  createdAt?: string
  updatedAt?: string
}

export interface PosReferredMember {
  id: string
  memberNo?: string
  name: string
  phone: string
  points?: number
  active?: boolean
  createdAt?: string
}

export interface PosCartLine {
  productId: string
  transferProductId?: string
  name: string
  sku: string
  size: string
  unitPrice: number
  qty: number
}

export interface PosTransaction {
  id: string
  receiptNo?: string
  orderNo?: string
  orderNoAlt?: string
  invoiceNo?: string
  store?: string
  staffId?: string
  staffName?: string
  cashier?: string
  cashierName?: string
  memberId?: string
  memberNo?: string
  createdAt?: string
  createdAtMs?: number
  createdAtLabel?: string
  subtotal?: number
  collected?: number
  accountBalance?: number
  orderTotal?: number
  paid?: number
  paymentMethod?: PosPaymentMethod
  paymentMethodName?: string
  paymentStatus?: string
  memberName?: string
  memberPhone?: string
  memberLevel?: string
  memberDiscount?: number
  memberDiscountRate?: number
  memberDiscountFold?: string
  status?: string
  orderStatus?: string
  pointsBalanceAfter?: number | null
  items?: PosTransactionItem[]
  returns?: unknown[]
  exchanges?: unknown[]
  pointsEarned?: number
  pointsRedeemed?: number
  pointsDiscount?: number
  referralPoints?: number
  referralMemberId?: string
  referralMemberName?: string
  remark?: string
}

export interface PosPointLedger {
  id: string
  memberId: string
  memberPhone?: string
  memberName?: string
  delta: number
  requestedDelta?: number
  balanceBefore: number
  balanceAfter: number
  clamped?: boolean
  type: string
  reason: string
  amountBase?: number | null
  posTransactionId?: string
  posOrderNo?: string
  returnId?: string
  sourceMemberId?: string
  sourceMemberName?: string
  createdAt: string
  createdAtMs?: number
  createdBy?: string
  createdByName?: string
}

export interface PosReportDay {
  date: string
  store?: string
  salesCount: number
  salesAmount: number
  refundCount: number
  refundAmount: number
  netAmount: number
  expectedCash: number
}

export interface PosReportSummary {
  store?: string
  from: string
  to: string
  salesCount: number
  salesAmount: number
  refundCount: number
  refundAmount: number
  netAmount: number
  byPayment: Record<string, number>
  byRefundMethod?: Record<string, number>
  cashSales: number
  cashRefunds: number
  expectedCash: number
  latestActivityMs?: number
  days: PosReportDay[]
}

export interface PosSettlementAttachment {
  id: string
  name?: string
  mimeType?: string
}

export interface PosSettlementDoc {
  id?: string
  store?: string
  date?: string
  locked?: boolean
  reviewStatus?: string
  reviewNote?: string
  submittedAt?: string
  submittedAtMs?: number
  submittedByName?: string
  reviewedAt?: string | null
  reviewedByName?: string | null
  cashCounted?: number
  cashDiff?: number
  remark?: string
  attachments?: PosSettlementAttachment[]
  snapshot?: PosReportSummary
}

export interface PointsSettings {
  pointsPerDollar: number
  redeemEnabled: boolean
}

export const PAYMENT_METHODS = [
  { id: 'cash', name: '現金' },
  { id: 'credit_card', name: '信用卡' },
  { id: 'octopus', name: '八達通' },
  { id: 'fps', name: 'FPS' },
  { id: 'online', name: '線上付款（Stripe）' },
  { id: 'alipayhk', name: 'AlipayHK' },
] as const
