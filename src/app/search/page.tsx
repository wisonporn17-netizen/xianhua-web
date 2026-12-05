import Header from '@/components/Header';
import SeriesCard from '@/components/SeriesCard';
import { getAllSeries } from '@/lib/series';

export const revalidate = 0;

export default async function SearchPage({ searchParams }: { searchParams: { q?: string } }) {
  const q = (searchParams.q || '').trim().toLowerCase();
  const all = (await getAllSeries()).filter((s) => s.episodes.length > 0);
  const results = q
    ? all.filter((s) =>
        [s.title, s.subtitle, s.description, ...s.genres].some((t) => (t || '').toLowerCase().includes(q)))
    : [];

  return (
    <div className="min-h-screen">
      <Header />
      <main className="max-w-7xl mx-auto px-4 py-10">
        <h1 className="text-xl font-bold text-white mb-6">
          {q ? `ผลการค้นหา "${searchParams.q}"` : 'ค้นหาซีรีส์'}
        </h1>
        {q && results.length === 0 && <p className="text-gray-500 text-sm">ไม่พบซีรีส์ที่ตรงกับคำค้นหา</p>}
        <div className="flex flex-wrap gap-x-4 gap-y-6">
          {results.map((s) => <SeriesCard key={s.id} series={s} />)}
        </div>
      </main>
    </div>
  );
}
