import { useState } from 'react'
import { signIn, signUp, confirm, resend, AUTH_ENABLED, type AuthUser } from '../lib/auth'
import { Icon } from './ui'

type Step = 'signin' | 'signup' | 'confirm'

export default function AuthSheet({ onClose, onUser }: { onClose: () => void; onUser: (u: AuthUser) => void }) {
  const [step, setStep] = useState<Step>('signin')
  const [email, setEmail] = useState(''), [pw, setPw] = useState(''), [phone, setPhone] = useState(''), [name, setName] = useState(''), [code, setCode] = useState('')
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [msg, setMsg] = useState('')

  const run = async (f: () => Promise<void>) => { setErr(''); setBusy(true); try { await f() } catch (e: any) { setErr(e?.message || String(e)) } finally { setBusy(false) } }
  const doSignIn = () => run(async () => {
    try { onUser(await signIn(email, pw)) } catch (e: any) {
      if (e?.code === 'UserNotConfirmedException') { setStep('confirm'); setMsg('Enter the code we emailed you.') } else throw e
    }
  })
  const doSignUp = () => run(async () => {
    if (phone && !/^\+\d{8,15}$/.test(phone.replace(/[\s-]/g, ''))) throw new Error('Mobile must include country code, e.g. +919876543210 (or leave it empty)')
    await signUp(email, pw, phone, name); setStep('confirm'); setMsg(`We emailed a 6-digit code to ${email}.`)
  })
  const doConfirm = () => run(async () => { await confirm(email, code); onUser(await signIn(email, pw)) })

  return (
    <div className="onb" role="dialog" aria-modal="true" onClick={e => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div className="onb-card explore">
        <div className="sheet-head"><div><h2>{step === 'signup' ? 'Create your SunSpot account' : step === 'confirm' ? 'Check your email' : 'Sign in'}</h2>
          <small>Optional. Syncs your sun log and daily goal across devices (Amazon Cognito + DynamoDB). SunSpot works without an account.</small></div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
        {!AUTH_ENABLED && <p className="err-text">Sign-in isn't set up on this deployment yet. Your data stays on this phone for now.</p>}

        {step !== 'confirm' && <form className="auth" onSubmit={e => { e.preventDefault(); step === 'signin' ? doSignIn() : doSignUp() }}>
          <label>Email<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" /></label>
          <label>Password<input type="password" autoComplete={step === 'signin' ? 'current-password' : 'new-password'} required minLength={8} value={pw} onChange={e => setPw(e.target.value)} placeholder="8+ characters, a number" /></label>
          {step === 'signup' && <>
            <label>Name <small>(optional)</small><input value={name} onChange={e => setName(e.target.value)} autoComplete="name" /></label>
            <label>Mobile <small>(optional, with country code)</small><input type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+91 98765 43210" autoComplete="tel" /></label>
          </>}
          <button className="btn sun" disabled={busy || !AUTH_ENABLED}>{busy ? 'Please wait…' : step === 'signin' ? 'Sign in' : 'Create account'}</button>
          <button type="button" className="link" onClick={() => { setErr(''); setStep(step === 'signin' ? 'signup' : 'signin') }}>{step === 'signin' ? 'New here? Create an account' : 'Have an account? Sign in'}</button>
        </form>}

        {step === 'confirm' && <form className="auth" onSubmit={e => { e.preventDefault(); doConfirm() }}>
          <p className="note">{msg}</p>
          <label>Code<input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value)} placeholder="123456" /></label>
          {!pw && <label>Password<input type="password" value={pw} onChange={e => setPw(e.target.value)} /></label>}
          <button className="btn sun" disabled={busy || code.length < 6}>{busy ? 'Checking…' : 'Confirm'}</button>
          <button type="button" className="link" onClick={() => run(async () => { await resend(email); setMsg('New code sent.') })}>Resend code</button>
        </form>}

        {err && <p className="err-text">{err}</p>}
        <small className="muted">We store only your email (and mobile if you add it) to sign you in. You can delete your account and synced data anytime from the Me tab.</small>
      </div>
    </div>
  )
}
