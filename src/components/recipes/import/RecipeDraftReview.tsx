"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Check, Plus, TriangleAlert, X } from "lucide-react";
import { RecipeSource } from "@/components/recipes/RecipeSource";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { CharacterCount } from "@/components/ui/CharacterCount";
import { Field } from "@/components/ui/Field";
import { recipes as recipesApi } from "@/lib/api";
import { UNIT_LABEL } from "@/lib/format";
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_INGREDIENT_NAME_LENGTH,
  MAX_STEP_LENGTH,
  MAX_TITLE_LENGTH,
} from "@/lib/limits";
import {
  MAX_STEPS,
  buildConfirmPayload,
  describeConfirmError,
  draftToReview,
  isPayloadTooLarge,
  quantityProblem,
  tooLargeError,
  validateReview,
  validationMessage,
  type ConfirmErrorHints,
  type ImportErrorInfo,
  type NumericField,
  type ReviewDraft,
  type ReviewIngredient,
  type ReviewValidation,
} from "@/lib/recipe-import";
import type { ImportConfirmResult, ImportDraft, Unit } from "@/lib/types";
import { useSlowRequest } from "@/lib/useSlowRequest";
import { ImportAlert } from "./ImportAlert";

const UNITS = Object.keys(UNIT_LABEL) as Unit[];

const CONTROL =
  "min-h-11 w-full min-w-0 rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground focus-visible:border-accent aria-invalid:border-danger";
const LABEL =
  "text-xs font-medium uppercase tracking-wide text-foreground-secondary";
const SECTION_TITLE =
  "text-xs font-medium uppercase tracking-wide text-foreground-secondary";

function newKey() {
  return crypto.randomUUID();
}

/**
 * Libellés propres à la source du brouillon. La relecture n'écrit aucun mot
 * qui suppose une page web, une dictée ou un quota : la source les fournit.
 */
export interface RecipeDraftReviewLabels {
  /** Bouton qui abandonne la relecture pour revenir à la source. */
  restart: string;
  /** Fin de la fenêtre de confirmation de l'abandon (ce qui reste acquis ou compté). */
  restartConfirmDescription: string;
  /** Ce que l'on propose quand il ne reste plus aucun ingrédient. */
  emptyIngredients: ReactNode;
  /** Complément des messages d'erreur de la confirmation. */
  errorHints: ConfirmErrorHints;
}

interface RecipeDraftReviewProps {
  /** Brouillon à relire, quelle que soit la source qui l'a produit. */
  draft: ImportDraft;
  /** Points à vérifier signalés par la source. */
  warnings: string[];
  /** La recette est enregistrée : l'écran parent prend le relais. */
  onSaved: (result: ImportConfirmResult) => void;
  /** Abandonne la relecture pour revenir à la source du brouillon. */
  onRestart: () => void;
  labels: RecipeDraftReviewLabels;
}

/**
 * Relecture et enregistrement d'un brouillon de recette. Ne connaît que le
 * brouillon : il ne sait pas s'il vient d'une adresse web, d'une dictée ou
 * d'autre chose. L'état édité vit ici et n'est jamais perdu par une erreur.
 */
