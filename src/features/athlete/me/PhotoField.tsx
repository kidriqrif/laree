import { useRef, useState } from 'react'
import { Avatar } from '../../../app/Avatar.tsx'
import { useLaree } from '../../../data/store.ts'
import type { AthleteId } from '../../../domain/types.ts'
import { Button } from '../../../ui/core/index.ts'
import styles from './MePage.module.css'

const SIDE = 128

/** The middle of the picture, 128 px square. Drawing it again also drops what the camera wrote in the file, such as the place. */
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

/** The person's own picture, which their coach sees too. */
export function PhotoField({ athleteId, name }: { athleteId: AthleteId; name: string }) {
  const photo = useLaree((s) => s.data.settings[athleteId]?.photo)
  const setSettings = useLaree((s) => s.setSettings)
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')

  const choose = async (file: File | undefined) => {
    if (!file) return
    try {
      setSettings(athleteId, { photo: await shrink(file) })
      setError('')
    } catch {
      setError('That picture could not be opened. Try a JPEG or PNG.')
    }
  }

  return (
    <div>
      <div className={styles.row}>
        <Avatar id={athleteId} name={name} size={64} />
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
          <Button onPress={() => input.current?.click()}>{photo ? 'Change photo' : 'Add a photo'}</Button>{' '}
          {photo ? (
            <Button variant="quiet" onPress={() => setSettings(athleteId, { photo: '' })}>
              Remove photo
            </Button>
          ) : null}
        </span>
      </div>
      <p className={styles.note}>Your coach sees it too, if you have one.</p>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
