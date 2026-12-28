import { useEffect, useState } from 'react'
import { Button, Card } from '../ui/core/index.ts'
import { SegmentedControl, Select } from '../ui/form/index.ts'
import styles from '../features/athlete/me/MePage.module.css'
import { useAccount } from './account.ts'
import { deviceSubscription, loadReminders, NO_REMINDERS, saveReminders } from './reminders.ts'
import type { Reminders } from './reminders.ts'

const CHANNELS = [
  { id: 'off', label: 'Off' },
  { id: 'push', label: 'Notification' },
  { id: 'email', label: 'Email' },
  { id: 'both', label: 'Both' },
]
const channelOf = (r: Reminders): string => (r.push ? (r.email ? 'both' : 'push') : r.email ? 'email' : 'off')

// 5 am to 9 pm, the hours the database accepts.
const TIMES = Array.from({ length: 17 }, (_, i) => {
  const h = i + 5
  return { id: `${String(h).padStart(2, '0')}:00`, label: `${h % 12 || 12}:00 ${h < 12 ? 'am' : 'pm'}` }
})

/** Reminders, in Me. Live app only: the demo has no server to send them. */
export default function RemindersPanel() {
  const uid = useAccount((s) => s.account?.uid)
  const [saved, setSaved] = useState<Reminders | null>(null)
  const [here, setHere] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')

  useEffect(() => {
    if (!uid) return
    let gone = false
    Promise.all([loadReminders(uid), deviceSubscription()]).then(
      ([r, sub]) => {
        if (gone) return
        setSaved(r ?? NO_REMINDERS)
        setHere(sub !== null)
      },
      () => {
        if (!gone) setError('Your reminders could not be loaded. Check your connection and open this page again.')
      },
    )
    return () => {
      gone = true
    }
  }, [uid])

  if (!uid) return null

  const save = async (next: Reminders, onThisDevice: boolean) => {
    setBusy(true)
    setNote('')
    setError('')
    const problem = await saveReminders(uid, next, onThisDevice)
    if (problem) setError(problem)
    else {
      setSaved(next)
      setNote('Saved.')
      if (onThisDevice) setHere(next.push)
    }
    setBusy(false)
  }

  const choose = (id: string) => {
    const push = id === 'push' || id === 'both'
    // Turning push on starts with this device. A change that leaves it on leaves the devices as they are.
    if (saved) void save({ ...saved, push, email: id === 'email' || id === 'both' }, push && !saved.push)
  }

  return (
    <section id="me-reminders" tabIndex={-1} className={styles.section} aria-labelledby="me-reminders-h">
      <h2 id="me-reminders-h" className={styles.h}>
        Reminders
      </h2>
      <Card>
        <div className={styles.list}>
          <p className={styles.sub}>
            Once a day, when a planned session is not logged yet. None on rest days, or on a day you say you are ill or
            injured.
          </p>
          <SegmentedControl
            label="Remind me by"
            options={CHANNELS}
            value={channelOf(saved ?? NO_REMINDERS)}
            onChange={choose}
            isDisabled={!saved || busy}
            hint="A reminder names the sport and the length only. Emails go through Gmail."
            error={error}
          />
          {saved?.push || saved?.email ? (
            <Select
              label="Time"
              options={TIMES}
              value={saved.sendAt}
              onChange={(sendAt) => void save({ ...saved, sendAt }, false)}
              isDisabled={busy}
              hint="In this device's time zone."
            />
          ) : null}
          {saved?.push && !here ? (
            <div className={styles.row}>
              <span>Notifications are off on this device.</span>
              <Button onPress={() => void save(saved, true)} isDisabled={busy}>
                Turn on here
              </Button>
            </div>
          ) : null}
          <output className={styles.note}>{note}</output>
        </div>
      </Card>
    </section>
  )
}
