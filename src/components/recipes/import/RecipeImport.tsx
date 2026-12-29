"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { DraftSourceResult } from "@/lib/recipe-import";
import type { ImportConfirmResult, ImportQuota } from "@/lib/types";
import { ImportFromUrl, WEB_REVIEW_LABELS } from "./ImportFromUrl";
import { ImportSuccess } from "./ImportSuccess";
import { RecipeDraftReview } from "./RecipeDraftReview";

type Step =
  | { name: "source" }
  | { name: "review"; id: number; source: DraftSourceResult }
  | { name: "done"; result: ImportConfirmResult };

/**
 * Écran « Importer une recette » : source du brouillon, relecture, succès.
 * La source (ici l'adresse web) est le seul morceau qui connaît d'où vient
 * le brouillon ; une entrée vocale s'y brancherait en rendant le même
 * `DraftSourceResult` à `onDraft`.
 */
export function RecipeImport() {
  const [step, setStep] = useState<Step>({ name: "source" });
  const [url, setUrl] = useState("");
  const [quota, setQuota] = useState<ImportQuota | null>(null);
  // Vrai quand on revient à l'adresse : le focus y retourne (pas au premier affichage).
  const [returned, setReturned] = useState(false);

  function handleDraft(source: DraftSourceResult) {
    // `id` remonte la relecture : chaque brouillon repart d'un état neuf.
    setStep((current) => ({
      name: "review",
      id: current.name === "review" ? current.id + 1 : 1,
      source,
    }));
  }

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <Link
          href="/recipes/new"
          className="mb-4 inline-flex min-h-11 items-center gap-1.5 text-sm text-foreground-secondary hover:text-foreground"
        >
          <ArrowLeft size={16} aria-hidden="true" /> Retour à la saisie à la
          main
        </Link>
        <h1 className="font-heading text-2xl font-medium">
          Importer une recette
        </h1>
        {step.name === "source" && (
          <p className="mt-2 text-sm text-foreground-secondary">
            Colle l&apos;adresse d&apos;une page de recette : tu relis ce qui a
            été lu, tu corriges, puis tu l&apos;enregistres. La recette garde la
            langue de la page. Chaque analyse compte dans ton quota
            d&apos;imports du jour.
          </p>
        )}
      </div>

      {step.name === "source" && (
        <ImportFromUrl
          url={url}
          onUrlChange={setUrl}
          quota={quota}
          onQuota={setQuota}
          focusOnMount={returned}
          onDraft={handleDraft}
        />
      )}

      {step.name === "review" && (
        <RecipeDraftReview
          key={step.id}
          draft={step.source.draft}
          warnings={step.source.warnings}
          labels={WEB_REVIEW_LABELS}
          onRestart={() => {
            setReturned(true);
            setStep({ name: "source" });
          }}
          onSaved={(result) => setStep({ name: "done", result })}
        />
      )}

      {step.name === "done" && (
        <ImportSuccess
          result={step.result}
          onAnother={() => {
            setUrl("");
            setReturned(true);
            setStep({ name: "source" });
          }}
        />
      )}
    </div>
  );
}
