/** Linear's dates: `YYYY-MM-DD` shown as a short date; coarser forms (e.g. `2026-Q4`) as-is. */
export function formatTarget(date: string | null): string {
  if (!date) return '—'
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!m) return date
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  })
}
