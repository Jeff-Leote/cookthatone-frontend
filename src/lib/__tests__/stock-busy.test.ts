import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { ApiError } from "../api";
import {
  busyErrorText,
  isBusyError,
  RATE_LIMIT_MESSAGE,
  retryDelayMs,
} from "../stock-busy";
import { useRetryLock } from "../useRetryLock";

describe("stock-busy : refus « réessaie dans un instant »", () => {
  it.each([409, 429, 503])("reconnaît le statut %i", (status) => {
    expect(isBusyError(new ApiError(status, "Autre"))).toBe(true);
  });

  it.each([409, 503])("garde le message du serveur pour un %i", (status) => {
    const error = new ApiError(status, "Le serveur est occupé");
    expect(busyErrorText(error)).toBe("Le serveur est occupé");
  });

  it("garde le message de l'API de stock pour un 429", () => {
    const message =
      "Trop d'opérations de stock sont en cours, réessaie dans un instant";
    expect(busyErrorText(new ApiError(429, message))).toBe(message);
  });

  it("remplace le 429 du limiteur global par un texte fixe, bloqué 2 s comme les autres", () => {
    const error = new ApiError(429, "ThrottlerException: Too Many Requests");
    expect(isBusyError(error)).toBe(true);
    expect(busyErrorText(error)).toBe(RATE_LIMIT_MESSAGE);
    expect(RATE_LIMIT_MESSAGE).toBe(
      "Trop de demandes en peu de temps : réessaie dans une minute",
    );
    expect(retryDelayMs(error)).toBe(2000);
  });

  it.each([400, 401, 404, 500])("ignore le statut %i", (status) => {
    expect(busyErrorText(new ApiError(status, "Autre"))).toBeNull();
  });

  it("ignore une erreur qui ne vient pas de l'API", () => {
    expect(busyErrorText(new Error("Failed to fetch"))).toBeNull();
  });

  it("bloque 2 s sans Retry-After lisible, et jamais plus de 2 s", () => {
    expect(retryDelayMs(new ApiError(409, "x"))).toBe(2000);
    expect(retryDelayMs(new ApiError(503, "x", { retryAfterSeconds: 1 }))).toBe(
      1000,
    );
    expect(
      retryDelayMs(new ApiError(503, "x", { retryAfterSeconds: 30 })),
    ).toBe(2000);
  });
});

describe("useRetryLock", () => {
  afterEach(() => vi.useRealTimers());

  it("bloque la clé donnée puis la libère après le délai", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useRetryLock());
    expect(result.current.isLocked("a")).toBe(false);
    act(() => result.current.lock("a", 2000));
    expect(result.current.isLocked("a")).toBe(true);
    expect(result.current.isLocked("b")).toBe(false);
    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(result.current.isLocked("a")).toBe(true);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.isLocked("a")).toBe(false);
  });

  it("ignore un lock() appelé après le démontage", () => {
    vi.useFakeTimers();
    const { result, unmount } = renderHook(() => useRetryLock());
    unmount();
    act(() => result.current.lock("a", 2000));
    expect(vi.getTimerCount()).toBe(0);
    expect(result.current.isLocked("a")).toBe(false);
  });
});
