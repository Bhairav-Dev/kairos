/** The app's name, put on screen in one place (see scripts/make-brand-strings.mjs for why). */
import { BRAND_STRINGS } from './brand-strings.ts';

export const APP_NAME = 'Kairos';

/** "Strata" → "Kairos", except where it names what Strata made: the Strata engine, Strata Control and Strata's own version of a model. */
export function withAppName(text: string): string {
  return text.includes('Strata') ? text.replace(/\bStrata\b(?! (?:engine|Control)\b|[’']s (?:version|own conversion)\b)/g, APP_NAME).replace(/\b47831\b/g, '47841') : text;
}

/** Is this interface copy (one of Strata's own strings), as opposed to something the person or a model wrote? */
export const isInterfaceCopy = (key: string): boolean => BRAND_STRINGS.has(key);
