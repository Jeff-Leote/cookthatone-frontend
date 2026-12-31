"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Link2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { CharacterCount } from "@/components/ui/CharacterCount";
import { Field } from "@/components/ui/Field";
import { AddIngredientDialog } from "./AddIngredientDialog";
import {
  ApiError,
  ingredients as ingredientsApi,
  recipes as recipesApi,
} from "@/lib/api";
import { UNIT_LABEL } from "@/lib/format";
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_STEP_LENGTH,
  MAX_TITLE_LENGTH,
} from "@/lib/limits";
import type { Ingredient, Unit } from "@/lib/types";
import { ingredientUnits, usesSpoonEstimate } from "@/lib/units";
import {
  SOURCE_URL_ERROR_MESSAGE,
  isSourceUrlError,
  sourceUrlForCreate,
  sourceUrlForUpdate,
} from "@/lib/source-url";
import { busyErrorText, isBusyError, retryDelayMs } from "@/lib/stock-busy";
import { useRetryLock } from "@/lib/useRetryLock";
import { useSlowRequest } from "@/lib/useSlowRequest";
import { apiErrorText } from "@/lib/validation-messages";

interface IngredientRow {
  key: string;
  ingredientId: string;
  quantity: string;
  unit: Unit;
}

interface StepRow {
  key: string;
  instruction: string;
}

const SOURCE_URL_FIELD_ID = "recipe-source-url";

type SavedRows = Map<string, { quantity: number; unit: Unit }>;

// Un changement de ligne d'ingrédient, envoyé seul à l'API. `apply` reporte le
// changement dans la copie locale des lignes déjà enregistrées.
interface LineChange {
  run: () => Promise<unknown>;
  apply: (saved: SavedRows) => void;
}

// Ce qui est déjà enregistré quand l'envoi s'interrompt. Sert à le dire à
// l'utilisateur : l'envoi n'est pas atomique, il reprend là où il s'est arrêté.
function interruptionNote(
  stage: "lines" | "steps",
  done: number,
  total: number,
): string {
  if (stage === "steps") {
    return "Enregistrement interrompu : informations et ingrédients enregistrés, étapes pas encore enregistrées. Enregistre à nouveau pour envoyer les étapes.";
  }
  return `Enregistrement interrompu : informations de la recette enregistrées, ${done} changement${done > 1 ? "s" : ""} d'ingrédients sur ${total}, étapes pas encore enregistrées. Enregistre à nouveau pour envoyer la suite.`;
}

function newKey() {
  return crypto.randomUUID();
}

