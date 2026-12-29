/**
 * Source « adresse web » de l'import de recette : tout ce qui est propre à une
 * page web et au quota d'imports. L'écran de relecture et la logique générique
 * (`recipe-import.ts`) n'en savent rien : une autre source (la voix) fournit
 * ses propres contrôles et libellés.
 */

import { ApiError } from "./api";
import {
  type ConfirmErrorHints,
  importError,
  plural,
  rateLimitedError,
  serviceBusyError,
  sessionExpiredError,
  type ImportErrorInfo,
} from "./recipe-import";
import { parseSourceUrl } from "./source-url";
import type { ImportDraft, ImportQuota } from "./types";

/**
 * Si le brouillon n'a pas d'adresse source valable (l'adresse finale peut avoir
 * été écartée par l'API), reprend l'adresse que l'utilisateur a saisie.
 */
export function withSourceFallback(
  draft: ImportDraft,
  typedUrl: string,
): ImportDraft {
  if (draft.sourceUrl?.trim()) return draft;
  const link = parseSourceUrl(typedUrl);
  return link.safe ? { ...draft, sourceUrl: link.href } : draft;
}

/** Contrôle l'adresse avant l'appel : une adresse invalide ne coûte pas d'import. */
export function checkImportUrl(
  raw: string,
): { ok: true; url: string } | { ok: false; error: ImportErrorInfo } {
  if (raw.trim() === "") {
    return {
      ok: false,
      error: importError("empty", "Saisis l'adresse de la page de la recette."),
    };
  }
  const link = parseSourceUrl(raw);
  if (!link.safe) {
    return {
      ok: false,
      error: importError(
        "refused",
        "Cette adresse n'est pas valide : elle doit commencer par https:// ou http://, sans identifiant ni mot de passe.",
      ),
    };
  }
  return { ok: true, url: link.href };
}

/**
 * Transforme l'erreur de l'aperçu en message français. Une erreur qui n'est
 * pas une `ApiError` (réseau coupé) devient `network`.
 */
export function describePreviewError(error: unknown): ImportErrorInfo {
  if (!(error instanceof ApiError)) {
    return importError(
      "network",
      "Impossible de joindre le serveur. Vérifie ta connexion, puis réessaie.",
    );
  }

  switch (error.status) {
    case 400:
      return importError(
        "refused",
        "Cette adresse est refusée ou invalide. Vérifie qu'elle commence par https:// et qu'elle mène à une page publique.",
      );
    case 401:
      return sessionExpiredError();
    case 422:
      return importError(
        "no-recipe",
        "Cette page ne contient pas de recette exploitable. Essaie une autre adresse ou saisis la recette à la main.",
      );
    case 429:
      if (error.quota) {
        return importError(
          "quota",
          `Tu as utilisé tes ${error.quota.limit} imports du jour. Réessaie demain, ou saisis la recette à la main.`,
        );
      }
      return rateLimitedError();
    case 502:
    case 504:
      return importError(
        "unreachable",
        "Le site est injoignable ou trop lent à répondre. Vérifie l'adresse, ou réessaie dans quelques instants.",
      );
    case 503:
      return serviceBusyError();
    default:
      return importError(
        "server",
        "Une erreur est survenue pendant l'analyse de la page. Réessaie dans quelques instants.",
      );
  }
}

/** Texte du compteur d'imports ; `null` tant que le serveur ne l'a pas donné. */
export function quotaText(quota: ImportQuota | null): string | null {
  if (!quota) return null;
  if (quota.remaining <= 0) {
    return `Tu as utilisé tes ${quota.limit} imports du jour.`;
  }
  return `Il te reste ${quota.remaining} ${plural(quota.remaining, "import", "imports")} aujourd'hui sur ${quota.limit}.`;
}

/** Fin du message du 404 et du 403 à la confirmation, pour la source web. */
export const WEB_CONFIRM_HINTS: ConfirmErrorHints = {
  reconcileHint:
    "Reviens à l'adresse et relance l'analyse pour mettre à jour le rapprochement (compte dans tes imports du jour ; tes modifications actuelles seront perdues).",
};
