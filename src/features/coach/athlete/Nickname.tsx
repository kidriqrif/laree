/* oxlint-disable jsx-a11y/no-autofocus -- focus follows the button into the form it opens, and back */
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useLaree } from '../../../data/store.ts'
import type { AthleteId } from '../../../domain/types.ts'
import { Button } from '../../../ui/core/index.ts'
import { TextField } from '../../../ui/form/index.ts'
import styles from './AthletePage.module.css'

/** The coach's own name for an athlete, kept in the coach's settings. Empty goes back to the real one. */
export function Nickname({ athleteId }: { athleteId: AthleteId }) {
  const saved = useLaree((s) => s.data.settings['coach']?.nicknames)
  const setSettings = useLaree((s) => s.setSettings)
  const [draft, setDraft] = useState<string | null>(null)
  // After the form closes, focus goes back to the button that opened it.
  const [closed, setClosed] = useState(false)
  const close = () => {
    setDraft(null)
    setClosed(true)
  }

  if (draft === null) {
    return (
      <Button variant="quiet" autoFocus={closed} onPress={() => setDraft(saved?.[athleteId] ?? '')}>
        {saved?.[athleteId] ? 'Change nickname' : 'Add nickname'}
      </Button>
    )
  }
  const save = (e: FormEvent) => {
    e.preventDefault()
    const { [athleteId]: _old, ...rest } = saved ?? {}
    const name = draft.trim()
    setSettings('coach', { nicknames: name ? { ...rest, [athleteId]: name } : rest })
    close()
  }
  return (
    <form className={styles.nickname} onSubmit={save}>
      <TextField
        label="Nickname"
        hint="Only you see it. Leave it empty to use their own name."
        maxLength={40}
        autoFocus
        value={draft}
        onChange={setDraft}
      />
      <Button type="submit" variant="primary">
        Save
      </Button>
      <Button variant="quiet" onPress={close}>
        Cancel
      </Button>
    </form>
  )
}
