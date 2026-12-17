import { supabase } from './supabase'

type Viewer = { email: string | null; signedIn: boolean; premium: boolean; account?: string; membershipStatus?: string; premiumUntil?: string | null; checkedAt?: string }
export type VideoSource =
  | { kind: 'bunny'; url: string; preview: false; viewer?: Viewer }
  | { kind: 'ready'; url: string; preview: boolean; viewer?: Viewer }
  | { kind: 'mux'; playbackId: string; token: string; drmToken?: string; preview: boolean; viewer?: Viewer }

export class VideoSourceError extends Error {
  constructor(public status: number) { super('Playback authorization failed') }
}

// Always ask the server with the current session. A previous preview URL cannot
// become full playback merely because the account's local UI says Premium.
export async function requestVideoSource(episodeId: string): Promise<VideoSource> {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw new VideoSourceError(401)
  const request = (token?: string) => fetch(`/api/video/${encodeURIComponent(episodeId)}?request=${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: 'no-store',
  })
  let response = await request(data.session?.access_token)
  if (response.status === 401 && data.session) {
    const refreshed = await supabase.auth.refreshSession()
    if (refreshed.error || !refreshed.data.session) throw new VideoSourceError(401)
    response = await request(refreshed.data.session.access_token)
  }
  if (!response.ok) throw new VideoSourceError(response.status)
  const body = await response.json()
  if (typeof body.preview !== 'boolean') throw new VideoSourceError(502)
  const viewer: Viewer | undefined = typeof body.viewer?.signedIn === 'boolean' && typeof body.viewer?.premium === 'boolean'
    ? { signedIn: body.viewer.signedIn, premium: body.viewer.premium, email: typeof body.viewer.email === 'string' ? body.viewer.email : null,
      account: typeof body.viewer.account === 'string' ? body.viewer.account : undefined,
      membershipStatus: typeof body.viewer.membershipStatus === 'string' ? body.viewer.membershipStatus : undefined,
      premiumUntil: typeof body.viewer.premiumUntil === 'string' ? body.viewer.premiumUntil : null,
      checkedAt: typeof body.viewer.checkedAt === 'string' ? body.viewer.checkedAt : undefined } : undefined
  if (body.provider === 'mux' && typeof body.playbackId === 'string' && body.playbackId && typeof body.token === 'string' && body.token) {
    if (body.drmToken !== undefined && (typeof body.drmToken !== 'string' || !body.drmToken)) throw new VideoSourceError(502)
    return { kind: 'mux', playbackId: body.playbackId, token: body.token, drmToken: body.drmToken, preview: body.preview, viewer }
  }
  if (body.provider === 'bunny') {
    if (body.preview !== false || typeof body.embedUrl !== 'string' || !/^https:\/\/player\.mediadelivery\.net\/embed\/\d+\/[a-f0-9-]+\?token=[a-f0-9]{64}&expires=\d+&autoplay=true&responsive=true$/.test(body.embedUrl)) throw new VideoSourceError(502)
    return { kind: 'bunny', url: body.embedUrl, preview: false, viewer }
  }
  if (typeof body.url === 'string' && body.url) return { kind: 'ready', url: body.url, preview: body.preview, viewer }
  throw new VideoSourceError(502)
}
