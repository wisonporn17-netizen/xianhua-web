import { paymentJson } from '@/lib/payments'
export const dynamic = 'force-dynamic'
export function GET() {
  const publicKey = process.env.NEXT_PUBLIC_OMISE_PUBLIC_KEY || process.env.OMISE_PUBLIC_KEY || ''
  const secret = process.env.OMISE_SECRET_KEY?.trim() || ''
  const available = !!secret && (process.env.VERCEL_ENV !== 'production' || secret.startsWith('skey_live_'))
  return paymentJson({ publicKey: /^pkey_(test|live)_/.test(publicKey) ? publicKey : '', available })
}
