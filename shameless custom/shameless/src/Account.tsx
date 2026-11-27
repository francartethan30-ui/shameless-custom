import { useState } from 'react'
import { errText, signIn, signOut, signUp, useCloud } from './cloud'

type Cloud = ReturnType<typeof useCloud>

export function Account({ cloud, onClose }: { cloud: Cloud; onClose: () => void }) {
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const status = cloud.busy
    ? 'Synchronisation…'
    : cloud.msg || (cloud.last ? `Synchronisé à ${new Date(cloud.last).toLocaleTimeString()}` : '')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    setBusy(true)
    try {
      const r = await (mode === 'in' ? signIn(email.trim(), pw) : signUp(email.trim(), pw))
      if (r.error) setErr(r.error.message)
      else if (!r.data.session) setErr('Compte créé. Confirme ton adresse e-mail, puis connecte-toi.')
      else onClose()
    } catch (x) {
      setErr(errText(x))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Compte">
        {cloud.user ? (
          <>
            <b>Compte : {cloud.user.email}</b>
            <span className="mut">Ta bibliothèque, tes playlists et tes fichiers sont synchronisés entre tes appareils.</span>
            {status && <span className={cloud.msg ? 'errtxt' : 'mut'}>{status}</span>}
            <button onClick={() => void cloud.sync()} disabled={cloud.busy}>Synchroniser maintenant</button>
            <button onClick={() => signOut().then(onClose)}>Se déconnecter</button>
          </>
        ) : (
          <form className="acc" onSubmit={submit}>
            <b>{mode === 'in' ? 'Connexion' : 'Créer un compte'}</b>
            <span className="mut">Optionnel : pour synchroniser et partager tes musiques.</span>
            <input type="email" required placeholder="E-mail" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <input
              type="password"
              required
              minLength={6}
              placeholder="Mot de passe (6 caractères min.)"
              autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
              value={pw}
              onChange={(e) => setPw(e.target.value)}
            />
            {err && <div className="err">{err}</div>}
            <button className="primary" disabled={busy}>{mode === 'in' ? 'Se connecter' : 'Créer le compte'}</button>
            <button type="button" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
              {mode === 'in' ? 'Pas de compte ? Créer un compte' : 'J’ai déjà un compte'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
