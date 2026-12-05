'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import type { Series } from '@/types'

export default function HeroSeries({ items }: { items: Series[] }) {
  const [current, setCurrent] = useState(0)
  const count = items.length

  useEffect(() => {
    if (count < 2) return
    const timer = setInterval(() => setCurrent((c) => (c + 1) % count), 7000)
    return () => clearInterval(timer)
  }, [count])

  const s = items[current]
  if (!s) return null
  const first = s.episodes[0]
  const bg = s.backdropUrl || s.posterUrl

  return (
    <section className="relative h-[480px] sm:h-[560px] overflow-hidden mb-8">
      <div className="absolute inset-0">
        {bg ? (
          <img src={bg} alt={s.title} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-purple-900/60 to-black" />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-[#0A0612] via-[#0A0612]/70 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0A0612] via-transparent to-transparent" />
      </div>

      <div className="relative max-w-7xl mx-auto px-4 h-full flex items-end pb-16 sm:pb-20">
        <div className="max-w-xl">
          {s.genres.length > 0 && (
            <p className="text-xh-gold text-xs tracking-[0.25em] uppercase mb-3">{s.genres.slice(0, 3).join(' · ')}</p>
          )}
          <h1 className="text-4xl sm:text-5xl font-bold text-white leading-tight mb-3">{s.title}</h1>
          {s.subtitle && <p className="text-purple-300 text-sm mb-2">{s.subtitle}</p>}
          <p className="text-gray-300 text-sm leading-relaxed line-clamp-3 mb-6">{s.description}</p>
          <div className="flex gap-3">
            {first && (
              <Link href={`/watch/${s.id}/${first.id}`}
                className="flex items-center gap-2 px-6 py-2.5 rounded-full bg-white text-black hover:bg-white/85 text-sm font-semibold transition-all">
                <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z" /></svg>
                ดูเลย
              </Link>
            )}
            <Link href={`/series/${s.id}`}
              className="px-6 py-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-sm font-medium backdrop-blur-sm transition-all">
              รายละเอียด
            </Link>
          </div>
        </div>
      </div>

      {count > 1 && (
        <div className="absolute bottom-5 left-1/2 -translate-x-1/2 flex gap-1.5">
          {items.map((_, i) => (
            <button key={i} onClick={() => setCurrent(i)} aria-label={`ซีรีส์ที่ ${i + 1}`}
              className={`h-1.5 rounded-full transition-all ${i === current ? 'w-6 bg-purple-400' : 'w-1.5 bg-white/30 hover:bg-white/50'}`} />
          ))}
        </div>
      )}
    </section>
  )
}
