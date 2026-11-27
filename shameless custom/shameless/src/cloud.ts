import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient, type User } from '@supabase/supabase-js'
import { adopt, commitDoc, getBlob, getDoc, getMeta, markClean, mergeDocs, subscribeStore, updateTrack } from './store'
import type { Doc, PList, Track } from './types'

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
const BUCKET = 'music'
const MAX_BYTES = 50 * 1024 * 1024

export const cloudOn = !!(URL_ && KEY)
export const sb = cloudOn ? createClient(URL_!, KEY!) : null

const MIME: Record<string, string> = {
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac',
  ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', weba: 'audio/webm', webm: 'audio/webm', mp4: 'audio/mp4',
}

export const errText = (e: unknown) => {
  const m = (e as { message?: string })?.message || 'Erreur inconnue'
  return /fetch|network/i.test(m) ? 'Connexion impossible. Réessaie plus tard.' : m
}

/* ---- auth ---- */
export const signIn = (email: string, password: string) => sb!.auth.signInWithPassword({ email, password })
export const signUp = (email: string, password: string) => sb!.auth.signUp({ email, password })
export const signOut = () => sb!.auth.signOut()

/* ---- sync ---- */
async function uploadPending(uid: string): Promise<number> {
  let tooBig = 0
  for (const t of getDoc().tracks) {
    if (t.src !== 'file' || t.url) continue
    const blob = await getBlob(t.id)
    if (!blob) continue
    if (blob.size > MAX_BYTES) {
      tooBig++
      continue
    }
    const ext = ((blob as File).name?.split('.').pop() || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp3'
    const path = `${uid}/${crypto.randomUUID()}.${ext}`
    const { error } = await sb!.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || MIME[ext] || 'audio/mpeg' })
    if (error) throw error
    updateTrack(t.id, { url: sb!.storage.from(BUCKET).getPublicUrl(path).data.publicUrl, path })
  }
  return tooBig
}

async function push(uid: string) {
  const snap = getDoc()
  const { error } = await sb!.from('libraries').upsert({ user_id: uid, data: snap, updated_at: new Date().toISOString() })
  if (error) throw error
  markClean(uid, snap)
}

async function syncOnce(uid: string): Promise<string> {
  const { data, error } = await sb!.from('libraries').select('data').eq('user_id', uid).maybeSingle()
  if (error) throw error
  const remote = data?.data as Doc | undefined
  const meta = getMeta()
  const local = getDoc()
  if (remote && meta.user !== uid) commitDoc(mergeDocs(local, remote)) // first link on this device: merge, never lose anything
  else if (remote && !meta.dirty && remote.updatedAt > local.updatedAt) adopt(remote, uid)
  const tooBig = await uploadPending(uid)
  if (!remote || getMeta().dirty || getMeta().user !== uid) await push(uid)
  return tooBig ? `${tooBig} fichier(s) dépassent 50 Mo : non synchronisés (lisibles sur cet appareil).` : ''
}

export function useCloud() {
  const [user, setUser] = useState<User | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [last, setLast] = useState<number | null>(null)
  const current = useRef<Promise<void> | null>(null)

  useEffect(() => {
    if (!sb) return
    sb.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null))
    const { data } = sb.auth.onAuthStateChange((_e, s) => setUser(s?.user ?? null))
    return () => data.subscription.unsubscribe()
  }, [])

  const uid = user?.id
  const sync = useCallback((): Promise<void> => {
    if (!sb || !uid) return Promise.resolve()
    if (current.current) return current.current
    const run = async () => {
      setBusy(true)
      try {
        let warn = ''
        for (let i = 0; i < 3; i++) {
          warn = await syncOnce(uid)
          if (!getMeta().dirty) break
        }
        setMsg(warn)
        setLast(Date.now())
      } catch (e) {
        setMsg(errText(e))
      } finally {
        setBusy(false)
        current.current = null
      }
    }
    current.current = run()
    return current.current
  }, [uid])

  const ref = useRef(sync)
  ref.current = sync

  useEffect(() => {
    if (!uid) return
    const go = () => void ref.current()
    go()
    const iv = setInterval(go, 60_000)
    let t: number | undefined
    const unsub = subscribeStore(() => {
      if (getMeta().dirty) {
        clearTimeout(t)
        t = window.setTimeout(go, 2000)
      }
    })
    const vis = () => document.visibilityState === 'visible' && go()
    document.addEventListener('visibilitychange', vis)
    return () => {
      clearInterval(iv)
      clearTimeout(t)
      unsub()
      document.removeEventListener('visibilitychange', vis)
    }
  }, [uid])

  return { user, busy, msg, last, sync }
}

/* ---- files ---- */
export async function removeFiles(paths: string[]) {
  if (!sb || !paths.length) return
  await sb.storage.from(BUCKET).remove(paths).catch(() => {})
}

/* ---- sharing ---- */
export type Shared = { name: string; tracks: Track[] }

export async function sharePlaylist(list: PList, tracks: Track[], user: User): Promise<string> {
  if (tracks.some((t) => t.src === 'file' && !t.url))
    throw new Error('Certains fichiers ne sont pas encore envoyés en ligne (ou dépassent 50 Mo). Réessaie dans un instant.')
  const token = list.share ?? crypto.randomUUID().replace(/-/g, '')
  const data: Shared = {
    name: list.name,
    tracks: tracks.map(({ id, src, title, artist, cover, duration, url, yt }) => ({ id, src, title, artist, cover, duration, url, yt })),
  }
  const { error } = await sb!.from('shares').upsert({ token, owner: user.id, data })
  if (error) throw error
  return token
}

export async function unshare(token: string) {
  await sb!.from('shares').delete().eq('token', token)
}

export async function fetchShare(token: string): Promise<Shared | null> {
  const { data, error } = await sb!.rpc('get_share', { t: token })
  if (error) throw error
  return (data as Shared | null) ?? null
}
