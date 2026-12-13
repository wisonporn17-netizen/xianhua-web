import { supabase } from '@/lib/supabase';
import type { Series, VideoEpisode, AccessLevel } from '@/types';

export function mapEpisode(e: any): VideoEpisode {
  return {
    id: e.id,
    seriesId: e.series_id,
    epNum: e.ep_num,
    title: e.title,
    description: e.description || '',
    thumbnailUrl: e.thumbnail_url || '',
    durationSec: e.duration_sec || 0,
    accessLevel: (e.access_level as AccessLevel) || 'premium',
    createdAt: e.created_at || '',
  };
}

const uploadedAt = (e: VideoEpisode | null) => Date.parse(e?.createdAt || '') || 0;

/** The most recently uploaded episode, which is not always the highest episode number. */
export function latestEpisode(series: Series): VideoEpisode | null {
  return series.episodes.reduce<VideoEpisode | null>(
    (best, e) => (!best || uploadedAt(e) > uploadedAt(best) || (uploadedAt(e) === uploadedAt(best) && e.epNum > best.epNum) ? e : best), null);
}

/** Series with the newest upload first. Returns a new array. */
export function byLatestUpload(all: Series[]): Series[] {
  return [...all].sort((a, b) => uploadedAt(latestEpisode(b)) - uploadedAt(latestEpisode(a)));
}

/** Some rows store an upload index in ep_num, so the number in the title wins. */
export function episodeLabel(e: VideoEpisode): string {
  return `ตอนที่ ${e.title.match(/ตอนที่\s*(\d+)/)?.[1] || e.epNum}`;
}

export function mapSeries(r: any): Series {
  return {
    id: r.id,
    title: r.title,
    subtitle: r.subtitle || '',
    description: r.description || '',
    posterUrl: r.poster_url || '',
    backdropUrl: r.backdrop_url || '',
    genres: r.genres || [],
    isFeatured: !!r.is_featured,
    episodes: (r.video_episodes || [])
      .map(mapEpisode)
      .sort((a: VideoEpisode, b: VideoEpisode) => a.epNum - b.epNum),
  };
}

export async function getAllSeries(): Promise<Series[]> {
  const { data } = await supabase
    .from('series')
    .select('*, video_episodes(*)')
    .order('created_at', { ascending: false });
  return (data || []).map(mapSeries);
}

export async function getSeries(id: string): Promise<Series | null> {
  const { data } = await supabase
    .from('series')
    .select('*, video_episodes(*)')
    .eq('id', id)
    .single();
  return data ? mapSeries(data) : null;
}

export function formatDuration(sec: number): string {
  if (!sec) return '';
  const m = Math.round(sec / 60);
  return `${m} นาที`;
}

export const ACCESS_LABEL: Record<AccessLevel, string> = {
  free: 'ตัวอย่างฟรี 4 นาที · สมาชิกดูเต็มตอน',
  member: 'ตัวอย่างฟรี 4 นาที · สมาชิกดูเต็มตอน',
  premium: 'ตัวอย่างฟรี 4 นาที · สมาชิกดูเต็มตอน',
};
