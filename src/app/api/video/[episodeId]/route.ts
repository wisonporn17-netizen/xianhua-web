export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// Never serve auth/membership reads from the persistent Next/Vercel fetch cache.
export const fetchCache = 'force-no-store'
export const revalidate = 0
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { noStoreFetch } from '@/lib/noStoreFetch'
import { getSignedUrlStrict } from '@/lib/getSignedUrl'
import { getMuxPlaybackId, isCopyrightBlocked, isMuxDrmPlayback, signMuxPlayback, signMuxDrmLicense } from '@/lib/muxPlayback'
import { getBunnyVideo, signBunnyEmbed } from '@/lib/bunnyPlayback'
import { hasActiveMembership, PREVIEW_SECONDS, PREVIEW_RESOLUTION } from '@/lib/membership'
const ADMIN_EMAILS = ['wisonporn2517@gmail.com']
function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store, max-age=0, must-revalidate', Vary: 'Authorization' } })
}
export async function GET(req: NextRequest, { params }: { params: { episodeId: string } }) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const key = process.env.SUPABASE_SERVICE_KEY?.trim()
  if (!url || !key) return json({ error: 'video_not_configured' }, 503)
  const serverOptions = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: noStoreFetch } }
  const admin = createClient(url, key, serverOptions)
  const { data: ep, error: epError } = await admin.from('video_episodes').select('id,access_level,duration_sec').eq('id', params.episodeId).single()
  if (epError) return json({ error: epError.code === 'PGRST116' ? 'not_found' : 'episode_unavailable' }, epError.code === 'PGRST116' ? 404 : 503)
  if (!ep) return json({ error: 'not_found' }, 404)
  let fullAccess = false
  let membershipExpiry = Infinity
  let viewerEmail: string | null = null
  let viewerAccount = '', membershipStatus = 'guest', premiumUntil: string | null = null
  const token = req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (token) {
    const { data, error: authError } = await admin.auth.getUser(token)
    const user = data?.user
    if (authError && authError.status && authError.status >= 500) return json({ error: 'auth_unavailable' }, 503)
    if (!user) return json({ error: 'login' }, 401)
    viewerEmail = user.email || null
    viewerAccount = user.id.slice(-8)
    if (user) {
      if (ADMIN_EMAILS.includes(user.email || '')) { fullAccess = true; membershipStatus = 'admin' }
      else {
        // Keep service-role entitlement reads isolated from the auth client
        // that validated the caller's token; never persist server auth state.
        const entitlementDb = createClient(url, key, serverOptions)
        const { data: profile, error: profileError } = await entitlementDb.from('profiles').select('is_premium,premium_until').eq('id', user.id).single()
        if (profileError && profileError.code !== 'PGRST116') return json({ error: 'membership_unavailable' }, 503)
        fullAccess = hasActiveMembership(profile)
        premiumUntil = profile?.premium_until || null
        membershipStatus = !profile ? 'missing_profile' : fullAccess ? 'active' : !profile.is_premium ? 'inactive' : 'expired'
        if (fullAccess) membershipExpiry = Date.parse(profile!.premium_until)
      }
    }
  }
  const { data: source, error: sourceError } = await admin.from('video_sources').select('video_url,preview_url').eq('episode_id', ep.id).single()
  if (sourceError) return json({ error: 'video_unavailable' }, 503)
  if (!source?.video_url) return json({ error: 'no_video' }, 404)
  const playbackId = getMuxPlaybackId(source.video_url)
  if (isCopyrightBlocked(ep.id, playbackId)) return json({ error: 'copyright_unavailable' }, 451)
  const drm = !!playbackId && isMuxDrmPlayback(playbackId)
  const preview = !fullAccess
  const viewer = { email: viewerEmail, signedIn: !!token, premium: fullAccess,
    ...(token ? { account: viewerAccount, membershipStatus, premiumUntil, checkedAt: new Date().toISOString() } : {}) }
  const bunny = getBunnyVideo(source.video_url)
  if (fullAccess && process.env.MUX_REQUIRE_DRM_FOR_PREMIUM === 'true' && !drm) return json({ error: 'drm_required' }, 503)
  if (bunny && fullAccess) {
    const now = Math.floor(Date.now() / 1000)
    const expires = Math.min(now + Math.max(2700, (ep.duration_sec || 0) + 1800), Math.floor(membershipExpiry / 1000))
    if (expires <= now) return json({ error: 'premium' }, 403)
    try { return json({ provider: 'bunny', embedUrl: signBunnyEmbed(bunny, expires), preview: false, viewer }) }
    catch { return json({ error: 'bunny_not_configured' }, 503) }
  }
  if (playbackId) {
    const now = Math.floor(Date.now() / 1000)
    const lifetime = preview ? 15 * 60 : Math.max(45 * 60, (ep.duration_sec || 0) + 30 * 60)
    const expiresAt = Math.min(now + lifetime, Math.floor(membershipExpiry / 1000))
    if (expiresAt <= now) return json({ error: 'premium' }, 403)
    try {
      const playbackToken = signMuxPlayback(playbackId, expiresAt, preview)
      return json({ provider: 'mux', playbackId, token: playbackToken,
        ...(drm ? { drmToken: signMuxDrmLicense(playbackId, expiresAt) } : {}),
        preview, viewer, ...(preview ? { previewSeconds: PREVIEW_SECONDS, maxResolution: PREVIEW_RESOLUTION } : {}),
      })
    } catch { return json({ error: 'sign_failed' }, 502) }
  }
  // A physical preview clip prevents removing the time/quality cap in the browser.
  const sourceUrl = preview ? source.preview_url : source.video_url
  if (!sourceUrl || (preview && sourceUrl === source.video_url)) return json({ error: 'preview_unavailable' }, 402)
  const seconds = preview ? 900 : Math.max(1, Math.min(4 * 3600, Math.floor((membershipExpiry - Date.now()) / 1000)))
  const signed = await getSignedUrlStrict(sourceUrl, seconds)
  if (!signed) return json({ error: 'sign_failed' }, 502)
  return json({ url: signed, preview, viewer, ...(preview ? { previewSeconds: PREVIEW_SECONDS, maxResolution: PREVIEW_RESOLUTION } : {}) })
}
