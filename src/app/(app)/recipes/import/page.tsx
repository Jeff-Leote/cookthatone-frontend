import type { Metadata } from "next";
import { RecipeImport } from "@/components/recipes/import/RecipeImport";

export const metadata: Metadata = { title: "Importer une recette" };

export default function ImportRecipePage() {
  return <RecipeImport />;
}
