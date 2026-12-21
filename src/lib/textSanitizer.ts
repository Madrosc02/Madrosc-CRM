/**
 * Sanitizes corrupted encoding characters (e.g. `\uFFFD`) in packing/brand strings
 * into a clean multiplication sign (`×`), e.g. "10  15 Alu-Alu" -> "10 × 15 Alu-Alu".
 */
export function sanitizePharmaText(value?: string | null): string {
  if (!value) return '';
  return String(value)
    .replace(/\s*\uFFFD+\s*/g, ' × ')
    .replace(/\s*Ã—\s*/g, ' × ')
    .replace(/(\d)\s{2,}(\d)/g, '$1 × $2')
    .replace(/\s+/g, ' ')
    .trim();
}
