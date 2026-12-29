/**
 * Longueurs maximales des textes libres, identiques à celles de l'API
 * (Jeff-Leote/cookthatone-backend#133, backend `src/common/limits.ts`) : si
 * l'API change une borne, elle change ici dans le même temps.
 *
 * L'API mesure la valeur nettoyée (balisage et espaces de début et de fin
 * retirés) en unités UTF-16, comme l'attribut `maxLength` d'un champ et
 * `String.length` : un emoji compte 2, de part et d'autre.
 */
export const MAX_TITLE_LENGTH = 200;
export const MAX_DESCRIPTION_LENGTH = 2000;
export const MAX_STEP_LENGTH = 2000;
export const MAX_INGREDIENT_NAME_LENGTH = 120;

/** Part de la borne à partir de laquelle un compteur apparaît (80 %). */
export const COUNTER_THRESHOLD = 0.8;

/**
 * Où en est un texte par rapport à sa borne : `far` (rien à montrer), `near`
 * (compteur affiché), `full` (borne atteinte), `over` (borne dépassée, ce qui
 * n'arrive qu'avec un texte déjà enregistré plus long que la borne).
 */
export type LengthLevel = "far" | "near" | "full" | "over";

export function lengthLevel(length: number, max: number): LengthLevel {
  if (length > max) return "over";
  if (length === max) return "full";
  return length >= max * COUNTER_THRESHOLD ? "near" : "far";
}
