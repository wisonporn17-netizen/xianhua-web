import { presignR2Get, r2Configured } from './r2Presign'

export async function getSignedAudioUrl(originalUrl: string): Promise<string> {
  try {
    // ดึง key จาก R2 URL
    const url = new URL(originalUrl)
    const key = decodeURIComponent(url.pathname.slice(1)) // ตัด / ออก

    const response = await fetch(
      `https://xianhua-signed-url.wisonporn2517.workers.dev/?key=${encodeURIComponent(key)}`,
      {
        headers: { 'X-Auth-Token': 'xianhua-internal-2026' }
      }
    )

    if (!response.ok) return originalUrl

    const data = await response.json()
    return data.url || originalUrl
  } catch {
    return originalUrl
  }
}

// ใช้กับวิดีโอ: ถ้าเซ็นลิงก์ไม่สำเร็จให้คืน null (ไม่ถอยกลับไปใช้ลิงก์เดิม)
export async function getSignedUrlStrict(originalUrl: string, expiresIn = 4 * 3600): Promise<string | null> {
  try {
    const url = new URL(originalUrl)
    const key = decodeURIComponent(url.pathname.slice(1))

    // วิธีหลัก: เซ็นลิงก์เองด้วยคีย์ R2 (S3 API) — ไม่ต้องพึ่ง Worker
    if (r2Configured()) {
      return presignR2Get(key, expiresIn)
    }

    // The legacy Worker cannot enforce a caller-supplied expiry.
    if (expiresIn !== 4 * 3600) return null
    // สำรอง: เรียก Worker เดิม
    const response = await fetch(
      `https://xianhua-signed-url.wisonporn2517.workers.dev/?key=${encodeURIComponent(key)}`,
      { headers: { 'X-Auth-Token': 'xianhua-internal-2026' } }
    )
    if (!response.ok) return null
    const data = await response.json()
    return data.url || null
  } catch {
    return null
  }
}
