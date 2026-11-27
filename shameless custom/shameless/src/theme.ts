import { useSyncExternalStore } from 'react'
import { del, get, set } from 'idb-keyval'

export type Theme = {
  bg: string
  panel: string
  fg: string
  ac: string
  dim: number // 0-90 % overlay over the background image
  blur: number // 0-20 px
  op: number // 30-100 % panel opacity
  fs: number // 80-130 % text size
  bgUrl: string // image/GIF address (optional)
  hasFile: boolean // image/GIF imported from the device
}

export const DEFAULT: Theme = {
  bg: '#0b0b0f', panel: '#15151c', fg: '#f2f2f5', ac: '#a78bfa',
  dim: 35, blur: 0, op: 85, fs: 100, bgUrl: '', hasFile: false,
}

export const PRESETS: { name: string; v: Pick<Theme, 'bg' | 'panel' | 'fg' | 'ac'> }[] = [
  { name: 'Sombre', v: { bg: '#0b0b0f', panel: '#15151c', fg: '#f2f2f5', ac: '#a78bfa' } },
  { name: 'Minuit', v: { bg: '#0a1020', panel: '#121b33', fg: '#e8eefc', ac: '#4da3ff' } },
  { name: 'Néon', v: { bg: '#10050f', panel: '#220a20', fg: '#ffeefb', ac: '#ff3da6' } },
  { name: 'Forêt', v: { bg: '#07110c', panel: '#10201a', fg: '#e9f5ee', ac: '#3ddc84' } },
  { name: 'Clair', v: { bg: '#f4f4f7', panel: '#ffffff', fg: '#16161d', ac: '#6d4aff' } },
]

const KEY = 'sh_theme'
let theme: Theme = load()
let fileUrl = ''
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

function load(): Theme {
  try {
    return { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
  } catch {
    return DEFAULT
  }
}

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0)

function apply(t: Theme) {
  const root = document.documentElement
  const s = root.style
  const [pr, pg, pb] = rgb(t.panel)
  const [br, bgc, bb] = rgb(t.bg)
  const [ar, ag, ab] = rgb(t.ac)
  s.setProperty('--bg', t.bg)
  s.setProperty('--bgsoft', `rgba(${br},${bgc},${bb},.8)`)
  s.setProperty('--panel', `rgba(${pr},${pg},${pb},${t.op / 100})`)
  s.setProperty('--panel-solid', t.panel)
  s.setProperty('--fg', t.fg)
  s.setProperty('--ac', t.ac)
  s.setProperty('--acfg', (ar * 299 + ag * 587 + ab * 114) / 1000 > 150 ? '#000' : '#fff')
  s.fontSize = `${t.fs}%`
  root.style.colorScheme = (br * 299 + bgc * 587 + bb * 114) / 1000 > 150 ? 'light' : 'dark'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.bg)
}

export function initTheme() {
  apply(theme)
  if (theme.hasFile)
    get<Blob>('bg')
      .then((b) => {
        if (b) {
          fileUrl = URL.createObjectURL(b)
          emit()
        }
      })
      .catch(() => {})
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(theme))
  } catch {
    /* ignore */
  }
  apply(theme)
  emit()
}

export const setTheme = (patch: Partial<Theme>) => {
  theme = { ...theme, ...patch }
  save()
}

export async function setBgFile(f: File) {
  await set('bg', f)
  if (fileUrl) URL.revokeObjectURL(fileUrl)
  fileUrl = URL.createObjectURL(f)
  theme = { ...theme, hasFile: true, bgUrl: '' }
  save()
}

export function clearBg() {
  del('bg').catch(() => {})
  if (fileUrl) URL.revokeObjectURL(fileUrl)
  fileUrl = ''
  theme = { ...theme, hasFile: false, bgUrl: '' }
  save()
}

export function resetTheme() {
  clearBg()
  theme = DEFAULT
  save()
}

const sub = (cb: () => void) => {
  subs.add(cb)
  return () => {
    subs.delete(cb)
  }
}
export const useTheme = () => useSyncExternalStore(sub, () => theme)
export const useBgUrl = () => useSyncExternalStore(sub, () => (theme.hasFile ? fileUrl : theme.bgUrl))
