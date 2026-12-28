/**
 * Logique pure de l'import de recette : aucune dépendance à React ni au réseau.
 *
 * Le brouillon (`ImportDraft`) est le contrat entre une SOURCE (adresse web
 * aujourd'hui, dictée vocale plus tard) et l'écran de relecture. Tout ce qui
 * suit ne connaît que le brouillon : une autre source n'a qu'à produire le même.
 */

import { ApiError } from "./api";
import { readableMessages, type MessageContext } from "./validation-messages";
import type {
  ImportConfirmIngredient,
  ImportConfirmPayload,
  ImportDraft,
  Unit,
} from "./types";

/** Ce que rend une source de brouillon à l'écran de relecture. */
export interface DraftSourceResult {
  draft: ImportDraft;
  /** Points à vérifier signalés par la source ; vide si rien à signaler. */
  warnings: string[];
}

// Bornes de l'API (backend `recipe-import.constants.ts` et DTO de confirmation).
// Les longueurs des textes libres sont dans `limits.ts`, partagées avec les
// formulaires de saisie.
export const MAX_INGREDIENTS = 100;
export const MAX_STEPS = 100;
export const MAX_SERVINGS = 500;
/** Durées : 30 jours, comme l'API. */
export const MAX_MINUTES = 43_200;
export const MAX_QUANTITY = 1_000_000;
/** Corps JSON accepté par la confirmation (64 Ko) : au-delà, l'API répond 413. */
export const MAX_PAYLOAD_BYTES = 64 * 1024;

/* -------------------------------------------------------------------------- */
/* État éditable                                                              */
/* -------------------------------------------------------------------------- */

export interface ReviewIngredient {
  key: string;
  /** Ingrédient du catalogue ; null quand la ligne désigne un ingrédient à créer. */
  ingredientId: string | null;
  name: string;
  /** Texte saisi : peut être vide ou invalide pendant la relecture. */
  quantity: string;
  unit: Unit;
  toCreate: boolean;
  unitMismatch: boolean;
  rawText: string;
}

export interface ReviewStep {
  key: string;
  instruction: string;
}

export interface ReviewDraft {
  title: string;
  description: string;
  servings: string;
  prepTimeMin: string;
  cookTimeMin: string;
  sourceUrl: string;
  ingredients: ReviewIngredient[];
  steps: ReviewStep[];
}

const defaultKey = () => crypto.randomUUID();

function numberToText(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value)
    ? String(value)
    : "";
}

/** Convertit le brouillon reçu en état éditable (tout en texte, une clé par ligne). */
export function draftToReview(
  draft: ImportDraft,
  newKey: () => string = defaultKey,
): ReviewDraft {
  return {
    title: draft.title ?? "",
    description: draft.description ?? "",
    servings: numberToText(draft.servings),
    prepTimeMin: numberToText(draft.prepTimeMin),
    cookTimeMin: numberToText(draft.cookTimeMin),
    sourceUrl: draft.sourceUrl ?? "",
    ingredients: draft.ingredients.map((line) => ({
      key: newKey(),
      // Une ligne sans identifiant est à créer, quoi que dise `toCreate`.
      ingredientId: line.ingredientId ?? null,
      name: line.name ?? "",
      quantity: numberToText(line.quantity),
      unit: line.unit,
      toCreate: line.toCreate || !line.ingredientId,
      unitMismatch: Boolean(line.unitMismatch),
      rawText: line.rawText ?? "",
    })),
    steps: [...draft.steps]
      .sort((a, b) => a.stepOrder - b.stepOrder)
      .map((step) => ({ key: newKey(), instruction: step.instruction ?? "" })),
  };
}

/* -------------------------------------------------------------------------- */
/* Validation                                                                 */
/* -------------------------------------------------------------------------- */

