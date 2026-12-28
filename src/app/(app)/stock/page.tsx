"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Package, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  AddStockDialog,
  type StockSubmitRefusal,
} from "@/components/stock/AddStockDialog";
import {
  ApiError,
  ingredients as ingredientsApi,
  stock as stockApi,
} from "@/lib/api";
import { getExpiryStatus, UNIT_LABEL } from "@/lib/format";
import {
  INGREDIENT_UNAVAILABLE_MESSAGE,
  isIngredientGoneError,
} from "@/lib/ingredient-access";
import { busyErrorText, retryDelayMs } from "@/lib/stock-busy";
import type { Ingredient, StockItem, Unit } from "@/lib/types";
import { useRetryLock } from "@/lib/useRetryLock";

const TONE_CLASSES = {
  danger: "bg-danger/15 text-danger",
  warning: "bg-accent/15 text-accent",
  neutral: "text-foreground-secondary",
};

// Clé de blocage du bouton « Supprimer la sélection ».
const SELECTION_LOCK = "selection";

const LOCKED_CLASSES =
  "aria-disabled:opacity-50 aria-disabled:cursor-not-allowed";

const STOCK_LEVEL_DOT = {
  empty: "bg-danger",
  available: "bg-success",
};

export default function StockPage() {
  const [items, setItems] = useState<StockItem[] | null>(null);
  const [catalogue, setCatalogue] = useState<Ingredient[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmRemoveItem, setConfirmRemoveItem] = useState<StockItem | null>(
    null,
  );
  const [confirmRemoveSelected, setConfirmRemoveSelected] = useState(false);
  // Un refus « réessaie dans un instant » bloque brièvement la ligne concernée.
  const retryLock = useRetryLock();
  // Articles dont la quantité est en cours d'envoi.
  const updating = useRef(new Set<string>());

  // `keepError` : après un refus, le message affiché doit survivre à la relecture.
  // Rend la liste relue, ou `undefined` si la lecture a échoué.
  function loadStock(keepError = false): Promise<StockItem[] | undefined> {
    return stockApi
      .list()
      .then((data) => {
        setItems(data);
        if (!keepError) setError(null);
        return data;
      })
      .catch(() => {
        setError("Impossible de charger le stock.");
        return undefined;
      });
  }

  useEffect(() => {
    loadStock();
    ingredientsApi
      .list()
      .then(setCatalogue)
      .catch(() => setCatalogue([]));
  }, []);

  async function handleAdd(data: {
    ingredientId: string;
    quantity: number;
    unit: Unit;
    expiresAt?: string;
  }): Promise<StockSubmitRefusal | void> {
    try {
      await stockApi.create(data);
      setAddOpen(false);
      loadStock();
    } catch (err) {
      // Le formulaire reste ouvert avec sa saisie et porte lui-même l'alerte.
      const busy = busyErrorText(err);
      if (busy !== null) {
        return { message: busy, retryAfterMs: retryDelayMs(err) };
      }
      if (isIngredientGoneError(err)) {
        // Ingrédient inconnu ou d'un autre catalogue (liste périmée) : le formulaire reste
        // ouvert avec la quantité et la date saisies, la liste est rechargée.
        ingredientsApi
          .list()
          .then(setCatalogue)
          .catch(() => {
            // La liste affichée reste celle d'avant ; le message ci-dessous demeure.
          });
        return { message: INGREDIENT_UNAVAILABLE_MESSAGE };
      }
      setError(
        err instanceof ApiError
          ? err.message
          : "Impossible d'ajouter cet article.",
      );
      setAddOpen(false);
    }
  }

  // Message d'une écriture de stock refusée : celui du serveur pour un 409, un
  // 429 ou un 503 (et la ligne est bloquée le temps du délai), sinon `fallback`.
  function stockWriteError(err: unknown, lockKey: string, fallback: string) {
    const busy = busyErrorText(err);
    if (busy === null) return fallback;
    retryLock.lock(lockKey, retryDelayMs(err));
    return busy;
  }

  async function handleQuantityChange(item: StockItem, quantity: number) {
    if (!(quantity > 0)) return;
    // Une seule demande à la fois par article (Entrée puis sortie du champ).
    if (updating.current.has(item.id)) return;
    updating.current.add(item.id);
    try {
      await stockApi.update(item.id, { quantity });
      loadStock();
    } catch (err) {
      // La quantité saisie reste dans le champ ; la ligne est bloquée un instant.
      setError(
        stockWriteError(
          err,
          item.id,
          "Impossible de mettre à jour la quantité.",
        ),
      );
    } finally {
      updating.current.delete(item.id);
    }
  }

  function handleRemove(item: StockItem) {
    setConfirmRemoveItem(item);
  }

  async function handleConfirmRemoveItem() {
    if (!confirmRemoveItem) return;
    const item = confirmRemoveItem;
    setConfirmRemoveItem(null);
    try {
      await stockApi.remove(item.id);
      loadStock();
    } catch (err) {
      setError(
        stockWriteError(err, item.id, "Impossible de retirer cet article."),
      );
    }
  }

  function toggleSelected(id: string, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function toggleSelectAll(checked: boolean) {
    setSelected(checked ? new Set(items?.map((i) => i.id)) : new Set());
  }

  function handleRemoveSelected() {
    setConfirmRemoveSelected(true);
  }

  // Un retrait après l'autre : l'API n'accepte que quelques écritures de stock
  // à la fois par utilisateur (les suivantes sont refusées en 429). On s'arrête
  // au premier refus ; les articles non traités restent sélectionnés.
  async function handleConfirmRemoveSelected() {
    setConfirmRemoveSelected(false);
    const ids = [...selected];
    const handled = new Set<string>();
    let removed = 0;
    let refusal: unknown = null;
    for (const id of ids) {
      try {
        await stockApi.remove(id);
        removed += 1;
        handled.add(id);
      } catch (err) {
        // Déjà retiré ailleurs : le résultat voulu est atteint.
        if (err instanceof ApiError && err.status === 404) {
          removed += 1;
          handled.add(id);
          continue;
        }
        refusal = err;
        break;
      }
    }
    const stopped = refusal !== null;
    const fresh = await loadStock(stopped);
    // Reste sélectionné ce qui n'a pas été traité et figure encore dans la liste.
    setSelected(
      new Set(
        ids.filter(
          (id) =>
            !handled.has(id) &&
            (fresh === undefined || fresh.some((i) => i.id === id)),
        ),
      ),
    );
    if (stopped) {
      const total = ids.length;
      const plural = total > 1 ? "s" : "";
      setError(
        `${removed} sur ${total} article${plural} retiré${plural}. ` +
          stockWriteError(
            refusal,
            SELECTION_LOCK,
            "Impossible de retirer les articles sélectionnés.",
          ),
      );
    }
  }

  const expiringCount =
    items?.filter((i) => {
      const status = getExpiryStatus(i.expiresAt);
      return status.tone === "danger" || status.tone === "warning";
    }).length ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-2xl font-medium">Stock</h1>
        <div className="flex items-center gap-2">
          {expiringCount > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm text-foreground-secondary">
              <AlertTriangle size={16} aria-hidden="true" />
              Bientôt périmés {expiringCount}
            </span>
          )}
          {selected.size > 0 && (
            <Button
              type="button"
              variant="secondary"
              onClick={
                retryLock.isLocked(SELECTION_LOCK)
                  ? undefined
                  : handleRemoveSelected
              }
              aria-disabled={retryLock.isLocked(SELECTION_LOCK) || undefined}
              className={LOCKED_CLASSES}
            >
              <Trash2 size={16} aria-hidden="true" /> Supprimer la sélection (
              {selected.size})
            </Button>
          )}
          <Button type="button" onClick={() => setAddOpen(true)}>
            <Plus size={16} aria-hidden="true" /> Ajouter
          </Button>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          {error}
        </p>
      )}

      {items === null && !error && (
        <p role="status" className="text-sm text-foreground-secondary">
          Chargement…
        </p>
      )}

      {items !== null && items.length === 0 && (
        <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed border-border py-16 text-center">
          <Package
            className="size-10 text-foreground-secondary"
            aria-hidden="true"
          />
          <div>
            <p className="font-medium">Aucun article en stock</p>
            <p className="mt-1 text-sm text-foreground-secondary">
              Ajoute tes premiers articles pour suivre tes stocks.
            </p>
          </div>
          <Button type="button" onClick={() => setAddOpen(true)}>
            <Plus size={16} aria-hidden="true" /> Ajouter un article
          </Button>
        </div>
      )}

      {items !== null && items.length > 0 && (
        <div className="min-w-0 overflow-x-auto">
          <table className="w-full min-w-[420px] border-collapse text-sm">
            <caption className="sr-only">Articles en stock</caption>
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-foreground-secondary">
                <th scope="col" className="py-2 font-medium">
                  <label
                    htmlFor="select-all-stock"
                    className="flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center"
                  >
                    <span className="sr-only">Tout sélectionner</span>
                    <input
                      id="select-all-stock"
                      type="checkbox"
                      checked={
                        items.length > 0 && selected.size === items.length
                      }
                      onChange={(e) => toggleSelectAll(e.target.checked)}
                      className="h-4 w-4 accent-accent"
                    />
                  </label>
                </th>
                <th scope="col" className="py-2 font-medium">
                  Ingrédient
                </th>
                <th scope="col" className="py-2 font-medium">
                  Quantité
                </th>
                <th scope="col" className="py-2 font-medium">
                  Péremption
                </th>
                <th scope="col" className="py-2 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const status = getExpiryStatus(item.expiresAt);
                const name = item.ingredient?.name ?? "Ingrédient";
                const isEmpty = item.quantity <= 0;
                return (
                  <tr key={item.id} className="border-b border-border">
                    <td className="py-2.5">
                      <label
                        htmlFor={`select-${item.id}`}
                        className="flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center"
                      >
                        <span className="sr-only">Sélectionner {name}</span>
                        <input
                          id={`select-${item.id}`}
                          type="checkbox"
                          checked={selected.has(item.id)}
                          onChange={(e) =>
                            toggleSelected(item.id, e.target.checked)
                          }
                          className="h-4 w-4 accent-accent"
                        />
                      </label>
                    </td>
                    <td className="py-2.5 font-medium">
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          title={isEmpty ? "Stock épuisé" : "En stock"}
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            isEmpty
                              ? STOCK_LEVEL_DOT.empty
                              : STOCK_LEVEL_DOT.available
                          }`}
                        />
                        <span
                          className={
                            isEmpty ? "text-foreground-secondary" : undefined
                          }
                        >
                          {name}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5">
                      <label className="sr-only" htmlFor={`qty-${item.id}`}>
                        Quantité de {name}
                      </label>
                      <div className="flex items-center gap-1 text-foreground-secondary">
                        <input
                          id={`qty-${item.id}`}
                          type="number"
                          min={0}
                          step="any"
                          defaultValue={item.quantity}
                          // Pendant le blocage : lecture seule (le focus et la
                          // valeur saisie restent), sans renvoi à la sortie du champ.
                          readOnly={retryLock.isLocked(item.id)}
                          aria-disabled={
                            retryLock.isLocked(item.id) || undefined
                          }
                          onBlur={(e) => {
                            if (retryLock.isLocked(item.id)) return;
                            const value = Number(e.target.value);
                            if (value !== item.quantity) {
                              handleQuantityChange(item, value);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                          }}
                          className={`min-h-11 w-20 rounded-lg border bg-surface px-2 py-2.5 text-sm focus-visible:border-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-50 ${
                            isEmpty
                              ? "border-danger/40 text-danger"
                              : "border-border text-foreground"
                          }`}
                        />
                        <span>{UNIT_LABEL[item.unit] ?? item.unit}</span>
                      </div>
                    </td>
                    <td className="py-2.5">
                      <span
                        className={`rounded-full px-2 py-1 text-xs font-medium ${TONE_CLASSES[status.tone]}`}
                      >
                        {status.label}
                      </span>
                    </td>
                    <td className="py-2.5 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={
                          retryLock.isLocked(item.id)
                            ? undefined
                            : () => handleRemove(item)
                        }
                        aria-disabled={retryLock.isLocked(item.id) || undefined}
                        className={`min-h-11 min-w-11 ${LOCKED_CLASSES}`}
                        aria-label={`Retirer ${name} du stock`}
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <AddStockDialog
        open={addOpen}
        ingredients={catalogue}
        onSubmit={handleAdd}
        onClose={() => setAddOpen(false)}
      />

      <ConfirmDialog
        open={confirmRemoveItem !== null}
        title={`Retirer « ${confirmRemoveItem?.ingredient?.name ?? "cet article"} » du stock ?`}
        confirmLabel="Retirer"
        onConfirm={handleConfirmRemoveItem}
        onClose={() => setConfirmRemoveItem(null)}
      />

      <ConfirmDialog
        open={confirmRemoveSelected}
        title={`Retirer ${selected.size} article${selected.size > 1 ? "s" : ""} du stock ?`}
        confirmLabel="Retirer"
        onConfirm={handleConfirmRemoveSelected}
        onClose={() => setConfirmRemoveSelected(false)}
      />
    </div>
  );
}
