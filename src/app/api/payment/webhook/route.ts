import { omiseRequest, paymentJson, settleMembershipCharge } from '@/lib/payments'
export const runtime = 'nodejs'
export async function POST(req: Request) {
  const input = await req.json().catch(() => null)
  if (!/^evnt_[A-Za-z0-9_]+$/.test(input?.id || '')) return paymentJson({ error: 'invalid_event' }, 400)
  try {
    const event = await omiseRequest(`/events/${encodeURIComponent(input.id)}`)
    if (!['charge.complete', 'charge.create'].includes(event.key)) return paymentJson({ received: true })
    const id = event.data?.id
    if (!/^chrg_[A-Za-z0-9_]+$/.test(id || '')) return paymentJson({ error: 'invalid_charge' }, 400)
    const charge = await omiseRequest(`/charges/${encodeURIComponent(id)}`)
    if (charge.metadata?.priceVersion !== 'video-59-v1') return paymentJson({ received: true })
    await settleMembershipCharge(charge)
    return paymentJson({ received: true })
  } catch { return paymentJson({ error: 'verification_failed' }, 502) }
}