/** Quantité saisie : nombre fini strictement positif (virgule décimale admise). */
export function parseQuantity(text: string): number | null {
  const value = text.trim().replace(",", ".");
  if (value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export type QuantityProblem = "missing" | "too-large";

/** Ce qui ne va pas dans une quantité saisie ; `null` si elle est valable. */
export function quantityProblem(text: string): QuantityProblem | null {
  const parsed = parseQuantity(text);
  if (parsed === null) return "missing";
  return parsed > MAX_QUANTITY ? "too-large" : null;
}

export interface IncompleteLine {
  key: string;
  quantityMissing: boolean;
  nameMissing: boolean;
}

export type NumericField = "prepTimeMin" | "cookTimeMin" | "servings";

export interface FieldProblem {
  field: NumericField;
  /** Message qui nomme le champ. */
  message: string;
}

export interface ReviewValidation {
  ok: boolean;
  titleMissing: boolean;
  noIngredients: boolean;
  /** Plus de `MAX_INGREDIENTS` lignes. */
  tooManyIngredients: boolean;
  /** Champs numériques hors bornes, dans l'ordre d'affichage. */
  fieldProblems: FieldProblem[];
  /** Lignes à compléter, dans l'ordre d'affichage. */
  incompleteLines: IncompleteLine[];
  /** Clés des lignes dont la quantité dépasse `MAX_QUANTITY`. */
  oversizedLines: string[];
}

function isIntegerBetween(text: string, min: number, max: number): boolean {
  const value = text.trim().replace(",", ".");
  if (value === "") return true;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max;
}

const FIELD_RULES: {
  field: NumericField;
  min: number;
  max: number;
  message: string;
}[] = [
  {
    field: "prepTimeMin",
    min: 0,
    max: MAX_MINUTES,
    message:
      "Préparation : indique un nombre entier de minutes, de 0 à 43 200.",
  },
  {
    field: "cookTimeMin",
    min: 0,
    max: MAX_MINUTES,
    message: "Cuisson : indique un nombre entier de minutes, de 0 à 43 200.",
  },
  {
    field: "servings",
    min: 1,
    max: MAX_SERVINGS,
    message: "Portions : indique un nombre entier de 1 à 500.",
  },
];

export function validateReview(review: ReviewDraft): ReviewValidation {
  const titleMissing = review.title.trim() === "";
  const noIngredients = review.ingredients.length === 0;
  const tooManyIngredients = review.ingredients.length > MAX_INGREDIENTS;
  const fieldProblems: FieldProblem[] = FIELD_RULES.filter(
    (rule) => !isIntegerBetween(review[rule.field], rule.min, rule.max),
  ).map(({ field, message }) => ({ field, message }));
  const incompleteLines: IncompleteLine[] = [];
  const oversizedLines: string[] = [];
  for (const line of review.ingredients) {
    const problem = quantityProblem(line.quantity);
    const quantityMissing = problem === "missing";
    const nameMissing = line.toCreate && line.name.trim() === "";
    if (quantityMissing || nameMissing) {
      incompleteLines.push({ key: line.key, quantityMissing, nameMissing });
    }
    if (problem === "too-large") oversizedLines.push(line.key);
  }
  return {
    ok:
      !titleMissing &&
      !noIngredients &&
      !tooManyIngredients &&
      fieldProblems.length === 0 &&
      incompleteLines.length === 0 &&
      oversizedLines.length === 0,
    titleMissing,
    noIngredients,
    tooManyIngredients,
    fieldProblems,
    incompleteLines,
    oversizedLines,
  };
}

export function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

/** Message français décrivant ce qui empêche l'envoi ; vide si tout est complet. */
export function validationMessage(validation: ReviewValidation): string {
  const parts: string[] = [];
  if (validation.titleMissing) parts.push("Le titre est obligatoire.");
  for (const problem of validation.fieldProblems) parts.push(problem.message);
  if (validation.noIngredients) {
    parts.push("La recette doit avoir au moins un ingrédient.");
  }
  if (validation.tooManyIngredients) {
    parts.push(
      `La recette ne peut pas avoir plus de ${MAX_INGREDIENTS} ingrédients.`,
    );
  }
  const count = validation.incompleteLines.length;
  if (count > 0) {
    parts.push(
      `${count} ${plural(count, "ligne d'ingrédient est", "lignes d'ingrédients sont")} à compléter : chaque ligne a besoin d'une quantité supérieure à 0 et d'un nom.`,
    );
  }
  const oversized = validation.oversizedLines.length;
  if (oversized > 0) {
    parts.push(
      `${oversized} ${plural(oversized, "quantité dépasse", "quantités dépassent")} 1 000 000 : réduis-${plural(oversized, "la", "les")}.`,
    );
  }
  return parts.join(" ");
}

/* -------------------------------------------------------------------------- */
/* Charge utile de confirmation                                               */
/* -------------------------------------------------------------------------- */

function optionalNumber(text: string): number | undefined {
  const value = text.trim().replace(",", ".");
  if (value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function optionalText(text: string): string | undefined {
  const value = text.trim();
  return value === "" ? undefined : value;
}

/**
 * Règles de construction :
 * - une ligne envoie `ingredientId` SEUL si elle est rapprochée (`toCreate`
 *   faux), `name` SEUL sinon ; jamais les deux, jamais aucun ;
 * - `rawText`, `toCreate` et `unitMismatch` ne partent pas ;
 * - les champs vides sont omis (l'API refuse `null`) ; les textes sont rognés ;
 * - les étapes vides sont retirées, les autres renumérotées de 1 à n.
 */
export function buildConfirmPayload(
  review: ReviewDraft,
):
  | { ok: true; payload: ImportConfirmPayload }
  | { ok: false; validation: ReviewValidation } {
  const validation = validateReview(review);
  if (!validation.ok) return { ok: false, validation };

  const ingredients: ImportConfirmIngredient[] = review.ingredients.map(
    (line) => {
      const quantity = parseQuantity(line.quantity) as number;
      return line.toCreate || !line.ingredientId
        ? { name: line.name.trim(), quantity, unit: line.unit }
        : { ingredientId: line.ingredientId, quantity, unit: line.unit };
    },
  );

  const steps = review.steps
    .map((step) => step.instruction.trim())
    .filter((instruction) => instruction !== "")
    .map((instruction, index) => ({ stepOrder: index + 1, instruction }));

  const payload: ImportConfirmPayload = {
    title: review.title.trim(),
    ingredients,
  };
  const description = optionalText(review.description);
  if (description !== undefined) payload.description = description;
  const servings = optionalNumber(review.servings);
  if (servings !== undefined) payload.servings = servings;
  const prepTimeMin = optionalNumber(review.prepTimeMin);
  if (prepTimeMin !== undefined) payload.prepTimeMin = prepTimeMin;
  const cookTimeMin = optionalNumber(review.cookTimeMin);
  if (cookTimeMin !== undefined) payload.cookTimeMin = cookTimeMin;
  const sourceUrl = optionalText(review.sourceUrl);
  if (sourceUrl !== undefined) payload.sourceUrl = sourceUrl;
  if (steps.length > 0) payload.steps = steps;

  return { ok: true, payload };
}

/** Vrai si le corps JSON dépasse le plafond de l'API (413 sinon). */
export function isPayloadTooLarge(payload: ImportConfirmPayload): boolean {
  return (
    new TextEncoder().encode(JSON.stringify(payload)).length > MAX_PAYLOAD_BYTES
  );
}

/* -------------------------------------------------------------------------- */
/* Erreurs                                                                    */
/* -------------------------------------------------------------------------- */

export type ImportErrorKind =
  | "empty"
  | "refused"
  | "no-recipe"
  | "quota"
  | "rate"
  | "unreachable"
  | "busy"
  | "session"
  | "network"
  | "gateway"
  | "not-found"
  | "forbidden"
  | "conflict"
  | "too-large"
  | "validation"
  | "server";

export interface ImportErrorInfo {
  kind: ImportErrorKind;
  message: string;
  /** Messages détaillés du serveur (validation) ; vide sinon. */
  details: string[];
}

export function importError(
  kind: ImportErrorKind,
  message: string,
  details: string[] = [],
): ImportErrorInfo {
  return { kind, message, details };
}

/** Erreurs communes à l'aperçu et à la confirmation. */
export function sessionExpiredError(): ImportErrorInfo {
  return importError(
    "session",
    "Ta session a expiré. Reconnecte-toi, puis réessaie.",
  );
}

export function rateLimitedError(): ImportErrorInfo {
  return importError(
    "rate",
    "Trop de demandes en peu de temps. Attends une minute, puis réessaie.",
  );
}

export function serviceBusyError(): ImportErrorInfo {
  return importError(
    "busy",
    "Le service est occupé, réessaie dans un instant.",
  );
}

/* -------------------------------------------------------------------------- */
/* Statut HTTP vers message : confirmation                                    */
/* -------------------------------------------------------------------------- */

/** Libellés que la source du brouillon fournit à la confirmation. */
export interface ConfirmErrorHints {
  /**
   * Fin du message du 404 (ingrédient du catalogue introuvable) et du 403
   * (ingrédient d'un autre catalogue) : ce que l'utilisateur doit faire avec
   * CETTE source pour refaire le rapprochement.
   */
  reconcileHint: string;
}

// Après un envoi sans réponse exploitable, la recette a pu être créée : le dire
// évite qu'un nouvel essai fasse un doublon.
const UNCONFIRMED_MESSAGE =
  "Le serveur n'a pas répondu à temps. La recette a peut-être été enregistrée : vérifie ta liste de recettes avant de réessayer. Tes modifications sont conservées ici.";

/**
 * Transforme l'erreur de la confirmation en message français. Une erreur qui
 * n'est pas une `ApiError` (réseau coupé) et un délai de passerelle (408, 502,
 * 504) peuvent survenir après la création : même avertissement.
 */
export function describeConfirmError(
  error: unknown,
  hints: ConfirmErrorHints,
  context: MessageContext = {},
): ImportErrorInfo {
  if (!(error instanceof ApiError)) {
    return importError("network", UNCONFIRMED_MESSAGE);
  }

  switch (error.status) {
    case 400:
      return importError(
        "validation",
        "Le serveur refuse cette recette. Corrige ce qui suit, puis réessaie :",
        readableMessages(error.messages, context),
      );
    case 401:
      return sessionExpiredError();
    case 403:
      return importError(
        "forbidden",
        `Un ingrédient de cette recette n'est pas dans ton catalogue. ${hints.reconcileHint}`,
      );
    case 404:
      return importError(
        "not-found",
        `Un ingrédient de ton catalogue est introuvable : il a peut-être été supprimé. ${hints.reconcileHint}`,
      );
    case 409:
      return importError(
        "conflict",
        "Un ingrédient de cette recette vient d'être créé par une autre demande. Réessaie dans un instant.",
      );
    case 413:
      return importError(
        "too-large",
        "Cette recette est trop volumineuse pour être enregistrée. Raccourcis la description ou les étapes, puis réessaie.",
      );
    case 429:
      return rateLimitedError();
    case 408:
    case 502:
    case 504:
      return importError("gateway", UNCONFIRMED_MESSAGE);
    case 503:
      return serviceBusyError();
    default:
      return importError(
        "server",
        "Une erreur est survenue pendant l'enregistrement. Tes modifications sont conservées : réessaie dans quelques instants.",
      );
  }
}

/** Message de plafond atteint, avant même l'appel (corps de plus de 64 Ko). */
export function tooLargeError(): ImportErrorInfo {
  return describeConfirmError(new ApiError(413, "too large"), {
    reconcileHint: "",
  });
}
