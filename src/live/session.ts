/**
 * Sign-in, sign-out and the start of the sync for the live app. Loaded only in a live build and
 * after the first paint, so the demo and the Today budget never carry the Supabase client.
 */
import { createClient } from '@supabase/supabase-js'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '../app/mode.ts'
import { clearDeviceCopy } from '../data/deviceCopy.ts'
import { isStorageFailed } from '../data/persist.ts'
import { emptyLiveData, LIVE_STORE_KEY, useLaree } from '../data/store.ts'
import { followAiConsent } from './aiConsent.ts'
import { clearPolishedCache } from './aiText.ts'
import {
  AUTH_KEY,
  applyAccount,
  cacheAccount,
  loadAccount,
  loadInvitations,
  readCachedAccount,
  savedSessionUid,
  syncContext,
  useAccount,
  hasTraining,
} from './account.ts'
import type { Account } from './account.ts'
import { sendWaitingFiles } from './files.ts'
import { forgetDevice, refreshReminders } from './reminders.ts'
import { startSync } from './sync/engine.ts'
import type { SyncHandle } from './sync/engine.ts'
import { idbOutboxStore } from './sync/idbOutbox.ts'
import { Outbox } from './sync/outbox.ts'
import { restFetch, supabaseBackend } from './sync/supabaseBackend.ts'
import { useSyncStatus } from './sync/syncStatus.ts'

const OWNER_KEY = 'laree:live:owner'

/** Well above the database's own limit for one statement (8 s). */
const REST_TIMEOUT_MS = 30_000

let client: SupabaseClient | null = null

export function supabase(): SupabaseClient {
  client ??= createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: AUTH_KEY },
    // A database request that never answers would hold the sync and its queue for ever.
    global: { fetch: restFetch(REST_TIMEOUT_MS) },
  })
  return client
}

let sync: SyncHandle | null = null
let syncedFor = ''
/** The account the running sync belongs to. */
let syncUid = ''
/**
 * One queue per account in this tab, for every sync of that account. A sync that replaces another
 * (the account was loaded again) and one stopped with a send still on its way then share one
 * queue and one writer, so neither can save an older queue over the other's, however long that
 * send takes. Another account has its own queue under its own key and never waits.
 */
const outboxes = new Map<string, Outbox>()

function outboxFor(uid: string): Outbox {
  let box = outboxes.get(uid)
  if (!box) outboxes.set(uid, (box = new Outbox(idbOutboxStore(uid))))
  return box
}

/** Stop the running sync, if any. Its queue stays in `outboxes` for the next sync of that account. */
function stopSync(): void {
  void sync?.stop()
  sync = null
  syncedFor = ''
  syncUid = ''
}
let booted = false
let stopAiConsent: (() => void) | null = null
let aiConsentFor = ''
/** Bumped by every sign-in attempt and sign-out: a slower, older attempt must not land after them. */
let attempt = 0

/** Rejected writes are undone by the next pull; the person hears about it once. */
function onRejected(): void {
  useSyncStatus.setState({ problem: 'A change was not allowed and has been undone.' })
}

function startSyncFor(a: Account): void {
  const key = `${a.uid}:${a.profile.role}:${a.coach?.id ?? ''}:${syncContext(a).athleteIds.join(',')}`
  if (sync && syncedFor === key) return
  stopSync()
  syncedFor = key
  syncUid = a.uid
  sync = startSync({
    backend: supabaseBackend(supabase()),
    outbox: outboxFor(a.uid),
    ctx: syncContext(a),
    onRejected,
  })
}

/** The store's offline copy belongs to one account. Another account starts from empty. */
function claimStore(uid: string): void {
  let owner: string | null = null
  try {
    owner = localStorage.getItem(OWNER_KEY)
    localStorage.setItem(OWNER_KEY, uid)
  } catch {
    // Storage off: nothing was kept from anyone else either.
  }
  if (owner === uid) return
  // First: the sync of the account before would take the emptying for deletions.
  stopSync()
  useLaree.setState({ data: emptyLiveData(), undoStack: [] })
}

