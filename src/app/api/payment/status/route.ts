import { NextRequest } from 'next/server'
import { authenticatedUser } from '@/lib/serverAuth'
import { omiseRequest, paymentJson, settleMembershipCharge } from '@/lib/payments'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const revalidate = 0
export async function GET(req: NextRequest) {
  try {
    const user = await authenticatedUser(req)
    if (!user) return paymentJson({ error: 'login' }, 401)
    const id = req.nextUrl.searchParams.get('chargeId') || ''
    if (!/^chrg_[A-Za-z0-9_]+$/.test(id)) return paymentJson({ error: 'invalid_charge' }, 400)
    const charge = await omiseRequest(`/charges/${encodeURIComponent(id)}`)
    if (charge.metadata?.userId !== user.id) return paymentJson({ error: 'forbidden' }, 403)
    const expiresAt = await settleMembershipCharge(charge)
    return paymentJson({ success: !!expiresAt, status: charge.status, expiresAt })
  } catch { return paymentJson({ error: 'verification_failed' }, 502) }
}
