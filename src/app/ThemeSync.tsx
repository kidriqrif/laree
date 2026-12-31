import { useLayoutEffect } from 'react'
import { useLaree } from '../data/store.ts'
import { useViewer, viewerChoice } from './viewer.ts'

/**
 * Applies the saved theme of whoever is viewing to the document, on every screen and from the first
 * paint. Settings are one per person, so switching viewer can switch the theme. Renders nothing.
 */
export function ThemeSync() {
  const owner = useViewer(viewerChoice)
  const theme = useLaree((s) => s.data.settings[owner]?.theme ?? 'light')

  useLayoutEffect(() => {
    const root = document.documentElement
    if (theme === 'system') root.removeAttribute('data-theme')
    else root.setAttribute('data-theme', theme)
    // The phone's browser bar takes the page's colour, also when the device changes theme with Laree open.
    const paintBar = () => {
      const page = getComputedStyle(root).getPropertyValue('--color-bg').trim()
      if (page) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', page)
    }
    paintBar()
    const device = window.matchMedia?.('(prefers-color-scheme: dark)')
    device?.addEventListener('change', paintBar)
    return () => device?.removeEventListener('change', paintBar)
  }, [theme])

  return null
}
