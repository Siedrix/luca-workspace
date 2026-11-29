/** First "# Heading" of a plan, or null. */
export function headingOf(content: string): string | null {
  return content.match(/^#\s+(.+?)\s*#*\s*$/m)?.[1] ?? null
}
