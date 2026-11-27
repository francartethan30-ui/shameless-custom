export type Src = 'audius' | 'file' | 'youtube'

export type Track = {
  id: string
  src?: Src // absent = 'audius' (older saved data)
  title: string
  artist: string
  cover: string
  duration: number
  url?: string // imported file: online copy (synced account)
  path?: string // imported file: storage path of the online copy
  yt?: string // youtube video id
}

export type PList = { id: string; name: string; ids: string[]; share?: string }

export type Doc = { tracks: Track[]; favs: string[]; lists: PList[]; updatedAt: number }

export const srcOf = (t: Track): Src => t.src ?? 'audius'
