// @vitest-environment happy-dom
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { aiActiveFor } from '../data/selectors.ts'
import PrivacyPage from '../features/shared/privacy/PrivacyPage.tsx'
import { aiStateFor } from './consent.ts'

vi.mock('./offered.ts', () => ({ aiOffered: false }))
vi.mock('../app/mode.ts', () => ({ isLive: true }))

it('without AI in the build, an earlier yes starts nothing, and the privacy page says so', () => {
  const settings = { a1: { aiConsent: true }, coach: { aiConsent: true } } as unknown as Parameters<typeof aiActiveFor>[0]
  expect(aiStateFor(settings, 'a1')).toBe('active')
  expect(aiActiveFor(settings, 'a1')).toBe(false)
  render(<PrivacyPage />)
  expect(screen.getByText(/no AI features yet/)).toBeTruthy()
  expect(screen.queryByText(/Groq|AI requests|AI summaries/)).toBeNull()
  expect(screen.getByText(/Error reports are kept for 30 days/)).toBeTruthy()
})
