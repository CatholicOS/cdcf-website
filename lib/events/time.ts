const WALL_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(?:Z|[+-]\d{2}(?::?\d{2})?)?$/
const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  // Throws RangeError on an unknown zone.
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function zoneFields(instant: Date, timeZone: string) {
  const out: Record<string, number> = {}
  for (const p of partsFormatter(timeZone).formatToParts(instant)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value)
  }
  return out
}

/** Offset of `timeZone` from UTC at `instant`, in milliseconds. */
function offsetMs(instant: Date, timeZone: string): number {
  const f = zoneFields(instant, timeZone)
  const asUtc = Date.UTC(
    f.year,
    f.month - 1,
    f.day,
    f.hour === 24 ? 0 : f.hour,
    f.minute,
    f.second
  )
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000
}

/**
 * Interpret a wall-clock string as local time in `timeZone`. Any trailing
 * offset or Z is ignored (WPGraphQL appends the site's offset, not the
 * event's). Nonexistent times map forward ("compatible").
 */
export function wallTimeToInstant(wall: string, timeZone: string): Date {
  const m = WALL_RE.exec(wall.trim())
  if (!m) throw new RangeError(`Invalid wall time: ${wall}`)
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? '0'].map(
    Number
  )
  const guess = Date.UTC(y, mo - 1, d, h, mi, s)
  const check = new Date(guess)
  if (
    Number.isNaN(guess) ||
    check.getUTCMonth() !== mo - 1 ||
    check.getUTCDate() !== d ||
    h > 23 ||
    mi > 59 ||
    s > 59
  ) {
    throw new RangeError(`Invalid wall time: ${wall}`)
  }
  const day = 24 * 60 * 60 * 1000
  const offBefore = offsetMs(new Date(guess - day), timeZone)
  const offAfter = offsetMs(new Date(guess + day), timeZone)
  // Candidate instants under each offset; keep those whose real offset
  // matches. Overlap yields two (take the earlier); a gap yields none, so
  // shift forward using the pre-transition offset ("compatible").
  const valid = [offBefore, offAfter]
    .map((off) => ({ off, t: guess - off }))
    .filter(({ off, t }) => offsetMs(new Date(t), timeZone) === off)
    .map(({ t }) => t)
  return new Date(valid.length ? Math.min(...valid) : guess - offBefore)
}

/** e.g. 2026-11-07T09:00:00+01:00 */
export function isoWithOffset(instant: Date, timeZone: string): string {
  const f = zoneFields(instant, timeZone)
  const pad = (n: number, w = 2) => String(n).padStart(w, '0')
  const off = Math.round(offsetMs(instant, timeZone) / 60000)
  const sign = off < 0 ? '-' : '+'
  const abs = Math.abs(off)
  return (
    `${pad(f.year, 4)}-${pad(f.month)}-${pad(f.day)}T` +
    `${pad(f.hour === 24 ? 0 : f.hour)}:${pad(f.minute)}:${pad(f.second)}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  )
}

export function isUpcoming(event: { end: Date }, now: Date): boolean {
  return event.end.getTime() > now.getTime()
}

export function formatEventWhen(
  event: { start: Date; end: Date; timeZone: string },
  locale: string
): string {
  const fmt = new Intl.DateTimeFormat(locale, {
    timeZone: event.timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })
  return fmt.formatRange(event.start, event.end)
}

/** Format a calendar date (press dates). Zone-independent. */
export function formatShortDate(dateYmd: string, locale: string): string {
  const m = YMD_RE.exec(dateYmd.trim())
  if (!m) throw new RangeError(`Invalid date: ${dateYmd}`)
  const [y, mo, d] = [m[1], m[2], m[3]].map(Number)
  const date = new Date(Date.UTC(y, mo - 1, d))
  if (date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) {
    throw new RangeError(`Invalid date: ${dateYmd}`)
  }
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date)
}
