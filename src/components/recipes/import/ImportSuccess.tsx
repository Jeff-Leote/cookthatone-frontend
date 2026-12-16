"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { ArrowRight, Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { ImportConfirmResult } from "@/lib/types";

interface ImportSuccessProps {
  result: ImportConfirmResult;
  onAnother: () => void;
}

/**
 * Recette enregistrée. Le titre et les noms sont ceux que le serveur renvoie,
 * affichés tels quels et comme texte.
 */
export function ImportSuccess({ result, onAnother }: ImportSuccessProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const created = result.createdIngredients;

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <section
      aria-labelledby="import-success-heading"
      className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5"
    >
      <h2
        id="import-success-heading"
        ref={headingRef}
        tabIndex={-1}
        className="flex items-center gap-2 font-heading text-xl font-medium"
      >
        <Check size={20} aria-hidden="true" className="shrink-0 text-success" />
        Recette enregistrée
      </h2>
      <div role="status" className="flex flex-col gap-2 text-sm">
        <p className="break-words">
          La recette « {result.title} » a été créée.
        </p>
        {created.length === 0 ? (
          <p className="text-foreground-secondary">
            Aucun ingrédient créé : tous existaient déjà dans ton catalogue.
          </p>
        ) : (
          <>
            <p className="text-foreground-secondary">
              {created.length === 1
                ? "1 ingrédient a été ajouté à ton catalogue :"
                : `${created.length} ingrédients ont été ajoutés à ton catalogue :`}
            </p>
            <ul className="list-disc pl-5 text-foreground-secondary">
              {created.map((ingredient) => (
                <li key={ingredient.id} className="break-words">
                  {ingredient.name}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <Link
          href={`/recipes/${result.id}`}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-accent px-4 py-3 text-sm font-medium text-accent-foreground hover:brightness-95"
        >
          Ouvrir la recette
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
        <Button
          type="button"
          variant="secondary"
          onClick={onAnother}
          className="min-h-11"
        >
          Importer une autre recette
        </Button>
      </div>
    </section>
  );
}
