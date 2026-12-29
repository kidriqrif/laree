// @vitest-environment happy-dom
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ConsentCopy } from './ConsentCopy.tsx'

vi.mock('../app/mode.ts', () => ({ isLive: true }))

it('tells a live athlete that health data leaves the device, and never calls it simulated', () => {
  render(<ConsentCopy audience="athlete" />)
  expect(screen.getByText(/It holds health data/)).toBeTruthy()
  expect(screen.getByText(/OpenRouter, Groq or Google/)).toBeTruthy()
  expect(screen.queryByText(/simulated|prototype|Nothing leaves/i)).toBeNull()
})
