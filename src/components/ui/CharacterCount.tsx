"use client";

import { useState } from "react";
import { lengthLevel, type LengthLevel } from "@/lib/limits";

const number = new Intl.NumberFormat("fr-FR");

function plural(count: number, one: string, many: string): string {
  return count > 1 ? many : one;
}

function visibleText(level: LengthLevel, length: number, max: number): string {
  const base = `${number.format(length)} / ${number.format(max)} caractères`;
  if (level === "full") return `${base} : limite atteinte`;
  if (level === "over")
    return `${base} : ${number.format(length - max)} en trop`;
  return base;
}

function announcement(level: LengthLevel, length: number, max: number): string {
  const remaining = max - length;
  switch (level) {
    case "near":
      return `Il te reste ${number.format(remaining)} ${plural(remaining, "caractère", "caractères")} sur ${number.format(max)}.`;
    case "full":
      return `Limite de ${number.format(max)} caractères atteinte.`;
    case "over":
      return `Ce texte dépasse la limite de ${number.format(max)} caractères.`;
    default:
      return "";
  }
}

interface CharacterCountProps {
  /** Identifiant à poser dans `aria-describedby` du champ. */
  id: string;
  /** Longueur de la valeur du champ (`value.length`, comme `maxLength`). */
  length: number;
  max: number;
}

/**
 * Compteur discret sous un champ de texte long : rien n'est affiché tant que le
 * texte reste loin de la borne (moins de 80 %). Le texte visible est relié au
 * champ par `aria-describedby` et n'est lu qu'à la prise de focus ; une région
 * `aria-live="polite"` annonce seulement le franchissement d'un seuil (borne
 * proche, atteinte, dépassée), jamais chaque caractère.
 *
 * À placer juste sous le champ, dans un conteneur sans `gap` : tant que rien
 * n'est affiché, le composant ne prend aucune place.
 */
export function CharacterCount({ id, length, max }: CharacterCountProps) {
  const level = lengthLevel(length, max);
  // Le message ne change qu'au franchissement d'un seuil, donc pas au montage
  // (un texte déjà long à l'ouverture n'est pas annoncé) ni à chaque frappe.
  const [seenLevel, setSeenLevel] = useState(level);
  const [message, setMessage] = useState("");
  if (seenLevel !== level) {
    setSeenLevel(level);
    setMessage(announcement(level, length, max));
  }

  return (
    <div>
      <div id={id}>
        {level !== "far" && (
          <p
            className={`mt-1.5 text-right text-xs ${
              level === "near"
                ? "text-foreground-secondary"
                : "font-medium text-foreground"
            }`}
          >
            {visibleText(level, length, max)}
          </p>
        )}
      </div>
      <p aria-live="polite" className="sr-only">
        {message}
      </p>
    </div>
  );
}
