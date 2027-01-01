// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Intro } from './Intro.tsx'
import { useAccount } from './account.ts'
import type { Account } from './account.ts'

const person = (role: 'athlete' | 'coach', coach: Account['coach'] = null) =>
  ({ uid: 'u1', email: '', profile: { role }, athletes: [], links: [], coach }) as unknown as Account
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const title = () => screen.getByRole('heading', { level: 1 })

beforeEach(() => useAccount.setState({ intro: true }))
afterEach(cleanup)

it('takes a coach through three screens, with a line to try', () => {
  render(<Intro account={person('coach')} />)
  expect(document.activeElement).toBe(title())
  expect(screen.getByText('Run, 1 h 10 min')).toBeTruthy()
  const line = screen.getByRole('textbox', { name: 'Try writing a session' })
  fireEvent.change(line, { target: { value: 'easy 6km' } })
  expect(screen.getByText('Easy run, 6 km')).toBeTruthy()
  fireEvent.change(line, { target: { value: 'run' } })
  expect(screen.getByText(/Add a time or distance/)).toBeTruthy()
  click('Next')
  expect(document.activeElement).toBe(title())
  click('Next')
  expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull()
  click('Open Laree')
  expect(useAccount.getState().intro).toBe(false)
})

it('speaks of a coach only to an athlete who has one, and can be skipped', () => {
  render(<Intro account={person('athlete')} />)
  for (const next of ['Next', 'Next']) {
    expect(screen.queryByText(/your coach/i)).toBeNull()
    click(next)
  }
  expect(screen.queryByText(/your coach/i)).toBeNull()
  click('Back')
  click('Skip')
  expect(useAccount.getState().intro).toBe(false)
  cleanup()
  render(<Intro account={person('athlete', { display_name: 'Kim' } as unknown as Account['coach'])} />)
  expect(screen.getByText(/your coach’s note/)).toBeTruthy()
})
