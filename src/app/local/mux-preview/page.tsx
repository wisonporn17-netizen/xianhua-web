import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import VideoPlayer from '@/components/VideoPlayer'
import { signMuxPlayback } from '@/lib/muxPlayback'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export default function MuxPreviewPage() {
  // Never expose this test source in a production build or on an external host.
  const host = headers().get('host') || ''
  if (process.env.NODE_ENV !== 'development' || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) notFound()
  const playbackId = process.env.MUX_PREVIEW_PLAYBACK_ID?.trim() || ''
  if (!/^[A-Za-z0-9_-]+$/.test(playbackId)) notFound()
  const token = signMuxPlayback(playbackId, Math.floor(Date.now() / 1000) + 3600)

  return (
    <main className="min-h-screen max-w-5xl mx-auto px-4 py-8">
      <h1 className="text-xl font-bold text-white mb-2">ทดสอบวิดีโอ 170_4K บน Mux</h1>
      <p className="text-sm text-gray-400 mb-5">เลือกความชัดจากเมนูในตัวเล่นวิดีโอ</p>
      <VideoPlayer
        episodeId="local-mux-preview"
        seriesId="local-mux-preview"
        seriesTitle="ทดสอบ Mux"
        epNum={170}
        title="170_4K"
        previewMuxSource={{ playbackId, token }}
      />
    </main>
  )
}
