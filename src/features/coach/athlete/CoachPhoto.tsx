import { useLaree } from '../../../data/store.ts'
import type { AthleteId } from '../../../domain/types.ts'
import { PhotoButtons } from '../../shared/photo/PhotoButtons.tsx'

/**
 * shortcut: the database keeps at most 256 KB of settings per person, room for about 50 pictures.
 * Give each picture a record of its own when a coach needs more.
 */
const ROOM = 240_000

/** The coach's own picture of an athlete, kept in the coach's settings. Without one, the athlete's shows. */
export function CoachPhoto({ athleteId }: { athleteId: AthleteId }) {
  const photos = useLaree((s) => s.data.settings['coach']?.photos)
  const setSettings = useLaree((s) => s.setSettings)

  const save = (photo: string): string | void => {
    const { [athleteId]: _old, ...rest } = useLaree.getState().data.settings['coach']?.photos ?? {}
    const next = photo ? { ...rest, [athleteId]: photo } : rest
    if (photo && JSON.stringify(next).length > ROOM) return 'There is no room for more photos. Remove another one first.'
    setSettings('coach', { photos: next })
  }
  return <PhotoButtons photo={photos?.[athleteId]} onChange={save} />
}