function ready(a: Account): void {
  applyAccount(a)
  useAccount.setState({ status: 'ready', account: a, error: null })
  startSyncFor(a)
  // One follower per account: loading the same account again must not start a second one.
  const follow = hasTraining(a) ? a.uid : ''
  if (follow !== aiConsentFor) {
    stopAiConsent?.()
    stopAiConsent = follow ? followAiConsent(follow) : null
    aiConsentFor = follow
  }
  // Files logged offline go up once the app is open and online.
  void sendWaitingFiles(a.uid)
}

/**
 * Stop this tab's work for the account that was signed in, and drop its data from memory. Runs on
 * sign-out here and when another tab signs out (the auth client tells every tab).
 */
function teardown(): void {
  useAccount.setState({ intro: false })
  entered = null
  attempt++
  stopAiConsent?.()
  stopAiConsent = null
  aiConsentFor = ''
  stopSync()
  // In every tab: an AI answer still on its way belongs to nobody here any more.
  void clearPolishedCache()
  useLaree.setState({ data: emptyLiveData(), undoStack: [] })
}

/** Open on the copy kept on the device, if there is one, and start its sync. */
function openCopy(uid: string): boolean {
  claimStore(uid)
  const cached = readCachedAccount(uid)
  if (cached) ready(cached)
  return cached !== null
}

/** The last sign-in that was followed: whose, and when. */
let entered: { uid: string; at: number } | null = null
/** Renewals come every hour or so. Closer together, they come from the requests themselves. */
const RENEWAL_GAP_MS = 10 * 60_000

async function enter(session: Session): Promise<void> {
  const mine = ++attempt
  const uid = session.user.id
  entered = { uid, at: Date.now() }
  const email = session.user.email ?? ''
  // Offline or slow: open on the device's copy, then catch up. An account the device could not save
  // is open in memory only.
  const opened = openCopy(uid) || useAccount.getState().account?.uid === uid
  try {
    const [a, invitations] = await Promise.all([loadAccount(supabase(), uid, email), loadInvitations(supabase())])
    if (mine !== attempt) return
    cacheAccount(a)
    useAccount.setState({ invitations })
    ready(a)
    void refreshReminders(uid).catch(() => undefined)
  } catch (e) {
    if (mine !== attempt) return
    if (!opened) useAccount.setState({ status: 'error', error: e instanceof Error ? e.message : String(e) })
  }
}

/** Start once: read the saved session and follow sign-in and sign-out from then on. */
export function boot(): void {
  if (booted) return
  booted = true
  // Ask the browser to keep this site's data under storage pressure (iOS clears it otherwise).
  void navigator.storage?.persist?.().catch(() => false)
  void import('./errors.ts').then((m) => m.watchErrors())
  // Now, not when the auth client answers: offline that takes it half a minute, and a change made
  // before the sync starts is never queued.
  const saved = savedSessionUid()
  if (saved) openCopy(saved)
  const auth = supabase().auth
  // Files that could not be uploaded offline go up as soon as the device is back online.
  globalThis.addEventListener?.('online', () => {
    const uid = useAccount.getState().account?.uid
    if (uid) void sendWaitingFiles(uid)
  })
  auth.onAuthStateChange((event, session) => {
    if (session) {
      // A renewal loads the account again: it may have failed to load, or a coach and an athlete may
      // have parted. Not every renewal: on a fast clock each request renews the sign-in, and entering
      // sends requests, so that would never end.
      const recent = entered?.uid === session.user.id && Date.now() - entered.at < RENEWAL_GAP_MS
      if (event !== 'TOKEN_REFRESHED' || !recent) void enter(session)
      return
    }
    // An expired session that cannot be renewed offline is first reported as none, but stays saved
    // (a refused one is removed). The person is still signed in: keep the copy they opened.
    if (event === 'INITIAL_SESSION' && savedSessionUid() && useAccount.getState().account) return
    teardown()
    // The server may have ended the sign-in: this device must not go on showing that person's reminders.
    void forgetDevice().catch(() => undefined)
    useAccount.setState({ status: 'signed-out', account: null, invitations: [] })
  })
}

