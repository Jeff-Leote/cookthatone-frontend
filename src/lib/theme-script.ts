import { EXPLICIT_THEMES, THEME_ATTRIBUTE, THEME_STORAGE_KEY } from "./theme";

/**
 * Script posé dans <head> : il lit le choix mémorisé et pose data-theme sur
 * <html> avant le premier affichage (pas de clignotement). « Automatique »
 * (valeur absente, « system » ou inconnue) ne pose rien.
 *
 * C'est une constante : la clé, l'attribut et la liste blanche viennent de
 * theme.ts, aucune donnée de l'utilisateur n'y entre. Tout est dans un
 * try/catch : un stockage indisponible ne casse pas la page.
 *
 * Aucune Content-Security-Policy n'existe aujourd'hui. Une politique stricte,
 * sans « unsafe-inline », bloquerait ce script : la chaîne étant constante, on
 * pourra l'autoriser par un hash (ou un nonce) sans ouvrir la page à du code
 * inconnu.
 */
export const THEME_SCRIPT =
  `(function(){try{` +
  `var v=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});` +
  `if(${JSON.stringify(EXPLICIT_THEMES)}.indexOf(v)>-1)` +
  `document.documentElement.setAttribute(${JSON.stringify(THEME_ATTRIBUTE)},v)` +
  `}catch(e){}})()`;
