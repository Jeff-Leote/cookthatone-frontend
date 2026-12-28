"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { UNIT_LABEL } from "@/lib/format";
import type { Ingredient, Unit } from "@/lib/types";
import { useRetryLock } from "@/lib/useRetryLock";
import { useSlowRequest } from "@/lib/useSlowRequest";

// Refus de l'ajout : le formulaire reste ouvert, avec sa saisie, et affiche
// `message` dans son alerte. `retryAfterMs` bloque le bouton le temps d'un
// « réessaie dans un instant » ; sans lui, le bouton reste actif.
export interface StockSubmitRefusal {
  message: string;
  retryAfterMs?: number;
}

interface AddStockDialogProps {
  open: boolean;
  ingredients: Ingredient[];
  onSubmit: (data: {
    ingredientId: string;
    quantity: number;
    unit: Unit;
    expiresAt?: string;
  }) => Promise<StockSubmitRefusal | void>;
  onClose: () => void;
}

export function AddStockDialog({
  open,
  ingredients,
  onSubmit,
  onClose,
}: AddStockDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [chosenId, setIngredientId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const retryLock = useRetryLock();
  const isSlow = useSlowRequest(submitting);
  // La liste peut être rechargée pendant que le formulaire est ouvert : si
  // l'ingrédient choisi n'y figure plus, aucun n'est choisi (jamais un autre à
  // sa place) et l'utilisateur doit en choisir un.
  const chosen = ingredients.find((i) => i.id === chosenId);
  const ingredientId = chosen?.id ?? "";
  // L'unité est celle de l'ingrédient, fixée à sa création : le stock, les
  // recettes et la liste de courses restent comparables. Rien tant qu'aucun
  // ingrédient n'est choisi.
  const unit: Unit | null = chosen?.defaultUnit ?? null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setIngredientId(ingredients[0]?.id ?? "");
      setRefusal(null);
      dialog.showModal();
    }
    if (!open && dialog.open) dialog.close();
  }, [open, ingredients]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const quantity = Number(data.get("quantity"));
    const expiresAt = String(data.get("expiresAt") || "");
    if (!ingredientId || unit === null || !(quantity > 0)) return;
    setSubmitting(true);
    setRefusal(null);
    try {
      const result = await onSubmit({
        ingredientId,
        quantity,
        unit,
        expiresAt: expiresAt || undefined,
      });
      if (result) {
        setRefusal(result.message);
        if (result.retryAfterMs !== undefined) {
          retryLock.lock("submit", result.retryAfterMs);
        }
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      className="w-full max-w-sm rounded-xl border border-border bg-surface p-0 text-foreground backdrop:bg-black/60"
    >
      <div className="flex items-center justify-between border-b border-border px-5 py-4">
        <h2 className="font-heading text-base font-medium">Ajouter au stock</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer"
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-foreground-secondary hover:text-foreground"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      {ingredients.length === 0 ? (
        <p className="px-5 py-6 text-sm text-foreground-secondary">
          Ton catalogue d&apos;ingrédients est vide — ajoute d&apos;abord un
          ingrédient depuis Recettes &gt; Ingrédients.
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 p-5">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="stock-ingredient"
              className="text-xs font-medium uppercase tracking-wide text-foreground-secondary"
            >
              Ingrédient
            </label>
            <select
              id="stock-ingredient"
              value={ingredientId}
              onChange={(e) => setIngredientId(e.target.value)}
              className="min-h-11 rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-foreground focus-visible:border-accent"
            >
              <option value="" disabled>
                Choisis un ingrédient
              </option>
              {ingredients.map((ing) => (
                <option key={ing.id} value={ing.id}>
                  {ing.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Quantité"
              name="quantity"
              className="min-h-11"
              type="number"
              min={0}
              step="any"
              defaultValue={1}
              required
            />
            <div className="flex flex-col gap-1.5">
              <span
                id="stock-unit-label"
                className="text-xs font-medium uppercase tracking-wide text-foreground-secondary"
              >
                Unité
              </span>
              <p
                aria-labelledby="stock-unit-label"
                aria-describedby="stock-unit-hint"
                className="flex min-h-11 items-center rounded-lg border border-border bg-surface-raised px-3.5 text-sm text-foreground"
              >
                {unit === null ? "—" : (UNIT_LABEL[unit] ?? unit)}
              </p>
              <p
                id="stock-unit-hint"
                className="text-xs text-foreground-secondary"
              >
                Fixée par l&apos;ingrédient
              </p>
            </div>
          </div>
          <Field
            label="Date de péremption"
            name="expiresAt"
            className="min-h-11"
            type="date"
            hint="Facultatif"
          />
          {isSlow && (
            <p role="status" className="text-xs text-foreground-secondary">
              Le serveur se réveille, encore quelques secondes…
            </p>
          )}
          {refusal && (
            <p
              role="alert"
              className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger"
            >
              {refusal}
            </p>
          )}
          <Button
            type="submit"
            className="mt-1"
            disabled={
              submitting || !ingredientId || retryLock.isLocked("submit")
            }
          >
            {submitting ? "Ajout…" : "Ajouter"}
          </Button>
        </form>
      )}
    </dialog>
  );
}
