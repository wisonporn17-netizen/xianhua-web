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
// Thai bank mini-QR payloads carry country in top-level TLV tag 51. Read only
// the payload already returned by the bank verification service, never input
// supplied by a client. Reject malformed or ambiguous TLV data.
function verifiedPayloadCountry(payload: unknown): string | null {
  if (typeof payload !== 'string' || payload.length > 256) return null
  let country: string | null = null
  for (let offset = 0; offset < payload.length;) {
    const header = payload.slice(offset, offset + 4)
    if (!/^\d{4}$/.test(header)) return null
    const length = Number(header.slice(2)), end = offset + 4 + length
    if (end > payload.length) return null
    if (header.slice(0, 2) === '51') {
      if (country !== null || length !== 2) return null
      country = payload.slice(offset + 4, end)
    }
    offset = end
  }
  return country
}

// The server receives this object directly from EasySlip, never from a client.
export function validateVerifiedSlip(result: any, order: { created_at: string; expires_at: string }, now = Date.now()) {
  if (result?.success !== true) throw new SlipError('slip_unverified', 422)
  const data = result.data, raw = data?.rawSlip, receiver = slipReceiver()
  if (!receiver || !data?.matchedAccount || digits(data.matchedAccount.bankNumber) !== receiver.account
    || data.matchedAccount.bank?.code !== receiver.bankCode || raw?.receiver?.bank?.id !== receiver.bankCode) throw new SlipError('wrong_receiver', 422)
  if (data.isAmountMatched !== true || data.amountInSlip !== MEMBERSHIP_PRICE_BAHT || raw?.amount?.amount !== MEMBERSHIP_PRICE_BAHT) throw new SlipError('wrong_amount', 422)
  // The bank-verified domestic transfer amount is authoritative. Some bank
  // responses omit the supplemental local-currency object or leave it empty.
  // A populated local amount must still agree; foreign currencies never pass.
  const local = raw?.amount?.local
  const emptyLocal = local == null || ((local.currency == null || local.currency === '') && (local.amount == null || local.amount === 0))
  const country = raw?.countryCode === '' || raw?.countryCode == null ? verifiedPayloadCountry(raw?.payload) : raw.countryCode
  // Banks return THB as either the ISO 4217 alphabetic or numeric code.
  if (country !== 'TH' || (!emptyLocal && (!['THB', '764'].includes(local.currency) || local.amount !== MEMBERSHIP_PRICE_BAHT))) throw new SlipError('unsupported_slip_currency', 422)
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

type ConnectionStatus = 'ready' | 'not_configured' | 'provider_unavailable' | 'package_unavailable' | 'account_mismatch'
let connectionCheck: Promise<ConnectionStatus> | null = null
let connectionCheckedUntil = 0

// Read-only checks before inviting a customer to transfer money. Keep all
// provider responses private and coalesce checks on each warm server instance.
export function checkSlipConnection(): Promise<ConnectionStatus> {
  if (!slipConfigured()) return Promise.resolve('not_configured')
  if (connectionCheck && Date.now() < connectionCheckedUntil) return connectionCheck
  connectionCheckedUntil = Date.now() + 60000
  connectionCheck = (async (): Promise<ConnectionStatus> => {
    const key = process.env.EASYSLIP_API_KEY!.trim(), receiver = slipReceiver()!
    async function read(path: string) {
      const response = await fetch(`https://api.easyslip.com/v2${path}`, {
        headers: { Authorization: `Bearer ${key}` }, cache: 'no-store', signal: AbortSignal.timeout(10000),
      })
      const result = await response.json()
      if (!response.ok || result?.success !== true) throw new Error('Provider unavailable')
      return result.data
    }
    try {
      const info = await read('/info')
      const quota = info?.application?.quota
      const unlimited = quota?.remaining === null && quota?.max === null
      const remaining = typeof quota?.remaining === 'number' && Number.isFinite(quota.remaining) && quota.remaining > 0
      const expiry = Date.parse(info?.application?.autoRenew?.expiresAt || '')
      if (info?.branch?.isActive !== true || (!unlimited && !remaining) || !Number.isFinite(expiry) || expiry <= Date.now()) return 'package_unavailable'
      const accounts = await read(`/bank-accounts?bankCode=${encodeURIComponent(receiver.bankCode)}&limit=100`)
      if (!Array.isArray(accounts?.items) || !accounts.items.some((account: any) => account.bankCode === receiver.bankCode && digits(account.bankNumber) === receiver.account)) return 'account_mismatch'
      return 'ready'
    } catch { return 'provider_unavailable' }
  })()
  return connectionCheck
}
