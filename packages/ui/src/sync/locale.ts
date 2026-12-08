// UI locale store (English and French): detects browser language, persists manual override in localStorage,
// and exposes `localized(en, fr)` so every feature's `words.ts` switches live without changing callers.
import { create } from 'zustand'

export type Locale = 'en' | 'fr'

const STORAGE_KEY = 'aplat.locale'

function detect(): Locale {
  try {
    const saved = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (saved === 'fr' || saved === 'en') return saved
  } catch {
    // Storage unavailable (private mode or non-browser test).
  }
  const nav = typeof globalThis.navigator !== 'undefined' ? (globalThis.navigator.language ?? '') : ''
  return nav.toLowerCase().startsWith('fr') ? 'fr' : 'en'
}

export const useLocale = create<{ locale: Locale }>(() => ({ locale: detect() }))

export const locale = (): Locale => useLocale.getState().locale

export function setLocale(next: Locale): void {
  useLocale.setState({ locale: next })
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, next)
  } catch {
    // Ignore storage failures.
  }
  if (typeof globalThis.document !== 'undefined') globalThis.document.documentElement.lang = next
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Returns a typed Proxy over `en` and `fr` dictionaries that resolves each property from the active locale.
 * Nested plain objects are wrapped recursively so module-level aliases like `const W = WORDS.report` stay reactive.
 */
export function localized<T extends Record<string, unknown>>(en: T, fr: T): T {
  const nested = new Map<PropertyKey, unknown>()
  return new Proxy(en, {
    get(_target, prop) {
      const enVal: unknown = Reflect.get(en, prop)
      const frVal: unknown = Reflect.get(fr, prop)
      if (isPlainObject(enVal) && isPlainObject(frVal)) {
        let child = nested.get(prop)
        if (!child) {
          child = localized(enVal, frVal)
          nested.set(prop, child)
        }
        return child
      }
      return locale() === 'fr' ? frVal : enVal
    },
    ownKeys() {
      return Reflect.ownKeys(en)
    },
    getOwnPropertyDescriptor(_target, prop) {
      return Reflect.getOwnPropertyDescriptor(locale() === 'fr' ? fr : en, prop)
    },
  })
}
