import 'server-only'
import { MEMBERSHIP_PRICE_BAHT } from './membership'

export class SlipError extends Error {
  constructor(public code: string, public status = 400) { super(code) }
}
const digits = (value: unknown) => typeof value === 'string' ? value.replace(/[\s-]/g, '') : ''
export function slipReceiver() {
  const account = digits(process.env.PAYMENT_RECEIVER_ACCOUNT)
  const bankCode = process.env.PAYMENT_RECEIVER_BANK_CODE?.trim() || ''
  const name = process.env.PAYMENT_RECEIVER_NAME?.trim() || ''
  if (!/^\d{6,20}$/.test(account) || !/^\d{3}$/.test(bankCode) || !name) return null
  return { account, bankCode, name, bankName: process.env.PAYMENT_RECEIVER_BANK_NAME?.trim() || bankCode }
}
export function slipConfigured() { return !!process.env.EASYSLIP_API_KEY?.trim() && !!slipReceiver() }

// The server receives this object directly from EasySlip, never from a client.
export function validateVerifiedSlip(result: any, order: { created_at: string; expires_at: string }, now = Date.now()) {
  if (result?.success !== true) throw new SlipError('slip_unverified', 422)
  const data = result.data, raw = data?.rawSlip, receiver = slipReceiver()
  if (!receiver || !data?.matchedAccount || digits(data.matchedAccount.bankNumber) !== receiver.account
    || data.matchedAccount.bank?.code !== receiver.bankCode || raw?.receiver?.bank?.id !== receiver.bankCode) throw new SlipError('wrong_receiver', 422)
  if (data.isAmountMatched !== true || data.amountInSlip !== MEMBERSHIP_PRICE_BAHT || raw?.amount?.amount !== MEMBERSHIP_PRICE_BAHT
    || raw?.countryCode !== 'TH' || raw?.amount?.local?.currency !== 'THB' || raw?.amount?.local?.amount !== MEMBERSHIP_PRICE_BAHT) throw new SlipError('wrong_amount', 422)
  const transferred = Date.parse(raw?.date || '')
  if (!Number.isFinite(transferred) || transferred < Date.parse(order.created_at) || transferred > Date.parse(order.expires_at) || transferred > now + 30000) throw new SlipError('wrong_transfer_time', 422)
  if (typeof raw?.transRef !== 'string' || !/^[A-Za-z0-9_-]{5,128}$/.test(raw.transRef)
    || !/^\d{3}$/.test(raw?.sender?.bank?.id || '')) throw new SlipError('slip_unverified', 422)
  return { transactionKey: `${raw.sender.bank.id}:${raw.transRef}`, transferredAt: new Date(transferred).toISOString() }
}

export async function verifySlipImage(image: Blob, orderId: string) {
  const key = process.env.EASYSLIP_API_KEY?.trim()
  if (!key || !slipReceiver()) throw new SlipError('slip_not_configured', 503)
  const form = new FormData()
  form.set('image', image, 'payment-slip')
  form.set('remark', orderId)
  form.set('matchAccount', 'true')
  form.set('matchAmount', String(MEMBERSHIP_PRICE_BAHT))
  // Our atomic global receipt ledger enforces single use. Provider-side marking
  // would otherwise burn a valid receipt if the subsequent database call failed.
  form.set('checkDuplicate', 'false')
  let response: Response
  try {
    response = await fetch('https://api.easyslip.com/v2/verify/bank', {
      method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form,
      cache: 'no-store', signal: AbortSignal.timeout(30000),
    })
  } catch { throw new SlipError('verification_unavailable', 503) }
  const result = await response.json().catch(() => null)
  if (response.status === 429 || response.status >= 500 || response.status === 401 || response.status === 403) throw new SlipError('verification_unavailable', 503)
  if (result?.error?.code === 'SLIP_PENDING') throw new SlipError('slip_pending', 409)
  if (!response.ok || result?.success !== true) throw new SlipError('slip_unverified', 422)
  return result
}

export function allowedSlipImage(bytes: Uint8Array, type: string) {
  if (type === 'image/jpeg') return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  if (type === 'image/png') return [137,80,78,71,13,10,26,10].every((n,i) => bytes[i] === n)
  if (type === 'image/webp') return Buffer.from(bytes.slice(0,4)).toString() === 'RIFF' && Buffer.from(bytes.slice(8,12)).toString() === 'WEBP'
  return false
}
