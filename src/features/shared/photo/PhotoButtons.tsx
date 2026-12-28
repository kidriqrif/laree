import { useRef, useState } from 'react'
import { Button } from '../../../ui/core/index.ts'

/** Shown at 64 px at most. Small, because pictures travel inside the settings record. */
const SIDE = 96

/** The middle of the picture, square. Drawing it again also drops what the camera wrote in the file, such as the place. */
async function shrink(file: File): Promise<string> {
  const image = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = SIDE
  canvas.height = SIDE
  const pen = canvas.getContext('2d')
  if (!pen) throw new Error('No canvas')
  // JPEG has no transparency: without this, see-through parts turn black.
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, SIDE, SIDE)
  const side = Math.min(image.width, image.height)
  pen.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, SIDE, SIDE)
  image.close()
  return canvas.toDataURL('image/jpeg', 0.8)
}

/** Choose or remove a picture. `onChange` gets the small picture, or '' to remove it, and may return why it was not kept. */
export function PhotoButtons({ photo, onChange }: { photo: string | undefined; onChange: (photo: string) => string | void }) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  /** Counts choices and removals: a picture still being made smaller is dropped when a newer one comes. */
  const turn = useRef(0)

  const choose = async (file: File | undefined) => {
    if (!file) return
    const mine = ++turn.current
    try {
      const small = await shrink(file)
      if (mine === turn.current) setError(onChange(small) ?? '')
    } catch {
      if (mine === turn.current) setError('That picture could not be opened. Try a JPEG or PNG.')
    }
  }

  return (
    <span>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        aria-label="Photo"
        onChange={(e) => {
          void choose(e.target.files?.[0])
          // So choosing the same file again counts as a change.
          e.target.value = ''
        }}
      />
      <Button variant="quiet" onPress={() => input.current?.click()}>
        {photo ? 'Change photo' : 'Add photo'}
      </Button>
      {photo ? (
        <Button
          variant="quiet"
          onPress={() => {
            turn.current++
            setError(onChange('') ?? '')
          }}
        >
          Remove photo
        </Button>
      ) : null}
      {error ? <span role="alert"> {error}</span> : null}
    </span>
  )
}
