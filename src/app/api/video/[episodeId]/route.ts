export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getSignedUrlStrict } from '@/lib/getSignedUrl'
import { getMuxPlaybackId, isMuxDrmPlayback, signMuxPlayback, signMuxDrmLicense } from '@/lib/muxPlayback'

const ADMIN_EMAILS = ['wisonporn2517@gmail.com']

function clean(v: string | undefined) {
  return (v || '').replace(/[^\x20-\x7E]/g, '').trim()
}

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function GET(req: NextRequest, { params }: { params: { episodeId: string } }) {
  const supabaseUrl = clean(process.env.NEXT_PUBLIC_SUPABASE_URL)
  const serviceKey = clean(process.env.SUPABASE_SERVICE_KEY)
  if (!supabaseUrl || !serviceKey) return json({ error: 'video_not_configured' }, 503)
  const admin = createClient(supabaseUrl, serviceKey)

  const { data: ep } = await admin
    .from('video_episodes')
    .select('id, access_level, duration_sec')
    .eq('id', params.episodeId)
    .single()
  if (!ep) return json({ error: 'not_found' }, 404)

  let premiumExpiresAt = Infinity
  if (ep.access_level !== 'free') {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
    if (!token) return json({ error: 'login' }, 401)
    const { data: userData } = await admin.auth.getUser(token)
    const user = userData?.user
    if (!user) return json({ error: 'login' }, 401)

    const isAdmin = ADMIN_EMAILS.includes(user.email || '')
    if (ep.access_level === 'premium' && !isAdmin) {
      const { data: profile } = await admin
        .from('profiles')
        .select('is_premium, premium_until')
        .eq('id', user.id)
        .single()
      premiumExpiresAt = profile?.premium_until ? Date.parse(profile.premium_until) : NaN
      if (!profile?.is_premium || !Number.isFinite(premiumExpiresAt) || premiumExpiresAt <= Date.now()) {
        return json({ error: 'premium' }, 403)
      }
    }
  }

  const { data: src } = await admin
    .from('video_sources')
    .select('video_url')
    .eq('episode_id', ep.id)
    .single()
  if (!src?.video_url) return json({ error: 'no_video' }, 404)

  const playbackId = getMuxPlaybackId(src.video_url)
  const drm = !!playbackId && isMuxDrmPlayback(playbackId)
  // Enable only after migrating premium sources to DRM playback IDs.
  // Never return a legacy download URL when DRM is required.
  if (ep.access_level === 'premium' && process.env.MUX_REQUIRE_DRM_FOR_PREMIUM === 'true' && !drm) {
    return json({ error: 'drm_required' }, 503)
  }
  if (playbackId) {
    const now = Math.floor(Date.now() / 1000)
    const lifetime = Math.max(45 * 60, (ep.duration_sec ?? 0) + 30 * 60)
    const expiresAt = Math.min(now + lifetime, Math.floor(premiumExpiresAt / 1000))
    if (expiresAt <= now) return json({ error: 'premium' }, 403)

    try {
      const token = signMuxPlayback(playbackId, expiresAt)
      if (drm) {
        const drmToken = signMuxDrmLicense(playbackId, expiresAt)
        return json({ provider: 'mux', playbackId, token, drmToken })
      }
      return json({ provider: 'mux', playbackId, token })
    } catch {
      return json({ error: 'sign_failed' }, 502)
    }
  }

  const url = await getSignedUrlStrict(src.video_url)
  if (!url) return json({ error: 'sign_failed' }, 502)
  return json({ url })
}
