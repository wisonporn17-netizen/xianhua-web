'use client'
import { useRef } from 'react'
import SeriesCard from './SeriesCard'
import type { Series } from '@/types'

export default function SeriesRow({ title, items, showLatest = false }: { title: string; items: Series[]; showLatest?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  if (items.length === 0) return null

  const scroll = (dir: number) => {
    const el = ref.current
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' })
  }

  return (
    <section className="mb-8">
      <h2 className="text-white font-semibold text-lg mb-3 px-4 max-w-7xl mx-auto">{title}</h2>
      <div className="relative max-w-7xl mx-auto group/row">
        <button onClick={() => scroll(-1)} aria-label="เลื่อนซ้าย"
          className="hidden md:flex absolute left-0 top-0 bottom-10 z-10 w-10 items-center justify-center bg-gradient-to-r from-black/80 to-transparent text-white opacity-0 group-hover/row:opacity-100 transition-opacity">
          ‹
        </button>
        <div ref={ref}
          className="flex gap-3 overflow-x-auto snap-x px-4 pb-2 [&::-webkit-scrollbar]:hidden"
          style={{ scrollbarWidth: 'none' }}>
          {items.map((s) => <SeriesCard key={s.id} series={s} showLatest={showLatest} />)}
        </div>
        <button onClick={() => scroll(1)} aria-label="เลื่อนขวา"
          className="hidden md:flex absolute right-0 top-0 bottom-10 z-10 w-10 items-center justify-center bg-gradient-to-l from-black/80 to-transparent text-white opacity-0 group-hover/row:opacity-100 transition-opacity">
          ›
        </button>
      </div>
    </section>
  )
}
