import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useLaree } from '../../../data/store.ts'
import { PhotoField } from './PhotoField.tsx'

const SMALL = 'data:image/jpeg;base64,AAAA'
const drawn = vi.fn<(...args: unknown[]) => void>()

beforeEach(() => {
  useLaree.getState().reset()
  drawn.mockReset()
  vi.stubGlobal('createImageBitmap', async (file: File) => {
    if (file.type !== 'image/png') throw new Error('not a picture')
    return { width: 400, height: 200, close: () => undefined }
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect: () => undefined, drawImage: drawn } as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(SMALL)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('keeps the middle of the picture, small, and removes it again', async () => {
  render(<PhotoField athleteId="amir" name="Amir" />)
  const saved = () => useLaree.getState().data.settings['amir']?.photo
  const pick = (type: string) => fireEvent.change(screen.getByLabelText('Photo'), { target: { files: [new File(['x'], 'x', { type })] } })

  pick('image/png')
  await waitFor(() => expect(saved()).toBe(SMALL))
  expect(drawn.mock.calls[0]?.slice(1)).toEqual([100, 0, 200, 200, 0, 0, 128, 128])

  pick('text/plain')
  expect((await screen.findByRole('alert')).textContent).toMatch(/could not be opened/)
  expect(saved()).toBe(SMALL)

  fireEvent.click(screen.getByRole('button', { name: 'Remove photo' }))
  await waitFor(() => expect(saved()).toBe(''))
  expect(screen.getByRole('button', { name: 'Add a photo' })).toBeTruthy()
})
