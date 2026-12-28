import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PhotoButtons } from './PhotoButtons.tsx'

const SMALL = 'data:image/jpeg;base64,AAAA'
const drawn = vi.fn<(...args: unknown[]) => void>()

beforeEach(() => {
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

it('hands over the middle of the picture, small, and takes it away again', async () => {
  const onChange = vi.fn<(photo: string) => string | void>()
  render(<PhotoButtons photo={SMALL} onChange={onChange} />)
  const pick = (type: string) => fireEvent.change(screen.getByLabelText('Photo'), { target: { files: [new File(['x'], 'x', { type })] } })

  pick('image/png')
  await waitFor(() => expect(onChange).toHaveBeenCalledWith(SMALL))
  expect(drawn.mock.calls[0]?.slice(1)).toEqual([100, 0, 200, 200, 0, 0, 96, 96])

  pick('text/plain')
  expect((await screen.findByRole('alert')).textContent).toMatch(/could not be opened/)
  expect(onChange).toHaveBeenCalledTimes(1)

  fireEvent.click(screen.getByRole('button', { name: 'Remove photo' }))
  expect(onChange).toHaveBeenLastCalledWith('')

  onChange.mockReturnValue('No room')
  pick('image/png')
  await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch('No room'))
})
