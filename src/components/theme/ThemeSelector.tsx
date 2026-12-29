"use client";

import {
  useId,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import { Check, Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import {
  DEFAULT_THEME,
  THEME_CHOICES,
  readAppliedTheme,
  restoreStoredTheme,
  setTheme,
  subscribeToTheme,
  type ThemeChoice,
} from "@/lib/theme";

const OPTIONS: Record<ThemeChoice, { label: string; icon: LucideIcon }> = {
  system: { label: "Automatique", icon: Monitor },
  light: { label: "Clair", icon: Sun },
  dark: { label: "Sombre", icon: Moon },
};

interface ThemeSelectorProps {
  /** Id de l'élément qui nomme le groupe (le titre de la section). */
  labelledBy: string;
}

/**
 * Groupe de boutons radio (motif ARIA « radio group », tabulation itinérante) :
 * une seule étape de tabulation, flèches pour changer, Début et Fin pour aller
 * au premier et au dernier choix. Le choix actif est signalé par une coche et
 * un texte en gras en plus de la couleur.
 */
export function ThemeSelector({ labelledBy }: ThemeSelectorProps) {
  const current = useSyncExternalStore(
    subscribeToTheme,
    readAppliedTheme,
    () => DEFAULT_THEME,
  );
  const helpId = useId();
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});

  useLayoutEffect(() => {
    restoreStoredTheme();
  }, []);

  function choose(choice: ThemeChoice) {
    setTheme(choice);
    buttons.current[choice]?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const index = THEME_CHOICES.indexOf(current);
    const last = THEME_CHOICES.length - 1;
    let next: number;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        next = index === last ? 0 : index + 1;
        break;
      case "ArrowLeft":
      case "ArrowUp":
        next = index === 0 ? last : index - 1;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = last;
        break;
      default:
        return;
    }
    event.preventDefault();
    choose(THEME_CHOICES[next]);
  }

  return (
    <div>
      <div
        role="radiogroup"
        aria-labelledby={labelledBy}
        aria-describedby={helpId}
        className="flex flex-col gap-2"
      >
        {THEME_CHOICES.map((choice) => {
          const { label, icon: Icon } = OPTIONS[choice];
          const checked = choice === current;
          return (
            <button
              key={choice}
              ref={(node) => {
                buttons.current[choice] = node;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              onClick={() => choose(choice)}
              onKeyDown={onKeyDown}
              className={`flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg border px-3 py-3 text-left text-sm transition-colors ${
                checked
                  ? "border-accent bg-accent/10 font-medium text-accent"
                  : "border-border text-foreground-secondary hover:border-border-strong hover:text-foreground"
              }`}
            >
              <Icon size={18} aria-hidden="true" />
              {label}
              <Check
                size={18}
                aria-hidden="true"
                className={`ml-auto ${checked ? "" : "invisible"}`}
              />
            </button>
          );
        })}
      </div>
      <p id={helpId} className="mt-3 text-sm text-foreground-secondary">
        Automatique suit le réglage de ton appareil.
      </p>
    </div>
  );
}
