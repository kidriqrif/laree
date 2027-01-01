import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Fold } from './Fold.tsx'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const phone = () => vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))

it('is a plain section on a wide screen and a closed row with its figure on a phone', () => {
  const fold = <Fold id="s" title="Streak" note="3 weeks"><p>Best: 7 weeks</p></Fold>
  const { container, unmount } = render(fold)
  expect(screen.getByRole('region', { name: 'Streak' })).toBeTruthy()
  expect(container.querySelector('details')).toBeNull()
  expect(screen.queryByText('3 weeks')).toBeNull()
  unmount()
  phone()
  render(<Fold id="b" title="Badges" note={0}>None</Fold>)
  expect(screen.getByText('0')).toBeTruthy()
  cleanup()
  const small = render(fold).container
  expect(small.querySelector('details')?.open).toBe(false)
  expect(small.querySelector('summary')?.textContent).toBe('Streak3 weeks')
})

it('leaves a part with its own heading alone on a wide screen', () => {
  const { container } = render(<Fold bare id="s-fold" title="Streak"><section>Own</section></Fold>)
  expect(container.innerHTML).toBe('<section>Own</section>')
})
