import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { ReceiptSlip, SAMPLE_RECEIPT } from '@/components/ReceiptSlip'
import { apiJson } from '@/lib/api'
import type { PosTransaction } from '@/lib/types'

export function ReceiptPage() {
  const { id } = useParams()
  const sample = id === 'sample' || !id
  const [tx, setTx] = useState<PosTransaction | null>(sample ? SAMPLE_RECEIPT : null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(!sample)
  const [returnMode, setReturnMode] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (sample) {
      setTx(SAMPLE_RECEIPT)
      setLoading(false)
      return
    }
    if (!id) return
    setLoading(true)
    setError('')
    try {
      const res = await apiJson<{ transaction: PosTransaction }>(
        `/api/pos/transactions/${encodeURIComponent(id)}`,
      )
      setTx(res.transaction)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [id, sample])

  useEffect(() => {
    void load()
  }, [load])

  const doFullReturn = async () => {
    if (!tx?.id || sample) return
    if (!reason.trim()) {
      toast.error('請填寫退貨原因')
      return
    }
    if (!confirm('確定整單退貨並回補庫存？')) return
    setBusy(true)
    try {
      const items = (tx.items || []).map((it) => ({
        productId: it.productId,
        qty: it.qty,
      }))
      await apiJson(`/api/pos/transactions/${encodeURIComponent(tx.id)}/return`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason.trim(), refundMethod: 'cash', items }),
      })
      toast.success('退貨完成')
      setReturnMode(false)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <div className="p-6 text-slate-500">載入收據…</div>
  if (error) return <div className="p-6 text-red-600">{error}</div>
  if (!tx) return <div className="p-6">找不到交易</div>

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 overflow-x-auto p-4">
      <div className="flex flex-wrap gap-2 print:hidden">
        <Link to="/pos" className="rounded-md border border-slate-200 px-3 py-1.5 text-sm hover:bg-slate-50">
          繼續收銀
        </Link>
        <Link
          to="/transactions"
          className="rounded-md border border-slate-200 px-3 py-1.5 text-sm hover:bg-slate-50"
        >
          交易紀錄
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-sm hover:bg-slate-50"
        >
          列印
        </button>
        {!sample ? (
          <button
            type="button"
            onClick={() => setReturnMode((v) => !v)}
            className="rounded-md border border-red-200 px-3 py-1.5 text-sm text-red-700 hover:bg-red-50"
          >
            {returnMode ? '取消退貨' : '退貨'}
          </button>
        ) : null}
      </div>
      <div className="w-full overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
        <ReceiptSlip tx={tx} sample={sample} />
      </div>
      {returnMode && !sample ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 print:hidden">
          <label className="text-sm font-medium text-red-800">退貨原因＊</label>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-red-200 bg-white px-3 text-sm"
            placeholder="請填寫原因"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void doFullReturn()}
            className="mt-3 h-10 rounded-md bg-red-600 px-4 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
          >
            確認整單退貨
          </button>
        </div>
      ) : null}
    </div>
  )
}
