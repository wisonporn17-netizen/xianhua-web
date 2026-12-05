import { notFound } from 'next/navigation';
import Link from 'next/link';
import Header from '@/components/Header';
import { getSeries, formatDuration, ACCESS_LABEL } from '@/lib/series';

export const revalidate = 0;

const BADGE: Record<string, string> = {
  free: 'bg-green-600/80 text-white',
  member: 'bg-blue-600/80 text-white',
  premium: 'bg-yellow-600/90 text-white',
};

export default async function SeriesPage({ params }: { params: { id: string } }) {
  const series = await getSeries(params.id);
  if (!series) notFound();
  const first = series.episodes[0];
  const bg = series.backdropUrl || series.posterUrl;

  return (
    <div className="min-h-screen">
      <Header />

      <section className="relative h-[360px] sm:h-[440px] overflow-hidden">
        <div className="absolute inset-0">
          {bg ? <img src={bg} alt={series.title} className="w-full h-full object-cover" /> : <div className="w-full h-full bg-gradient-to-br from-purple-900/60 to-black" />}
          <div className="absolute inset-0 bg-gradient-to-r from-[#0A0612] via-[#0A0612]/70 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0A0612] via-transparent to-transparent" />
        </div>
        <div className="relative max-w-7xl mx-auto px-4 h-full flex items-end pb-10">
          <div className="max-w-2xl">
            {series.genres.length > 0 && <p className="text-xh-gold text-xs tracking-[0.25em] uppercase mb-3">{series.genres.join(' · ')}</p>}
            <h1 className="text-3xl sm:text-5xl font-bold text-white mb-2">{series.title}</h1>
            {series.subtitle && <p className="text-purple-300 text-sm mb-3">{series.subtitle}</p>}
            <p className="text-gray-300 text-sm leading-relaxed mb-5">{series.description}</p>
            {first && (
              <Link href={`/watch/${series.id}/${first.id}`}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-white text-black hover:bg-white/85 text-sm font-semibold transition-all">
                <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z" /></svg>
                ดูตอนที่ 1
              </Link>
            )}
          </div>
        </div>
      </section>

      <main className="max-w-4xl mx-auto px-4 py-10">
        <h2 className="text-white font-semibold text-lg mb-4">ตอนทั้งหมด ({series.episodes.length})</h2>
        <div className="space-y-3">
          {series.episodes.map((ep) => (
            <Link key={ep.id} href={`/watch/${series.id}/${ep.id}`}
              className="flex gap-4 p-3 rounded-2xl bg-xh-card border border-xh-border hover:border-purple-500/50 transition-all">
              <div className="relative w-36 sm:w-48 aspect-video flex-shrink-0 rounded-xl overflow-hidden bg-black">
                {(ep.thumbnailUrl || series.posterUrl) && <img src={ep.thumbnailUrl || series.posterUrl} alt={ep.title} loading="lazy" className="w-full h-full object-cover" />}
                <span className={`absolute top-1.5 left-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded ${BADGE[ep.accessLevel]}`}>{ACCESS_LABEL[ep.accessLevel]}</span>
              </div>
              <div className="min-w-0 flex-1 py-1">
                <p className="text-white font-medium text-sm sm:text-base line-clamp-1">{ep.epNum}. {ep.title}</p>
                {ep.durationSec > 0 && <p className="text-gray-500 text-xs mb-1">{formatDuration(ep.durationSec)}</p>}
                {ep.description && <p className="text-gray-400 text-xs line-clamp-2">{ep.description}</p>}
              </div>
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}
