// RFC 8785 canonical JSON and the SHA-256 that names a request (docs/format.md, "The log" and "Idempotency").
import type { Json } from '@aplat/engine'

/**
 * RFC 8785: object keys sorted by UTF-16 code units, no whitespace. `JSON.stringify` already writes numbers and
 * strings the way the RFC requires, and the default sort compares UTF-16 code units.
 */
export function canonical(value: Json): string {
  if (isRecord(value)) {
    const keys = Object.keys(value).toSorted()
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key] ?? null)}`).join(',')}}`
  }
  return Array.isArray(value) ? `[${value.map(canonical).join(',')}]` : JSON.stringify(value)
}

export const isRecord = (value: Json | undefined): value is { readonly [key: string]: Json } =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function sha256(text: string): string {
  return new Bun.CryptoHasher('sha256').update(text).digest('hex')
}
