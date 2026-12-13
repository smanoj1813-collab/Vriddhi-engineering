// src/shared/i18n/types.ts
//
// Shared shape for the language dictionaries. `TranslationKey` is derived from
// the English dictionary, so this module imports it directly (not through
// translations.ts, which would pull in every dictionary).

import type { en } from './dictionaries/en'

export type TranslationKey = keyof typeof en

/** Every translation key, mapped to its text in one language. */
export type Dictionary = Record<TranslationKey, string>
