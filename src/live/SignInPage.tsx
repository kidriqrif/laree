/* oxlint-disable jsx-a11y/prefer-tag-over-role -- status region for the sent-code note */
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Logo } from '../ui/brand/Logo.tsx'
import { EMAIL, FREE_COACH_ATHLETES, useAccount } from './account.ts'
import { sendCode, signInWithGoogle, verifyCode } from './session.ts'
import styles from './SignInPage.module.css'

const RESEND_AFTER_S = 60
const ERROR_ID = 'sign-in-error'

/** What Laree is, for someone who has not used it yet. Each line says only what the app does today. */
const POINTS: ReadonlyArray<{ title: string; text: string }> = [
  {
    title: 'For athletes',
    text: 'Today’s run, a morning check-in in a few taps, and your watch files (.FIT, .GPX or .TCX) in one place. Rides and swims count as cross-training.',
  },
  {
    title: 'For coaches',
    text: 'Plan each athlete’s weeks and season, and see first who needs your attention.',
  },
  {
    title: 'On your phone',
    text: 'Add Laree to your home screen. It saves without a signal and sends once you are back online.',
  },
]

/**
 * The live app's front page: what Laree is, and sign-in with a 6-digit code sent by email. The code
 * is typed into the app, so it works in an installed PWA.
 */
