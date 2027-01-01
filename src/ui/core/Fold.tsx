import type { ReactNode } from 'react'
import { usePhone } from '../../app/useMedia.ts'
import styles from './Fold.module.css'

export interface FoldProps {
  /** The heading's id, which names the section. */
  id: string
  title: ReactNode
  /** The one figure worth seeing while the section is closed. Phones only. */
  note?: ReactNode
  sectionId?: string
  className?: string | undefined
  headClassName?: string | undefined
  /** The children bring their own heading: a wide screen shows them as they are, and a phone hides it under this title. */
  bare?: boolean
  children: ReactNode
}

/** A part of a page: open with a heading on a wide screen, one row that opens on a tap on a phone. */
export function Fold({ id, title, note, sectionId, className, headClassName, bare, children }: FoldProps) {
  const phone = usePhone()
  if (bare && !phone) return children
  const heading = (
    <h2 id={id} tabIndex={-1} className={headClassName}>
      {title}
    </h2>
  )
  if (!phone) {
    return (
      <section id={sectionId} tabIndex={sectionId ? -1 : undefined} className={className} aria-labelledby={id}>
        {heading}
        {children}
      </section>
    )
  }
  return (
    <section id={sectionId} tabIndex={sectionId ? -1 : undefined} className={styles.fold} aria-labelledby={id}>
      <details>
        <summary>
          {heading}
          {note != null ? <span className={styles.note}>{note}</span> : null}
        </summary>
        <div className={[styles.body, bare && styles.bare, className].filter(Boolean).join(' ')}>{children}</div>
      </details>
    </section>
  )
}
