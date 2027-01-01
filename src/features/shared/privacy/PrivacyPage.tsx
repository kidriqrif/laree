import { aiOffered } from '../../../ai/offered.ts'
import { isLive } from '../../../app/mode.ts'
import styles from './PrivacyPage.module.css'

/**
 * How Laree uses personal data, in plain words (Malaysia's PDPA notice). English only for now;
 * the Malay version and a lawyer's review are owner follow-ups (docs/dev/runbook.md).
 */
export default function PrivacyPage() {
  if (!isLive) {
    return (
      <article className={styles.page}>
        <h1>Privacy</h1>
        <p>
          This is the Laree demo. Every person and number in it is made up. What you change stays in this browser
          only: nothing is sent anywhere, and there is no account.
        </p>
      </article>
    )
  }
  return (
    <article className={styles.page}>
      <h1>How Laree uses your data</h1>
      <p className={styles.updated}>Version 2026-12</p>

      <h2>What Laree keeps</h2>
      <ul>
        <li>Your email address, the name you choose, a small photo if you add one, your sports and your heart-rate baselines.</li>
        <li>If you sign in with Google: the name, email address and picture link that Google shares. Laree uses only the email address. Google learns that you use Laree.</li>
        <li>
          Your training: planned sessions, logged activities and the files you import, check-ins (sleep, soreness,
          mood, resting heart rate, HRV, whether you are ill or injured) and notes.
        </li>
        <li>If you turn on reminders: how and when you want them, your time zone, the day of the last one, and the notification address of each device.</li>
        <li>If you coach: the nicknames, photos and groups you give your athletes. They cannot see them, and they are removed when you stop coaching the athlete.</li>
        <li>Your consents, with the date of each answer.</li>
        <li>A short record of who changed what and when, without the content, kept for one year.</li>
      </ul>

      <h2>Age</h2>
      <p>Laree is for people aged 13 or older.{aiOffered ? ' AI summaries are for people aged 18 or older.' : ''}</p>

      <h2>Why</h2>
      <p>
        To plan and record your training, and to share it with your coach if you accept a coach. Nothing is sold or
        used for advertising.
      </p>

      <h2>Who sees it</h2>
      <p>
        You, and the coach you accept, while you are their athlete. When the link ends, they lose access at once.
        Nobody else: database rules check every request.
      </p>

      <h2>Where it is stored</h2>
      <p>
        On Supabase servers in Singapore. When your device is set to a Malaysian time zone, Laree asks you to agree to this when you start, as Malaysian law requires. The app itself is served
        by Vercel.
      </p>

      <h2>AI</h2>
      {aiOffered ? (
        <p>
          Off unless you turn it on. When on, Laree sends the short summary it has already written to Groq, an AI
          company in the United States, to reword it. The summary holds health data: recent sleep hours, resting
          heart rate, HRV, soreness, mood, open flags and training totals, and the titles of sessions and races. Your
          profile name, notes and files are not sent.
          Groq&rsquo;s terms say it does not train AI on what it is sent. It may keep it for up to 30 days to fix
          faults or look into misuse, or longer if the law requires. Turning AI off stops this at once.
        </p>
      ) : (
        <p>Laree has no AI features yet, and sends nothing to an AI company.</p>
      )}

      <h2>Reminders</h2>
      <p>
        Off unless you turn them on. A reminder names the sport and the length of your planned session, and asks you
        to check in if you have not yet that day. It says nothing else about you. An email goes to your address through Google's Gmail. A notification goes through
        the company that makes your browser or phone (such as Google, Apple, Mozilla or Microsoft), encrypted so that
        only your device can read it. These companies may be in other countries. You can stop them at any
        time from Me. The unsubscribe button in your mail app stops the emails only.
      </p>
      <h2>Your rights</h2>
      <ul>
        <li>Download everything Laree holds about you, from Me (or Settings for coaches), under Account.</li>
        <li>Delete your account and all your data from the same place. This cannot be undone.</li>
        <li>Withdraw any consent at any time. Without the health-data consent, Laree cannot keep your training.</li>
      </ul>

      <h2>How long</h2>
      <p>
        Until you delete your account. Error reports are kept for 30 days.
        {aiOffered ? ' AI requests are logged for 90 days (which provider and model, never the text).' : ''}
      </p>
    </article>
  )
}
