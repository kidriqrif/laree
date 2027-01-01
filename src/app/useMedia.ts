import { useCallback, useSyncExternalStore } from 'react'

/** Whether a media query matches now. False where there is no matchMedia, as in the tests. */
export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (changed: () => void) => {
      const list = window.matchMedia?.(query)
      list?.addEventListener('change', changed)
      return () => list?.removeEventListener('change', changed)
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => window.matchMedia?.(query).matches ?? false)
}

/** A phone held upright: the long parts of a page start folded. */
export const usePhone = (): boolean => useMedia('(max-width: 639px)')
