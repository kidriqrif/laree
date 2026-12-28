import type { CSSProperties } from 'react'
import { useLaree } from '../data/store.ts'
import type { AthleteId } from '../domain/types.ts'
import styles from './Avatar.module.css'

/** Only a picture held in the setting itself: an address would tell its owner who looked, and when. */
const PICTURE = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/

/** An athlete's picture, or the first letter of their name. The name always stands beside it. */
export function Avatar({ id, name, size = 24 }: { id: AthleteId; name: string; size?: number }) {
  const photo = useLaree((s) => s.data.settings[id]?.photo)
  const look = { className: styles.avatar, style: { '--avatar-size': `${size}px` } as CSSProperties }
  return photo && PICTURE.test(photo) ? (
    <img {...look} src={photo} alt="" />
  ) : (
    <span {...look} aria-hidden="true">
      {name.slice(0, 1)}
    </span>
  )
}
