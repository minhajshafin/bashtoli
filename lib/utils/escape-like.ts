/**
 * Escapes PostgreSQL LIKE/ILIKE special characters in search strings.
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_')
}