export function RecipeForm({ recipeId }: { recipeId?: string }) {
  const router = useRouter();
  const isEdit = Boolean(recipeId);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [prepTimeMin, setPrepTimeMin] = useState("");
  const [cookTimeMin, setCookTimeMin] = useState("");
  const [servings, setServings] = useState("4");
  const [sourceUrl, setSourceUrl] = useState("");
  // Source telle qu'elle était à l'ouverture : sert à ne l'envoyer que si elle change.
  const [originalSourceUrl, setOriginalSourceUrl] = useState<string | null>(
    null,
  );
  const [sourceUrlError, setSourceUrlError] = useState<string | null>(null);
  const [ingredientRows, setIngredientRows] = useState<IngredientRow[]>([]);
  const [stepRows, setStepRows] = useState<StepRow[]>([]);
  // Lignes telles qu'elles étaient à l'ouverture : permet de n'enregistrer que
  // ce qui a changé (ajout, retrait, nouvelle quantité ou nouvelle unité).
  const [originalRows, setOriginalRows] = useState<
    Map<string, { quantity: number; unit: Unit }>
  >(new Map());

  const [catalogue, setCatalogue] = useState<Ingredient[] | null>(null);
  const [loading, setLoading] = useState(isEdit);
  const [submitting, setSubmitting] = useState(false);
  const isSlow = useSlowRequest(submitting);
  const retryLock = useRetryLock();
  // Avancement des lignes d'ingrédients, une fois les informations enregistrées.
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Ce qui est déjà enregistré quand l'envoi s'arrête en cours de route.
  const [errorNote, setErrorNote] = useState<string | null>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const [addIngredientOpen, setAddIngredientOpen] = useState(false);

  // L'alerte est en haut du formulaire, le bouton d'envoi tout en bas : on la
  // ramène à l'écran pour qu'un refus ne passe pas inaperçu.
  useEffect(() => {
    if (error) alertRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [error, errorNote]);

  useEffect(() => {
    ingredientsApi
      .list()
      .then(setCatalogue)
      .catch(() => setCatalogue([]));
  }, []);

  useEffect(() => {
    if (!recipeId) return;
    let cancelled = false;
    recipesApi
      .get(recipeId)
      .then((r) => {
        if (cancelled) return;
        setTitle(r.title);
        setDescription(r.description ?? "");
        setPrepTimeMin(r.prepTimeMin?.toString() ?? "");
        setCookTimeMin(r.cookTimeMin?.toString() ?? "");
        setServings(r.servings.toString());
        setSourceUrl(r.sourceUrl ?? "");
        setOriginalSourceUrl(r.sourceUrl ?? null);
        const rows =
          r.recipeIngredients?.map((ri) => ({
            key: newKey(),
            ingredientId: ri.ingredientId,
            quantity: ri.quantity.toString(),
            unit: ri.unit,
          })) ?? [];
        setIngredientRows(rows);
        setOriginalRows(
          new Map(
            rows.map((row) => [
              row.ingredientId,
              { quantity: Number(row.quantity), unit: row.unit },
            ]),
          ),
        );
        setStepRows(
          [...(r.steps ?? [])]
            .sort((a, b) => a.stepOrder - b.stepOrder)
            .map((s) => ({ key: newKey(), instruction: s.instruction })),
        );
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setError("Impossible de charger cette recette.");
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [recipeId]);

  function addIngredientRow() {
    setIngredientRows((rows) => [
      ...rows,
      {
        key: newKey(),
        ingredientId: catalogue?.[0]?.id ?? "",
        quantity: "1",
        unit: catalogue?.[0]?.defaultUnit ?? "G",
      },
    ]);
  }

  function updateIngredientRow(key: string, patch: Partial<IngredientRow>) {
    setIngredientRows((rows) =>
      rows.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  // Quand l'ingrédient change, l'unité suit : celle de la ligne doit rester
  // compatible avec l'unité (définitive) du nouvel ingrédient.
  function changeRowIngredient(key: string, ingredientId: string) {
    const ingredient = catalogue?.find((i) => i.id === ingredientId);
    updateIngredientRow(key, {
      ingredientId,
      ...(ingredient ? { unit: ingredient.defaultUnit } : {}),
    });
  }

  function removeIngredientRow(key: string) {
    setIngredientRows((rows) => rows.filter((row) => row.key !== key));
  }

  async function handleCreateIngredient(data: {
    name: string;
    defaultUnit: Unit;
  }) {
    try {
      const created = await ingredientsApi.create(data);
      setCatalogue((c) => [...(c ?? []), created]);
      setIngredientRows((rows) => [
        ...rows,
        {
          key: newKey(),
          ingredientId: created.id,
          quantity: "1",
          unit: created.defaultUnit,
        },
      ]);
      setAddIngredientOpen(false);
    } catch (err) {
      setError(apiErrorText(err, "Impossible de créer cet ingrédient."));
      setAddIngredientOpen(false);
    }
  }

  function addStepRow() {
    setStepRows((rows) => [...rows, { key: newKey(), instruction: "" }]);
  }

  function updateStepRow(key: string, instruction: string) {
    setStepRows((rows) =>
      rows.map((row) => (row.key === key ? { ...row, instruction } : row)),
    );
  }

  function removeStepRow(key: string) {
    setStepRows((rows) => rows.filter((row) => row.key !== key));
  }

  function moveStepRow(index: number, direction: -1 | 1) {
    setStepRows((rows) => {
      const target = index + direction;
      if (target < 0 || target >= rows.length) return rows;
      const next = [...rows];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting || retryLock.isLocked("submit")) return;
    setError(null);
    setErrorNote(null);
    setSourceUrlError(null);

    if (!title.trim()) {
      setError("Le titre est obligatoire.");
      return;
    }
    const validIngredientRows = ingredientRows.filter(
      (row) => row.ingredientId && Number(row.quantity) > 0,
    );
    const sentRows = stepRows
      .map((row, index) => ({ row, number: index + 1 }))
      .filter(({ row }) => row.instruction.trim());
    const steps = sentRows.map(({ row }, index) => ({
      stepOrder: index + 1,
      instruction: row.instruction.trim(),
    }));
    // Les étapes vides ne partent pas : l'API numérote celles qui restent.
    const stepNumbers = sentRows.map(({ number }) => number);

    setSubmitting(true);
    // Où en est l'enregistrement, pour dire ce qui est déjà fait en cas d'échec.
    let stage: "info" | "lines" | "steps" = "info";
    let linesDone = 0;
    let linesTotal = 0;
    try {
      if (isEdit && recipeId) {
        const sourcePatch = sourceUrlForUpdate(sourceUrl, originalSourceUrl);
        await recipesApi.update(recipeId, {
          title: title.trim(),
          description: description.trim() || undefined,
          prepTimeMin: prepTimeMin ? Number(prepTimeMin) : undefined,
          cookTimeMin: cookTimeMin ? Number(cookTimeMin) : undefined,
          servings: Number(servings),
          ...sourcePatch,
        });
        // La source est enregistrée : un nouvel essai la compare à cette valeur.
        if ("sourceUrl" in sourcePatch) {
          setOriginalSourceUrl(sourcePatch.sourceUrl ?? null);
        }
        stage = "lines";

        const currentIds = new Set(
          validIngredientRows.map((row) => row.ingredientId),
        );
        const toRemove = [...originalRows.keys()].filter(
          (id) => !currentIds.has(id),
        );
        const toAdd = validIngredientRows.filter(
          (row) => !originalRows.has(row.ingredientId),
        );
        const toUpdate = validIngredientRows.filter((row) => {
          const original = originalRows.get(row.ingredientId);
          return (
            original &&
            (original.quantity !== Number(row.quantity) ||
              original.unit !== row.unit)
          );
        });
        // Une requête à la fois, dans cet ordre : les retraits libèrent la place
        // avant les ajouts (plafond de 100 lignes), l'API traite les écritures
        // d'une recette l'une après l'autre (des requêtes simultanées
        // attendraient un verrou, jusqu'au refus « serveur occupé ») et chaque
        // requête compte pour le limiteur de débit. Si l'une échoue, on s'arrête
        // et on sait exactement ce qui est enregistré.
        const changes: LineChange[] = [
          ...toRemove.map((id) => ({
            run: () => recipesApi.removeIngredient(recipeId, id),
            apply: (saved: SavedRows) => {
              saved.delete(id);
            },
          })),
          ...toUpdate.map((row) => {
            const quantity = Number(row.quantity);
            return {
              run: () =>
                recipesApi.updateIngredient(recipeId, row.ingredientId, {
                  quantity,
                  unit: row.unit,
                }),
              apply: (saved: SavedRows) => {
                saved.set(row.ingredientId, { quantity, unit: row.unit });
              },
            };
          }),
          ...toAdd.map((row) => {
            const quantity = Number(row.quantity);
            return {
              run: () =>
                recipesApi.addIngredient(recipeId, {
                  ingredientId: row.ingredientId,
                  quantity,
                  unit: row.unit,
                }),
              apply: (saved: SavedRows) => {
                saved.set(row.ingredientId, { quantity, unit: row.unit });
              },
            };
          }),
        ];
        linesTotal = changes.length;
        setProgress({ done: 0, total: linesTotal });
        // Copie des lignes enregistrées, tenue à jour au fil des succès : après
        // un échec, le prochain enregistrement ne renvoie que le reste.
        const saved: SavedRows = new Map(originalRows);
        try {
          for (const change of changes) {
            await change.run();
            change.apply(saved);
            linesDone += 1;
            setProgress({ done: linesDone, total: linesTotal });
          }
        } finally {
          setOriginalRows(new Map(saved));
        }
        stage = "steps";
        await recipesApi.replaceSteps(recipeId, steps);
        router.push(`/recipes/${recipeId}`);
      } else {
        const created = await recipesApi.create({
          title: title.trim(),
          description: description.trim() || undefined,
          prepTimeMin: prepTimeMin ? Number(prepTimeMin) : undefined,
          cookTimeMin: cookTimeMin ? Number(cookTimeMin) : undefined,
          servings: Number(servings),
          ...sourceUrlForCreate(sourceUrl),
          ingredients: validIngredientRows.map((row) => ({
            ingredientId: row.ingredientId,
            quantity: Number(row.quantity),
            unit: row.unit,
          })),
          steps,
        });
        router.push(`/recipes/${created.id}`);
      }
    } catch (err) {
      if (
        err instanceof ApiError &&
        isSourceUrlError(err.status, err.message)
      ) {
        setSourceUrlError(SOURCE_URL_ERROR_MESSAGE);
        // Le champ est loin du bouton d'envoi : on y place le focus.
        document.getElementById(SOURCE_URL_FIELD_ID)?.focus();
      } else {
        setError(
          busyErrorText(err) ??
            apiErrorText(err, "Une erreur est survenue.", { stepNumbers }),
        );
        if (stage !== "info") {
          setErrorNote(interruptionNote(stage, linesDone, linesTotal));
        }
      }
      // Un refus « réessaie dans un instant » bloque brièvement le bouton.
      if (isBusyError(err)) retryLock.lock("submit", retryDelayMs(err));
      setProgress(null);
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <p role="status" className="text-sm text-foreground-secondary">
        Chargement…
      </p>
    );
  }

  return (
    // <AddIngredientDialog> contient son propre <form> : il doit rester en
    // dehors de celui-ci, sans quoi on obtient un <form> imbriqué (HTML
    // invalide, casse la soumission et l'hydratation React).
    <>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
        <div>
          <Link
            href={isEdit && recipeId ? `/recipes/${recipeId}` : "/recipes"}
            className="mb-4 inline-flex items-center gap-1.5 text-sm text-foreground-secondary hover:text-foreground"
          >
            <ArrowLeft size={16} aria-hidden="true" /> Retour
          </Link>
          <h1 className="font-heading text-2xl font-medium">
            {isEdit ? "Modifier la recette" : "Nouvelle recette"}
          </h1>
        </div>

        {!isEdit && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4">
            <p className="min-w-0 flex-1 text-sm text-foreground-secondary">
              Tu as l&apos;adresse d&apos;une recette en ligne ? Importe-la au
              lieu de la saisir.
            </p>
            <Link
              href="/recipes/import"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-surface-raised px-4 py-3 text-sm font-medium text-foreground hover:border-border-strong"
            >
              <Link2 size={16} aria-hidden="true" /> Importer depuis un lien
            </Link>
          </div>
        )}

        {error && (
          <div
            ref={alertRef}
            role="alert"
            className="flex flex-col gap-1 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger"
          >
            <p>{error}</p>
            {errorNote && <p>{errorNote}</p>}
          </div>
        )}

        <Card className="flex flex-col gap-4">
          <h2 className="text-xs font-medium uppercase tracking-wide text-foreground-secondary">
            Informations
          </h2>
          <Field
            label="Titre"
            required
            maxLength={MAX_TITLE_LENGTH}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="description"
              className="text-xs font-medium uppercase tracking-wide text-foreground-secondary"
            >
              Description
            </label>
            <div>
              <textarea
                id="description"
                rows={3}
                maxLength={MAX_DESCRIPTION_LENGTH}
                aria-describedby="description-count"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="block w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground focus-visible:border-accent"
              />
              <CharacterCount
                id="description-count"
                length={description.length}
                max={MAX_DESCRIPTION_LENGTH}
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field
              label="Prépa (min)"
              type="number"
              min={0}
              value={prepTimeMin}
              onChange={(e) => setPrepTimeMin(e.target.value)}
            />
            <Field
              label="Cuisson (min)"
              type="number"
              min={0}
              value={cookTimeMin}
              onChange={(e) => setCookTimeMin(e.target.value)}
            />
            <Field
              label="Portions"
              type="number"
              min={1}
              value={servings}
              onChange={(e) => setServings(e.target.value)}
            />
          </div>
          <Field
            id={SOURCE_URL_FIELD_ID}
            label="Adresse de la source"
            type="url"
            inputMode="url"
            autoComplete="off"
            hint="Adresse de la page d'origine, commençant par https://"
            error={sourceUrlError ?? undefined}
            value={sourceUrl}
            onChange={(e) => {
              setSourceUrl(e.target.value);
              setSourceUrlError(null);
            }}
          />
        </Card>

        <Card className="flex flex-col gap-4">
          <h2 className="text-xs font-medium uppercase tracking-wide text-foreground-secondary">
            Ingrédients
          </h2>
          {catalogue && catalogue.length === 0 && (
            <p className="text-sm text-foreground-secondary">
              Ton catalogue d&apos;ingrédients est vide. Utilise le bouton «
              Nouvel ingrédient » ci-dessous, ou gère-le depuis{" "}
              <Link href="/recipes/ingredients" className="text-accent">
                le catalogue
              </Link>
              .
            </p>
          )}
          {ingredientRows.map((row) => {
            const rowIngredient = catalogue?.find(
              (i) => i.id === row.ingredientId,
            );
            const unitOptions = rowIngredient
              ? ingredientUnits(rowIngredient)
              : [row.unit];
            // Ligne ancienne dont l'unité n'est plus compatible : on la montre
            // pour que l'utilisateur la corrige, l'API refusera l'enregistrement.
            const legacyUnit = !unitOptions.includes(row.unit);
            return (
              <div key={row.key} className="flex flex-wrap items-end gap-2">
                <div className="flex min-w-36 flex-1 flex-col gap-1.5">
                  <label htmlFor={`ing-${row.key}`} className="sr-only">
                    Ingrédient
                  </label>
                  <select
                    id={`ing-${row.key}`}
                    value={row.ingredientId}
                    onChange={(e) =>
                      changeRowIngredient(row.key, e.target.value)
                    }
                    className="min-h-11 w-full min-w-0 rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-foreground focus-visible:border-accent"
                  >
                    {catalogue?.map((ing) => (
                      <option key={ing.id} value={ing.id}>
                        {ing.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex w-20 flex-col gap-1.5">
                  <label htmlFor={`qty-${row.key}`} className="sr-only">
                    Quantité
                  </label>
                  <input
                    id={`qty-${row.key}`}
                    type="number"
                    min={0}
                    step="any"
                    value={row.quantity}
                    onChange={(e) =>
                      updateIngredientRow(row.key, { quantity: e.target.value })
                    }
                    className="min-h-11 w-full min-w-0 rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-foreground focus-visible:border-accent"
                  />
                </div>
                <div className="flex w-28 flex-col gap-1.5">
                  <label htmlFor={`unit-${row.key}`} className="sr-only">
                    Unité
                  </label>
                  <select
                    id={`unit-${row.key}`}
                    value={row.unit}
                    onChange={(e) =>
                      updateIngredientRow(row.key, {
                        unit: e.target.value as Unit,
                      })
                    }
                    disabled={unitOptions.length === 1 && !legacyUnit}
                    className="min-h-11 w-full min-w-0 rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-foreground focus-visible:border-accent"
                  >
                    {legacyUnit && (
                      <option value={row.unit}>
                        {UNIT_LABEL[row.unit]} (à corriger)
                      </option>
                    )}
                    {unitOptions.map((u) => (
                      <option key={u} value={u}>
                        {UNIT_LABEL[u]}
                      </option>
                    ))}
                  </select>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => removeIngredientRow(row.key)}
                  aria-label="Retirer cet ingrédient"
                >
                  <X size={16} aria-hidden="true" />
                </Button>
                {rowIngredient &&
                  usesSpoonEstimate(rowIngredient, row.unit) && (
                    <p className="basis-full text-xs text-foreground-secondary">
                      Cuillère estimée à 15 g (1 g = 1 ml). Pour être précis,
                      renseigne le poids d&apos;une c. à soupe de «{" "}
                      {rowIngredient.name} » dans{" "}
                      <Link href="/recipes/ingredients" className="text-accent">
                        le catalogue
                      </Link>
                      .
                    </p>
                  )}
              </div>
            );
          })}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={addIngredientRow}
              disabled={!catalogue || catalogue.length === 0}
              className="self-start"
            >
              <Plus size={16} aria-hidden="true" /> Ajouter un ingrédient
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setAddIngredientOpen(true)}
              className="self-start"
            >
              <Plus size={16} aria-hidden="true" /> Nouvel ingrédient
            </Button>
          </div>
        </Card>

        <Card className="flex flex-col gap-4">
          <h2 className="text-xs font-medium uppercase tracking-wide text-foreground-secondary">
            Étapes
          </h2>
          {stepRows.map((row, index) => (
            <div key={row.key} className="flex flex-wrap items-start gap-2">
              <span
                aria-hidden="true"
                className="mt-2.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/10 text-xs font-medium text-accent"
              >
                {index + 1}
              </span>
              <div className="min-w-40 flex-1">
                <label htmlFor={`step-${row.key}`} className="sr-only">
                  Étape {index + 1}
                </label>
                <textarea
                  id={`step-${row.key}`}
                  rows={2}
                  maxLength={MAX_STEP_LENGTH}
                  aria-describedby={`step-${row.key}-count`}
                  value={row.instruction}
                  onChange={(e) => updateStepRow(row.key, e.target.value)}
                  placeholder={`Étape ${index + 1}…`}
                  className="block w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground focus-visible:border-accent"
                />
                <CharacterCount
                  id={`step-${row.key}-count`}
                  length={row.instruction.length}
                  max={MAX_STEP_LENGTH}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => moveStepRow(index, -1)}
                  disabled={index === 0}
                  aria-label={`Monter l'étape ${index + 1}`}
                  className="px-2 py-1"
                >
                  ↑
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => moveStepRow(index, 1)}
                  disabled={index === stepRows.length - 1}
                  aria-label={`Descendre l'étape ${index + 1}`}
                  className="px-2 py-1"
                >
                  ↓
                </Button>
              </div>
              <Button
                type="button"
                variant="ghost"
                onClick={() => removeStepRow(row.key)}
                aria-label={`Retirer l'étape ${index + 1}`}
              >
                <X size={16} aria-hidden="true" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="secondary"
            onClick={addStepRow}
            className="self-start"
          >
            <Plus size={16} aria-hidden="true" /> Ajouter une étape
          </Button>
        </Card>

        <div className="flex flex-col gap-2">
          {/* Après les informations, le serveur est réveillé : l'attente
              restante est celle des lignes d'ingrédients, comptées sur le bouton. */}
          {isSlow && !progress && (
            <p role="status" className="text-xs text-foreground-secondary">
              Le serveur se réveille, encore quelques secondes…
            </p>
          )}
          <div className="flex gap-3">
            <Button
              type="button"
              variant="secondary"
              onClick={() => router.back()}
            >
              Annuler
            </Button>
            <Button
              type="submit"
              disabled={submitting || retryLock.isLocked("submit")}
            >
              <Check size={16} aria-hidden="true" />{" "}
              {submitting
                ? progress && progress.total > 0
                  ? `Enregistrement (${progress.done} sur ${progress.total})…`
                  : "Enregistrement…"
                : "Enregistrer"}
            </Button>
          </div>
        </div>
      </form>

      <AddIngredientDialog
        open={addIngredientOpen}
        onSubmit={handleCreateIngredient}
        onClose={() => setAddIngredientOpen(false)}
      />
    </>
  );
}
