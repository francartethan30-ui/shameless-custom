import { useRef, useState } from 'react'
import { PRESETS, clearBg, resetTheme, setBgFile, setTheme, useBgUrl, useTheme, type Theme } from './theme'

export function Background() {
  const t = useTheme()
  const url = useBgUrl()
  if (!url) return null
  const m = t.bg.match(/\w\w/g)!.map((h) => parseInt(h, 16))
  return (
    <>
      <div className="bgimg" style={{ backgroundImage: `url("${url}")`, filter: t.blur ? `blur(${t.blur}px)` : undefined }} />
      <div className="bgdim" style={{ background: `rgba(${m[0]},${m[1]},${m[2]},${t.dim / 100})` }} />
    </>
  )
}

const COLORS: [keyof Pick<Theme, 'bg' | 'panel' | 'fg' | 'ac'>, string][] = [
  ['bg', 'Fond'],
  ['panel', 'Panneaux'],
  ['fg', 'Texte'],
  ['ac', 'Accent'],
]

const SLIDERS: [keyof Pick<Theme, 'dim' | 'blur' | 'op' | 'fs'>, string, number, number, string][] = [
  ['dim', 'Assombrir l’image', 0, 90, '%'],
  ['blur', 'Flou de l’image', 0, 20, 'px'],
  ['op', 'Opacité des panneaux', 30, 100, '%'],
  ['fs', 'Taille du texte', 80, 130, '%'],
]

export function ThemePanel({ onClose }: { onClose: () => void }) {
  const t = useTheme()
  const file = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')

  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Apparence">
        <b>Apparence</b>

        <span className="mut">Thèmes</span>
        <div className="chips">
          {PRESETS.map((p) => (
            <button key={p.name} onClick={() => setTheme(p.v)}>
              <i className="dot" style={{ background: p.v.ac }} /> {p.name}
            </button>
          ))}
        </div>

        <span className="mut">Couleurs</span>
        <div className="colors">
          {COLORS.map(([k, label]) => (
            <label key={k}>
              <input type="color" value={t[k]} onChange={(e) => setTheme({ [k]: e.target.value })} />
              {label}
            </label>
          ))}
        </div>

        <span className="mut">Image ou GIF d’arrière-plan</span>
        <input
          ref={file}
          type="file"
          hidden
          accept="image/*,.gif,.webp,.avif"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            if (!f.type.startsWith('image/')) return setMsg('Ce fichier n’est pas une image.')
            try {
              await setBgFile(f)
              setMsg('')
            } catch {
              setMsg('Impossible d’enregistrer cette image.')
            }
          }}
        />
        <div className="chips">
          <button onClick={() => file.current?.click()}>Choisir un fichier</button>
          {(t.hasFile || t.bgUrl) && <button onClick={clearBg}>Retirer l’image</button>}
        </div>
        <input
          placeholder="…ou coller l’adresse d’une image / d’un GIF"
          inputMode="url"
          value={t.hasFile ? '' : t.bgUrl}
          disabled={t.hasFile}
          onChange={(e) => setTheme({ bgUrl: e.target.value.trim() })}
          aria-label="Adresse de l’image"
        />
        {msg && <span className="errtxt">{msg}</span>}

        {SLIDERS.map(([k, label, min, max, unit]) => (
          <label key={k} className="sl">
            <span>
              {label} <em>{t[k]}{unit}</em>
            </span>
            <input type="range" min={min} max={max} value={t[k]} onChange={(e) => setTheme({ [k]: Number(e.target.value) })} />
          </label>
        ))}

        <button className="danger" onClick={resetTheme}>Tout réinitialiser</button>
      </div>
    </div>
  )
}
