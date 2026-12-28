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

  // The controls stay enabled while saving: a disabled one would lose the keyboard's place.
  const save = async (change: Partial<Reminders>, onThisDevice: boolean) => {
    if (busy) return
    setBusy(true)
    setNote('Saving…')
    setError('')
    const result = await saveReminders(uid, change, onThisDevice)
    if (typeof result === 'string') setError(result)
    else {
      setSaved(result)
      if (onThisDevice) setHere(true)
    }
    setNote(typeof result === 'string' ? '' : 'Saved.')
    setBusy(false)
  }

  const choose = (id: string) => {
    const push = id === 'push' || id === 'both'
    // Turning push on starts with this device. A change that leaves it on leaves the devices as they are.
    if (saved) void save({ push, email: id === 'email' || id === 'both' }, push && !saved.push)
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
            isDisabled={!saved}
            hint="A reminder names the sport and the length, and says if you have not checked in yet. Emails go through Gmail."
            error={error}
          />
          {saved?.push || saved?.email ? (
            <Select
              label="Time"
              options={TIMES}
              value={saved.sendAt}
              onChange={(sendAt) => void save({ sendAt }, false)}
              hint="In this device's time zone."
            />
          ) : null}
          {saved?.push && !here ? (
            <div className={styles.row}>
              <span>Notifications are off on this device.</span>
              <Button
                onPress={() =>
                  // The button goes once it has worked, so the focus moves to the section.
                  void save({ push: true }, true).then(() => document.getElementById('me-reminders')?.focus())
                }
              >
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
