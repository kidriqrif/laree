import type { CSSProperties } from 'react'
import { useLaree } from '../data/store.ts'
import type { AthleteId } from '../domain/types.ts'
import { tabColour } from './people.ts'
import styles from './Avatar.module.css'

/** Only a picture held in the setting itself: an address would tell its owner who looked, and when. */
const PICTURE = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/

/**
 * An athlete's picture, or the first letter of their name. The name always stands beside it. A coach
 * sees the picture they chose, if any; `own` is the athlete's view, which never shows that one.
 */
export function Avatar({ id, name, size = 24, own = false }: { id: AthleteId; name: string; size?: number; own?: boolean }) {
  const photo = useLaree((s) => (own ? '' : s.data.settings['coach']?.photos?.[id]) || s.data.settings[id]?.photo)
  const look = { className: styles.avatar, style: { '--avatar-size': `${size}px`, '--tab': tabColour(id) } as CSSProperties }
  return photo && PICTURE.test(photo) ? (
    <img {...look} src={photo} alt="" />
  ) : (
    <span {...look} aria-hidden="true">
      {[...name][0]}
    </span>
  )
}
