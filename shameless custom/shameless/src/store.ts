import { useSyncExternalStore } from 'react'
import { del, get, set } from 'idb-keyval'
import type { Doc, PList, Track } from './types'

type Meta = { dirty: boolean; user?: string }

const EMPTY: Doc = { tracks: [], favs: [], lists: [], updatedAt: 0 }
let doc: Doc = EMPTY
let meta: Meta = { dirty: false }
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

const persist = () => {
  set('doc', doc).catch(() => {})
  set('meta', meta).catch(() => {})
}

type Legacy = { favs?: Track[]; lists?: { id: string; name: string; tracks?: Track[] }[] }

function migrate(): Doc {
  try {
    const old: Legacy = JSON.parse(localStorage.getItem('sh_data') || '')
    const map = new Map<string, Track>()
    const add = (t: Track) => map.set(t.id, { ...t, src: 'audius' })
    ;(old.favs ?? []).forEach(add)
    ;(old.lists ?? []).forEach((l) => (l.tracks ?? []).forEach(add))
    return {
      tracks: [...map.values()],
      favs: (old.favs ?? []).map((t) => t.id),
      lists: (old.lists ?? []).map((l) => ({ id: l.id, name: l.name, ids: (l.tracks ?? []).map((t) => t.id) })),
      updatedAt: Date.now(),
    }
  } catch {
    return EMPTY
  }
}

export async function initStore() {
  const d = await get<Doc>('doc').catch(() => undefined)
  const m = await get<Meta>('meta').catch(() => undefined)
  if (d) {
    doc = d
    meta = m ?? { dirty: false }
  } else {
    doc = migrate()
    persist()
  }
  navigator.storage?.persist?.().catch(() => {})
}

export const getDoc = () => doc
export const getMeta = () => meta
export const subscribeStore = (cb: () => void) => {
  subs.add(cb)
  return () => {
    subs.delete(cb)
  }
}
export const useDoc = () => useSyncExternalStore(subscribeStore, () => doc)

function commit(next: Omit<Doc, 'updatedAt'>) {
  doc = { ...next, updatedAt: Math.max(Date.now(), doc.updatedAt + 1) }
  meta = { ...meta, dirty: true }
  persist()
  emit()
}

/* ---- sync helpers (used by cloud.ts) ---- */
export function adopt(remote: Doc, user: string) {
  doc = remote
  meta = { dirty: false, user }
  persist()
  emit()
}
export function markClean(user: string, pushed: Doc) {
  meta = doc === pushed ? { dirty: false, user } : { ...meta, user }
  persist()
  emit()
}
export const commitDoc = (d: Doc) => commit(d)

export function mergeDocs(a: Doc, b: Doc): Doc {
  const tracks = new Map<string, Track>()
  for (const t of [...b.tracks, ...a.tracks]) tracks.set(t.id, { ...tracks.get(t.id), ...t })
  const lists = new Map<string, PList>()
  for (const l of [...b.lists, ...a.lists]) {
    const o = lists.get(l.id)
    lists.set(l.id, o ? { ...o, ...l, ids: [...new Set([...o.ids, ...l.ids])] } : l)
  }
  return {
    tracks: [...tracks.values()],
    favs: [...new Set([...a.favs, ...b.favs])],
    lists: [...lists.values()],
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
  }
}

/* ---- local audio files ---- */
export const putBlob = (id: string, b: Blob) => set('blob:' + id, b)
export const getBlob = (id: string) => get<Blob>('blob:' + id).catch(() => undefined)
const delBlob = (id: string) => del('blob:' + id).catch(() => {})

/* ---- library ---- */
export function addTracks(ts: Track[]) {
  const have = new Set(doc.tracks.map((t) => t.id))
  const fresh = ts.filter((t, i) => !have.has(t.id) && ts.findIndex((x) => x.id === t.id) === i)
  if (fresh.length) commit({ ...doc, tracks: [...fresh, ...doc.tracks] })
}

export function updateTrack(id: string, patch: Partial<Track>) {
  if (!doc.tracks.some((t) => t.id === id)) return
  commit({ ...doc, tracks: doc.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) })
}

export function removeTracks(ids: string[]) {
  const s = new Set(ids)
  commit({
    tracks: doc.tracks.filter((t) => !s.has(t.id)),
    favs: doc.favs.filter((id) => !s.has(id)),
    lists: doc.lists.map((l) => ({ ...l, ids: l.ids.filter((id) => !s.has(id)) })),
  })
  ids.forEach(delBlob)
}

/* ---- favorites ---- */
export function toggleFav(t: Track) {
  const isFav = doc.favs.includes(t.id)
  const tracks = doc.tracks.some((x) => x.id === t.id) ? doc.tracks : [t, ...doc.tracks]
  commit({ ...doc, tracks, favs: isFav ? doc.favs.filter((x) => x !== t.id) : [t.id, ...doc.favs] })
}

/* ---- playlists ---- */
export function createList(name: string, ids: string[] = []): string {
  const id = crypto.randomUUID()
  commit({ ...doc, lists: [...doc.lists, { id, name: name.trim() || 'Ma playlist', ids }] })
  return id
}
export const deleteList = (id: string) => commit({ ...doc, lists: doc.lists.filter((l) => l.id !== id) })

export function addToList(listId: string, t: Track) {
  const tracks = doc.tracks.some((x) => x.id === t.id) ? doc.tracks : [t, ...doc.tracks]
  commit({
    ...doc,
    tracks,
    lists: doc.lists.map((l) => (l.id === listId && !l.ids.includes(t.id) ? { ...l, ids: [...l.ids, t.id] } : l)),
  })
}
export const removeFromList = (listId: string, trackId: string) =>
  commit({ ...doc, lists: doc.lists.map((l) => (l.id === listId ? { ...l, ids: l.ids.filter((x) => x !== trackId) } : l)) })

export function moveInList(listId: string, trackId: string, dir: -1 | 1) {
  commit({
    ...doc,
    lists: doc.lists.map((l) => {
      const i = l.ids.indexOf(trackId)
      const j = i + dir
      if (l.id !== listId || i < 0 || j < 0 || j >= l.ids.length) return l
      const ids = [...l.ids]
      ;[ids[i], ids[j]] = [ids[j], ids[i]]
      return { ...l, ids }
    }),
  })
}

export const setShare = (listId: string, token: string | undefined) =>
  commit({ ...doc, lists: doc.lists.map((l) => (l.id === listId ? { ...l, share: token } : l)) })

/** Add every track of a shared playlist to the library as a new playlist. */
export function importShared(name: string, tracks: Track[]) {
  const have = new Set(doc.tracks.map((t) => t.id))
  const fresh = tracks.filter((t) => !have.has(t.id))
  commit({
    ...doc,
    tracks: [...fresh, ...doc.tracks],
    lists: [...doc.lists, { id: crypto.randomUUID(), name: name.trim() || 'Playlist partagée', ids: tracks.map((t) => t.id) }],
  })
}
