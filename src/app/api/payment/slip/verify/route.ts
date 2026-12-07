import { authenticatedUser, serverSupabase } from '@/lib/serverAuth'
import { paymentJson } from '@/lib/payments'
import { SlipError, slipConfigured, verifySlipImage, validateVerifiedSlip, allowedSlipImage } from '@/lib/easyslip'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export async function POST(req: Request) {
  let db: ReturnType<typeof serverSupabase> | undefined, userId = '', orderId = '', nonce = ''
  try {
    db = serverSupabase()
    const user = await authenticatedUser(req, db)
    if (!user) return paymentJson({ error: 'login' }, 401)
    userId = user.id
    if (!slipConfigured()) throw new SlipError('slip_not_configured', 503)
    if (Number(req.headers.get('content-length') || 0) > 4 * 1024 * 1024) throw new SlipError('invalid_slip_file', 413)
    const body = await req.formData().catch(() => null)
    const id = body?.get('orderId'), image = body?.get('image')
    if (typeof id !== 'string' || !uuid.test(id)) throw new SlipError('invalid_order')
    orderId = id
    if (!(image instanceof Blob) || !image.size || image.size > 3 * 1024 * 1024) throw new SlipError('invalid_slip_file', 413)
    const bytes = new Uint8Array(await image.arrayBuffer())
    if (!allowedSlipImage(bytes, image.type)) throw new SlipError('invalid_slip_file', 415)
    const { data: order, error } = await db.rpc('begin_slip_membership_verification', { p_order_id: id, p_user_id: user.id })
    if (error || !order) throw new SlipError(error?.message === 'order_expired' ? 'order_expired' : error?.message === 'verification_rate_limit' ? 'verification_rate_limit' : 'order_unavailable', 409)
    if (order.status === 'paid' && order.granted_until) return paymentJson({ success: true, expiresAt: order.granted_until })
    nonce = order.verification_nonce
    if (!uuid.test(nonce)) throw new SlipError('order_unavailable', 503)
    if (order.amount !== 7900) throw new SlipError('price_changed', 409)
    const verified = validateVerifiedSlip(await verifySlipImage(image, id), order)
    const { data: expiresAt, error: grantError } = await db.rpc('complete_slip_membership_payment', {
      p_order_id: id, p_user_id: user.id, p_nonce: nonce,
      p_transaction_key: verified.transactionKey, p_transferred_at: verified.transferredAt, p_amount: 7900,
    })
    if (grantError || !expiresAt) throw new SlipError(grantError?.message === 'duplicate_slip' ? 'duplicate_slip' : 'activation_pending', grantError?.message === 'duplicate_slip' ? 409 : 503)
    return paymentJson({ success: true, expiresAt })
  } catch (e) {
    if (nonce && db) await db.rpc('release_slip_membership_verification', { p_order_id: orderId, p_user_id: userId, p_nonce: nonce }).then(() => {}, () => {})
    return paymentJson({ error: e instanceof SlipError ? e.code : 'verification_unavailable' }, e instanceof SlipError ? e.status : 503)
  }
}
