import 'server-only'
import { createHash } from 'node:crypto'
export { getBunnyVideo } from './bunnySource'

export function signBunnyEmbed(video: { libraryId: string; videoId: string }, expires: number): string {
  const key = process.env.BUNNY_STREAM_TOKEN_KEY?.trim()
  if (!key || process.env.BUNNY_STREAM_LIBRARY_ID?.trim() !== video.libraryId) throw new Error('Bunny signing configuration missing')
  const token = createHash('sha256').update(key + video.videoId + expires).digest('hex')
  return `https://player.mediadelivery.net/embed/${video.libraryId}/${video.videoId}?token=${token}&expires=${expires}&autoplay=true&responsive=true`
}
