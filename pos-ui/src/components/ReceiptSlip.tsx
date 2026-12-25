import type { PosTransaction } from '@/lib/types'

function money(n: number | undefined) {
  const x = Number(n)
  return (Number.isFinite(x) ? x : 0).toFixed(2)
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 py-0.5 text-[13px]">
      <span className="text-slate-600">{label}</span>
      <span className="min-w-0 break-all text-right font-semibold">{value}</span>
    </div>
  )
}

function SumRow({ label, value, strong }: { label: string; value: number | undefined; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 py-1 ${strong ? 'text-[15px] font-bold' : 'text-[13px]'}`}>
      <span>{label}</span>
      <span>${money(value)}</span>
    </div>
  )
}

export function ReceiptSlip({ tx, sample }: { tx: PosTransaction; sample?: boolean }) {
  const extra = tx as PosTransaction & { collected?: number; accountBalance?: number; paid?: number }
  return (
    <div className="receipt-slip mx-auto w-full max-w-[520px] bg-white p-4 text-slate-900">
      {sample ? (
        <div className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-center text-xs text-amber-800">
          收據樣本｜僅供查看格式，不會產生交易或扣庫存
        </div>
      ) : null}
      <div className="mb-3 text-center">
        <div className="text-lg font-bold tracking-wide">Water Sports S.H.</div>
        <div className="mt-0.5 text-sm font-bold">SHAREmall</div>
        <div className="mt-1.5 text-xs text-slate-600">灣仔｜荔枝角｜屯門｜觀塘｜中轉倉｜國內倉</div>
        <div className="text-xs text-slate-600">生活用品專賣店</div>
        <div className="mt-1.5 text-[11px] leading-5 text-slate-500">
          WhatsApp: 61231104
          <br />
          watersports0227@gmail.com
          <br />
          https://www.sharemall.hk
        </div>
      </div>
      <div className="mb-2.5 border-y border-dashed border-slate-400 py-2.5">
        <MetaRow label="訂單日期" value={tx.createdAt || tx.createdAtLabel || ''} />
        <MetaRow label="訂單編號" value={`${tx.orderNo || tx.id}${tx.orderNoAlt ? ` (${tx.orderNoAlt})` : ''}`} />
        <MetaRow label="支付方式" value={tx.paymentMethodName || tx.paymentMethod || ''} />
        <MetaRow label="付款狀態" value={tx.paymentStatus || '已付款'} />
        <MetaRow label="訂單狀態" value={tx.orderStatus || tx.status || ''} />
        <MetaRow label="讀取單號" value={tx.invoiceNo || ''} />
        <MetaRow label="員工" value={tx.staffName || tx.cashierName || '—'} />
        <MetaRow label="備註" value={tx.remark || tx.memberName || '—'} />
        {tx.memberName ? (
          <MetaRow label="會員" value={`${tx.memberName}${tx.memberPhone ? `｜${tx.memberPhone}` : ''}${tx.memberLevel ? `｜${tx.memberLevel}` : ''}`} />
        ) : null}
        {(Number(tx.memberDiscount) || 0) > 0 ? (
          <MetaRow
            label="會員折扣"
            value={`${tx.memberDiscountFold ? `${tx.memberDiscountFold}｜` : ''}−$${money(tx.memberDiscount)}`}
          />
        ) : null}
        {tx.pointsRedeemed ? (
          <MetaRow label="積分折抵" value={`−${tx.pointsRedeemed} 分＝$${money(tx.pointsDiscount)}`} />
        ) : null}
        {tx.pointsEarned ? (
          <MetaRow
            label="本單積分"
            value={`+${tx.pointsEarned}${tx.pointsBalanceAfter != null ? `（餘額 ${tx.pointsBalanceAfter}）` : ''}`}
          />
        ) : null}
      </div>
      <div className="mb-2.5 border-b border-dashed border-slate-400 pb-2.5 text-[11px] leading-5 text-slate-500">
        • 此單為雲端電子收據（對齊門市熱感單格式）
        <br />
        • 顯示價格為折後價
        <br />
        • 一般貨品 7 日換貨；特價品不設換貨
        <br />
        • 門市政策以店規為準；系統退貨／換貨由主管操作
      </div>
      <table className="mb-2.5 w-full text-[13px]">
        <thead>
          <tr className="border-b border-slate-200 text-left">
            <th className="w-12 py-1 text-center font-medium">Qty</th>
            <th className="py-1 font-medium">商品名稱</th>
            <th className="w-20 py-1 text-right font-medium">總計(HKD)</th>
          </tr>
        </thead>
        <tbody>
          {(tx.items || []).map((it, idx) => (
            <tr key={idx} className="align-top">
              <td className="py-1.5 text-center">{it.qty}</td>
              <td className="py-1.5">
                {it.name} ({it.sku})
                <div className="text-xs text-slate-500">- 尺寸: {it.size}</div>
              </td>
              <td className="py-1.5 text-right tabular-nums">{money(it.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="border-t border-dashed border-slate-400 pt-2">
        <SumRow label="商品小計" value={tx.subtotal} />
        <SumRow label="已取貨" value={extra.collected || 0} />
        <SumRow label="賬戶餘額" value={extra.accountBalance || 0} />
        {tx.pointsDiscount ? <SumRow label="積分折抵" value={-(Number(tx.pointsDiscount) || 0)} /> : null}
        <SumRow label="訂單總計" value={tx.orderTotal} strong />
        <SumRow label="已付金額" value={extra.paid ?? tx.orderTotal} strong />
      </div>
    </div>
  )
}

export const SAMPLE_RECEIPT: PosTransaction & { collected: number; accountBalance: number; paid: number } = {
  id: 'sample',
  orderNo: '3000123',
  orderNoAlt: '50123',
  invoiceNo: 'INV-2026-00000123',
  store: '觀塘',
  staffName: '樣本店員',
  createdAt: '2026-12-25 12:00:00',
  paymentMethod: 'cash',
  paymentMethodName: '現金',
  paymentStatus: '已付款',
  orderStatus: '訂單已完成（觀塘店）',
  memberName: '陳大文',
  memberPhone: '91234567',
  memberLevel: '普通會員',
  memberDiscount: 16,
  memberDiscountFold: '95折',
  pointsEarned: 15,
  pointsBalanceAfter: 128,
  remark: '樣本備註',
  subtotal: 320,
  collected: 0,
  accountBalance: 0,
  orderTotal: 304,
  paid: 304,
  items: [
    { name: '成人浮板', sku: 'KB-001', size: '均碼', qty: 1, unitPrice: 180, lineTotal: 180 },
    { name: '兒童泳鏡', sku: 'GG-014', size: '小童', qty: 2, unitPrice: 70, lineTotal: 140 },
  ],
}
