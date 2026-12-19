/**
 * PART 2 - implement this.
 *
 * Return the UK calendar date ("YYYY-MM-DD") on which an order that our
 * prescriber approved at `approvedAt` will be dispatched by the pharmacy.
 *
 * Rules:
 *  - The pharmacy dispatches Monday to Friday only.
 *  - Orders approved BEFORE 12:00 (midday) UK time on a dispatch day go out
 *    the same day. At 12:00 or later, they go out on the next dispatch day.
 *  - `closures` lists extra closed dates ("YYYY-MM-DD", UK dates), e.g. bank
 *    holidays and Christmas. A closed date is never a dispatch day.
 *  - "UK time" means Europe/London, so remember GMT in winter and BST
 *    (GMT+1) in summer. The server itself runs in UTC.
 *
 * You may not add new npm dependencies for this part.
 */

const UK_TZ = "Europe/London";
const CUTOFF_HOUR = 12;
/** Safety net: no real closure list keeps the pharmacy shut this long. */
const MAX_DAYS_AHEAD = 366;

// Built once: constructing Intl formatters is relatively expensive.
const ukParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: UK_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23", // avoids "24" for midnight on some runtimes
});

/** The UK wall-clock calendar date and hour of an instant. */
function toUkDateAndHour(instant: Date): { date: string; hour: number } {
  const parts: Record<string, string> = {};
  for (const p of ukParts.formatToParts(instant)) parts[p.type] = p.value;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
  };
}

/**
 * Calendar arithmetic on a "YYYY-MM-DD" string. Done in UTC on purpose: a
 * date-only value has no time zone, and UTC has no DST, so adding one day
 * always gives the next calendar date.
 */
function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function isWeekday(date: string): boolean {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return dow >= 1 && dow <= 5;
}

export function nextDispatchDate(
  approvedAt: Date,
  closures: string[] = [],
): string {
  if (Number.isNaN(approvedAt.getTime())) {
    throw new RangeError("approvedAt is not a valid date");
  }
  const closed = new Set(closures);
  const isDispatchDay = (date: string) => isWeekday(date) && !closed.has(date);

  const { date: ukDate, hour } = toUkDateAndHour(approvedAt);

  // Same day only if it is a dispatch day AND we are before the midday cutoff.
  if (isDispatchDay(ukDate) && hour < CUTOFF_HOUR) return ukDate;

  let candidate = ukDate;
  for (let i = 0; i < MAX_DAYS_AHEAD; i++) {
    candidate = addDays(candidate, 1);
    if (isDispatchDay(candidate)) return candidate;
  }
  throw new Error(`No dispatch day within ${MAX_DAYS_AHEAD} days of ${ukDate}`);
}
