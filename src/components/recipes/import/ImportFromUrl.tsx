"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ScanSearch } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { ApiError, recipes as recipesApi } from "@/lib/api";
import type { DraftSourceResult, ImportErrorInfo } from "@/lib/recipe-import";
import {
  WEB_CONFIRM_HINTS,
  checkImportUrl,
  describePreviewError,
  quotaText,
  withSourceFallback,
} from "@/lib/recipe-import-url";
import type { ImportQuota } from "@/lib/types";
import { useSlowRequest } from "@/lib/useSlowRequest";
import { ImportAlert } from "./ImportAlert";
import type { RecipeDraftReviewLabels } from "./RecipeDraftReview";

/** Libellés que la source web fournit à la relecture du brouillon. */
export const WEB_REVIEW_LABELS: RecipeDraftReviewLabels = {
  restart: "Revenir à l'adresse",
  restartConfirmDescription:
    "Cette analyse reste comptée dans tes imports du jour.",
  emptyIngredients: (
    <>
      Reviens à l&apos;adresse pour relancer l&apos;analyse, ou{" "}
      <Link href="/recipes/new" className="text-accent underline">
        saisis la recette à la main
      </Link>
      .
    </>
  ),
  errorHints: WEB_CONFIRM_HINTS,
};

const URL_FIELD_ID = "import-url";
const ALERT_ID = "import-url-alert";
const QUOTA_ID = "import-url-quota";

interface ImportFromUrlProps {
  url: string;
  onUrlChange: (url: string) => void;
  /** Compteur du jour, connu seulement après un aperçu ou un refus de quota. */
  quota: ImportQuota | null;
  onQuota: (quota: ImportQuota) => void;
  /** Appelé avec le brouillon lu sur la page : c'est tout ce que l'écran suivant voit. */
  onDraft: (result: DraftSourceResult) => void;
  /** Place le focus dans le champ à l'affichage (retour depuis la relecture). */
  focusOnMount?: boolean;
}

/**
 * Première étape : une adresse web devient un brouillon. C'est l'une des
 * sources possibles du brouillon ; l'écran de relecture ne la connaît pas.
 */
export function ImportFromUrl({
  url,
  onUrlChange,
  quota,
  onQuota,
  onDraft,
  focusOnMount = false,
}: ImportFromUrlProps) {
  const [analysing, setAnalysing] = useState(false);
  const [error, setError] = useState<ImportErrorInfo | null>(null);
  const analysingRef = useRef(false);
  const alertRef = useRef<HTMLDivElement>(null);
  const isSlow = useSlowRequest(analysing);

  useEffect(() => {
    if (focusOnMount) document.getElementById(URL_FIELD_ID)?.focus();
  }, [focusOnMount]);

  // Le focus va sur l'alerte : l'erreur n'est pas à côté du bouton sur mobile.
  useEffect(() => {
    if (error) alertRef.current?.focus();
  }, [error]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (analysingRef.current) return;

    const check = checkImportUrl(url);
    if (!check.ok) {
      setError(check.error);
      return;
    }

    analysingRef.current = true;
    setError(null);
    setAnalysing(true);
    try {
      const preview = await recipesApi.importPreview(check.url);
      onQuota(preview.quota);
      onDraft({
        draft: withSourceFallback(preview.draft, url),
        warnings: preview.warnings,
      });
    } catch (err) {
      if (err instanceof ApiError && err.quota) onQuota(err.quota);
      setError(describePreviewError(err));
    } finally {
      analysingRef.current = false;
      setAnalysing(false);
    }
  }

  const quotaLine = quotaText(quota);
  const describedBy =
    [
      `${URL_FIELD_ID}-hint`,
      quotaLine ? QUOTA_ID : null,
      error ? ALERT_ID : null,
    ]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="flex flex-col gap-4"
      aria-busy={analysing}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <Field
            id={URL_FIELD_ID}
            label="Adresse de la recette"
            type="url"
            inputMode="url"
            autoComplete="off"
            required
            hint="Adresse de la page, commençant par https://"
            className="min-h-11 aria-invalid:border-danger"
            aria-invalid={error?.kind === "refused" ? true : undefined}
            aria-describedby={describedBy}
            value={url}
            onChange={(e) => onUrlChange(e.target.value)}
          />
        </div>
        <Button
          type="submit"
          disabled={analysing}
          className="min-h-11 sm:shrink-0"
        >
          <ScanSearch size={16} aria-hidden="true" />{" "}
          {analysing ? "Analyse…" : "Analyser"}
        </Button>
      </div>

      {quotaLine && (
        <p id={QUOTA_ID} className="text-xs text-foreground-secondary">
          {quotaLine}
        </p>
      )}

      <div role="status" className="flex flex-col gap-1">
        {analysing && (
          <p className="text-sm text-foreground-secondary">
            Analyse de la page en cours…
          </p>
        )}
        {analysing && isSlow && (
          <p className="text-xs text-foreground-secondary">
            Ça prend plus de temps que prévu : le serveur se réveille ou le site
            répond lentement. Ça peut durer une minute, ne quitte pas la page.
          </p>
        )}
      </div>

      {error && (
        <div className="flex flex-col gap-2">
          <ImportAlert ref={alertRef} id={ALERT_ID} error={error} />
          {(error.kind === "no-recipe" || error.kind === "quota") && (
            <Link
              href="/recipes/new"
              className="inline-flex min-h-11 items-center self-start text-sm text-accent underline underline-offset-2 hover:text-foreground"
            >
              Saisir la recette à la main
            </Link>
          )}
          {error.kind === "session" && (
            <Link
              href="/login"
              className="inline-flex min-h-11 items-center self-start text-sm text-accent underline underline-offset-2 hover:text-foreground"
            >
              Se reconnecter
            </Link>
          )}
        </div>
      )}
    </form>
  );
}
