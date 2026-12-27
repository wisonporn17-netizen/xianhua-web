'use client'
import { useEffect, useRef, useState, type ComponentProps, type Ref } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { MuxPlayerRefAttributes } from '@mux/mux-player-react'
import { supabase } from '@/lib/supabase'
import { PREVIEW_SECONDS } from '@/lib/membership'
import { requestVideoSource, VideoSourceError, type VideoSource } from '@/lib/videoSource'

const MuxVideo = dynamic(async () => {
  const { default: Player } = await import('@mux/mux-player-react')
  type Props = ComponentProps<typeof Player> & { playerRef: Ref<MuxPlayerRefAttributes> }
  return function MuxVideo({ playerRef, ...props }: Props) {
    return <Player {...props} ref={playerRef} />
  }
}, { ssr: false })

interface Props {
  episodeId: string
  seriesId: string
  seriesTitle: string
  epNum: number
  title: string
  thumbnailUrl?: string
  posterUrl?: string
  nextHref?: string | null
  nextTitle?: string | null
  // Supplied only by the development-only preview page; normal episodes use the API.
  previewMuxSource?: { playbackId: string; token: string }
}

type State =
  | { kind: 'loading' }
  | VideoSource
  | { kind: 'login' }
  | { kind: 'premium' }
  | { kind: 'copyright' }
  | { kind: 'error' }

export const CONTINUE_KEY = 'xh_continue'

function readContinue(): Record<string, any> {
  try { return JSON.parse(localStorage.getItem(CONTINUE_KEY) || '{}') } catch { return {} }
}

