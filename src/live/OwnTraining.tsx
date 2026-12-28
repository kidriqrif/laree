/* oxlint-disable jsx-a11y/prefer-tag-over-role -- status region for the saving message */
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router'
import { CONSENT_VERSION, useAccount } from './account.ts'
import type { Account } from './account.ts'
import { HEALTH_CONSENT } from './consentText.ts'
import { pendingWrites, refreshAccount, supabase, syncNow } from './session.ts'
import styles from './live.module.css'

/** A coach's own training. Coaches are not asked about health data when they join, so they agree here first. */
export function OwnTraining({ account }: { account: Account }) {
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')

  const answer = async (granted: boolean) => {
    setBusy(true)
    const { error } = await supabase()
      .from('consents')
      .insert({ user_id: account.uid, purpose: 'health_data', granted, text_version: CONSENT_VERSION })
    if (!error) await refreshAccount()
    setBusy(false)
    if (error) setNote(`Could not save: ${error.message}`)
    else setNote((useAccount.getState().account?.trains === true) === granted ? '' : 'Saved. Open Laree again when you are online.')
  }

  const stop = async () => {
    if (!globalThis.confirm('Stop logging your own training? Laree keeps nothing new. What you logged stays until you delete your account.')) return
    // What is still waiting could not be sent afterwards, and reminders would go on.
    await syncNow()
    if (pendingWrites() > 0) return setNote('Some of your changes have not been sent yet. Stop once they are saved.')
    const { error } = await supabase().from('reminders').update({ push: false, email: false }).eq('user_id', account.uid)
    if (error) return setNote(`Could not save: ${error.message}`)
    await answer(false)
  }

  if (account.trains) {
    return (
      <>
        <p>
          You log your own training too. <Link to="/athlete/today">Open my training</Link>
        </p>
        <button type="button" className={styles.link} disabled={busy} onClick={() => void stop()}>
          Stop logging my training
        </button>
        <p role="status" className={styles.message}>
          {note}
        </p>
      </>
    )
  }
  const start = async (e: FormEvent) => {
    e.preventDefault()
    if (!agreed) return setNote('Laree needs this agreement to keep your training.')
    await answer(true)
  }
  return (
    <form className={styles.form} onSubmit={(e) => void start(e)} noValidate>
      <h3>Log your own training</h3>
      <p className={styles.small}>
        Get the athlete pages for yourself, beside your team. It takes no place on your plan, and your athletes do not see it.
      </p>
      <label className={styles.check}>
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>{HEALTH_CONSENT}</span>
      </label>
      <button type="submit" className={styles.primary} disabled={busy}>
        {busy ? 'Saving…' : 'Start logging'}
      </button>
      <p role="status" className={styles.message}>
        {note}
      </p>
    </form>
  )
}
