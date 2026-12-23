/**
 * Joins class names, skipping falsy values. Two classes for the same property do not replace each other: the look of a
 * component is chosen with its own props, `className` only places it.
 */
export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}
