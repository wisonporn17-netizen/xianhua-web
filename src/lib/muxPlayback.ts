import 'server-only'
import { createPrivateKey, sign } from 'node:crypto'

export function getMuxPlaybackId(sourceUrl: string): string | null {
  const match = /^https:\/\/stream\.mux\.com\/([A-Za-z0-9_-]+)\.m3u8$/.exec(sourceUrl.trim())
  return match?.[1] ?? null
}

export function signMuxPlayback(playbackId: string, expiresAt: number, preview = false): string {
  return signMuxToken(playbackId, expiresAt, 'v', preview ? {
    max_resolution: '480p', asset_start_time: 0, asset_end_time: 240,
  } : {})
}

export function signMuxDrmLicense(playbackId: string, expiresAt: number): string {
  return signMuxToken(playbackId, expiresAt, 'd')
}

// IDs must use Mux's DRM playback policy, not the public or signed policy.
export function isMuxDrmPlayback(playbackId: string): boolean {
  return (process.env.MUX_DRM_PLAYBACK_IDS || '').split(',')
    .some((id) => id.trim() === playbackId)
}

function signMuxToken(playbackId: string, expiresAt: number, audience: 'v' | 'd', modifiers: Record<string, string | number> = {}): string {
  const keyId = process.env.MUX_SIGNING_KEY_ID?.trim()
  const encodedKey = process.env.MUX_SIGNING_PRIVATE_KEY?.trim()
  if (!keyId || !encodedKey) throw new Error('Mux signing configuration is missing')

  const privateKey = createPrivateKey(Buffer.from(encodedKey, 'base64'))
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: keyId })).toString('base64url')
  const payload = Buffer.from(JSON.stringify({
    kid: keyId,
    sub: playbackId,
    aud: audience,
    exp: expiresAt,
    ...modifiers,
  })).toString('base64url')
  const message = `${header}.${payload}`
  const signature = sign('RSA-SHA256', Buffer.from(message), privateKey).toString('base64url')
  return `${message}.${signature}`
}

// The Mux account is locked after a copyright notice, so these episodes cannot
// play. The notice clears itself once an episode's link stops pointing at Mux.
const COPYRIGHT_BLOCKED_EPISODES = ['Dao001-ep1', 'Ni001-ep2', 'Ni001-ep171']
export function isCopyrightBlocked(episodeId: string, playbackId: string | null): boolean {
  return !!playbackId && COPYRIGHT_BLOCKED_EPISODES.includes(episodeId)
}
