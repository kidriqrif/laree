/** Training reminders on this device (docs/dev/backend.md "Reminders"). The server decides when to send. */
import { deviceTimeZone } from './region.ts'
import { supabase } from './session.ts'

export interface Reminders {
  push: boolean
  email: boolean
  /** Local time, "07:00". */
  sendAt: string
}

export const NO_REMINDERS: Reminders = { push: false, email: false, sendAt: '07:00' }

/** Who turned notifications on in this browser, so signing in again brings them back. */
const DEVICE_KEY = 'laree:live:push'
const COLUMNS = 'push, email, send_at, time_zone'

/** On iPhone and iPad this is false until Laree is on the Home Screen. */
export const canPush = (): boolean => 'serviceWorker' in navigator && 'PushManager' in globalThis && 'Notification' in globalThis

interface Row {
  push: boolean
  email: boolean
  send_at: string
  time_zone: string
}
const fromRow = (r: Row): Reminders & { timeZone: string } => ({ push: r.push, email: r.email, sendAt: r.send_at.slice(0, 5), timeZone: r.time_zone })

export async function loadReminders(uid: string): Promise<(Reminders & { timeZone: string }) | null> {
  const { data, error } = await supabase().from('reminders').select(COLUMNS).eq('user_id', uid).maybeSingle<Row>()
  if (error) throw new Error(error.message)
  return data && fromRow(data)
}

/** Only what changed: another device, or a mail app's unsubscribe button, may have changed the rest. */
async function write(uid: string, { sendAt, ...rest }: Partial<Reminders>): Promise<Reminders> {
  const zone = deviceTimeZone()
  const row = { user_id: uid, ...rest, ...(sendAt ? { send_at: sendAt } : {}), ...(zone && zone.length <= 60 ? { time_zone: zone } : {}) }
  const { data, error } = await supabase().from('reminders').upsert(row).select(COLUMNS).single<Row>()
  if (error) throw new Error(error.message)
  return fromRow(data)
}

/** This device's subscription, if it has one. Never waits for a service worker that is not there. */
export async function deviceSubscription(): Promise<PushSubscription | null> {
  if (!canPush()) return null
  return (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) ?? null
}

/** The server's key for push, and whether it can send email. */
async function setup(): Promise<{ key: string; email: boolean }> {
  const { data, error } = await supabase().functions.invoke('reminders', { body: { action: 'setup' } })
  if (error) throw new Error('Reminders could not be set up.')
  return data as { key: string; email: boolean }
}

const base64url = (b: ArrayBuffer | null): string =>
  btoa(String.fromCharCode(...new Uint8Array(b ?? new ArrayBuffer(0)))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

async function subscribe(uid: string, key: string): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg) throw new Error('No service worker')
  let sub = await reg.pushManager.getSubscription()
  // The server got a new key (a restored database): messages to the old subscription are refused.
  if (sub && base64url(sub.options.applicationServerKey) !== key) {
    await sub.unsubscribe()
    sub = null
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  const { error } = await supabase().rpc('save_push_subscription', {
    owner: uid,
    endpoint: sub.endpoint,
    p256dh: base64url(sub.getKey('p256dh')),
    auth: base64url(sub.getKey('auth')),
  })
  if (error) throw new Error(error.message)
}

/**
 * Stop notifications on this device. Either half is enough: the server drops an address it finds dead.
 * Rejects when both failed, so reminders may still arrive.
 */
async function dropDevice(): Promise<void> {
  const sub = await deviceSubscription()
  if (!sub) return
  // At the same time: a slow server must not keep the browser subscribed.
  const [here, there] = await Promise.allSettled([
    sub.unsubscribe(),
    supabase().from('push_subscriptions').delete().eq('endpoint', sub.endpoint),
  ])
  if (here.status === 'rejected' && (there.status === 'rejected' || there.value.error)) throw new Error('Still subscribed')
}

/** On sign-out. In turn, so it cannot end the subscription of the next person to sign in. */
export const forgetDevice = (): Promise<void> => inTurn(dropDevice)

function remember(uid: string | null): void {
  try {
    if (uid) localStorage.setItem(DEVICE_KEY, uid)
    else localStorage.removeItem(DEVICE_KEY)
  } catch {
    // Not kept: after signing in again, notifications are turned on by hand.
  }
}

export const PUSH_UNSUPPORTED =
  'This browser cannot show notifications from Laree. On iPhone or iPad, add Laree to your Home Screen and open it from there.'
export const PUSH_BLOCKED = 'Notifications are blocked for Laree. Allow them in your browser or phone settings, then try again.'
export const EMAIL_OFF = 'Email reminders are not available yet. Choose a notification instead.'
const FAILED = 'Your reminders could not be saved. Check your connection and try again.'

/** One change at a time: a check started when the app opened must not undo a choice made meanwhile. */
let turn: Promise<unknown> = Promise.resolve()
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = turn.then(work)
  turn = mine.catch(() => undefined)
  return mine
}

/**
 * Save what changed. `here`: also turn notifications on for this device. Returns the saved choice, or
 * an error message.
 * Call it straight from a tap: browsers ask for permission only then.
 */
export async function saveReminders(uid: string, change: Partial<Reminders>, here: boolean): Promise<Reminders | string> {
  try {
    if (here) {
      if (!canPush()) return PUSH_UNSUPPORTED
      if ((await Notification.requestPermission()) !== 'granted') return PUSH_BLOCKED
    }
    return await inTurn(async () => {
      if (here || change.email) {
        const server = await setup()
        if (change.email && !server.email) return EMAIL_OFF
        if (here) {
          await subscribe(uid, server.key)
          remember(uid)
        }
      }
      const saved = await write(uid, change)
      if (change.push === false) {
        remember(null)
        // Every device's address goes; the others stop when Laree next opens there.
        await supabase().from('push_subscriptions').delete().eq('user_id', uid)
        await dropDevice().catch(() => undefined)
      }
      return saved
    })
  } catch {
    return FAILED
  }
}

/** When the app opens: follow the device to a new time zone, and keep its subscription current. */
export function refreshReminders(uid: string): Promise<void> {
  return inTurn(async () => {
    const saved = await loadReminders(uid)
    const sub = await deviceSubscription()
    // Left by someone else who used this device, or push was turned off on another one.
    if (!saved?.push) await sub?.unsubscribe()
    if (!saved?.push && !saved?.email) return
    const zone = deviceTimeZone()
    if (zone && zone !== saved.timeZone) await write(uid, {})
    // For email too: on a restored database, the first call here starts the reminders again.
    const { key } = await setup()
    const mine = sub !== null || localStorage.getItem(DEVICE_KEY) === uid
    if (saved.push && mine && canPush() && Notification.permission === 'granted') await subscribe(uid, key)
  })
}
