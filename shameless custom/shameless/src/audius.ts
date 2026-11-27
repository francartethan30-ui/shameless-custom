// Audius: free, open music catalog with full-length streaming for third-party apps. No API key needed.
const APP = 'SHAMELESS'
const DEFAULT_HOST = 'https://api.audius.co'
let base: string | null = null

import type { Track } from './types'

type Raw = {
  id: string
  title?: string
  user?: { name?: string }
  artwork?: Record<string, string> | null
  duration?: number
  is_streamable?: boolean
}

const UNAVAILABLE = 'Catalogue indisponible. Réessaie dans un instant.'

async function hosts(): Promise<string[]> {
  try {
    const j = await (await fetch(DEFAULT_HOST)).json()
    return Array.isArray(j.data) ? j.data : []
  } catch {
    return []
  }
}

async function call(path: string, params: Record<string, string>): Promise<Raw[]> {
  const qs = new URLSearchParams({ ...params, app_name: APP })
  const tried: string[] = []
  let host = base ?? DEFAULT_HOST
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`${host}/v1${path}?${qs}`)
      if (!r.ok) throw new Error(String(r.status))
      const j = await r.json()
      base = host
      return Array.isArray(j.data) ? j.data : []
    } catch {
      tried.push(host)
      base = null
      const list = (await hosts()).filter((h) => !tried.includes(h))
      if (!list.length) break
      host = list[Math.floor(Math.random() * list.length)]
    }
  }
  throw new Error(UNAVAILABLE)
}

export function normalize(raws: Raw[]): Track[] {
  return raws
    .filter((r) => r && r.id && r.title && r.is_streamable !== false)
    .map((r) => ({
      id: r.id,
      src: 'audius' as const,
      title: r.title!,
      artist: r.user?.name || 'Artiste inconnu',
      cover: r.artwork?.['480x480'] || r.artwork?.['150x150'] || r.artwork?.['1000x1000'] || '',
      duration: r.duration || 0,
    }))
}

export const search = async (q: string) => normalize(await call('/tracks/search', { query: q, limit: '40' }))
export const trending = async () => normalize(await call('/tracks/trending', { limit: '40' }))
export const streamUrl = (id: string) => `${base ?? DEFAULT_HOST}/v1/tracks/${id}/stream?app_name=${APP}`
