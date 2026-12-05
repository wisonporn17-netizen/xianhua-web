import Header from '@/components/Header';
import SeriesCard from '@/components/SeriesCard';
import { getAllSeries } from '@/lib/series';

export const revalidate = 0;

export default async function SeriesListPage() {
  const all = (await getAllSeries()).filter((s) => s.episodes.length > 0);
  return (
    <div className="min-h-screen">
      <Header />
      <main className="max-w-7xl mx-auto px-4 py-10">
        <h1 className="text-2xl font-bold text-white mb-6">ซีรีส์ทั้งหมด</h1>
        {all.length === 0 ? (
          <p className="text-gray-500 text-sm">ยังไม่มีซีรีส์ เร็วๆ นี้ครับ</p>
        ) : (
          <div className="flex flex-wrap gap-x-4 gap-y-6">
            {all.map((s) => <SeriesCard key={s.id} series={s} />)}
          </div>
        )}
      </main>
    </div>
  );
}
