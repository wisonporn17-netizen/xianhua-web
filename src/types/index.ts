export interface Episode {
  id: string;
  title: string;
  epNum: number;
  audioUrl: string;
  description?: string;
}

export interface Novel {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  coverUrl: string;
  episodes: Episode[];
}

export type AccessLevel = 'free' | 'member' | 'premium';

export interface VideoEpisode {
  id: string;
  seriesId: string;
  epNum: number;
  title: string;
  description: string;
  thumbnailUrl: string;
  durationSec: number;
  accessLevel: AccessLevel;
  createdAt: string;
}

export interface Series {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  posterUrl: string;
  backdropUrl: string;
  genres: string[];
  isFeatured: boolean;
  episodes: VideoEpisode[];
}
