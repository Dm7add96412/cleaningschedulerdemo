/** Today's date in Finland as `YYYY-MM-DD`, whatever timezone the server runs in. */
export function todayInHelsinki(now: Date = new Date()): string {
  // The Swedish locale formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Helsinki' }).format(now);
}

/** The wall-clock time in Finland, as HH:MM. */
export function timeInHelsinki(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Helsinki', hour: '2-digit', minute: '2-digit' }).format(now);
}
