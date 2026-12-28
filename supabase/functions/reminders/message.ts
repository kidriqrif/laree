// What a reminder says. It can show on a lock screen, so it holds the sport, the length and
// whether a check-in is still due: never the session's title, a note or a health value.

export interface PlannedSession {
  sport: string
  seconds: number | null
}

const SPORTS: Record<string, string> = { swim: 'Swim', bike: 'Ride', run: 'Run', strength: 'Strength' }

function length(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ')
}

export function reminderText(sessions: readonly PlannedSession[], checkIn: boolean): { title: string; body: string } {
  const lines = sessions.map((s) => [SPORTS[s.sport] ?? 'Session', s.seconds ? length(s.seconds) : ''].filter(Boolean).join(', '))
  return { title: 'Training today', body: `${lines.join('. ')}.${checkIn ? ' Check in before you start.' : ''}` }
}

/** The public half of a P-256 key, as a browser's `applicationServerKey` takes it. */
export function publicKey(jwk: { x?: string; y?: string }): string {
  const bytes = (s = '') => atob(s.replaceAll('-', '+').replaceAll('_', '/'))
  return btoa(`\x04${bytes(jwk.x)}${bytes(jwk.y)}`).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}
