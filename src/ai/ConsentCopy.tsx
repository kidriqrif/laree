import { isLive } from '../app/mode.ts'
import { MODEL_PLAN, MODEL_SUMMARY } from './types.ts'
import styles from './ai.module.css'

/** The live app really sends the summary out, so its text says what leaves and who gets it. Only athletes are asked there. */
function LiveConsentCopy() {
  return (
    <dl className={styles.facts}>
      <div>
        <dt>Who can use it</dt>
        <dd>Only people aged 18 or older. Turning it on says that you are.</dd>
      </div>
      <div>
        <dt>What AI does</dt>
        <dd>It rewrites your weekly recap and your check-in summary in plainer words. Your coach, if you have one, can read both.</dd>
      </div>
      <div>
        <dt>What is sent</dt>
        <dd>
          The short summary Laree has already written. It holds health data: recent sleep hours, resting heart rate,
          HRV, soreness, mood, open flags and training totals. It can also hold the titles of sessions and races as
          written, so a name typed into a title is sent too.
        </dd>
      </div>
      <div>
        <dt>What is not sent</dt>
        <dd>Your profile name, email, date of birth, notes, files and GPS tracks.</dd>
      </div>
      <div>
        <dt>Who gets it</dt>
        <dd>
          Groq, an outside AI company in the United States. Its terms say it does not train AI on what it is sent.
          It may keep it for up to 30 days to fix faults or look into misuse, or longer if the law requires.
        </dd>
      </div>
      <div>
        <dt>When it runs</dt>
        <dd>Only with the premium plan. If you have a coach, it is their plan that counts, and they must also turn on AI for you.</dd>
      </div>
      <div>
        <dt>Turning it off</dt>
        <dd>One tap, any time. Nothing more is sent. Laree cannot take back what a provider already has.</dd>
      </div>
    </dl>
  )
}

/** What AI would do, what it reads and never reads, shared by sheet A9 and dialog C20. */
export function ConsentCopy({ audience }: { audience: 'athlete' | 'coach' }) {
  if (isLive) return <LiveConsentCopy />
  return (
    <dl className={styles.facts}>
      <div>
        <dt>What AI would do</dt>
        <dd>
          <ul className={styles.list}>
            <li>
              {audience === 'athlete'
                ? 'A weekly recap of your past weeks, written to you. Coach reads the same text.'
                : 'A weekly recap of past weeks, written to the athlete. You read the same text.'}
            </li>
            <li>A check-in summary for Coach.</li>
            <li>Suggestions for next week, for Coach to accept or reject one by one.</li>
          </ul>
        </dd>
      </div>
      <div>
        <dt>What it reads</dt>
        <dd>
          Summaries Laree already shows: planned sessions and library workouts with their titles, activity totals,
          Fitness, Fatigue, Form and Ramp, check-in scores, thresholds, races by name and open flags where a feature
          needs them. One athlete at a time.
        </dd>
      </div>
      <div>
        <dt>What it never reads</dt>
        <dd>
          GPS tracks, second-by-second data, original files, free-text notes, profile details (name, email, date of
          birth), body weight, real dates or anything about another athlete. Titles are read as written, so a name
          typed into a session or race title would be read. It never opens, changes or resolves a flag, and it gives
          no medical advice.
        </dd>
      </div>
      <div>
        <dt>Models</dt>
        <dd>
          The full app would use <span className={styles.model}>{MODEL_SUMMARY}</span> for summaries and{' '}
          <span className={styles.model}>{MODEL_PLAN}</span> for plan proposals, processed by Anthropic outside
          Malaysia. Results are kept for 90 days.
        </dd>
      </div>
      <div>
        <dt>This prototype</dt>
        <dd>It shows simulated output only, written from templates on this device. Nothing leaves it.</dd>
      </div>
      <div>
        <dt>Both of you must agree</dt>
        <dd>
          {audience === 'athlete'
            ? 'AI runs only when Coach has also turned it on. Coach cannot turn it on for you.'
            : 'AI runs for an athlete only when that athlete has also turned it on. You cannot turn it on for them. Suggestions never change the plan without your acceptance.'}
        </dd>
      </div>
      <div>
        <dt>Turning it off</dt>
        <dd>
          {audience === 'athlete'
            ? 'One tap, any time. Every AI panel about you disappears at once.'
            : 'One tap, any time. Every AI panel disappears at once.'}
        </dd>
      </div>
    </dl>
  )
}
