import 'server-only'
import { createHash } from 'node:crypto'

export function getBunnyVideo(source: string): { libraryId: string; videoId: string } | null {
  const match = /^https:\/\/(?:player|iframe)\.mediadelivery\.net\/(?:play|embed)\/(\d+)\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\/?$/i.exec(source.trim())
  return match ? { libraryId: match[1], videoId: match[2] } : null
}

export function signBunnyEmbed(video: { libraryId: string; videoId: string }, expires: number): string {
  const key = process.env.BUNNY_STREAM_TOKEN_KEY?.trim()
  if (!key || process.env.BUNNY_STREAM_LIBRARY_ID?.trim() !== video.libraryId) throw new Error('Bunny signing configuration missing')
  const token = createHash('sha256').update(key + video.videoId + expires).digest('hex')
  return `https://player.mediadelivery.net/embed/${video.libraryId}/${video.videoId}?token=${token}&expires=${expires}&autoplay=true&responsive=true`
}
