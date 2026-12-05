import { createHash, createHmac } from 'crypto'

// เซ็นลิงก์ดาวน์โหลดชั่วคราว (AWS SigV4 presigned GET) สำหรับ Cloudflare R2 — ไม่ต้องพึ่ง Worker
// ต้องตั้ง env: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET

function clean(v: string | undefined) {
  return (v || '').replace(/[^\x20-\x7E]/g, '').trim()
}

function hmac(key: Buffer | string, data: string) {
  return createHmac('sha256', key).update(data).digest()
}

function rfc3986(s: string) {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
}

export function r2Configured() {
  return !!(
    clean(process.env.R2_ACCOUNT_ID) &&
    clean(process.env.R2_ACCESS_KEY_ID) &&
    clean(process.env.R2_SECRET_ACCESS_KEY) &&
    clean(process.env.R2_BUCKET)
  )
}

export function presignR2Get(key: string, expiresSec = 4 * 3600, now: Date = new Date()): string {
  const accountId = clean(process.env.R2_ACCOUNT_ID)
  const accessKey = clean(process.env.R2_ACCESS_KEY_ID)
  const secretKey = clean(process.env.R2_SECRET_ACCESS_KEY)
  const bucket = clean(process.env.R2_BUCKET)

  const host = `${accountId}.r2.cloudflarestorage.com`
  const region = 'auto'
  const service = 's3'

  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '') // 20261205T142152Z
  const dateStamp = amzDate.slice(0, 8)
  const scope = `${dateStamp}/${region}/${service}/aws4_request`

  const canonicalUri = '/' + [bucket, ...key.split('/')].map(rfc3986).join('/')

  const query: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${accessKey}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresSec),
    'X-Amz-SignedHeaders': 'host',
  }
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((k) => `${rfc3986(k)}=${rfc3986(query[k])}`)
    .join('&')

  const canonicalRequest = [
    'GET',
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n')

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    createHash('sha256').update(canonicalRequest).digest('hex'),
  ].join('\n')

  const kDate = hmac('AWS4' + secretKey, dateStamp)
  const kRegion = hmac(kDate, region)
  const kService = hmac(kRegion, service)
  const kSigning = hmac(kService, 'aws4_request')
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex')

  return `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`
}
