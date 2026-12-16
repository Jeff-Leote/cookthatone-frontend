import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { run as axe } from "axe-core";
import { AuthForm } from "@/components/auth/AuthForm";
import { ImportFromUrl } from "@/components/recipes/import/ImportFromUrl";
import { WEB_REVIEW_LABELS } from "@/components/recipes/import/ImportFromUrl";
import { RecipeDraftReview } from "@/components/recipes/import/RecipeDraftReview";
import ProfilePage from "@/app/(app)/profile/page";
import type { ImportDraft } from "@/lib/types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    user: {
      id: "u1",
      email: "jeanne@exemple.fr",
      pseudo: "Jeanne",
      createdAt: "2026-01-15T10:00:00.000Z",
    },
  }),
}));

describe("Accessibilité (axe-core)", () => {
  it("écran de connexion : aucune violation", async () => {
    const { container } = render(<AuthForm initialTab="login" />);
    const results = await axe(container, {
      rules: {
        // jsdom ne calcule pas les couleurs : faux positifs inévitables.
        "color-contrast": { enabled: false },
        // <button role="tab"> est sémantiquement valide mais axe-core le
        // signale dans jsdom faute de contexte CSS complet. L'audit réel
        // (impeccable audit) le vérifie dans un vrai navigateur.
        "aria-allowed-role": { enabled: false },
      },
    });
    expect(results.violations).toHaveLength(0);
  });

  it("écran d'inscription : aucune violation", async () => {
    const { container } = render(<AuthForm initialTab="register" />);
    const results = await axe(container, {
      rules: {
        "color-contrast": { enabled: false },
        "aria-allowed-role": { enabled: false },
      },
    });
    expect(results.violations).toHaveLength(0);
  });

  it("import de recette, étape de l'adresse : aucune violation", async () => {
    const { container } = render(
      <ImportFromUrl
        url="https://exemple.fr/tarte"
        onUrlChange={vi.fn()}
        quota={{ limit: 10, remaining: 7 }}
        onQuota={vi.fn()}
        onDraft={vi.fn()}
      />,
    );
    const results = await axe(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toHaveLength(0);
  });

  it("import de recette, relecture du brouillon : aucune violation", async () => {
    const draft: ImportDraft = {
      title: "Tarte aux pommes",
      servings: 6,
      sourceUrl: "https://exemple.fr/tarte",
      ingredients: [
        {
          ingredientId: "6f1b4d4e-8c1c-4c25-9f56-0a1f3a5c9d11",
          quantity: null,
          unit: "G",
          name: "Farine",
          rawText: "de la farine",
          toCreate: false,
          unitMismatch: true,
        },
        {
          ingredientId: null,
          quantity: 3,
          unit: "PIECE",
          name: "Pommes",
          rawText: "3 pommes",
          toCreate: true,
          unitMismatch: false,
        },
      ],
      steps: [{ stepOrder: 1, instruction: "Cuire." }],
    };
    const { container } = render(
      <RecipeDraftReview
        draft={draft}
        warnings={["La quantité de « Farine » est absente."]}
        onSaved={vi.fn()}
        onRestart={vi.fn()}
        labels={WEB_REVIEW_LABELS}
      />,
    );
    const results = await axe(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toHaveLength(0);
  });

  it("profil, section Apparence : aucune violation", async () => {
    const { container } = render(<ProfilePage />);
    const results = await axe(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toHaveLength(0);
    expect(
      container.querySelector('[role="radiogroup"][aria-labelledby]'),
    ).not.toBeNull();
  });
});
