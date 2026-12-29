import { forwardRef } from "react";
import { CircleAlert } from "lucide-react";
import type { ImportErrorInfo } from "@/lib/recipe-import";

interface ImportAlertProps {
  id?: string;
  error: ImportErrorInfo;
}

/**
 * Erreur d'import annoncée (`role="alert"`). Le conteneur prend le focus
 * (`tabIndex={-1}`) pour que l'utilisateur au clavier arrive dessus ; le texte
 * est celui de la logique pure, affiché comme texte.
 */
export const ImportAlert = forwardRef<HTMLDivElement, ImportAlertProps>(
  function ImportAlert({ id, error }, ref) {
    return (
      <div
        ref={ref}
        id={id}
        role="alert"
        tabIndex={-1}
        className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger"
      >
        <CircleAlert size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="break-words">{error.message}</p>
          {error.details.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {error.details.map((detail, index) => (
                <li key={index} className="break-words">
                  {detail}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  },
);