/** Reload the account after a change to it: an accepted invitation, a new athlete, onboarding. */
export async function refreshAccount(): Promise<void> {
  const { data } = await supabase().auth.getSession()
  if (data.session) await enter(data.session)
}

export async function sendCode(email: string): Promise<string | null> {
  const { error } = await supabase().auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true, emailRedirectTo: `${location.origin}${location.pathname}` },
  })
  return error ? error.message : null
}

/** Opens Google's page. It sends the person back here signed in, or with `error` in the address. */
export async function signInWithGoogle(): Promise<string | null> {
  try {
    const { error } = await supabase().auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${location.origin}${location.pathname}` },
    })
    return error ? error.message : null
  } catch {
    // The client keeps a one-time key on the device first, and throws where storage is full or off.
    return 'this browser does not let Laree save anything.'
  }
}

export async function verifyCode(email: string, token: string): Promise<string | null> {
  const { error } = await supabase().auth.verifyOtp({ email, token, type: 'email' })
  return error ? error.message : null
}

/** Writes still waiting on this device. Signing out would leave them here until the next sign-in. */
export const pendingWrites = (): number => useSyncStatus.getState().pending

/**
 * Sign this device out. The local scope works offline and leaves other devices signed in.
 * Returns an error message and keeps everything when the sign-out did not happen.
 */
export async function signOut(): Promise<string | null> {
  // While still signed in, so the server drops this device's address too. Never holds up the sign-out.
  const quiet = await Promise.race([
    forgetDevice().then(() => true, () => false),
    new Promise<boolean>((done) => setTimeout(done, 3000, false)),
  ])
  const { error } = await supabase().auth.signOut({ scope: 'local' })
  if (error) {
    const uid = useAccount.getState().account?.uid
    if (uid) void refreshReminders(uid).catch(() => undefined)
    return `You are still signed in: ${error.message}`
  }
  teardown()
  cacheAccount(null)
  const cleared = await clearPolishedCache()
  // When it cannot be removed, what is left is the emptied store, if that at least was saved.
  const copyCleared = await clearDeviceCopy(LIVE_STORE_KEY).then(() => true, () => !isStorageFailed())
  try {
    localStorage.removeItem(OWNER_KEY)
  } catch {
    // Nothing kept, nothing to clear.
  }
  // The sign-in screen that follows says what may still be on this device.
  const left = [copyCleared ? '' : COPY_LEFT, cleared ? '' : AI_LEFT, quiet ? '' : REMINDERS_LEFT].filter(Boolean)
  if (left.length > 0) useAccount.setState({ notice: left.join(' ') })
  return null
}

export const COPY_LEFT =
  "You are signed out, but your training data could not be removed from this device: clear this site's data in your browser settings."

const REMINDERS_LEFT =
  'You are signed out, but this device may still show training reminders: block notifications for Laree in your browser settings.'

export const AI_LEFT =
  "You are signed out, but some AI summaries could not be removed from this device: clear this site's data in your browser settings."

/**
 * Stop the sync and remove this account's unsent changes from the device, for good (the account
 * was deleted). The queue is closed first, so no send on its way can save it again: not the
 * running sync's, and not one of an earlier sync of this account, which uses the same queue.
 * Rejects when the queue could not be removed.
 */
export async function discardUnsent(uid: string): Promise<void> {
  // Only this account's sync is stopped. Another account's sync and queue are not touched.
  if (syncUid === uid) stopSync()
  const box = outboxes.get(uid)
  outboxes.delete(uid)
  if (box) await box.destroy()
  else await idbOutboxStore(uid).save([])
}

/** Send and pull now, for "Sync now" and after a big change. */
export function syncNow(): Promise<void> {
  return sync?.syncNow() ?? Promise.resolve()
}
