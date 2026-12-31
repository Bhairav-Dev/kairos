/**
 * Texts of the screens Kairos added itself (the to-do list, the model library). They are English only for now: the ten languages of the rest of
 * the app come from Strata's catalogs, and a text that went through tr() without being in them would look translated and not be.
 * Same form as tr(): {0}, {1} take the values.
 */
export const say = (text: string, values: (string | number)[] = []) => text.replace(/\{(\d+)\}/g, (whole, n) => String(values[Number(n)] ?? whole));
