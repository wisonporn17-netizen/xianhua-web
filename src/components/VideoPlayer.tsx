'use client'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'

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
}

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; url: string }
  | { kind: 'login' }
  | { kind: 'premium' }
  | { kind: 'error' }

export const CONTINUE_KEY = 'xh_continue'

function readContinue(): Record<string, any> {
  try { return JSON.parse(localStorage.getItem(CONTINUE_KEY) || '{}') } catch { return {} }
}

export default function VideoPlayer(p: Props) {
  const router = useRouter()
  const videoRef = useRef<HTMLVideoElement>(null)
  const lastSaved = useRef(0)
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [countdown, setCountdown] = useState<number | null>(null)

  useEffect(() => {
    let cancelled = false
    setState({ kind: 'loading' })
    setCountdown(null)
    ;(async () => {
      const { data } = await supabase.auth.getSession()
      const token = data.session?.access_token
      try {
        const res = await fetch(`/api/video/${p.episodeId}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
        })
        if (cancelled) return
        if (res.ok) {
          const body = await res.json()
          setState({ kind: 'ready', url: body.url })
        } else if (res.status === 401) setState({ kind: 'login' })
        else if (res.status === 403) setState({ kind: 'premium' })
        else setState({ kind: 'error' })
      } catch {
        if (!cancelled) setState({ kind: 'error' })
      }
    })()
    return () => { cancelled = true }
  }, [p.episodeId])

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
    const v = videoRef.current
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
    const v = videoRef.current
    if (!v) return
    try {
      const saved = Number(localStorage.getItem(`xh_pos_${p.episodeId}`) || 0)
      if (saved > 5 && saved < v.duration - 10) v.currentTime = saved
    } catch {}
  }

  const onEnded = () => {
    try {
      localStorage.removeItem(`xh_pos_${p.episodeId}`)
      const all = readContinue()
      delete all[p.seriesId]
      localStorage.setItem(CONTINUE_KEY, JSON.stringify(all))
    } catch {}
    if (p.nextHref) setCountdown(5)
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
      <Gate icon="👑" title="ตอนนี้สำหรับสมาชิก Premium" text="สมัคร Premium เพื่อดูตอนนี้และทุกตอนที่ล็อกอยู่">
        <Link href="/premium" className="px-6 py-3 rounded-full bg-yellow-600 hover:bg-yellow-500 text-white text-sm font-medium">สมัคร Premium</Link>
      </Gate>
    )
  }

  if (state.kind === 'error') {
    return (
      <Gate icon="⚠️" title="เล่นวิดีโอไม่ได้ในตอนนี้" text="ลองรีเฟรชหน้านี้อีกครั้ง ถ้ายังไม่ได้ กรุณาติดต่อเรา">
        <button onClick={() => router.refresh()} className="px-6 py-3 rounded-full bg-white/10 hover:bg-white/20 text-white text-sm font-medium">ลองใหม่</button>
      </Gate>
    )
  }

  return (
    <div className="relative">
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
        onTimeUpdate={() => saveProgress()}
        onPause={() => saveProgress(true)}
        onEnded={onEnded}
        className="w-full aspect-video bg-black rounded-2xl"
      />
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
