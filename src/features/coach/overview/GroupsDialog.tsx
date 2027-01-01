import { useState } from 'react'
import type { FormEvent } from 'react'
import { groupNames, groupOf, TEAM } from '../../../app/people.ts'
import type { AthleteId } from '../../../app/people.ts'
import { useLaree } from '../../../data/store.ts'
import { Button } from '../../../ui/core/index.ts'
import { Switch, TextField } from '../../../ui/form/index.ts'
import { Dialog, showUndoToast } from '../../../ui/overlay/index.ts'
import styles from './GroupsDialog.module.css'

const membersOf = (group: string) => TEAM.filter((a) => groupOf(a.id) === group)

/** Make, change and delete the coach's groups. A group is the athletes who carry its name, so it lasts as long as it has any. */
export function GroupsDialog({ onClose }: { onClose: () => void }) {
  const saved = useLaree((s) => s.data.settings['coach']?.groups)
  const setSettings = useLaree((s) => s.setSettings)
  const names = groupNames()
  // The group being changed, '' for a new one, null for the list.
  const [editing, setEditing] = useState<string | null>(names.length === 0 ? '' : null)
  const [name, setName] = useState('')
  const [ids, setIds] = useState<AthleteId[]>([])
  const [tried, setTried] = useState(false)

  const edit = (group: string) => {
    setEditing(group)
    setName(group)
    setIds(group ? membersOf(group).map((a) => a.id) : [])
    setTried(false)
  }

  const wanted = name.trim()
  // The lists head everyone else with "No group".
  const taken = [...names, 'No group'].find((n) => n !== editing && n.toLowerCase() === wanted.toLowerCase())
  const nameError = !wanted ? 'Give the group a name.' : taken ? `You already have a group called ${taken}.` : undefined

  const without = (group: string) => Object.fromEntries(Object.entries(saved ?? {}).filter(([, g]) => g !== group))
  const save = (e: FormEvent) => {
    e.preventDefault()
    setTried(true)
    if (nameError || ids.length === 0 || editing === null) return
    setSettings('coach', { groups: { ...without(editing), ...Object.fromEntries(ids.map((id) => [id, wanted])) } })
    setEditing(null)
  }
  const remove = (group: string) => {
    const was = membersOf(group).map((a) => [a.id, group])
    setSettings('coach', { groups: without(group) })
    showUndoToast(`Deleted the group ${group}.`, () => {
      const now = useLaree.getState().data.settings['coach']?.groups
      // Anyone put in another group since then stays there.
      setSettings('coach', { groups: { ...Object.fromEntries(was), ...now } })
    })
    if (names.length === 1) onClose()
    else setEditing(null)
  }

  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} title={editing === null ? 'Groups' : editing ? `Change ${editing}` : 'New group'}>
      {editing === null ? (
        <div className={styles.stack}>
          <ul className={styles.list} aria-label="Groups">
            {names.map((g) => (
              <li key={g} className={styles.row}>
                <span>
                  <strong>{g}</strong>
                  <span className={styles.members}>{new Intl.ListFormat('en-GB').format(membersOf(g).map((a) => a.name))}</span>
                </span>
                <Button variant="secondary" aria-label={`Change ${g}`} onPress={() => edit(g)}>
                  Change
                </Button>
              </li>
            ))}
          </ul>
          <Button variant="primary" onPress={() => edit('')}>
            New group
          </Button>
        </div>
      ) : (
        <form className={styles.stack} onSubmit={save}>
          <TextField
            label="Name"
            hint="Only you see it."
            maxLength={40}
            value={name}
            onChange={setName}
            {...(tried && nameError ? { error: nameError } : {})}
          />
          <fieldset className={styles.who}>
            <legend>Who is in it</legend>
            {TEAM.map((a) => {
              const other = groupOf(a.id)
              return (
                <Switch
                  key={a.id}
                  label={other && other !== editing ? `${a.name} (now in ${other})` : a.name}
                  isSelected={ids.includes(a.id)}
                  onChange={(on) => setIds(on ? [...ids, a.id] : ids.filter((id) => id !== a.id))}
                />
              )
            })}
            {tried && ids.length === 0 ? (
              <p className={styles.error} role="alert">
                Choose at least one athlete.
              </p>
            ) : null}
          </fieldset>
          <div className={styles.actions}>
            <Button type="submit" variant="primary">
              Save
            </Button>
            <Button variant="quiet" onPress={() => (names.length === 0 ? onClose() : setEditing(null))}>
              Cancel
            </Button>
            {editing ? (
              <Button variant="quiet" className={styles.delete} onPress={() => remove(editing)}>
                Delete group
              </Button>
            ) : null}
          </div>
        </form>
      )}
    </Dialog>
  )
}
