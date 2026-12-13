import type { AppLanguage } from './languages'
import { en } from './dictionaries/en'
import type { Dictionary } from './types'

export { en }
export type { Dictionary }
export type TranslationKey = keyof typeof en


// ── dictionaries ────────────────────────────────────────────────────────────
//
// English is bundled; the other five languages are imported dynamically the
// first time a user selects one. Together they were ~55 kB of source on the
// boot path for every visitor — including anonymous ones, who see the English
// login page and never switch. `translate()` stays synchronous by falling back
// to English until the selected language's chunk has arrived; LanguageProvider
// awaits `loadDictionary()` before it publishes the new language, so the
// fallback window is a single frame at most.
const loaders: Record<Exclude<AppLanguage, 'en'>, () => Promise<Dictionary>> = {
  hi: () => import('./dictionaries/hi').then((m) => m.hi),
  kn: () => import('./dictionaries/kn').then((m) => m.kn),
  ta: () => import('./dictionaries/ta').then((m) => m.ta),
  te: () => import('./dictionaries/te').then((m) => m.te),
  ml: () => import('./dictionaries/ml').then((m) => m.ml),
};

const loaded: Partial<Record<AppLanguage, Dictionary>> = { en: en as Dictionary };

/** Synchronous lookup table — English plus whatever has been loaded so far. */
export const dictionaries: Record<AppLanguage, Dictionary> = {
  en: en as Dictionary,
  hi: {} as Dictionary,
  kn: {} as Dictionary,
  ta: {} as Dictionary,
  te: {} as Dictionary,
  ml: {} as Dictionary,
};

/**
 * Bring a language's dictionary into the synchronous table.
 * Resolves immediately for English and for anything already loaded.
 */
export function loadDictionary(language: AppLanguage): Promise<void> {
  if (language === 'en' || loaded[language]) return Promise.resolve();
  return loaders[language]().then((dict) => {
    loaded[language] = dict;
    dictionaries[language] = dict;
  });
}

export function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    vars[key] !== undefined ? String(vars[key]) : `{${key}}`
  );
}

export function translate(
  language: AppLanguage,
  key: TranslationKey,
  vars?: Record<string, string | number>
): string {
  const dict = dictionaries[language] || dictionaries.en;
  const template = dict[key] || dictionaries.en[key] || key;
  return interpolate(template, vars);
}
