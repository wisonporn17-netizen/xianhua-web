import { authenticatedUser, serverSupabase } from '@/lib/serverAuth'
import { paymentJson } from '@/lib/payments'
import { checkSlipConnection, slipReceiver } from '@/lib/easyslip'
import { hasActiveMembership, SIGNUP_PAUSED } from '@/lib/membership'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const revalidate = 0
export const maxDuration = 30
// An open order is reused only while enough transfer time remains, so a customer
// who reloads or taps again never ends up with several pending orders to pay.
const REUSE_MIN_REMAINING_MS = 10 * 60 * 1000
export async function GET(req: Request) {
  try {
    const db = serverSupabase(), user = await authenticatedUser(req, db)
    if (!user) return paymentJson({ error: 'login' }, 401)
    const id = new URL(req.url).searchParams.get('id') || ''
    if (!/^[0-9a-f-]{36}$/i.test(id)) return paymentJson({ error: 'invalid_order' }, 400)
    const { data, error } = await db.from('membership_slip_orders').select('id,status,created_at,expires_at,granted_until').eq('id', id).eq('user_id', user.id).single()
    if (error || !data) return paymentJson({ error: 'order_unavailable' }, 404)
    return paymentJson({ order: data, receiver: slipReceiver(), amount: 79 })
  } catch { return paymentJson({ error: 'order_unavailable' }, 503) }
}
export async function POST(req: Request) {
  try {
    const db = serverSupabase(), user = await authenticatedUser(req, db)
    if (!user) return paymentJson({ error: 'login' }, 401)
    if (SIGNUP_PAUSED) return paymentJson({ error: 'signup_paused' }, 503)
    const renew = !!req.url && new URL(req.url).searchParams.get('renew') === '1'
    const { data: profile, error: profileReadError } = await db.from('profiles').select('is_premium,premium_until').eq('id', user.id).maybeSingle()
    if (profileReadError) return paymentJson({ error: 'order_unavailable' }, 503)
    if (hasActiveMembership(profile) && !renew) return paymentJson({ error: 'already_premium', premiumUntil: profile!.premium_until }, 409)
    if (await checkSlipConnection() !== 'ready') return paymentJson({ error: 'slip_not_configured' }, 503)
    const reuseAfter = new Date(Date.now() + REUSE_MIN_REMAINING_MS).toISOString()
    const { data: open, error: openError } = await db.from('membership_slip_orders').select('id,status,created_at,expires_at,granted_until').eq('user_id', user.id).eq('status', 'pending').gt('expires_at', reuseAfter).order('created_at', { ascending: false }).limit(1)
    if (openError) return paymentJson({ error: 'order_unavailable' }, 503)
    if (open?.[0]) return paymentJson({ order: open[0], receiver: slipReceiver(), amount: 79, reused: true })
    let { data, error } = await db.rpc('create_slip_membership_order', { p_user_id: user.id })
    if (error?.message === 'profile_missing') {
      // Older signups may have an auth account without a profile. Only insert;
      // never overwrite an existing profile or its membership entitlement.
      const { error: profileError } = await db.from('profiles').upsert(
        { id: user.id, email: user.email, is_premium: false, premium_until: null },
        { onConflict: 'id', ignoreDuplicates: true }
      )
      if (profileError) return paymentJson({ error: 'order_unavailable' }, 503)
      ;({ data, error } = await db.rpc('create_slip_membership_order', { p_user_id: user.id }))
    }
    if (error || !data?.id) return paymentJson({ error: error?.message === 'order_rate_limit' ? 'too_many_orders' : 'order_unavailable' }, error?.message === 'order_rate_limit' ? 429 : 503)
    return paymentJson({ order: data, receiver: slipReceiver(), amount: 79 })
  } catch { return paymentJson({ error: 'order_unavailable' }, 503) }
}
