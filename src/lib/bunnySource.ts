// Shared URL parsing only. Signing credentials stay in bunnyPlayback (server-only).
export function getBunnyVideo(source: string): { libraryId: string; videoId: string } | null {
  try {
    const url = new URL(source.trim())
    if (url.protocol !== 'https:' || !['player.mediadelivery.net', 'iframe.mediadelivery.net'].includes(url.hostname) || url.port || url.username || url.password) return null
    const match = /^\/(?:play|embed)\/(\d+)\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\/?$/i.exec(url.pathname)
    return match ? { libraryId: match[1], videoId: match[2] } : null
  } catch { return null }
}

export function normalizeVideoUrl(source: string): string {
  const value = source.trim()
  const bunny = getBunnyVideo(value)
  if (bunny) return `https://player.mediadelivery.net/embed/${bunny.libraryId}/${bunny.videoId}`
  if (/mediadelivery\.net/i.test(value)) throw new Error('กรุณาใช้ Bunny Embed URL รูปแบบ https://player.mediadelivery.net/embed/LIBRARY_ID/VIDEO_ID')
  return value
}
