import { notFound } from 'next/navigation';
import Link from 'next/link';
import Header from '@/components/Header';
import VideoPlayer from '@/components/VideoPlayer';
import { getSeries, formatDuration, ACCESS_LABEL } from '@/lib/series';

export const revalidate = 0;

export default async function WatchPage({ params }: { params: { id: string; episodeId: string } }) {
  const series = await getSeries(params.id);
  if (!series) notFound();
  const index = series.episodes.findIndex((e) => e.id === params.episodeId);
  if (index === -1) notFound();

  const ep = series.episodes[index];
  const next = series.episodes[index + 1] ?? null;
  const prev = series.episodes[index - 1] ?? null;

  return (
    <div className="min-h-screen pb-10">
      <Header />
      <div className="max-w-5xl mx-auto px-4 pt-6">
        <Link href={`/series/${series.id}`} className="inline-flex items-center gap-1.5 text-gray-400 hover:text-purple-300 text-sm mb-4">
          ← {series.title}
        </Link>

        <VideoPlayer
          key={ep.id}
          episodeId={ep.id}
          seriesId={series.id}
          seriesTitle={series.title}
          epNum={ep.epNum}
          title={ep.title}
          thumbnailUrl={ep.thumbnailUrl}
          posterUrl={series.posterUrl}
          nextHref={next ? `/watch/${series.id}/${next.id}` : null}
          nextTitle={next ? `ตอนที่ ${next.epNum} · ${next.title}` : null}
        />

        <div className="mt-5">
          <p className="text-xh-gold/70 text-xs tracking-widest uppercase mb-1">{series.title}</p>
          <h1 className="text-white font-bold text-xl mb-1">ตอนที่ {ep.epNum} · {ep.title}</h1>
          <p className="text-gray-500 text-xs mb-3">{ACCESS_LABEL[ep.accessLevel]}{ep.durationSec > 0 ? ` · ${formatDuration(ep.durationSec)}` : ''}</p>
          {ep.description && <p className="text-gray-300 text-sm leading-relaxed">{ep.description}</p>}
        </div>

        <div className="flex gap-3 mt-6">
          {prev ? (
            <Link href={`/watch/${series.id}/${prev.id}`} className="flex-1 p-3 rounded-xl bg-xh-card border border-xh-border hover:border-purple-500/50 transition-all">
              <p className="text-gray-600 text-[10px]">ตอนก่อนหน้า</p>
              <p className="text-white text-xs truncate">{prev.epNum}. {prev.title}</p>
            </Link>
          ) : <div className="flex-1" />}
          {next ? (
            <Link href={`/watch/${series.id}/${next.id}`} className="flex-1 p-3 rounded-xl bg-xh-card border border-xh-border hover:border-purple-500/50 transition-all text-right">
              <p className="text-gray-600 text-[10px]">ตอนถัดไป</p>
              <p className="text-white text-xs truncate">{next.epNum}. {next.title}</p>
            </Link>
          ) : <div className="flex-1" />}
        </div>
      </div>
    </div>
  );
}
