/** The app's name, put on screen in one place (see scripts/make-brand-strings.mjs for why). */
import { BRAND_STRINGS } from './brand-strings';

export const APP_NAME = 'Kairos';

/** "Strata" → "Kairos", except where it names Strata's own parts that Kairos runs on: the Strata engine and Strata Control. */
export function withAppName(text: string): string {
  return text.includes('Strata') ? text.replace(/\bStrata\b(?! (?:engine|Control)\b)/g, APP_NAME).replace(/\b47831\b/g, '47841') : text;
}

/** Is this interface copy (one of Strata's own strings), as opposed to something the person or a model wrote? */
export const isInterfaceCopy = (key: string): boolean => BRAND_STRINGS.has(key);
