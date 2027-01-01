import { useLaree } from '../data/store.ts'
import type { PersonId } from '../domain/types.ts'
import { useMedia } from './useMedia.ts'

/** Whether Laree is dark for this person now, also when they let the device decide. */
export function useDark(owner: PersonId): boolean {
  const theme = useLaree((s) => s.data.settings[owner]?.theme ?? 'light')
  const deviceDark = useMedia('(prefers-color-scheme: dark)')
  return theme === 'dark' || (theme === 'system' && deviceDark)
}