export function SignInPage() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [busy, setBusy] = useState(false)
  /** A problem with what was typed or sent: shown under the field, which takes the focus. */
  const [error, setError] = useState('')
  /** Progress, such as "the code is on its way". */
  const [note, setNote] = useState('')
  const [wait, setWait] = useState(0)
  const notice = useAccount((s) => s.notice)
  /** Google sends a person who stopped there back with `error` in the address. */
  const [returned] = useState(() => new URLSearchParams(location.search).has('error'))
  const navigate = useNavigate()
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  // The error is in the hash too, where the app would take it for a page.
  useEffect(() => {
    if (!returned) return
    history.replaceState(null, '', location.pathname)
    void navigate('/', { replace: true })
  }, [returned, navigate])

  // A new step puts the focus on its field. The first render leaves it alone: on a phone it would
  // open the keyboard over the page before it has been read.
  const shown = useRef(step)
  useEffect(() => {
    if (shown.current === step) return
    shown.current = step
    field.current?.focus()
  }, [step])

  // Back from Google's page, a browser may show this one as it was left: busy.
  useEffect(() => {
    const shownAgain = () => setBusy(false)
    addEventListener('pageshow', shownAgain)
    return () => removeEventListener('pageshow', shownAgain)
  }, [])

  const fail = (text: string) => {
    setError(text)
    field.current?.focus()
  }

  /** Typing in the field starts a new try: the last error is about what was there before. */
  const edit = (set: (value: string) => void, value: string) => {
    set(value)
    setError('')
  }

  const send = async (e?: FormEvent) => {
    e?.preventDefault()
    const address = email.trim().toLowerCase()
    if (!EMAIL.test(address)) return fail('Enter your email address, like name@example.com.')
    setError('')
    setBusy(true)
    // A note left by the last account (e.g. "your account is deleted") has been read by now.
    useAccount.setState({ notice: null })
    const problem = await sendCode(address)
    setBusy(false)
    if (problem) return fail(`Laree could not send the code: ${problem}. Check the address, or try again in a minute.`)
    setEmail(address)
    setCode('')
    setStep('code')
    setWait(RESEND_AFTER_S)
    setNote(`Check ${address} for a 6-digit code. It works for 10 minutes.`)
  }

  const verify = async (e: FormEvent) => {
    e.preventDefault()
    const token = code.replace(/\D/g, '')
    if (token.length !== 6) return fail('The code has 6 digits. Copy it from the email.')
    setError('')
    setBusy(true)
    const problem = await verifyCode(email, token)
    setBusy(false)
    if (problem) fail('That code did not work. Check it, or send a new one.')
  }

  const google = async () => {
    setError('')
    setBusy(true)
    const problem = await signInWithGoogle()
    // Without a problem the page is on its way to Google.
    if (!problem) return
    setBusy(false)
    setError(`Could not open Google: ${problem}`)
  }

  const restart = () => {
    setStep('email')
    setCode('')
    setError('')
    setNote('')
  }

  const describedBy = error ? ERROR_ID : undefined

  return (
    <div className={styles.page} data-register="athlete">
      <header className={styles.intro}>
        <Logo size={56} title="Laree" />
        <p className={styles.tagline}>Every lane counts.</p>
        <h1 className={styles.headline}>Running plans and check-ins for coaches and their athletes.</h1>
      </header>

      <section className={styles.card} aria-labelledby="sign-in-h">
        <h2 id="sign-in-h" className={styles.cardTitle}>
          {step === 'email' ? 'Sign in or create an account' : 'Enter your code'}
        </h2>
        {/* Always in the page, so a screen reader announces what appears in it. */}
        <p role="status" className={styles.note}>
          {(step === 'code' ? note : '') || notice || (returned ? 'Google did not sign you in. Try again, or use a code.' : '')}
        </p>
        {step === 'email' ? (
          <form className={styles.form} onSubmit={(e) => void send(e)} noValidate>
            <button type="button" className={styles.google} disabled={busy} onClick={() => void google()}>
              <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              Continue with Google
            </button>
            <p className={styles.small}>Or get a code by email:</p>
            <label className={styles.field}>
              <span>Email</span>
              <input
                ref={field}
                type="email"
                name="email"
                autoComplete="email"
                inputMode="email"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={email}
                aria-invalid={error ? true : undefined}
                aria-describedby={describedBy}
                onChange={(e) => edit(setEmail, e.target.value)}
              />
            </label>
            {error ? (
              <p id={ERROR_ID} className={styles.error}>
                {error}
              </p>
            ) : null}
            <button type="submit" className={styles.primary} disabled={busy}>
              {busy ? <span className={styles.spinner} aria-hidden="true" /> : null}
              {busy ? 'Sending…' : 'Send sign-in code'}
            </button>
            <p className={styles.small}>
              New to <span translate="no">Laree</span>? Either way creates your account. There is no password to
              remember.
            </p>
          </form>
        ) : (
          <form className={styles.form} onSubmit={(e) => void verify(e)} noValidate>
            <label className={styles.field}>
              <span>6-digit code</span>
              <input
                ref={field}
                type="text"
                name="code"
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                spellCheck={false}
                required
                className={styles.code}
                value={code}
                aria-invalid={error ? true : undefined}
                aria-describedby={describedBy}
                onChange={(e) => edit(setCode, e.target.value)}
              />
            </label>
            {error ? (
              <p id={ERROR_ID} className={styles.error}>
                {error}
              </p>
            ) : null}
            <button type="submit" className={styles.primary} disabled={busy}>
              {busy ? <span className={styles.spinner} aria-hidden="true" /> : null}
              {busy ? 'Checking…' : 'Sign in'}
            </button>
            <div className={styles.row}>
              <button type="button" className={styles.link} disabled={busy || wait > 0} onClick={() => void send()}>
                {wait > 0 ? `Send a new code in ${wait} s` : 'Send a new code'}
              </button>
              <button type="button" className={styles.link} disabled={busy} onClick={restart}>
                Use a different email
              </button>
            </div>
          </form>
        )}
      </section>

      <ul className={styles.points} aria-label="What Laree does">
        {POINTS.map((p) => (
          <li key={p.title} className={styles.point}>
            <strong>{p.title}</strong>
            <span>{p.text}</span>
          </li>
        ))}
      </ul>

      <footer className={styles.footer}>
        <p>Free to start. On the free plan a coach has room for {FREE_COACH_ATHLETES}&nbsp;athletes.</p>
        <Link to="/privacy">How Laree uses your data</Link>
      </footer>
    </div>
  )
}
