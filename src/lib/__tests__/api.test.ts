import { describe, it, expect, vi, beforeEach } from "vitest";
import { ApiError, auth, recipes, setAccessToken, stock } from "../api";

// Réinitialise le token d'accès en mémoire avant chaque test.
// _refreshPromise se remet à null dans le finally de silentRefresh()
// après chaque appel complet, donc aucun export supplémentaire n'est nécessaire.
beforeEach(() => {
  setAccessToken(null);
  vi.restoreAllMocks();
});

describe("api — déduplication du refresh silencieux", () => {
  it("n'émet qu'un seul appel à /api/auth/refresh quand plusieurs requêtes reçoivent un 401 simultanément", async () => {
    // Compteurs pour maîtriser les séquences d'appels
    let refreshCallCount = 0;
    // Les deux appels à /auth/me vont d'abord recevoir 401 (token null),
    // déclencher silentRefresh(), puis être retentés avec le nouveau token.
    let meCallCount = 0;

    const mockFetch = vi.fn().mockImplementation((url: string) => {
      // Appel vers le proxy de refresh
      if (url === "/api/auth/refresh") {
        refreshCallCount += 1;
        if (refreshCallCount > 1) {
          // Si le refresh est appelé plus d'une fois, la déduplication a échoué.
          return Promise.reject(new Error("refresh appelé plus d'une fois"));
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          statusText: "OK",
          json: () => Promise.resolve({ access_token: "refreshed-token" }),
        } as Response);
      }

      // Appels vers le backend (/auth/me via API_URL = http://localhost:3000)
      if (typeof url === "string" && url.includes("/auth/me")) {
        meCallCount += 1;
        // Les deux premiers appels (sans token) reçoivent 401 pour déclencher
        // le refresh. Les suivants (après retry avec le nouveau token) réussissent.
        if (meCallCount <= 2) {
          return Promise.resolve({
            ok: false,
            status: 401,
            statusText: "Unauthorized",
            json: () => Promise.resolve({ message: "Unauthorized" }),
          } as Response);
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          statusText: "OK",
          json: () =>
            Promise.resolve({
              id: "1",
              email: "user@test.fr",
              pseudo: "sophie",
            }),
        } as Response);
      }

      return Promise.reject(new Error(`URL non gérée par le mock : ${url}`));
    });

    vi.stubGlobal("fetch", mockFetch);

    // Les deux appels simultanés à auth.me() reçoivent 401 et déclenchent
    // silentRefresh() en même temps. La déduplication via _refreshPromise
    // garantit qu'un seul fetch vers /api/auth/refresh est émis.
    const [result1, result2] = await Promise.all([auth.me(), auth.me()]);

    expect(result1).toMatchObject({ id: "1" });
    expect(result2).toMatchObject({ id: "1" });

    // Vérification centrale : un seul appel au proxy de refresh
    const refreshCalls = mockFetch.mock.calls.filter(
      (call) => call[0] === "/api/auth/refresh",
    );
    expect(refreshCalls).toHaveLength(1);
  });
});

function jsonResponse(
  status: number,
  body: unknown,
  statusText = "",
): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    json: () => Promise.resolve(body),
  } as Response;
}

describe("api : import de recette", () => {
  it("importPreview envoie l'adresse en POST et rend l'aperçu", async () => {
    const body = {
      draft: { title: "Tarte", ingredients: [], steps: [] },
      warnings: [],
      quota: { limit: 10, remaining: 9 },
    };
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(200, body));
    vi.stubGlobal("fetch", mockFetch);

    const result = await recipes.importPreview("https://exemple.fr/tarte");

    expect(result).toEqual(body);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toMatch(/\/recipes\/import\/preview$/);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      url: "https://exemple.fr/tarte",
    });
  });

  it("importConfirm envoie la charge utile en POST et rend la recette créée", async () => {
    const created = { id: "r1", title: "Tarte", createdIngredients: [] };
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(201, created));
    vi.stubGlobal("fetch", mockFetch);
    const payload = {
      title: "Tarte",
      ingredients: [{ name: "Farine", quantity: 200, unit: "G" as const }],
    };

    const result = await recipes.importConfirm(payload);

    expect(result).toEqual(created);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toMatch(/\/recipes\/import\/confirm$/);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual(payload);
  });

  it("ApiError expose le statut et le quota d'un 429", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(429, {
          message: "Tu as atteint la limite",
          quota: { limit: 10, remaining: 0 },
        }),
      ),
    );

    const error = await recipes
      .importPreview("https://exemple.fr/x")
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    const apiError = error as ApiError;
    expect(apiError.status).toBe(429);
    expect(apiError.message).toBe("Tu as atteint la limite");
    expect(apiError.quota).toEqual({ limit: 10, remaining: 0 });
  });

  it("ApiError garde la liste des messages de validation et les joint dans message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse(400, { message: ["A", "B"] })),
    );

    const error = (await recipes
      .importConfirm({ title: "", ingredients: [] })
      .catch((e: unknown) => e)) as ApiError;

    expect(error.status).toBe(400);
    expect(error.message).toBe("A, B");
    expect(error.messages).toEqual(["A", "B"]);
    expect(error.quota).toBeUndefined();
  });

  it("ApiError ignore un quota mal formé et reste compatible avec l'ancien constructeur", () => {
    const legacy = new ApiError(404, "Introuvable");
    expect(legacy.status).toBe(404);
    expect(legacy.messages).toEqual(["Introuvable"]);
    expect(legacy.quota).toBeUndefined();
  });

  it("ApiError : un quota qui n'est pas numérique est ignoré", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(429, { message: "x", quota: { limit: "a" } }),
        ),
    );
    const error = (await recipes
      .importPreview("https://exemple.fr/x")
      .catch((e: unknown) => e)) as ApiError;
    expect(error.quota).toBeUndefined();
  });
});

describe("api : Retry-After des refus d'écriture de stock", () => {
  async function refusal(headers?: Headers) {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ...jsonResponse(503, { message: "Le serveur est occupé" }),
        headers,
      }),
    );
    return (await stock.remove("s1").catch((e: unknown) => e)) as ApiError;
  }

  it("expose le délai quand l'en-tête est lisible", async () => {
    const error = await refusal(new Headers({ "Retry-After": "2" }));
    expect(error.status).toBe(503);
    expect(error.retryAfterSeconds).toBe(2);
  });

  it("laisse le délai absent quand l'en-tête manque ou est illisible", async () => {
    expect((await refusal(new Headers())).retryAfterSeconds).toBeUndefined();
    expect(
      (await refusal(new Headers({ "Retry-After": "bientôt" })))
        .retryAfterSeconds,
    ).toBeUndefined();
    expect((await refusal(undefined)).retryAfterSeconds).toBeUndefined();
  });
});
