import { THEME_SCRIPT } from "@/lib/theme-script";

/**
 * Seul endroit de l'application qui injecte du HTML brut : un script inline
 * est le seul moyen d'appliquer le thème avant le premier affichage. Le
 * contenu est une constante (THEME_SCRIPT), jamais une donnée de l'utilisateur.
 */
export function ThemeScript() {
  return <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />;
}
