export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getSignedUrlStrict } from '@/lib/getSignedUrl'

const ADMIN_EMAILS = ['wisonporn2517@gmail.com']

function clean(v: string | undefined) {
  return (v || '').replace(/[^\x20-\x7E]/g, '').trim()
}

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function GET(req: NextRequest, { params }: { params: { episodeId: string } }) {
  const admin = createClient(
    clean(process.env.NEXT_PUBLIC_SUPABASE_URL),
    clean(process.env.SUPABASE_SERVICE_KEY)
  )

  const { data: ep } = await admin
    .from('video_episodes')
    .select('id, access_level')
    .eq('id', params.episodeId)
    .single()
  if (!ep) return json({ error: 'not_found' }, 404)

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
      const ok = profile?.is_premium && profile.premium_until && new Date(profile.premium_until) > new Date()
      if (!ok) return json({ error: 'premium' }, 403)
    }
  }

  const { data: src } = await admin
    .from('video_sources')
    .select('video_url')
    .eq('episode_id', ep.id)
    .single()
  if (!src?.video_url) return json({ error: 'no_video' }, 404)

  const url = await getSignedUrlStrict(src.video_url)
  if (!url) return json({ error: 'sign_failed' }, 502)
  return json({ url })
}
