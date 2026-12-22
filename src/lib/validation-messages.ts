/**
 * Messages de validation de l'API (400) rendus lisibles.
 *
 * Pour un élément d'une liste, l'API préfixe son message du chemin de
 * l'élément : `steps.0.L'instruction ne peut pas dépasser 2000 caractères`,
 * `ingredients.1.Le nom ne peut pas dépasser 120 caractères`. Ce chemin n'est
 * jamais affiché tel quel : il devient « Étape 1 : » ou « Ingrédient 2 : ».
 */

import { ApiError } from "./api";

export interface MessageContext {
  /**
   * Numéro affiché de chaque étape envoyée, dans l'ordre d'envoi. Les étapes
   * vides ne partent pas : sans cette table, le numéro lu dans le chemin ne
   * serait plus celui que l'utilisateur voit à l'écran.
   */
  stepNumbers?: number[];
}

const LIST_PATH = /^([A-Za-z]+)\.(\d+)\.([\s\S]*)$/;
const ANY_PATH = /^(?:[A-Za-z]+\.\d+\.)+/;

// Minuscule en début de phrase après « : », sauf pour un sigle (« URL »).
function lowerFirst(text: string): string {
  return /^\p{Lu}['’\p{Ll}]/u.test(text)
    ? text.charAt(0).toLowerCase() + text.slice(1)
    : text;
}

export function readableMessage(
  message: string,
  context: MessageContext = {},
): string {
  const match = LIST_PATH.exec(message);
  if (!match) return message;
  const [, list, rawIndex, rest] = match;
  const index = Number(rawIndex);
  const text = lowerFirst(rest.replace(ANY_PATH, ""));
  if (list === "steps") {
    return `Étape ${context.stepNumbers?.[index] ?? index + 1} : ${text}`;
  }
  if (list === "ingredients") return `Ingrédient ${index + 1} : ${text}`;
  return rest.replace(ANY_PATH, "");
}

export function readableMessages(
  messages: string[],
  context: MessageContext = {},
): string[] {
  return messages.map((message) => readableMessage(message, context));
}

/**
 * Texte d'une erreur à montrer dans l'alerte d'un formulaire : les messages de
 * l'API rendus lisibles, ou `fallback` quand l'erreur ne vient pas de l'API.
 */
export function apiErrorText(
  error: unknown,
  fallback: string,
  context: MessageContext = {},
): string {
  return error instanceof ApiError
    ? readableMessages(error.messages, context).join(", ")
    : fallback;
}
