import type {
  CalendarEntry,
  ImportConfirmPayload,
  ImportConfirmResult,
  ImportPreview,
  ImportQuota,
  Ingredient,
  MealSlot,
  Recipe,
  RecipeStep,
  RegisterResponse,
  ShoppingItem,
  ShoppingList,
  StockItem,
  Unit,
  User,
} from "./types";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

// Le jeton d'accès est gardé en mémoire uniquement : invisible au JS tiers
// (pas de localStorage) et absent du DOM. Il est perdu au rechargement ;
// auth-context restaure la session via un refresh silencieux au montage.
let _accessToken: string | null = null;
// Déduplique les refreshs simultanés : si plusieurs requêtes échouent en 401
// en même temps, un seul appel à /api/auth/refresh est émis.
let _refreshPromise: Promise<boolean> | null = null;

export function setAccessToken(token: string | null): void {
  _accessToken = token;
}

async function silentRefresh(): Promise<boolean> {
  if (_refreshPromise) return _refreshPromise;
  _refreshPromise = fetch("/api/auth/refresh", { method: "POST" })
    .then(async (res) => {
      if (!res.ok) {
        _accessToken = null;
        return false;
      }
      const data = (await res.json()) as { access_token: string };
      _accessToken = data.access_token;
      return true;
    })
    .catch(() => {
      _accessToken = null;
      return false;
    })
    .finally(() => {
      _refreshPromise = null;
    });
  return _refreshPromise;
}

export interface ApiErrorDetails {
  // Messages de validation tels que l'API les renvoie (liste), `message` les joint.
  messages?: string[];
  // Présent sur le 429 du quota d'imports : `remaining` vaut 0.
  quota?: ImportQuota;
  // Délai de l'en-tête `Retry-After` en secondes, quand le navigateur le laisse lire.
  retryAfterSeconds?: number;
}

export class ApiError extends Error {
  messages: string[];
  quota?: ImportQuota;
  retryAfterSeconds?: number;

  constructor(
    public status: number,
    message: string,
    details: ApiErrorDetails = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.messages = details.messages ?? [message];
    this.quota = details.quota;
    this.retryAfterSeconds = details.retryAfterSeconds;
  }
}

// `Retry-After` en secondes. Entre origines, le navigateur ne laisse lire que
// les en-têtes que l'API expose : sinon la valeur est absente (`undefined`).
function readRetryAfter(headers: Headers | undefined): number | undefined {
  const raw = headers?.get("Retry-After");
  if (!raw) return undefined;
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
}

function readQuota(value: unknown): ImportQuota | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { limit, remaining } = value as Record<string, unknown>;
  return typeof limit === "number" &&
    Number.isFinite(limit) &&
    typeof remaining === "number" &&
    Number.isFinite(remaining)
    ? { limit, remaining }
    : undefined;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  isRetry = false,
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Content-Type", "application/json");
  if (_accessToken) headers.set("Authorization", `Bearer ${_accessToken}`);

  const res = await fetch(`${API_URL}${path}`, { ...options, headers });

  if (res.status === 401 && !isRetry) {
    const refreshed = await silentRefresh();
    if (refreshed) return request<T>(path, options, true);
  }

  if (!res.ok) {
    let message = res.statusText;
    const details: ApiErrorDetails = {
      retryAfterSeconds: readRetryAfter(res.headers),
    };
    try {
      const body = (await res.json()) as {
        message?: string | string[];
        quota?: unknown;
      };
      if (Array.isArray(body.message)) {
        message = body.message.join(", ");
        details.messages = body.message.filter((m) => typeof m === "string");
      } else {
        message = body.message ?? message;
      }
      details.quota = readQuota(body.quota);
    } catch {
      // pas de corps JSON exploitable, on garde le statusText
    }
    throw new ApiError(res.status, message, details);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

async function proxyRequest(
  path: string,
  body: unknown,
): Promise<{ access_token: string }> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let message = res.statusText;
    try {
      const data = (await res.json()) as { message?: string | string[] };
      message = Array.isArray(data.message)
        ? data.message.join(", ")
        : (data.message ?? message);
    } catch {
      // pas de corps JSON exploitable
    }
    throw new ApiError(res.status, message);
  }
  return (await res.json()) as { access_token: string };
}

