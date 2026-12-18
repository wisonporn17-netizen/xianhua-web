import 'server-only'
import { NextResponse } from 'next/server'
import { authenticatedUser, serverSupabase } from './serverAuth'
import { MEMBERSHIP_AMOUNT_SATANG, MEMBERSHIP_PLAN, MEMBERSHIP_PRICE_VERSION } from './membership'

export function paymentJson(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function omiseRequest(path: string, body?: Record<string, string>) {
  const secret = process.env.OMISE_SECRET_KEY?.trim()
  if (!secret) throw new Error('Payment configuration missing')
  if (process.env.VERCEL_ENV === 'production' && !secret.startsWith('skey_live_')) throw new Error('Live payment configuration required')
  const response = await fetch(`https://api.omise.co${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Basic ${Buffer.from(`${secret}:`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body ? new URLSearchParams(body) : undefined,
    cache: 'no-store', signal: AbortSignal.timeout(15000),
  })
  const data = await response.json()
  if (!response.ok || data.object === 'error') throw new Error('Payment provider request failed')
  return data
}

// Only pass a charge freshly retrieved from Omise, never a webhook/client body.
export async function settleMembershipCharge(charge: any, db = serverSupabase()) {
  if (charge.status !== 'successful' || charge.paid !== true) return null
  if (charge.amount !== MEMBERSHIP_AMOUNT_SATANG || String(charge.currency).toLowerCase() !== 'thb'
    || charge.metadata?.plan !== MEMBERSHIP_PLAN || charge.metadata?.priceVersion !== MEMBERSHIP_PRICE_VERSION
    || charge.refunded_amount > 0 || charge.reversed || !/^chrg_[A-Za-z0-9_]+$/.test(charge.id || '')
    || !/^[0-9a-f-]{36}$/i.test(charge.metadata?.userId || '')) throw new Error('Invalid membership charge')
  const liveKey = process.env.OMISE_SECRET_KEY?.startsWith('skey_live_')
  if (charge.livemode !== liveKey) throw new Error('Payment mode mismatch')
  const { data, error } = await db.rpc('apply_video_membership_payment', {
    p_charge_id: charge.id, p_user_id: charge.metadata.userId, p_amount: charge.amount, p_currency: 'thb',
  })
  if (error) throw new Error('Membership activation failed')
  return data as string
}

export async function createMembershipPayment(req: Request, method: 'card' | 'promptpay' | 'truemoney') {
  try {
    const db = serverSupabase()
    const user = await authenticatedUser(req, db)
    if (!user) return paymentJson({ error: 'login' }, 401)
    if (process.env.VERCEL_ENV === 'production' && !process.env.OMISE_SECRET_KEY?.trim().startsWith('skey_live_')) return paymentJson({ error: 'payment_not_live' }, 503)
    const input = await req.json().catch(() => null)
    if (!input || input.plan !== MEMBERSHIP_PLAN) return paymentJson({ error: 'invalid_plan' }, 400)
    if (method === 'card' && !/^tokn_[A-Za-z0-9_]+$/.test(input.token || '')) return paymentJson({ error: 'invalid_card_token' }, 400)
    if (method === 'truemoney' && !/^0\d{9}$/.test(input.phone || '')) return paymentJson({ error: 'invalid_phone' }, 400)
    const { error: readyError } = await db.from('membership_payments').select('charge_id').limit(1)
    if (readyError) return paymentJson({ error: 'membership_not_configured' }, 503)
    const site = (process.env.NEXT_PUBLIC_SITE_URL || 'https://www.xianhuanovel.com').replace(/\/$/, '')
    const body: Record<string, string> = {
      amount: String(MEMBERSHIP_AMOUNT_SATANG), currency: 'thb',
      'metadata[userId]': user.id, 'metadata[plan]': MEMBERSHIP_PLAN,
      'metadata[priceVersion]': MEMBERSHIP_PRICE_VERSION,
      description: 'Hua Studio video membership: 1 month', return_uri: `${site}/premium?payment_return=1`,
    }
    if (method === 'card') body.card = input.token
    else {
      const source = await omiseRequest('/sources', {
        amount: String(MEMBERSHIP_AMOUNT_SATANG), currency: 'thb', type: method,
        ...(method === 'truemoney' ? { phone_number: input.phone } : {}),
      })
      body.source = source.id
    }
    const charge = await omiseRequest('/charges', body)
    const verified = await omiseRequest(`/charges/${encodeURIComponent(charge.id)}`)
    if (verified.id !== charge.id || verified.metadata?.userId !== user.id) throw new Error('Payment ownership mismatch')
    const expiresAt = await settleMembershipCharge(verified, db)
    return paymentJson({ chargeId: charge.id, amount: MEMBERSHIP_AMOUNT_SATANG / 100,
      success: !!expiresAt, expiresAt, status: verified.status,
      qrCode: verified.source?.scannable_code?.image?.download_uri || null,
      authorizeUri: verified.authorize_uri || null,
    })
  } catch { return paymentJson({ error: 'payment_failed' }, 502) }
}
