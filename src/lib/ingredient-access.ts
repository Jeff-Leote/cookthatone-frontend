/**
 * Ingrédient inaccessible : l'API répond 404 pour un identifiant inconnu et
 * 403 pour un ingrédient qui appartient à un autre utilisateur. L'interface
 * n'envoie jamais l'identifiant d'un ingrédient d'un autre catalogue : ces cas
 * ne viennent que de données périmées (autre onglet, autre compte). Le message
 * neutre ci-dessous évite d'afficher le texte brut du serveur ; il ne cache pas
 * la différence entre les deux cas, que l'API expose déjà par son code.
 */

import { ApiError } from "./api";

export const INGREDIENT_UNAVAILABLE_MESSAGE =
  "Cet ingrédient n'est plus disponible dans ton catalogue.";

/** 404 ou 403 : l'ingrédient visé n'est pas (ou plus) dans le catalogue. */
export function isIngredientGoneError(error: unknown): error is ApiError {
  return (
    error instanceof ApiError && (error.status === 404 || error.status === 403)
  );
}
