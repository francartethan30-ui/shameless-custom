import { useCallback, useEffect, useRef, useState } from 'react'
import { streamUrl } from './audius'
import { getBlob, updateTrack } from './store'
import { srcOf, type Track } from './types'
import { loadYT, type YTPlayer } from './youtube'

export const fmt = (s: number) => (isFinite(s) && s > 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00')
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent)

export function usePlayer() {
  const audio = useRef<HTMLAudioElement>(null)
  const ytHost = useRef<HTMLDivElement>(null)
  const yt = useRef<YTPlayer | null>(null)
  const ytP = useRef<Promise<void> | null>(null)
  const obj = useRef<string | null>(null)

  const [queue, setQueue] = useState<Track[]>([])
  const [idx, setIdx] = useState(-1)
  const [nonce, setNonce] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [dur, setDur] = useState(0)
  const [vol, setVol] = useState(() => Number(localStorage.getItem('sh_vol') ?? 0.8))
  const [perr, setPerr] = useState('')

  const cur: Track | undefined = queue[idx]
  const isYT = !!cur && srcOf(cur) === 'youtube'
  const curRef = useRef(cur)
  curRef.current = cur
  const volRef = useRef(vol)
  volRef.current = vol
  const nextRef = useRef<() => void>(() => {})

  const playFrom = (list: Track[], i: number) => {
    setQueue(list)
    setIdx(i)
    setNonce((n) => n + 1)
  }

  const next = useCallback(() => {
    if (idx < queue.length - 1) {
      setIdx(idx + 1)
      setNonce((n) => n + 1)
    } else setPlaying(false)
  }, [idx, queue.length])
  nextRef.current = next

  const prev = () => {
    const a = audio.current
    if (!isYT && a && a.currentTime > 3) a.currentTime = 0
    else if (isYT && (yt.current?.getCurrentTime() ?? 0) > 3) yt.current?.seekTo(0, true)
    else if (idx > 0) {
      setIdx(idx - 1)
      setNonce((n) => n + 1)
    }
  }

  const toggle = () => {
    if (!cur) return
    if (isYT) {
      if (playing) yt.current?.pauseVideo()
      else yt.current?.playVideo()
    } else {
      const a = audio.current
      if (!a) return
      if (a.paused) a.play().catch(() => {})
      else a.pause()
    }
  }

  const seek = (s: number) => {
    if (isYT) yt.current?.seekTo(s, true)
    else if (audio.current) audio.current.currentTime = s
  }

  const ensureYT = (t: Track): Promise<boolean> => {
    if (ytP.current) return ytP.current.then(() => false)
    const created = loadYT().then(
      () =>
        new Promise<void>((resolve) => {
          const el = document.createElement('div')
          ytHost.current!.appendChild(el)
          yt.current = new window.YT!.Player(el, {
            width: '100%',
            height: '100%',
            videoId: t.yt,
            playerVars: { playsinline: 1, rel: 0, autoplay: 1 },
            events: {
              onReady: () => {
                yt.current?.setVolume(volRef.current * 100)
                resolve()
              },
              onStateChange: (e: { data: number }) => {
                if (e.data === 0) nextRef.current()
                else if (e.data === 1) setPlaying(true)
                else if (e.data === 2) setPlaying(false)
              },
              onError: () => {
                setPerr('Lecture intégrée refusée par le propriétaire de cette vidéo.')
                setPlaying(false)
                setTimeout(() => nextRef.current(), 1500)
              },
            },
          })
        }),
    )
    ytP.current = created
    return created.then(() => true)
  }

  // Start the selected track
  useEffect(() => {
    const t = queue[idx]
    const a = audio.current
    if (!t || !a) return
    let dead = false
    setPerr('')
    setTime(0)
    setDur(t.duration || 0)
    if (obj.current) {
      URL.revokeObjectURL(obj.current)
      obj.current = null
    }
    if (srcOf(t) === 'youtube') {
      a.pause()
      a.removeAttribute('src')
      ensureYT(t)
        .then((fresh) => {
          if (dead) return
          if (!fresh) yt.current?.loadVideoById(t.yt!)
        })
        .catch(() => setPerr('YouTube est inaccessible.'))
    } else {
      yt.current?.pauseVideo()
      ;(async () => {
        let url: string | undefined
        if (srcOf(t) === 'audius') url = streamUrl(t.id)
        else {
          const b = await getBlob(t.id)
          if (dead) return
          if (b) url = obj.current = URL.createObjectURL(b)
          else url = t.url
        }
        if (!url) {
          setPerr('Fichier introuvable sur cet appareil. Connecte-toi à ton compte pour le récupérer.')
          return
        }
        a.src = url
        a.play().catch(() => {})
      })()
    }
    return () => {
      dead = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce])

  // YouTube progress
  useEffect(() => {
    if (!isYT) return
    const iv = setInterval(() => {
      const p = yt.current
      if (!p?.getCurrentTime) return
      setTime(p.getCurrentTime())
      const d = p.getDuration()
      if (d > 0) {
        setDur(d)
        const c = curRef.current
        if (c && !c.duration) updateTrack(c.id, { duration: Math.round(d) })
      }
    }, 500)
    return () => clearInterval(iv)
  }, [isYT])

  useEffect(() => {
    if (audio.current) audio.current.volume = vol
    yt.current?.setVolume(vol * 100)
    localStorage.setItem('sh_vol', String(vol))
  }, [vol])

  useEffect(() => {
    if (!cur || !('mediaSession' in navigator)) return
    const ms = navigator.mediaSession
    ms.metadata = new MediaMetadata({
      title: cur.title,
      artist: cur.artist,
      artwork: cur.cover ? [{ src: cur.cover, sizes: '480x480' }] : [],
    })
    ms.setActionHandler('play', toggle)
    ms.setActionHandler('pause', toggle)
    ms.setActionHandler('nexttrack', next)
    ms.setActionHandler('previoustrack', prev)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur?.id, next, playing])

  const hasNext = idx < queue.length - 1

  const ui = (
    <>
      <audio
        ref={audio}
        onPlay={() => !isYT && setPlaying(true)}
        onPause={() => !isYT && setPlaying(false)}
        onTimeUpdate={(e) => !isYT && setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration
          if (isYT || !isFinite(d)) return
          setDur(d)
          const c = curRef.current
          if (c && !c.duration && srcOf(c) === 'file') updateTrack(c.id, { duration: Math.round(d) })
        }}
        onEnded={next}
        onError={() => {
          if (isYT || !cur) return
          setPerr(srcOf(cur) === 'file' ? 'Format audio non pris en charge par ce navigateur.' : 'Ce morceau ne peut pas être lu.')
          setPlaying(false)
          if (hasNext) setTimeout(next, 1200)
        }}
      />
      <div ref={ytHost} className={isYT ? 'video' : 'video off'} />
      <footer className="bar">
        {perr && <div className="barerr">{perr}</div>}
        <div className="seek">
          <time>{fmt(time)}</time>
          <input
            type="range"
            min={0}
            max={dur || 0}
            step={1}
            value={Math.min(time, dur || 0)}
            disabled={!cur || !isFinite(dur) || !dur}
            aria-label="Position"
            onChange={(e) => seek(Number(e.target.value))}
          />
          <time>{cur ? fmt(dur) : '0:00'}</time>
        </div>
        <div className="barrow">
          <div className="now">
            {cur?.cover && <img src={cur.cover} alt="" />}
            <div className="nt">
              <b>{cur ? cur.title : 'Rien en lecture'}</b>
              <span>{cur ? cur.artist : 'Choisis un morceau'}</span>
            </div>
          </div>
          <div className="ctl">
            <button aria-label="Précédent" onClick={prev} disabled={!cur}>⏮</button>
            <button className="pp" aria-label={playing ? 'Pause' : 'Lecture'} onClick={toggle} disabled={!cur}>{playing ? '⏸' : '▶'}</button>
            <button aria-label="Suivant" onClick={next} disabled={!cur || !hasNext}>⏭</button>
          </div>
          {!IOS && (
            <input
              className="vol"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={vol}
              aria-label="Volume"
              onChange={(e) => setVol(Number(e.target.value))}
            />
          )}
        </div>
      </footer>
    </>
  )

  return { cur, playFrom, ui }
}
