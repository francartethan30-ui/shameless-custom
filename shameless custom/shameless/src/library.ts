import { putBlob } from './store'
import type { Track } from './types'

const AUDIO_EXT = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|weba|webm|mp4|aiff?)$/i

async function resizeCover(data: Uint8Array, mime: string): Promise<string> {
  const bmp = await createImageBitmap(new Blob([data as BlobPart], { type: mime }))
  const s = Math.min(1, 240 / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(bmp.width * s))
  c.height = Math.max(1, Math.round(bmp.height * s))
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  return c.toDataURL('image/jpeg', 0.75)
}

export function fromFilename(name: string): { title: string; artist?: string } {
  const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim()
  const m = base.match(/^(.+?)\s+-\s+(.+)$/)
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { title: base || 'Sans titre' }
}

export async function importFiles(files: File[]): Promise<{ added: Track[]; skipped: string[] }> {
  const added: Track[] = []
  const skipped: string[] = []
  let parseBlob: typeof import('music-metadata').parseBlob | null = null
  try {
    parseBlob = (await import('music-metadata')).parseBlob
  } catch {
    /* metadata reader unavailable: fall back to file names */
  }
  for (const f of files) {
    if (!f.type.startsWith('audio/') && !AUDIO_EXT.test(f.name)) {
      skipped.push(f.name)
      continue
    }
    const fn = fromFilename(f.name)
    let title = fn.title
    let artist = fn.artist
    let cover = ''
    let duration = 0
    if (parseBlob) {
      try {
        const m = await parseBlob(f)
        title = m.common.title?.trim() || title
        artist = m.common.artist?.trim() || artist
        duration = Math.round(m.format.duration || 0)
        const pic = m.common.picture?.[0]
        if (pic) cover = await resizeCover(pic.data, pic.format).catch(() => '')
      } catch {
        /* unreadable tags: keep file name info */
      }
    }
    const id = 'f_' + crypto.randomUUID()
    try {
      await putBlob(id, f)
    } catch {
      skipped.push(f.name)
      continue
    }
    added.push({ id, src: 'file', title, artist: artist || 'Artiste inconnu', cover, duration })
  }
  return { added, skipped }
}