export const auth = {
  login: async (data: { email: string; password: string }): Promise<void> => {
    const { access_token } = await proxyRequest("/api/auth/login", data);
    _accessToken = access_token;
  },
  logout: async (): Promise<void> => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    _accessToken = null;
  },
  refresh: silentRefresh,
  me: () => request<User>("/auth/me"),
  register: (data: { email: string; pseudo: string; password: string }) =>
    request<RegisterResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  forgotPassword: (data: { email: string }) =>
    request<{ message: string }>("/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  resetPassword: (data: { token: string; newPassword: string }) =>
    request<{ message: string }>("/auth/reset-password", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  resendVerification: (data: { email: string }) =>
    request<{ message: string }>("/auth/resend-verification", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  changePassword: (data: { currentPassword: string; newPassword: string }) =>
    request<{ message: string }>("/auth/change-password", {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
};

export const recipes = {
  list: (
    params?: { search?: string; page?: number; limit?: number },
    signal?: AbortSignal,
  ) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set("search", params.search);
    if (params?.page) qs.set("page", String(params.page));
    if (params?.limit) qs.set("limit", String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<Recipe[]>(`/recipes${suffix}`, { signal });
  },
  get: (id: string) => request<Recipe>(`/recipes/${id}`),
  create: (data: {
    title: string;
    description?: string;
    prepTimeMin?: number;
    cookTimeMin?: number;
    servings?: number;
    // À omettre quand il n'y a pas de source : l'API refuse `null` à la création.
    sourceUrl?: string;
    ingredients?: { ingredientId: string; quantity: number; unit: Unit }[];
    steps?: { stepOrder: number; instruction: string }[];
  }) =>
    request<Recipe>("/recipes", { method: "POST", body: JSON.stringify(data) }),
  // `sourceUrl` : une chaîne remplace la source, `null` l'efface, l'absence ne change rien.
  update: (id: string, data: Partial<Recipe>) =>
    request<Recipe>(`/recipes/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  remove: (id: string) => request<void>(`/recipes/${id}`, { method: "DELETE" }),
  addIngredient: (
    id: string,
    data: { ingredientId: string; quantity: number; unit: Unit },
  ) =>
    request(`/recipes/${id}/ingredients`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateIngredient: (
    id: string,
    ingredientId: string,
    data: { quantity?: number; unit?: Unit },
  ) =>
    request(`/recipes/${id}/ingredients/${ingredientId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  removeIngredient: (id: string, ingredientId: string) =>
    request<void>(`/recipes/${id}/ingredients/${ingredientId}`, {
      method: "DELETE",
    }),
  replaceSteps: (
    id: string,
    steps: { stepOrder: number; instruction: string }[],
  ) =>
    request<RecipeStep[]>(`/recipes/${id}/steps`, {
      method: "PUT",
      body: JSON.stringify({ steps }),
    }),
  // Aperçu d'une recette lue sur une page web : n'enregistre rien. Chaque
  // tentative valide compte dans le quota du jour (10 par utilisateur).
  importPreview: (url: string) =>
    request<ImportPreview>("/recipes/import/preview", {
      method: "POST",
      body: JSON.stringify({ url }),
    }),
  // Enregistre le brouillon relu : crée les ingrédients manquants puis la recette.
  importConfirm: (payload: ImportConfirmPayload) =>
    request<ImportConfirmResult>("/recipes/import/confirm", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};

export const ingredients = {
  list: () => request<Ingredient[]>("/ingredients"),
  create: (data: {
    name: string;
    defaultUnit: Unit;
    gramsPerTablespoon?: number;
  }) =>
    request<Ingredient>("/ingredients", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  update: (
    id: string,
    data: { name?: string; defaultUnit?: Unit; gramsPerTablespoon?: number },
  ) =>
    request<Ingredient>(`/ingredients/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  remove: (id: string) =>
    request<void>(`/ingredients/${id}`, { method: "DELETE" }),
};

export const calendar = {
  week: (date?: string) => {
    const query = date ? `?date=${date}` : "";
    return request<CalendarEntry[]>(`/calendar/week${query}`);
  },
  range: (from: string, to: string) =>
    request<CalendarEntry[]>(`/calendar?from=${from}&to=${to}`),
  create: (data: {
    recipeId: string;
    plannedDate: string;
    mealSlot: MealSlot;
    servings: number;
  }) =>
    request<CalendarEntry>("/calendar", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  move: (id: string, data: { plannedDate: string; mealSlot: MealSlot }) =>
    request<CalendarEntry>(`/calendar/${id}/move`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  validate: (id: string, data: { done: boolean; actualRecipeId?: string }) =>
    request<CalendarEntry>(`/calendar/${id}/validate`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  remove: (id: string) =>
    request<void>(`/calendar/${id}`, { method: "DELETE" }),
};

export const stock = {
  list: (expiringSoon?: boolean) =>
    request<StockItem[]>(`/stock${expiringSoon ? "?expiringSoon=true" : ""}`),
  create: (data: {
    ingredientId: string;
    quantity: number;
    unit: Unit;
    expiresAt?: string;
  }) =>
    request<StockItem>("/stock", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  update: (id: string, data: { quantity?: number; expiresAt?: string }) =>
    request<StockItem>(`/stock/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  remove: (id: string) => request<void>(`/stock/${id}`, { method: "DELETE" }),
};

export const shopping = {
  list: () => request<ShoppingList[]>("/shopping"),
  generate: async (periodStart: string, periodEnd: string) => {
    const result = await request<ShoppingList[] | ShoppingList>(
      "/shopping/generate",
      {
        method: "POST",
        body: JSON.stringify({ periodStart, periodEnd }),
      },
    );
    return Array.isArray(result) ? result : [result];
  },
  get: (id: string) => request<ShoppingList>(`/shopping/${id}`),
  toggleItem: (id: string, itemId: string, checked: boolean) =>
    request<ShoppingItem>(`/shopping/${id}/items/${itemId}`, {
      method: "PATCH",
      body: JSON.stringify({ checked }),
    }),
  validate: (id: string) =>
    request<ShoppingList>(`/shopping/${id}/validate`, { method: "POST" }),
  unvalidate: (id: string) =>
    request<ShoppingList>(`/shopping/${id}/unvalidate`, { method: "POST" }),
  remove: (id: string) =>
    request<void>(`/shopping/${id}`, { method: "DELETE" }),
};
