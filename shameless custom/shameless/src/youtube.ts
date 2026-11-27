import type { Track } from './types'

export type YTPlayer = {
  loadVideoById(id: string): void
  playVideo(): void
  pauseVideo(): void
  seekTo(s: number, allowSeekAhead: boolean): void
  setVolume(v: number): void
  getCurrentTime(): number
  getDuration(): number
}

declare global {
  interface Window {
    YT?: { Player: new (el: HTMLElement, o: Record<string, unknown>) => YTPlayer }
    onYouTubeIframeAPIReady?: () => void
  }
}

export function ytId(input: string): string | null {
  try {
    const u = new URL(input.trim())
    const h = u.hostname.replace(/^(www|m|music)\./, '')
    let id: string | null = null
    if (h === 'youtu.be') id = u.pathname.slice(1).split('/')[0]
    else if (h === 'youtube.com' || h === 'youtube-nocookie.com') {
      if (u.pathname === '/watch') id = u.searchParams.get('v')
      else id = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]{11})/)?.[1] ?? null
    }
    return id && /^[\w-]{11}$/.test(id) ? id : null
  } catch {
    return null
  }
}

/** Title/channel/thumbnail via YouTube's public oEmbed (no key). Fails if the video is private or not embeddable. */
export async function ytTrack(id: string): Promise<Track> {
  let title = 'Vidéo YouTube'
  let artist = 'YouTube'
  let cover = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
  let r: Response | null = null
  try {
    r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}`)
  } catch {
    /* network/CORS problem: keep generic info, playback will validate */
  }
  if (r) {
    if (!r.ok) throw new Error('Vidéo introuvable, privée ou lecture intégrée non autorisée.')
    const j = await r.json()
    title = j.title || title
    artist = j.author_name || artist
    cover = j.thumbnail_url || cover
  }
  return { id: 'yt_' + id, src: 'youtube', yt: id, title, artist, cover, duration: 0 }
}

let api: Promise<void> | null = null
export function loadYT(): Promise<void> {
  api ??= new Promise<void>((resolve) => {
    if (window.YT?.Player) return resolve()
    const prev = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      prev?.()
      resolve()
    }
    const s = document.createElement('script')
    s.src = 'https://www.youtube.com/iframe_api'
    s.async = true
    s.onerror = () => {
      api = null
    }
    document.head.appendChild(s)
  })
  return api
}
