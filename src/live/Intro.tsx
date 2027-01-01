import { useEffect, useRef, useState } from 'react'
import { durationWords } from '../features/athlete/today/todayModel.ts'
import { parseShorthand } from '../features/coach/calendar/shorthand.ts'
import { SportGlyph } from '../ui/core/index.ts'
import { useAccount } from './account.ts'
import type { Account } from './account.ts'
import styles from './Intro.module.css'

/** The notebook line, to try: it reads what is typed exactly as Calendar does, and saves nothing. */
function TryLine() {
  const [text, setText] = useState('run 1.10, 15 x 1min')
  const typed = text.trim() ? parseShorthand(text) : null
  return (
    <div className={styles.line}>
      <label>
        <span className={styles.day}>Tue AM</span>
        <input type="text" value={text} maxLength={120} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-label="Try writing a session" onChange={(e) => setText(e.target.value)} />
      </label>
      <output className={styles.read}>
        {typed === null ? (
          'Write a session, such as easy 6km.'
        ) : 'error' in typed ? (
          typed.error
        ) : (
          <>
            <strong>
              {typed.title}, {[typed.distanceM && `${typed.distanceM / 1000} km`, typed.durationS && durationWords(typed.durationS)].filter(Boolean).join(', ')}
            </strong>
            {typed.note ? <span>{typed.note}</span> : null}
          </>
        )}
      </output>
    </div>
  )
}

const COACH = [
  {
    tab: 'Write',
    title: 'Write it the way you do on paper',
    text: 'Open Calendar and type into the day, morning or afternoon. 1.10 means 1 hour 10 minutes. Try it here:',
  },
  {
    tab: 'Share',
    title: 'Write once, for as many as you like',
    text: 'Every athlete has a tab. Before you write, choose who else gets the session under “Also write for”. You can still change it for one athlete afterwards.',
  },
  {
    tab: 'Check',
    title: 'See who needs you first',
    text: 'Overview puts the athletes to look at on top. Check-ins shows how everyone slept and feels. To add athletes, open Settings, then Team.',
  },
]

const athletePages = (coached: boolean) =>
  [
    {
      look: 'run',
      title: 'Today tells you what to do',
      text: `Tap your session for each step${coached ? ' and your coach’s note' : ''}. When you finish, log it in a tap or add the file from your watch.${coached ? '' : ' No coach yet? Plan your own runs: open Me, then Account.'}`,
    },
    {
      look: 'rest',
      title: 'Start the day with a check-in',
      text: `How you slept, how sore you are, your mood: a few taps.${coached ? ' Your coach sees it and can change the plan.' : ''}`,
    },
    {
      look: 'bike',
      title: 'Not running today?',
      text: `Open the run and choose a ride or a swim. It still counts as the session${coached ? ', and your coach sees the change' : ''}.`,
    },
  ] as const

/** Three short screens about what Laree does, after the first sign-up and again from Account. */
export function Intro({ account }: { account: Account }) {
  const coach = account.profile.role === 'coach'
  const pages = coach ? COACH : athletePages(account.coach !== null)
  const [at, setAt] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  // Each screen is new: a screen reader starts at its heading.
  useEffect(() => heading.current?.focus(), [at])
  const page = pages[at]
  if (!page) return null
  const last = at === pages.length - 1
  const close = () => useAccount.setState({ intro: false })
  return (
    <main id="main" tabIndex={-1} className={styles.page} data-register={coach ? 'coach' : 'athlete'} data-look={'look' in page ? page.look : 'notebook'}>
      {coach ? (
        <div className={styles.tabs} aria-hidden="true">
          {COACH.map((p, i) => (
            <span key={p.tab} data-on={i === at || undefined}>
              {p.tab}
            </span>
          ))}
        </div>
      ) : null}
      <div key={at} className={styles.sheet}>
        {'look' in page && page.look !== 'rest' ? <SportGlyph sport={page.look} size={48} /> : null}
        <h1 ref={heading} tabIndex={-1} className={styles.title}>
          {page.title}
        </h1>
        <p className={styles.text}>{page.text}</p>
        {coach && at === 0 ? <TryLine /> : null}
      </div>
      <div className={styles.foot}>
        <span>
          {at + 1} of {pages.length}
        </span>
        {last ? null : (
          <button type="button" className={styles.quiet} onClick={close}>
            Skip
          </button>
        )}
        {at > 0 ? (
          <button type="button" className={styles.quiet} onClick={() => setAt(at - 1)}>
            Back
          </button>
        ) : null}
        <button type="button" className={styles.next} onClick={() => (last ? close() : setAt(at + 1))}>
          {last ? 'Open Laree' : 'Next'}
        </button>
      </div>
    </main>
  )
}
