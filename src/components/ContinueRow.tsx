'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { CONTINUE_KEY } from './VideoPlayer'

interface Item {
  seriesId: string
  seriesTitle: string
  episodeId: string
  epNum: number
  epTitle: string
  thumb: string
  t: number
  d: number
  updated: number
}

export default function ContinueRow() {
  const [items, setItems] = useState<Item[]>([])

  useEffect(() => {
    try {
      const all = JSON.parse(localStorage.getItem(CONTINUE_KEY) || '{}') as Record<string, Item>
      setItems(Object.values(all).sort((a, b) => b.updated - a.updated).slice(0, 10))
    } catch {}
  }, [])

  if (items.length === 0) return null

  return (
    <section className="mb-8">
      <h2 className="text-white font-semibold text-lg mb-3 px-4 max-w-7xl mx-auto">ดูต่อ</h2>
      <div className="max-w-7xl mx-auto flex gap-3 overflow-x-auto snap-x px-4 pb-2 [&::-webkit-scrollbar]:hidden" style={{ scrollbarWidth: 'none' }}>
        {items.map((it) => (
          <Link key={it.seriesId} href={`/watch/${it.seriesId}/${it.episodeId}`} className="group block w-64 flex-shrink-0 snap-start">
            <div className="relative aspect-video rounded-xl overflow-hidden bg-[#111118] border border-white/5 group-hover:border-purple-500/60 transition-all">
              {it.thumb && <img src={it.thumb} alt={it.seriesTitle} loading="lazy" className="w-full h-full object-cover" />}
              <div className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity">
                <div className="w-11 h-11 rounded-full bg-purple-600/90 flex items-center justify-center">
                  <svg viewBox="0 0 24 24" className="w-5 h-5 text-white translate-x-0.5" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z" /></svg>
                </div>
              </div>
              <div className="absolute bottom-0 inset-x-0 h-1 bg-white/20">
                <div className="h-full bg-purple-500" style={{ width: `${Math.min(100, Math.round((it.t / Math.max(it.d, 1)) * 100))}%` }} />
              </div>
            </div>
            <p className="mt-2 text-sm text-white font-medium line-clamp-1">{it.seriesTitle}</p>
            <p className="text-[11px] text-gray-500 line-clamp-1">ตอนที่ {it.epNum} · {it.epTitle}</p>
          </Link>
        ))}
      </div>
    </section>
  )
}
