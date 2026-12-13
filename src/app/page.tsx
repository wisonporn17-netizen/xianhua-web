import Header from '@/components/Header';
import HeroSeries from '@/components/HeroSeries';
import SeriesRow from '@/components/SeriesRow';
import ContinueRow from '@/components/ContinueRow';
import { getAllSeries, byLatestUpload } from '@/lib/series';

export const revalidate = 0;

export default async function HomePage() {
  const all = await getAllSeries();
  const withVideo = all.filter((s) => s.episodes.length > 0);

  const featured = withVideo.filter((s) => s.isFeatured);
  const heroItems = (featured.length > 0 ? featured : withVideo).slice(0, 4);

  const genres: string[] = [];
  withVideo.forEach((s) => s.genres.forEach((g) => { if (!genres.includes(g)) genres.push(g); }));

  return (
    <div className="min-h-screen">
      <Header />

      {withVideo.length === 0 ? (
        <main className="max-w-3xl mx-auto px-4 py-32 text-center">
          <div className="text-5xl mb-4">🎬</div>
          <h1 className="text-2xl font-bold text-white mb-2">ละครสั้น AI กำลังจะมา</h1>
          <p className="text-gray-400 text-sm">เร็วๆ นี้ที่ เซียนหัว Xianhua ติดตามได้เลยครับ</p>
        </main>
      ) : (
        <>
          <HeroSeries items={heroItems} />
          <main className="pb-16">
            <ContinueRow />
            <SeriesRow title="มาใหม่" items={byLatestUpload(withVideo).slice(0, 12)} showLatest />
            {genres.map((g) => (
              <SeriesRow key={g} title={g} items={withVideo.filter((s) => s.genres.includes(g))} />
            ))}
          </main>
        </>
      )}
    </div>
  );
}
