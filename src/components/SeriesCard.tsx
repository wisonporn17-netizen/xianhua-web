import Link from 'next/link'
import { coverGradient } from '@/lib/utils'
import { episodeLabel, latestEpisode } from '@/lib/series'
import type { Series } from '@/types'

export default function SeriesCard({ series, showLatest = false }: { series: Series; showLatest?: boolean }) {
  const latest = showLatest ? latestEpisode(series) : null
  return (
    <Link href={latest ? `/watch/${series.id}/${latest.id}` : `/series/${series.id}`} className="group block w-36 sm:w-44 flex-shrink-0 snap-start">
      <div className="relative aspect-[2/3] rounded-xl overflow-hidden border border-white/5 group-hover:border-purple-500/60 group-hover:scale-[1.04] transition-all duration-300 bg-[#111118]">
        {series.posterUrl ? (
          <img src={series.posterUrl} alt={series.title} loading="lazy" className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center" style={{ background: coverGradient(series.id) }}>
            <span className="text-white/40 text-xs px-3 text-center">{series.title}</span>
          </div>
        )}
        {series.episodes.length > 0 && (
          <div className="absolute top-2 right-2 bg-black/70 text-white text-[10px] px-2 py-0.5 rounded-full border border-white/10">
            {series.episodes.length} ตอน
          </div>
        )}
        {latest && (
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-2 pb-2 pt-8">
            <span className="inline-block rounded-full bg-purple-600 px-2.5 py-1 text-xs font-bold text-white">ใหม่ {episodeLabel(latest)}</span>
          </div>
        )}
      </div>
      <p className="mt-2 text-sm text-white font-medium line-clamp-1 group-hover:text-purple-300 transition-colors">{series.title}</p>
      {series.genres[0] && <p className="text-[11px] text-gray-500">{series.genres[0]}</p>}
    </Link>
  )
}