export default function VideoPlayer(p: Props) {
  const router = useRouter()
  const videoRef = useRef<HTMLVideoElement>(null)
  const muxRef = useRef<MuxPlayerRefAttributes>(null)
  const lastSaved = useRef(0)
  const resumeAfterUpgrade = useRef<number | null>(null)
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [sourceResolution, setSourceResolution] = useState<number | null>(null)
  const [previewEnded, setPreviewEnded] = useState(false)
  const isPreview = (state.kind === 'ready' || state.kind === 'mux') && state.preview === true
  const [supportCopied, setSupportCopied] = useState(false)
  const copyPlaybackStatus = async () => {
    if (state.kind !== 'ready' && state.kind !== 'mux') return
    try {
      await navigator.clipboard.writeText(JSON.stringify({ episode: p.episodeId, preview: state.preview, viewer: state.viewer }))
      setSupportCopied(true)
    } catch { setSupportCopied(false) }
  }

  useEffect(() => {
    let cancelled = false
    setState({ kind: 'loading' })
    setCountdown(null)
    setSourceResolution(null)
    setPreviewEnded(false)
    if (p.previewMuxSource) {
      setState({ kind: 'mux', ...p.previewMuxSource, preview: false })
      return
    }
    ;(async () => {
      try {
        const source = await requestVideoSource(p.episodeId)
        if (cancelled) return
        setState(source)
      } catch (e) {
        if (!cancelled) setState({ kind: e instanceof VideoSourceError && e.status === 401 ? 'login' : e instanceof VideoSourceError && [402, 403].includes(e.status) ? 'premium' : e instanceof VideoSourceError && e.status === 451 ? 'copyright' : 'error' })
      }
    })()
    return () => { cancelled = true }
  }, [p.episodeId, attempt, p.previewMuxSource])
  useEffect(() => {
    if (p.previewMuxSource) return
    let identity: string | null | undefined
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const next = session?.user.id || null
      if (identity === undefined) { identity = next; return }
      if (identity !== next) {
        identity = next
        setState({ kind: 'loading' })
        setAttempt(n => n + 1)
      }
    })
    return () => subscription.unsubscribe()
  }, [p.previewMuxSource])
  // A customer may pay in another tab while this page still has a 4-minute
  // preview token. Upgrade only after a fresh server response grants full access.
  useEffect(() => {
    if (!isPreview || p.previewMuxSource) return
    let cancelled = false, checking = false
    const refresh = async () => {
      if (checking || document.visibilityState === 'hidden') return
      checking = true
      try {
        const source = await requestVideoSource(p.episodeId)
        if (!cancelled && !source.preview) {
          resumeAfterUpgrade.current = (muxRef.current || videoRef.current)?.currentTime || 0
          setPreviewEnded(false)
          setState(source)
        }
      } catch { /* Keep the current preview; manual retry can display failures. */ }
      finally { checking = false }
    }
    const timer = setInterval(refresh, 30000)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    if (previewEnded) refresh()
    return () => { cancelled = true; clearInterval(timer); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh) }
  }, [isPreview, p.episodeId, p.previewMuxSource, previewEnded])

  // นับถอยหลังไปตอนถัดไป
  useEffect(() => {
    if (countdown === null) return
    if (countdown <= 0) {
      if (p.nextHref) router.push(p.nextHref)
      return
    }
    const t = setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000)
    return () => clearTimeout(t)
  }, [countdown, p.nextHref, router])

  const saveProgress = (force = false) => {
    if (p.previewMuxSource || isPreview) return
    const v = muxRef.current || videoRef.current
    if (!v || !v.duration || isNaN(v.duration)) return
    const now = Date.now()
    if (!force && now - lastSaved.current < 5000) return
    lastSaved.current = now
    try {
      localStorage.setItem(`xh_pos_${p.episodeId}`, String(Math.floor(v.currentTime)))
      const all = readContinue()
      all[p.seriesId] = {
        seriesId: p.seriesId,
        seriesTitle: p.seriesTitle,
        episodeId: p.episodeId,
        epNum: p.epNum,
        epTitle: p.title,
        thumb: p.thumbnailUrl || p.posterUrl || '',
        t: Math.floor(v.currentTime),
        d: Math.floor(v.duration),
        updated: now,
      }
      localStorage.setItem(CONTINUE_KEY, JSON.stringify(all))
    } catch {}
  }

  const onLoadedMetadata = () => {
    const v = muxRef.current || videoRef.current
    if (!v) return
    if (videoRef.current?.videoHeight) setSourceResolution(videoRef.current.videoHeight)
    if (p.previewMuxSource || isPreview) return
    if (resumeAfterUpgrade.current !== null) {
      const position = resumeAfterUpgrade.current
      resumeAfterUpgrade.current = null
      if (position > 0 && position < v.duration - 1) v.currentTime = position
      return
    }
    try {
      const saved = Number(localStorage.getItem(`xh_pos_${p.episodeId}`) || 0)
      if (saved > 5 && saved < v.duration - 10) v.currentTime = saved
    } catch {}
  }

  const onEnded = () => {
    if (isPreview) { setPreviewEnded(true); return }
    try {
      localStorage.removeItem(`xh_pos_${p.episodeId}`)
      const all = readContinue()
      delete all[p.seriesId]
      localStorage.setItem(CONTINUE_KEY, JSON.stringify(all))
    } catch {}
    if (p.nextHref) setCountdown(5)
  }

  const onTimeUpdate = () => {
    const player = muxRef.current || videoRef.current
    if (isPreview && player && player.currentTime >= PREVIEW_SECONDS) {
      player.pause()
      setPreviewEnded(true)
      return
    }
    saveProgress()
  }

  if (state.kind === 'loading') {
    return <div className="aspect-video w-full rounded-2xl bg-black flex items-center justify-center text-gray-500 text-sm">กำลังโหลดวิดีโอ...</div>
  }

  if (state.kind === 'login') {
    return (
      <Gate icon="🔒" title="เข้าสู่ระบบเพื่อดูตอนนี้" text="ตอนนี้สำหรับสมาชิก กรุณาเข้าสู่ระบบก่อน">
        <Link href="/auth" className="px-6 py-3 rounded-full bg-purple-600 hover:bg-purple-500 text-white text-sm font-medium">เข้าสู่ระบบ</Link>
        <Link href="/premium" className="px-6 py-3 rounded-full bg-yellow-600 hover:bg-yellow-500 text-white text-sm font-medium">สมัคร Premium</Link>
      </Gate>
    )
  }

  if (state.kind === 'premium') {
    return (
      <Gate icon="👑" title="สมาชิกดูได้เต็มตอน" text="สมัครสมาชิก 79 บาทต่อเดือน เพื่อดูวิดีโอเต็มตอนและเลือกความชัดได้">
        <Link href="/premium" className="px-6 py-3 rounded-full bg-yellow-600 hover:bg-yellow-500 text-white text-sm font-medium">สมัครสมาชิก 79 บาท/เดือน</Link>
      </Gate>
    )
  }

  if (state.kind === 'copyright') {
    return (
      <Gate icon="🚫" title="ตอนนี้ดูไม่ได้ชั่วคราว" text="ลิงก์วิดีโอมีปัญหาเรื่องลิขสิทธิ์ ขออภัยในความไม่สะดวก">
        <Link href={`/series/${p.seriesId}`} className="px-6 py-3 rounded-full bg-white/10 hover:bg-white/20 text-white text-sm font-medium">ดูตอนอื่น</Link>
      </Gate>
    )
  }

  if (state.kind === 'error') {
    return (
      <Gate icon="⚠️" title="เล่นวิดีโอไม่ได้ในตอนนี้" text="ลองรีเฟรชหน้านี้อีกครั้ง ถ้ายังไม่ได้ กรุณาติดต่อเรา">
        <button onClick={() => setAttempt((n) => n + 1)} className="px-6 py-3 rounded-full bg-white/10 hover:bg-white/20 text-white text-sm font-medium">ลองใหม่</button>
      </Gate>
    )
  }

  return (
    <div className="relative">
      {state.kind === 'bunny' ? (
        <iframe src={state.url} title={p.title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen className="block w-full aspect-video bg-black rounded-2xl border-0" />
      ) : state.kind === 'mux' ? (
        <MuxVideo
          key={`${state.playbackId}:${isPreview ? 'preview' : 'full'}`}
          playerRef={muxRef}
          playbackId={state.playbackId}
          tokens={{ playback: state.token, drm: state.drmToken }}
          streamType="on-demand"
          poster={p.thumbnailUrl || p.posterUrl || ''}
          maxAutoResolution="1080p"
          // The installed Mux Player uses preferPlayback to enable its
          // rendition selector on MSE-capable browsers, including desktop Safari.
          // Keep the platform default for FairPlay/DRM playback.
          preferPlayback={state.drmToken ? undefined : 'mse'}
          autoPlay
          playsInline
          onLoadedMetadata={onLoadedMetadata}
          onTimeUpdate={onTimeUpdate}
          onSeeking={onTimeUpdate}
          onPause={() => saveProgress(true)}
          onEnded={onEnded}
          onError={() => setState({ kind: 'error' })}
          className="block w-full aspect-video bg-black rounded-2xl overflow-hidden"
        />
      ) : (
        <video
          ref={videoRef}
          src={state.url}
          poster={p.thumbnailUrl || p.posterUrl || undefined}
          controls
          autoPlay
          playsInline
          controlsList="nodownload"
          onContextMenu={(e) => e.preventDefault()}
          onLoadedMetadata={onLoadedMetadata}
          onTimeUpdate={onTimeUpdate}
          onSeeking={onTimeUpdate}
          onPause={() => saveProgress(true)}
          onEnded={onEnded}
          className="w-full aspect-video bg-black rounded-2xl"
        />
      )}
      <div className="mt-2 text-xs text-gray-400" aria-live="polite">
        {isPreview ? 'ตัวอย่างฟรี 4 นาที · ความชัดสูงสุด 480p · สมัครสมาชิก 79 บาท/เดือนเพื่อดูเต็มตอน' : state.kind === 'mux' || state.kind === 'bunny'
          ? 'ปรับความชัดได้ที่เมนูตั้งค่าในวิดีโอ เลือกอัตโนมัติหรือความละเอียดที่มีให้บริการ'
          : `ความละเอียดต้นฉบับ${sourceResolution ? ` ${sourceResolution}p` : ''} · วิดีโอนี้มีความละเอียดเดียว`}
      </div>
      {state.viewer && <p className="mt-2 break-all text-xs text-gray-300">{state.viewer.signedIn ? `บัญชีที่ใช้ดู: ${state.viewer.email || 'ไม่มีอีเมล'} · ${state.viewer.premium ? 'Premium' : 'สมาชิกทั่วไป'}` : 'ยังไม่ได้เข้าสู่ระบบในเบราว์เซอร์นี้'}</p>}
      {isPreview && state.viewer?.signedIn && <div className="mt-2 text-xs text-gray-400"><p>ข้อมูลสิทธิ์: {state.viewer.membershipStatus === 'missing_profile' ? 'ไม่พบโปรไฟล์' : state.viewer.membershipStatus === 'inactive' ? 'ยังไม่เปิดสิทธิ์ในโปรไฟล์' : state.viewer.membershipStatus === 'expired' ? 'สิทธิ์หมดอายุหรือวันหมดอายุไม่ถูกต้อง' : state.viewer.membershipStatus || 'กำลังตรวจสอบ'} · บัญชี {state.viewer.account || '—'}</p><button onClick={copyPlaybackStatus} className="mt-2 underline text-purple-200">{supportCopied ? 'คัดลอกแล้ว ส่งให้ผู้ดูแลได้เลย' : 'คัดลอกข้อมูลตรวจสิทธิ์ให้ผู้ดูแล'}</button></div>}
      {isPreview && !state.viewer?.signedIn && <Link href="/auth" className="mt-3 inline-block rounded-full bg-purple-600 px-5 py-2 text-sm font-semibold">เข้าสู่ระบบด้วยบัญชี Premium</Link>}
      {isPreview && <div className="mt-3 flex flex-wrap gap-4 text-sm"><Link href="/premium" className="text-purple-300 underline">ดูเต็มตอน — สมาชิก 79 บาท/เดือน</Link><button onClick={() => setAttempt(n => n + 1)} className="text-white underline">เป็นสมาชิกแล้ว? ตรวจสิทธิ์อีกครั้ง</button></div>}
      {previewEnded && (
        <div className="absolute inset-x-0 top-0 aspect-video rounded-2xl bg-black/90 flex flex-col items-center justify-center text-center px-6" role="dialog" aria-modal="true" aria-label="จบตัวอย่างฟรี">
          <h2 className="text-xl font-bold text-white mb-2">ดูตัวอย่างครบแล้ว</h2>
          <p className="text-gray-300 text-sm mb-5">ดูต่อเต็มตอนและเลือกความชัดได้ สมัครสมาชิกเพียง 79 บาท/เดือน</p>
          {state.viewer && <p className="mb-4 max-w-full break-all text-xs text-gray-300">{state.viewer.signedIn ? `บัญชีที่ใช้ดู: ${state.viewer.email || 'ไม่มีอีเมล'} · ${state.viewer.premium ? 'Premium' : 'สมาชิกทั่วไป'}` : 'ยังไม่ได้เข้าสู่ระบบ กรุณาเข้าสู่ระบบด้วยบัญชีที่ชำระแล้ว'}</p>}
          {state.viewer?.signedIn && <button onClick={copyPlaybackStatus} className="mb-4 text-xs text-purple-200 underline">{supportCopied ? 'คัดลอกแล้ว ส่งให้ผู้ดูแลได้เลย' : 'คัดลอกข้อมูลตรวจสิทธิ์ให้ผู้ดูแล'}</button>}
          {!state.viewer?.signedIn && <Link href="/auth" className="mb-3 rounded-full border border-purple-400 px-6 py-3 text-sm text-white">เข้าสู่ระบบบัญชี Premium</Link>}
          <Link href="/premium" className="px-6 py-3 rounded-full bg-purple-600 text-white font-semibold">สมัครสมาชิก 79 บาท/เดือน</Link>
          <button onClick={() => setAttempt(n => n + 1)} className="mt-4 text-sm text-purple-200 underline">เป็นสมาชิกแล้ว? ตรวจสิทธิ์อีกครั้ง</button>
          <button onClick={() => setAttempt(n => n + 1)} className="mt-4 text-sm text-gray-400 underline">ดูตัวอย่างอีกครั้ง</button>
        </div>
      )}
      {countdown !== null && p.nextHref && (
        <div className="absolute inset-0 rounded-2xl bg-black/80 flex flex-col items-center justify-center text-center px-6">
          <p className="text-gray-400 text-xs mb-1">ตอนถัดไปใน {countdown} วินาที</p>
          <p className="text-white font-semibold mb-5 line-clamp-2">{p.nextTitle}</p>
          <div className="flex gap-3">
            <Link href={p.nextHref} className="px-6 py-2.5 rounded-full bg-purple-600 hover:bg-purple-500 text-white text-sm font-medium">ดูเลย</Link>
            <button onClick={() => setCountdown(null)} className="px-6 py-2.5 rounded-full border border-white/20 text-white text-sm">ยกเลิก</button>
          </div>
        </div>
      )}
    </div>
  )
}

function Gate({ icon, title, text, children }: { icon: string; title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="aspect-video w-full rounded-2xl bg-xh-card border border-yellow-500/20 flex flex-col items-center justify-center text-center px-6">
      <div className="text-5xl mb-3">{icon}</div>
      <h3 className="text-white font-bold text-lg mb-1">{title}</h3>
      <p className="text-gray-400 text-sm mb-5">{text}</p>
      <div className="flex gap-3 flex-wrap justify-center">{children}</div>
    </div>
  )
}
