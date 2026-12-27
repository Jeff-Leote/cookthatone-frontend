export type Unit =
  | "G"
  | "KG"
  | "ML"
  | "CL"
  | "L"
  | "PIECE"
  | "CUILLERE_A_SOUPE"
  | "CUILLERE_A_CAFE"
  | "TASSE"
  | "PINCEE";

export type MealSlot = "MIDI" | "SOIR";

export interface User {
  id: string;
  email: string;
  pseudo: string;
  emailVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuthResponse {
  access_token: string;
}

export interface RegisterResponse {
  message: string;
}

export interface Ingredient {
  id: string;
  name: string;
  defaultUnit: Unit;
  // Poids (g) d'une cuillère à soupe : relie poids et volume pour cet ingrédient.
  gramsPerTablespoon?: number | null;
}

export interface RecipeIngredient {
  id: string;
  ingredientId: string;
  quantity: number;
  unit: Unit;
  ingredient?: Ingredient;
}

export interface RecipeStep {
  id: string;
  stepOrder: number;
  instruction: string;
}

export interface Recipe {
  id: string;
  title: string;
  description: string | null;
  prepTimeMin: number | null;
  cookTimeMin: number | null;
  servings: number;
  // Adresse de la page d'origine ; null si aucune source n'est renseignée.
  sourceUrl: string | null;
  createdAt: string;
  updatedAt: string;
  recipeIngredients?: RecipeIngredient[];
  steps?: RecipeStep[];
}

// Référence réduite à une recette, telle que l'API la renvoie dans une entrée de calendrier.
export type RecipeRef = Pick<Recipe, "id" | "title">;

export interface CalendarEntry {
  id: string;
  recipeId: string;
  plannedDate: string;
  mealSlot: MealSlot;
  servings: number;
  done: boolean;
  actualRecipeId: string | null;
  validatedAt: string | null;
  createdAt: string;
  recipe?: RecipeRef;
  actualRecipe?: RecipeRef | null;
}

export interface StockItem {
  id: string;
  ingredientId: string;
  quantity: number;
  unit: Unit;
  expiresAt: string | null;
  updatedAt: string;
  ingredient?: Ingredient;
}

export interface ShoppingItem {
  id: string;
  ingredientId: string;
  quantityNeeded: number;
  quantityInStock: number;
  unit: Unit;
  checked: boolean;
  ingredient?: Ingredient;
}

export interface ShoppingList {
  id: string;
  periodStart: string;
  periodEnd: string;
  validated: boolean;
  createdAt: string;
  items?: ShoppingItem[];
}

// Import de recette. Le brouillon est le contrat commun entre une source
// (adresse web aujourd'hui, voix demain) et l'écran de relecture.
export interface ImportDraftIngredient {
  // Ingrédient du catalogue rapproché ; null quand il reste à créer.
  ingredientId: string | null;
  // null quand la source ne donne pas de quantité : l'utilisateur la complète.
  quantity: number | null;
  unit: Unit;
  name: string;
  // Ligne telle que lue dans la source.
  rawText: string;
  toCreate: boolean;
  unitMismatch: boolean;
}

export interface ImportDraftStep {
  stepOrder: number;
  instruction: string;
}

export interface ImportDraft {
  title: string;
  description?: string;
  servings?: number;
  prepTimeMin?: number;
  cookTimeMin?: number;
  sourceUrl?: string;
  ingredients: ImportDraftIngredient[];
  steps: ImportDraftStep[];
}

export interface ImportQuota {
  limit: number;
  remaining: number;
}

export interface ImportPreview {
  draft: ImportDraft;
  warnings: string[];
  quota: ImportQuota;
}

// Une ligne désigne son ingrédient par `ingredientId` OU par `name`, jamais les deux.
export interface ImportConfirmIngredient {
  ingredientId?: string;
  name?: string;
  quantity: number;
  unit: Unit;
}

export interface ImportConfirmPayload {
  title: string;
  description?: string;
  servings?: number;
  prepTimeMin?: number;
  cookTimeMin?: number;
  sourceUrl?: string;
  ingredients: ImportConfirmIngredient[];
  steps?: { stepOrder: number; instruction: string }[];
}

export interface ImportConfirmResult extends Recipe {
  createdIngredients: { id: string; name: string }[];
}
