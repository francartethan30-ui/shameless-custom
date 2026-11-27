import { useEffect, useMemo, useRef, useState } from 'react'
import { search, trending } from './audius'
import { Account } from './Account'
import { cloudOn, errText, fetchShare, removeFiles, sharePlaylist, unshare, useCloud, type Shared } from './cloud'
import { importFiles } from './library'
import {
  addToList, addTracks, createList, deleteList, getDoc, importShared, moveInList, removeFromList, removeTracks,
  setShare, toggleFav, updateTrack, useDoc,
} from './store'
import { srcOf, type PList, type Track } from './types'
import { Background, ThemePanel } from './ThemePanel'
import { fmt, usePlayer } from './usePlayer'
import { ytId, ytTrack } from './youtube'

type Tab = 'search' | 'lib' | 'favs' | 'lists' | 'shared'
type Menu = { t: Track; listId?: string }
type Sort = 'recent' | 'title' | 'artist'
type Filter = 'all' | 'file' | 'youtube' | 'audius'

const shareToken = new URLSearchParams(window.location.search).get('s')

export default function App() {
  const doc = useDoc()
  const byId = useMemo(() => new Map(doc.tracks.map((t) => [t.id, t])), [doc.tracks])
  const cloud = useCloud()
  const player = usePlayer()
  const { cur, playFrom } = player

  const [tab, setTab] = useState<Tab>(shareToken ? 'shared' : 'search')
  const [openList, setOpenList] = useState<string | null>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [account, setAccount] = useState(false)
  const [themeOpen, setThemeOpen] = useState(false)

  // search
  const [q, setQ] = useState('')
  const [res, setRes] = useState<Track[] | null>(null)
  const [err, setErr] = useState('')

  // library
  const [sort, setSort] = useState<Sort>('recent')
  const [filter, setFilter] = useState<Filter>('all')
  const [lq, setLq] = useState('')
  const [libMsg, setLibMsg] = useState('')
  const [ytUrl, setYtUrl] = useState('')
  const [libBusy, setLibBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  // sharing
  const [shareMsg, setShareMsg] = useState('')
  const [shareBusy, setShareBusy] = useState(false)
  const [shared, setShared] = useState<Shared | null | undefined>(undefined)
  const [sharedErr, setSharedErr] = useState('')

  useEffect(() => {
    let dead = false
    setRes(null)
    setErr('')
    const t = setTimeout(
      () => {
        const p = q.trim() ? search(q.trim()) : trending()
        p.then((r) => !dead && setRes(r)).catch((e: Error) => {
          if (dead) return
          setRes([])
          setErr(e.message)
        })
      },
      q.trim() ? 400 : 0,
    )
    return () => {
      dead = true
      clearTimeout(t)
    }
  }, [q])

  useEffect(() => {
    if (!shareToken || !cloudOn) return
    fetchShare(shareToken)
      .then(setShared)
      .catch((e) => {
        setShared(null)
        setSharedErr(errText(e))
      })
  }, [])

  const resolve = (ids: string[]) => ids.map((id) => byId.get(id)).filter((t): t is Track => !!t)
  const list = doc.lists.find((l) => l.id === openList)

  /* ---- actions ---- */
  async function onFiles(files: File[]) {
    if (!files.length) return
    setLibBusy(true)
    setLibMsg(`Import de ${files.length} fichier(s)…`)
    try {
      const { added, skipped } = await importFiles(files)
      addTracks(added)
      setLibMsg(
        `${added.length} morceau(x) ajouté(s)` + (skipped.length ? ` · ${skipped.length} ignoré(s) (pas un fichier audio)` : '') + '.',
      )
    } catch (e) {
      setLibMsg(errText(e))
    } finally {
      setLibBusy(false)
    }
  }

  async function onYouTube(e: React.FormEvent) {
    e.preventDefault()
    const id = ytId(ytUrl)
    if (!id) return setLibMsg('Lien YouTube non reconnu (vidéo seule : youtube.com/watch?v=… ou youtu.be/…).')
    setLibBusy(true)
    setLibMsg('')
    try {
      const t = await ytTrack(id)
      addTracks([t])
      setYtUrl('')
      setLibMsg(`« ${t.title} » ajouté.`)
      playFrom([t], 0)
    } catch (x) {
      setLibMsg(errText(x))
    } finally {
      setLibBusy(false)
    }
  }

  function deleteTrack(t: Track) {
    if (!confirm(`Supprimer « ${t.title} » de la bibliothèque, des favoris et des playlists ?`)) return
    if (cloud.user && t.path) void removeFiles([t.path])
    removeTracks([t.id])
  }

  function editTrack(t: Track) {
    const title = prompt('Titre', t.title)
    if (title === null) return
    const artist = prompt('Artiste', t.artist)
    if (artist === null) return
    updateTrack(t.id, { title: title.trim() || t.title, artist: artist.trim() || t.artist })
  }

  function removeList(l: PList) {
    if (!confirm(`Supprimer la playlist « ${l.name} » ? (les morceaux restent dans la bibliothèque)`)) return
    if (l.share && cloud.user) void unshare(l.share).catch(() => {})
    deleteList(l.id)
    setOpenList(null)
  }

  async function share(l: PList) {
    setShareMsg('')
    if (!cloud.user) {
      setAccount(true)
      return setShareMsg('Connecte-toi pour partager.')
    }
    setShareBusy(true)
    try {
      await cloud.sync()
      const fresh = getDoc()
      const tracks = (fresh.lists.find((x) => x.id === l.id)?.ids ?? []).map((id) => fresh.tracks.find((t) => t.id === id)).filter((t): t is Track => !!t)
      const token = await sharePlaylist(l, tracks, cloud.user)
      setShare(l.id, token)
      const url = `${location.origin}/?s=${token}`
      if (navigator.share) await navigator.share({ title: l.name, url }).catch(() => {})
      else await navigator.clipboard?.writeText(url).catch(() => {})
      setShareMsg('Lien prêt (copié ou partagé). Tout le monde avec ce lien peut écouter la playlist.')
    } catch (e) {
      setShareMsg(errText(e))
    } finally {
      setShareBusy(false)
    }
  }

  async function stopShare(l: PList) {
    try {
      if (l.share) await unshare(l.share)
      setShare(l.id, undefined)
      setShareMsg('Partage arrêté.')
    } catch (e) {
      setShareMsg(errText(e))
    }
  }

  /* ---- UI pieces (plain functions, not components, to avoid remounting) ---- */
  const row = (t: Track, i: number, from: Track[], listId?: string) => {
    const fav = doc.favs.includes(t.id)
    const s = srcOf(t)
    return (
      <li key={t.id + i} className={cur?.id === t.id ? 'row on' : 'row'}>
        <button className="rowmain" onClick={() => playFrom(from, i)} aria-label={`Lire ${t.title}`}>
          {t.cover ? <img src={t.cover} alt="" loading="lazy" /> : <div className="ph">♪</div>}
          <div className="ti">
            <b>{t.title}</b>
            <span>
              {t.artist}
              {s === 'youtube' ? ' · YouTube' : s === 'file' ? ' · Fichier' : ''}
            </span>
          </div>
          <time>{t.duration ? fmt(t.duration) : ''}</time>
        </button>
        <button className={fav ? 'ic fav' : 'ic'} aria-label={fav ? 'Retirer des favoris' : 'Ajouter aux favoris'} onClick={() => toggleFav(t)}>
          {fav ? '♥' : '♡'}
        </button>
        <button className="ic" aria-label="Options" onClick={() => setMenu({ t, listId })}>⋯</button>
      </li>
    )
  }

  const tracks = (items: Track[], listId?: string) =>
    items.length ? <ul className="tracks">{items.map((t, i) => row(t, i, items, listId))}</ul> : null

  const libItems = useMemo(() => {
    const n = lq.trim().toLowerCase()
    const out = doc.tracks.filter(
      (t) => (filter === 'all' || srcOf(t) === filter) && (!n || `${t.title} ${t.artist}`.toLowerCase().includes(n)),
    )
    if (sort === 'title') out.sort((a, b) => a.title.localeCompare(b.title))
    else if (sort === 'artist') out.sort((a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title))
    return out
  }, [doc.tracks, lq, sort, filter])

  const TABS: [Tab, string][] = [
    ['search', 'Recherche'],
    ['lib', `Bibliothèque${doc.tracks.length ? ` (${doc.tracks.length})` : ''}`],
    ['favs', `Favoris${doc.favs.length ? ` (${doc.favs.length})` : ''}`],
    ['lists', 'Playlists'],
    ...(shareToken ? ([['shared', 'Partagé']] as [Tab, string][]) : []),
  ]

  const menuTrack = menu ? byId.get(menu.t.id) : undefined
  const menuList = menu?.listId ? doc.lists.find((l) => l.id === menu.listId) : undefined

  return (
    <div className="app">
      <Background />
      <header>
        <h1>SHAMELESS</h1>
        <nav>
          {TABS.map(([k, label]) => (
            <button
              key={k}
              className={tab === k ? 'tab on' : 'tab'}
              onClick={() => {
                setTab(k)
                setOpenList(null)
              }}
            >
              {label}
            </button>
          ))}
          <button className="tab" onClick={() => setThemeOpen(true)} aria-label="Apparence">🎨</button>
          {cloudOn && (
            <button className={cloud.user ? 'tab on' : 'tab'} onClick={() => setAccount(true)} aria-label="Compte et synchronisation">
              ☁{cloud.busy ? '…' : ''}
            </button>
          )}
        </nav>
      </header>

      <main>
        {tab === 'search' && (
          <>
            <input className="search" type="search" placeholder="Titre ou artiste…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher" />
            <h2>{q.trim() ? `Résultats pour « ${q.trim()} »` : 'Tendances'}</h2>
            {err && <div className="err">{err}</div>}
            {!res ? <p className="mut">Chargement…</p> : res.length === 0 && !err ? <p className="mut">Aucun résultat.</p> : tracks(res)}
          </>
        )}

        {tab === 'lib' && (
          <>
            <h2>Bibliothèque</h2>
            <div className="tools">
              <input
                ref={fileInput}
                type="file"
                multiple
                hidden
                accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.weba"
                onChange={(e) => {
                  void onFiles([...(e.target.files ?? [])])
                  e.target.value = ''
                }}
              />
              <button className="primary" disabled={libBusy} onClick={() => fileInput.current?.click()}>＋ Importer des fichiers audio</button>
              <form className="newl" onSubmit={onYouTube}>
                <input
                  value={ytUrl}
                  onChange={(e) => setYtUrl(e.target.value)}
                  placeholder="Coller un lien YouTube"
                  aria-label="Lien YouTube"
                  inputMode="url"
                />
                <button disabled={libBusy || !ytUrl.trim()}>Ajouter</button>
              </form>
            </div>
            {libMsg && <p className="mut">{libMsg}</p>}
            {doc.tracks.length > 0 && (
              <div className="filters">
                <input value={lq} onChange={(e) => setLq(e.target.value)} placeholder="Filtrer…" aria-label="Filtrer la bibliothèque" />
                <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} aria-label="Source">
                  <option value="all">Tout</option>
                  <option value="file">Mes fichiers</option>
                  <option value="youtube">YouTube</option>
                  <option value="audius">En ligne</option>
                </select>
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Tri">
                  <option value="recent">Récents</option>
                  <option value="title">Titre</option>
                  <option value="artist">Artiste</option>
                </select>
              </div>
            )}
            {doc.tracks.length === 0 ? (
              <p className="mut">Vide. Importe tes fichiers, colle un lien YouTube, ou ajoute des morceaux depuis la recherche (♡ ou ⋯).</p>
            ) : libItems.length === 0 ? (
              <p className="mut">Aucun morceau ne correspond.</p>
            ) : (
              tracks(libItems)
            )}
          </>
        )}

        {tab === 'favs' && (
          <>
            <h2>Favoris</h2>
            {doc.favs.length ? tracks(resolve(doc.favs)) : <p className="mut">Aucun favori. Touche ♡ sur un morceau.</p>}
          </>
        )}

        {tab === 'lists' && !list && (
          <>
            <h2>Mes playlists</h2>
            <form
              className="newl"
              onSubmit={(e) => {
                e.preventDefault()
                const el = e.currentTarget.elements.namedItem('n') as HTMLInputElement
                createList(el.value)
                el.value = ''
              }}
            >
              <input name="n" placeholder="Nom de la playlist" maxLength={60} aria-label="Nom de la playlist" />
              <button className="primary">Créer</button>
            </form>
            {doc.lists.length === 0 && <p className="mut">Aucune playlist.</p>}
            <ul className="tracks">
              {doc.lists.map((l) => {
                const first = resolve(l.ids).find((t) => t.cover)
                return (
                  <li key={l.id} className="row">
                    <button className="rowmain" onClick={() => setOpenList(l.id)}>
                      {first ? <img src={first.cover} alt="" /> : <div className="ph">♪</div>}
                      <div className="ti">
                        <b>{l.name}</b>
                        <span>
                          {l.ids.length} morceau{l.ids.length > 1 ? 'x' : ''}
                          {l.share ? ' · partagée' : ''}
                        </span>
                      </div>
                    </button>
                    <button className="ic" aria-label="Supprimer la playlist" onClick={() => removeList(l)}>🗑</button>
                  </li>
                )
              })}
            </ul>
          </>
        )}

        {tab === 'lists' && list && (
          <>
            <div className="plh">
              <button onClick={() => setOpenList(null)}>← Retour</button>
              <h2>{list.name}</h2>
              {list.ids.length > 0 && <button className="primary" onClick={() => playFrom(resolve(list.ids), 0)}>Lire</button>}
            </div>
            {cloudOn && (
              <div className="sharebox">
                {list.share ? (
                  <>
                    <input readOnly value={`${location.origin}/?s=${list.share}`} onFocus={(e) => e.currentTarget.select()} aria-label="Lien de partage" />
                    <button onClick={() => navigator.clipboard?.writeText(`${location.origin}/?s=${list.share}`).then(() => setShareMsg('Lien copié.'))}>Copier</button>
                    <button disabled={shareBusy} onClick={() => share(list)}>{shareBusy ? '…' : 'Mettre à jour'}</button>
                    <button onClick={() => stopShare(list)}>Arrêter</button>
                  </>
                ) : (
                  <button disabled={shareBusy || list.ids.length === 0} onClick={() => share(list)}>{shareBusy ? 'Préparation…' : '🔗 Partager cette playlist'}</button>
                )}
              </div>
            )}
            {shareMsg && <p className="mut">{shareMsg}</p>}
            {list.ids.length === 0 ? (
              <p className="mut">Vide. Ajoute des morceaux avec ⋯ depuis la recherche, les favoris ou la bibliothèque.</p>
            ) : (
              tracks(resolve(list.ids), list.id)
            )}
          </>
        )}

        {tab === 'shared' && (
          <>
            {!cloudOn ? (
              <p className="mut">Le partage n’est pas activé sur ce site.</p>
            ) : shared === undefined ? (
              <p className="mut">Chargement…</p>
            ) : !shared ? (
              <div className="err">{sharedErr || 'Ce lien de partage est introuvable ou a été arrêté.'}</div>
            ) : (
              <>
                <div className="plh">
                  <h2>{shared.name}</h2>
                  <button className="primary" onClick={() => playFrom(shared.tracks, 0)}>Lire</button>
                  <button onClick={() => importShared(shared.name, shared.tracks)}>Ajouter à ma bibliothèque</button>
                </div>
                {tracks(shared.tracks)}
              </>
            )}
          </>
        )}
      </main>

      {menu && (
        <div className="overlay" onClick={() => setMenu(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Options du morceau">
            <b>{menu.t.title}</b>
            {menuList && (
              <>
                <button onClick={() => moveInList(menuList.id, menu.t.id, -1)}>▲ Monter</button>
                <button onClick={() => moveInList(menuList.id, menu.t.id, 1)}>▼ Descendre</button>
                <button
                  onClick={() => {
                    removeFromList(menuList.id, menu.t.id)
                    setMenu(null)
                  }}
                >
                  Retirer de cette playlist
                </button>
              </>
            )}
            <span className="mut">Ajouter à une playlist</span>
            {doc.lists.map((l) => (
              <button
                key={l.id}
                onClick={() => {
                  addToList(l.id, menu.t)
                  setMenu(null)
                }}
              >
                {l.name} {l.ids.includes(menu.t.id) ? '✓' : ''}
              </button>
            ))}
            <button
              onClick={() => {
                const n = prompt('Nom de la nouvelle playlist')
                if (n === null) return
                addToList(createList(n), menu.t)
                setMenu(null)
              }}
            >
              + Nouvelle playlist
            </button>
            {menuTrack && !menu.listId && (
              <>
                {srcOf(menuTrack) !== 'audius' && (
                  <button
                    onClick={() => {
                      editTrack(menuTrack)
                      setMenu(null)
                    }}
                  >
                    Modifier titre et artiste
                  </button>
                )}
                <button
                  className="danger"
                  onClick={() => {
                    deleteTrack(menuTrack)
                    setMenu(null)
                  }}
                >
                  Supprimer de la bibliothèque
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {themeOpen && <ThemePanel onClose={() => setThemeOpen(false)} />}
      {account && <Account cloud={cloud} onClose={() => setAccount(false)} />}
      {player.ui}
    </div>
  )
}
