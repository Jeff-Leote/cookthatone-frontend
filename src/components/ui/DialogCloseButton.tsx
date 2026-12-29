import { X } from "lucide-react";

interface DialogCloseButtonProps {
  onClick: () => void;
}

/**
 * Bouton « Fermer » de l'en-tête d'un dialogue : cible de 44 px, icône de
 * 18 px. `-mr-3` compense l'espace de la cible pour que l'icône reste
 * alignée sur le bord du contenu (px-5) ; l'en-tête qui l'accueille porte
 * `py-2` au lieu de `py-4`, ce qui garde sa hauteur proche de celle d'un
 * en-tête sans bouton agrandi.
 */
export function DialogCloseButton({ onClick }: DialogCloseButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Fermer"
      className="-mr-3 inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-foreground-secondary hover:text-foreground"
    >
      <X size={18} aria-hidden="true" />
    </button>
  );
}
