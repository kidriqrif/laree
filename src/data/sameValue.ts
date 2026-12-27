/** A value as JSON with its keys sorted: Postgres jsonb hands a record back with its keys in an order of its own. */
const sortedJson = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    typeof v === 'object' && v !== null && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).toSorted(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  )

/** The same content, whatever the order of the keys. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || typeof b !== 'object') return a === b
  // Sorting is slow, and the keys are usually in the same order already.
  return JSON.stringify(a) === JSON.stringify(b) || sortedJson(a) === sortedJson(b)
}
