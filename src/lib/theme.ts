/**
 * Choix du thème : « Automatique » (suit le système), « Clair » ou « Sombre ».
 *
 * Mécanisme : le choix est mémorisé dans localStorage sous THEME_STORAGE_KEY
 * et appliqué par l'attribut `data-theme` de <html>. « Automatique » ne pose
 * aucun attribut : les règles de globals.css se comportent alors comme avant
 * le choix manuel (thème du système). Le script posé dans <head> (voir
 * theme-script.ts) applique la valeur mémorisée avant le premier affichage ;
 * ce module sert au composant de choix et partage avec le script la même clé
 * et la même liste de valeurs.
 *
 * Aucune fonction ne lève d'exception : un stockage indisponible (navigation
 * privée, stockage bloqué) retombe sur « Automatique ».
 */

export const THEME_STORAGE_KEY = "cto-theme";
export const THEME_ATTRIBUTE = "data-theme";

export const THEME_CHOICES = ["system", "light", "dark"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

export const DEFAULT_THEME: ThemeChoice = "system";

/** Valeurs qui posent l'attribut (toutes sauf « Automatique »). */
export const EXPLICIT_THEMES = THEME_CHOICES.filter(
  (choice) => choice !== DEFAULT_THEME,
);

type ReadableStorage = Pick<Storage, "getItem">;
type WritableStorage = Pick<Storage, "setItem">;

/** Liste blanche stricte : toute autre valeur donne « Automatique ». */
export function parseThemeChoice(raw: unknown): ThemeChoice {
  return THEME_CHOICES.find((choice) => choice === raw) ?? DEFAULT_THEME;
}

function getStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readStoredTheme(
  storage: ReadableStorage | null = getStorage(),
): ThemeChoice {
  try {
    return parseThemeChoice(storage?.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

/** Retourne false si le choix n'a pas pu être mémorisé. */
export function writeStoredTheme(
  choice: ThemeChoice,
  storage: WritableStorage | null = getStorage(),
): boolean {
  try {
    if (!storage) return false;
    storage.setItem(THEME_STORAGE_KEY, choice);
    return true;
  } catch {
    return false;
  }
}

const listeners = new Set<() => void>();

/** Pose (ou retire, pour « Automatique ») l'attribut sur <html>. */
export function applyTheme(
  choice: ThemeChoice,
  root: HTMLElement = document.documentElement,
): void {
  if (choice === DEFAULT_THEME) {
    root.removeAttribute(THEME_ATTRIBUTE);
  } else {
    root.setAttribute(THEME_ATTRIBUTE, choice);
  }
  listeners.forEach((listener) => listener());
}

/** Choix actuellement appliqué à la page, lu sur l'attribut de <html>. */
export function readAppliedTheme(
  root: HTMLElement = document.documentElement,
): ThemeChoice {
  return parseThemeChoice(root.getAttribute(THEME_ATTRIBUTE));
}

/** Applique le choix tout de suite, puis le mémorise (sans jamais échouer). */
export function setTheme(choice: ThemeChoice): void {
  applyTheme(choice);
  writeStoredTheme(choice);
}

/**
 * Rétablit le choix mémorisé si la page n'en porte aucun (par prudence si
 * l'attribut posé par le script d'en-tête a disparu, par exemple au remontage
 * de développement de React). Ne touche pas à un choix déjà appliqué : il
 * reste valable même si le stockage est indisponible.
 */
export function restoreStoredTheme(
  root: HTMLElement = document.documentElement,
): void {
  if (!root.hasAttribute(THEME_ATTRIBUTE)) applyTheme(readStoredTheme(), root);
}

/**
 * Abonnement pour useSyncExternalStore : changements faits dans cet onglet
 * (applyTheme) et dans un autre onglet (événement « storage »). L'abonnement
 * n'existe que là où ThemeSelector est monté (le profil) : une autre page
 * déjà ouverte garde son thème jusqu'au rechargement.
 */
export function subscribeToTheme(onChange: () => void): () => void {
  listeners.add(onChange);

  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY || event.key === null) {
      applyTheme(parseThemeChoice(event.newValue));
    }
  };
  window.addEventListener("storage", onStorage);

  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}