export function RecipeDraftReview({
  draft,
  warnings,
  onSaved,
  onRestart,
  labels,
}: RecipeDraftReviewProps) {
  const uid = useId();
  const [review, setReview] = useState<ReviewDraft>(() => draftToReview(draft));
  const [attempted, setAttempted] = useState(false);
  const [serverError, setServerError] = useState<ImportErrorInfo | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [restartOpen, setRestartOpen] = useState(false);
  const submittingRef = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const pendingFocusRef = useRef<string | null>(null);
  const isSlow = useSlowRequest(submitting);

  const ids = {
    title: `${uid}-title`,
    descriptionCount: `${uid}-description-count`,
    field: (field: NumericField) => `${uid}-${field}`,
    ingredientsHeading: `${uid}-ingredients`,
    alert: `${uid}-alert`,
    qty: (key: string) => `${uid}-qty-${key}`,
    name: (key: string) => `${uid}-name-${key}`,
    removeIngredient: (key: string) => `${uid}-rm-ing-${key}`,
    step: (key: string) => `${uid}-step-${key}`,
    removeStep: (key: string) => `${uid}-rm-step-${key}`,
    stepCount: (key: string) => `${uid}-step-${key}-count`,
  };

  // L'aperçu vient d'apparaître : le titre de la relecture reçoit le focus.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (serverError) alertRef.current?.focus();
  }, [serverError]);

  // Focus demandé par un gestionnaire (après ajout ou retrait d'une ligne),
  // appliqué une fois le rendu à jour.
  useEffect(() => {
    if (pendingFocusRef.current) {
      document.getElementById(pendingFocusRef.current)?.focus();
      pendingFocusRef.current = null;
    }
  });

  const validation = validateReview(review);
  const showValidation = attempted && !validation.ok;
  const alertInfo: ImportErrorInfo | null =
    serverError ??
    (showValidation
      ? {
          kind: "validation",
          message: validationMessage(validation),
          details: [],
        }
      : null);

  function patch(changes: Partial<ReviewDraft>) {
    setReview((current) => ({ ...current, ...changes }));
  }

  function patchIngredient(key: string, changes: Partial<ReviewIngredient>) {
    setReview((current) => ({
      ...current,
      ingredients: current.ingredients.map((line) =>
        line.key === key ? { ...line, ...changes } : line,
      ),
    }));
  }

  function removeIngredient(key: string) {
    const index = review.ingredients.findIndex((line) => line.key === key);
    const neighbour =
      review.ingredients[index + 1] ?? review.ingredients[index - 1];
    pendingFocusRef.current = neighbour
      ? ids.removeIngredient(neighbour.key)
      : ids.ingredientsHeading;
    setReview((current) => ({
      ...current,
      ingredients: current.ingredients.filter((line) => line.key !== key),
    }));
  }

  function patchStep(key: string, instruction: string) {
    setReview((current) => ({
      ...current,
      steps: current.steps.map((step) =>
        step.key === key ? { ...step, instruction } : step,
      ),
    }));
  }

  function addStep() {
    const key = newKey();
    pendingFocusRef.current = ids.step(key);
    setReview((current) => ({
      ...current,
      steps: [...current.steps, { key, instruction: "" }],
    }));
  }

  function removeStep(key: string) {
    const index = review.steps.findIndex((step) => step.key === key);
    const neighbour = review.steps[index + 1] ?? review.steps[index - 1];
    pendingFocusRef.current = neighbour
      ? ids.removeStep(neighbour.key)
      : "add-step-" + uid;
    setReview((current) => ({
      ...current,
      steps: current.steps.filter((step) => step.key !== key),
    }));
  }

  function focusFirstProblem(problems: ReviewValidation) {
    const first = problems.incompleteLines[0];
    const oversized = problems.oversizedLines[0];
    let target: string | null = null;
    if (problems.titleMissing) {
      target = ids.title;
    } else if (problems.fieldProblems[0]) {
      target = ids.field(problems.fieldProblems[0].field);
    } else if (problems.noIngredients || problems.tooManyIngredients) {
      target = ids.ingredientsHeading;
    } else if (first && oversized) {
      // La ligne la plus haute dans la liste passe en premier.
      const firstIsAbove =
        review.ingredients.findIndex((l) => l.key === first.key) <
        review.ingredients.findIndex((l) => l.key === oversized);
      target = firstIsAbove
        ? first.nameMissing
          ? ids.name(first.key)
          : ids.qty(first.key)
        : ids.qty(oversized);
    } else if (first) {
      target = first.nameMissing ? ids.name(first.key) : ids.qty(first.key);
    } else if (oversized) {
      target = ids.qty(oversized);
    }
    if (target) document.getElementById(target)?.focus();
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Un seul envoi à la fois, même si le bouton n'est pas encore désactivé.
    if (submittingRef.current) return;
    setServerError(null);

    const built = buildConfirmPayload(review);
    if (!built.ok) {
      setAttempted(true);
      focusFirstProblem(built.validation);
      return;
    }
    if (isPayloadTooLarge(built.payload)) {
      setServerError(tooLargeError());
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const result = await recipesApi.importConfirm(built.payload);
      // Le verrou reste en place : l'écran parent remplace la relecture.
      onSaved(result);
    } catch (err) {
      // Les étapes vides ne partent pas : l'API numérote celles qui restent.
      const stepNumbers = review.steps.flatMap((step, index) =>
        step.instruction.trim() ? [index + 1] : [],
      );
      setServerError(
        describeConfirmError(err, labels.errorHints, { stepNumbers }),
      );
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const invalidTitle = attempted && validation.titleMissing;
  const invalidFields = new Set(
    attempted ? validation.fieldProblems.map((problem) => problem.field) : [],
  );
  const fieldProps = (field: NumericField) => ({
    id: ids.field(field),
    "aria-invalid": invalidFields.has(field) || undefined,
    "aria-describedby": invalidFields.has(field) ? ids.alert : undefined,
  });

  return (
    <section aria-labelledby={`${uid}-heading`} className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h2
          id={`${uid}-heading`}
          ref={headingRef}
          tabIndex={-1}
          className="font-heading text-xl font-medium"
        >
          Relis la recette avant de l&apos;enregistrer
        </h2>
        <p className="text-sm text-foreground-secondary">
          Rien n&apos;est enregistré tant que tu n&apos;as pas appuyé sur «
          Enregistrer ». Corrige ce qui doit l&apos;être : les ingrédients « À
          créer » seront ajoutés à ton catalogue.
        </p>
        <RecipeSource sourceUrl={review.sourceUrl || null} />
      </div>

      {warnings.length > 0 && (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-lg border border-border bg-surface-raised px-3 py-3 text-sm"
        >
          <p className="flex items-center gap-2 font-medium">
            <TriangleAlert size={16} aria-hidden="true" className="shrink-0" />À
            vérifier
          </p>
          <ul className="list-disc pl-5 text-foreground-secondary">
            {warnings.map((warning, index) => (
              <li key={index} className="break-words">
                {warning}
              </li>
            ))}
          </ul>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
        <Card className="flex flex-col gap-4">
          <h3 className={SECTION_TITLE}>Informations</h3>
          <Field
            id={ids.title}
            label="Titre"
            required
            maxLength={MAX_TITLE_LENGTH}
            className="min-h-11 aria-invalid:border-danger"
            aria-invalid={invalidTitle || undefined}
            aria-describedby={invalidTitle ? ids.alert : undefined}
            value={review.title}
            onChange={(e) => patch({ title: e.target.value })}
          />
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${uid}-description`} className={LABEL}>
              Description
            </label>
            <div>
              <textarea
                id={`${uid}-description`}
                rows={3}
                maxLength={MAX_DESCRIPTION_LENGTH}
                aria-describedby={ids.descriptionCount}
                value={review.description}
                onChange={(e) => patch({ description: e.target.value })}
                className={`block ${CONTROL}`}
              />
              <CharacterCount
                id={ids.descriptionCount}
                length={review.description.length}
                max={MAX_DESCRIPTION_LENGTH}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field
              {...fieldProps("prepTimeMin")}
              label="Préparation (min)"
              type="number"
              inputMode="numeric"
              min={0}
              className="min-h-11 aria-invalid:border-danger"
              value={review.prepTimeMin}
              onChange={(e) => patch({ prepTimeMin: e.target.value })}
            />
            <Field
              {...fieldProps("cookTimeMin")}
              label="Cuisson (min)"
              type="number"
              inputMode="numeric"
              min={0}
              className="min-h-11 aria-invalid:border-danger"
              value={review.cookTimeMin}
              onChange={(e) => patch({ cookTimeMin: e.target.value })}
            />
            <Field
              {...fieldProps("servings")}
              label="Portions"
              type="number"
              inputMode="numeric"
              min={1}
              className="min-h-11 aria-invalid:border-danger"
              value={review.servings}
              onChange={(e) => patch({ servings: e.target.value })}
            />
          </div>
        </Card>

        <Card className="flex flex-col gap-4">
          <h3
            id={ids.ingredientsHeading}
            tabIndex={-1}
            className={SECTION_TITLE}
          >
            Ingrédients ({review.ingredients.length})
          </h3>
          {review.ingredients.length === 0 ? (
            <p className="text-sm text-foreground-secondary">
              Il n&apos;y a plus d&apos;ingrédient : une recette en a besoin
              d&apos;au moins un. {labels.emptyIngredients}
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {review.ingredients.map((line, index) => (
                <IngredientRow
                  key={line.key}
                  line={line}
                  index={index}
                  quantityId={ids.qty(line.key)}
                  nameId={ids.name(line.key)}
                  removeId={ids.removeIngredient(line.key)}
                  nameMissing={line.toCreate && line.name.trim() === ""}
                  onChange={(changes) => patchIngredient(line.key, changes)}
                  onRemove={() => removeIngredient(line.key)}
                />
              ))}
            </ul>
          )}
        </Card>

        <Card className="flex flex-col gap-4">
          <h3 className={SECTION_TITLE}>Étapes ({review.steps.length})</h3>
          {review.steps.length === 0 && (
            <p className="text-sm text-foreground-secondary">
              Aucune étape pour l&apos;instant. Tu peux en ajouter, ou
              enregistrer la recette sans étape.
            </p>
          )}
          {review.steps.length > 0 && (
            <ol className="flex flex-col gap-3">
              {review.steps.map((step, index) => (
                <li key={step.key} className="flex items-start gap-2">
                  <span
                    aria-hidden="true"
                    className="mt-2.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-accent/10 text-xs font-medium text-accent"
                  >
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <label htmlFor={ids.step(step.key)} className="sr-only">
                      Étape {index + 1}
                    </label>
                    <textarea
                      id={ids.step(step.key)}
                      rows={3}
                      maxLength={MAX_STEP_LENGTH}
                      aria-describedby={ids.stepCount(step.key)}
                      value={step.instruction}
                      onChange={(e) => patchStep(step.key, e.target.value)}
                      className={`block ${CONTROL}`}
                    />
                    <CharacterCount
                      id={ids.stepCount(step.key)}
                      length={step.instruction.length}
                      max={MAX_STEP_LENGTH}
                    />
                  </div>
                  <Button
                    id={ids.removeStep(step.key)}
                    type="button"
                    variant="ghost"
                    onClick={() => removeStep(step.key)}
                    aria-label={`Retirer l'étape ${index + 1}`}
                    className="min-h-11 min-w-11 shrink-0 px-2"
                  >
                    <X size={16} aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ol>
          )}
          <Button
            id={`add-step-${uid}`}
            type="button"
            variant="secondary"
            onClick={addStep}
            disabled={review.steps.length >= MAX_STEPS}
            className="min-h-11 self-start"
          >
            <Plus size={16} aria-hidden="true" /> Ajouter une étape
          </Button>
        </Card>

        <div className="flex flex-col gap-3">
          {alertInfo && (
            <ImportAlert ref={alertRef} id={ids.alert} error={alertInfo} />
          )}
          <div role="status" className="flex flex-col gap-1">
            {submitting && (
              <p className="text-sm text-foreground-secondary">
                Enregistrement de la recette en cours…
              </p>
            )}
            {submitting && isSlow && (
              <p className="text-xs text-foreground-secondary">
                Le serveur met du temps à répondre (il peut se réveiller pendant
                une minute). Ne quitte pas la page : tes modifications sont
                conservées.
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setRestartOpen(true)}
              disabled={submitting}
              className="min-h-11"
            >
              {labels.restart}
            </Button>
            <Button type="submit" disabled={submitting} className="min-h-11">
              <Check size={16} aria-hidden="true" />{" "}
              {submitting ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </div>
        </div>
      </form>

      <ConfirmDialog
        open={restartOpen}
        title="Abandonner cette relecture ?"
        description={`La recette lue et tes modifications ne seront pas enregistrées. ${labels.restartConfirmDescription}`}
        confirmLabel="Abandonner"
        onConfirm={() => {
          setRestartOpen(false);
          onRestart();
        }}
        onClose={() => setRestartOpen(false)}
      />
    </section>
  );
}

interface IngredientRowProps {
  line: ReviewIngredient;
  index: number;
  quantityId: string;
  nameId: string;
  removeId: string;
  nameMissing: boolean;
  onChange: (changes: Partial<ReviewIngredient>) => void;
  onRemove: () => void;
}

function IngredientRow({
  line,
  index,
  quantityId,
  nameId,
  removeId,
  nameMissing,
  onChange,
  onRemove,
}: IngredientRowProps) {
  const lineLabel = line.name.trim() || `ligne ${index + 1}`;
  const problem = quantityProblem(line.quantity);
  const quantityMissing = problem === "missing";
  const quantityHelpId = `${quantityId}-help`;
  const nameHelpId = `${nameId}-help`;
  const unitHelpId = `${quantityId}-unit-help`;
  const unitId = `${quantityId}-unit`;

  return (
    <li className="flex flex-col gap-3 rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        {line.toCreate ? (
          <Badge tone="accent" icon={<Plus size={12} aria-hidden="true" />}>
            À créer
          </Badge>
        ) : (
          <Badge tone="neutral" icon={<Check size={12} aria-hidden="true" />}>
            Dans ton catalogue
          </Badge>
        )}
        {line.rawText && (
          <p className="min-w-0 break-words text-xs text-foreground-secondary">
            Texte d&apos;origine : {line.rawText}
          </p>
        )}
      </div>

      {line.toCreate ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={nameId} className={LABEL}>
            Nom<span className="sr-only"> (ligne {index + 1})</span>
          </label>
          <input
            id={nameId}
            type="text"
            maxLength={MAX_INGREDIENT_NAME_LENGTH}
            value={line.name}
            onChange={(e) => onChange({ name: e.target.value })}
            aria-invalid={nameMissing || undefined}
            aria-describedby={nameMissing ? nameHelpId : undefined}
            className={CONTROL}
          />
          {nameMissing && (
            <p id={nameHelpId} className="text-xs text-danger">
              Nom à compléter.
            </p>
          )}
        </div>
      ) : (
        <p className="break-words text-sm font-medium">{line.name}</p>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <div className="flex w-28 shrink-0 flex-col gap-1.5">
          <label htmlFor={quantityId} className={LABEL}>
            Quantité<span className="sr-only"> pour {lineLabel}</span>
          </label>
          <input
            id={quantityId}
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            value={line.quantity}
            onChange={(e) => onChange({ quantity: e.target.value })}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? quantityHelpId : undefined}
            className={CONTROL}
          />
        </div>
        <div className="flex min-w-28 flex-1 flex-col gap-1.5">
          <label htmlFor={unitId} className={LABEL}>
            Unité<span className="sr-only"> pour {lineLabel}</span>
          </label>
          <select
            id={unitId}
            value={line.unit}
            onChange={(e) => onChange({ unit: e.target.value as Unit })}
            aria-describedby={line.unitMismatch ? unitHelpId : undefined}
            className={CONTROL}
          >
            {UNITS.map((unit) => (
              <option key={unit} value={unit}>
                {UNIT_LABEL[unit]}
              </option>
            ))}
          </select>
        </div>
        <Button
          id={removeId}
          type="button"
          variant="ghost"
          onClick={onRemove}
          aria-label={`Retirer l'ingrédient ${lineLabel}`}
          className="min-h-11 min-w-11 shrink-0 px-2"
        >
          <X size={16} aria-hidden="true" />
        </Button>
      </div>

      {quantityMissing && (
        <p id={quantityHelpId} className="text-xs text-danger">
          Quantité à compléter : indique un nombre supérieur à 0.
        </p>
      )}
      {problem === "too-large" && (
        <p id={quantityHelpId} className="text-xs text-danger">
          Quantité trop grande : 1 000 000 au plus.
        </p>
      )}
      {line.unitMismatch && (
        <p
          id={unitHelpId}
          className="flex items-start gap-2 rounded-lg bg-surface-raised px-2.5 py-2 text-xs text-foreground-secondary"
        >
          <TriangleAlert
            size={14}
            aria-hidden="true"
            className="mt-0.5 shrink-0"
          />
          <span>
            Unité à vérifier : celle lue dans la source ne correspond pas à
            celle de cet ingrédient dans ton catalogue. Choisis une unité
            compatible, sinon l&apos;enregistrement sera refusé.
          </span>
        </p>
      )}
    </li>
  );
}

function Badge({
  tone,
  icon,
  children,
}: {
  tone: "accent" | "neutral";
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium ${
        tone === "accent"
          ? "bg-accent/10 text-accent"
          : "bg-surface-raised text-foreground-secondary"
      }`}
    >
      {icon}
      {children}
    </span>
  );
}
