/**
 * Refus « réessaie dans un instant » des écritures de stock.
 *
 * L'API répond 409 (autre opération en cours sur cet élément), 429 (trop
 * d'opérations en cours) ou 503 (serveur occupé) sans rien écrire : rejouer la
 * demande est sans risque. Son message est déjà en français, il est affiché
 * tel quel à la place du message générique de l'écran.
 */

import { ApiError } from "./api";

const BUSY_STATUSES = [409, 429, 503];

// Délai conseillé par l'API (`Retry-After: 2`) et plafond du blocage du bouton.
export const DEFAULT_RETRY_DELAY_MS = 2000;

export function isBusyError(error: unknown): error is ApiError {
  return error instanceof ApiError && BUSY_STATUSES.includes(error.status);
}

// Les refus de l'écriture de stock se reconnaissent à cette formule. Le 429 du
// limiteur global de l'API (message en anglais, attente pouvant aller jusqu'à
// une minute) ne la contient pas : il ne doit pas promettre « un instant ».
const STOCK_RETRY_PHRASE = "réessaie dans un instant";

export const RATE_LIMIT_MESSAGE =
  "Trop de demandes en peu de temps : réessaie dans une minute";

/**
 * Texte d'un refus de ce genre, sinon `null` : le message du serveur pour un
 * refus de l'API de stock, un texte fixe pour le 429 du limiteur global.
 */
export function busyErrorText(error: unknown): string | null {
  if (!isBusyError(error)) return null;
  if (error.status === 429 && !error.message.includes(STOCK_RETRY_PHRASE)) {
    return RATE_LIMIT_MESSAGE;
  }
  return error.message;
}

/**
 * Durée pendant laquelle le bouton de l'action refusée reste bloqué : le
 * `Retry-After` du serveur quand il est lisible, sinon 2 s, jamais plus de 2 s.
 */
export function retryDelayMs(error: unknown): number {
  const seconds =
    error instanceof ApiError ? error.retryAfterSeconds : undefined;
  return seconds === undefined
    ? DEFAULT_RETRY_DELAY_MS
    : Math.min(seconds * 1000, DEFAULT_RETRY_DELAY_MS);
}
