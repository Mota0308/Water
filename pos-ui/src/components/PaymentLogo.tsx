import type { ReactNode } from 'react'
import type { PAYMENT_METHODS } from '@/lib/types'

type PaymentId = (typeof PAYMENT_METHODS)[number]['id']

const glyph = { fontFamily: 'Arial, "Microsoft JhengHei", sans-serif', fontWeight: 800, textAnchor: 'middle' } as const

const LOGOS: Record<PaymentId, ReactNode> = {
  cash: (
    <>
      <rect width="32" height="32" rx="7" fill="#16a34a" />
      <rect x="5" y="9" width="22" height="14" rx="2" fill="none" stroke="#fff" strokeWidth="2" />
      <circle cx="16" cy="16" r="3.5" fill="#fff" />
      <circle cx="9" cy="16" r="1.2" fill="#fff" />
      <circle cx="23" cy="16" r="1.2" fill="#fff" />
    </>
  ),
  credit_card: (
    <>
      <rect x="0.5" y="0.5" width="31" height="31" rx="7" fill="#fff" stroke="#cbd5e1" />
      <text x="16" y="12.5" fill="#1a1f71" fontSize="9" fontStyle="italic" {...glyph}>VISA</text>
      <circle cx="13" cy="21.5" r="6" fill="#eb001b" />
      <circle cx="19" cy="21.5" r="6" fill="#f79e1b" fillOpacity="0.9" />
    </>
  ),
  octopus: (
    <>
      <rect width="32" height="32" rx="7" fill="#f58220" />
      <path
        d="M16 16c-2.2-3.2-4-4.8-6.2-4.8a4.8 4.8 0 0 0 0 9.6c2.2 0 4-1.6 6.2-4.8s4-4.8 6.2-4.8a4.8 4.8 0 0 1 0 9.6c-2.2 0-4-1.6-6.2-4.8z"
        fill="none"
        stroke="#fff"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
    </>
  ),
  fps: (
    <>
      <rect width="32" height="32" rx="7" fill="#00a99d" />
      <path d="M17.5 4 10 13h5l-1 5 8-9h-5z" fill="#fff" />
      <text x="16" y="27.5" fill="#fff" fontSize="9" {...glyph}>FPS</text>
    </>
  ),
  online: (
    <>
      <rect width="32" height="32" rx="7" fill="#635bff" />
      <text x="16" y="24" fill="#fff" fontSize="24" {...glyph}>S</text>
    </>
  ),
  alipayhk: (
    <>
      <rect width="32" height="32" rx="7" fill="#1677ff" />
      <text x="16" y="23" fill="#fff" fontSize="20" {...glyph}>支</text>
    </>
  ),
}

export function PaymentLogo({ method }: { method: PaymentId }) {
  return (
    <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden="true">
      {LOGOS[method]}
    </svg>
  )
}
