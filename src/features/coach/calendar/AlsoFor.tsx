import { ATHLETES, groupOf, inGroups } from '../../../app/people.ts'
import type { AthleteId } from '../../../domain/types.ts'
import { Switch } from '../../../ui/form/index.ts'
import styles from './CalendarPage.module.css'

export const namesOf = (ids: readonly AthleteId[]): string =>
  new Intl.ListFormat('en-GB').format(ATHLETES.filter((a) => ids.includes(a.id)).map((a) => a.name))

/** Who else gets a session, for a group that shares one programme. Each of them gets their own copy. */
export function AlsoFor({ label, athleteId, value, onChange }: {
  label: string
  athleteId: AthleteId
  value: readonly AthleteId[]
  onChange: (ids: AthleteId[]) => void
}) {
  const others = ATHLETES.filter((a) => a.id !== athleteId)
  if (others.length === 0) return null
  return (
    <details className={styles.also}>
      <summary>
        {label}: {value.length > 0 ? namesOf(value) : 'nobody else'}
      </summary>
      <div className={styles.alsoList}>
        {inGroups(others).map(({ name, people }) => {
          const ids = people.map((a) => a.id)
          if (!name || !groupOf(ids[0] as AthleteId)) return null
          const rest = value.filter((id) => !ids.includes(id))
          return (
            <Switch
              key={name}
              label={`Everyone in ${name}`}
              isSelected={ids.every((id) => value.includes(id))}
              onChange={(on) => onChange(on ? [...rest, ...ids] : rest)}
            />
          )
        })}
        {others.map((a) => (
          <Switch
            key={a.id}
            label={a.name}
            isSelected={value.includes(a.id)}
            onChange={(on) => onChange(on ? [...value, a.id] : value.filter((id) => id !== a.id))}
          />
        ))}
      </div>
    </details>
  )
}
