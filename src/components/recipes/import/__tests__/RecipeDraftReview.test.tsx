import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  RecipeDraftReview,
  type RecipeDraftReviewLabels,
} from "../RecipeDraftReview";
import { WEB_REVIEW_LABELS } from "../ImportFromUrl";
import { ApiError } from "@/lib/api";
import type { ImportDraft } from "@/lib/types";

const mocks = vi.hoisted(() => ({ importConfirm: vi.fn() }));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    recipes: { ...original.recipes, importConfirm: mocks.importConfirm },
  };
});

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

// Source fictive (dictée) : aucun libellé de la source web.
const VOICE_LABELS: RecipeDraftReviewLabels = {
  restart: "Reprendre la dictée",
  restartConfirmDescription: "Ta dictée sera à refaire.",
  emptyIngredients: "Dicte au moins un ingrédient.",
  errorHints: { reconcileHint: "Redicte la liste des ingrédients." },
};

const draft: ImportDraft = {
  title: "Soupe",
  ingredients: [
    {
      ingredientId: "6f1b4d4e-8c1c-4c25-9f56-0a1f3a5c9d11",
      quantity: 2,
      unit: "PIECE",
      name: "Poireaux",
      rawText: "",
      toCreate: false,
      unitMismatch: false,
    },
  ],
  steps: [],
};

function mount(labels: RecipeDraftReviewLabels) {
  return render(
    <RecipeDraftReview
      draft={draft}
      warnings={[]}
      onSaved={vi.fn()}
      onRestart={vi.fn()}
      labels={labels}
    />,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("RecipeDraftReview : libellés fournis par la source", () => {
  it("affiche le bouton et la fenêtre de confirmation de la source fictive", async () => {
    const user = userEvent.setup();
    mount(VOICE_LABELS);
    await user.click(
      screen.getByRole("button", { name: "Reprendre la dictée" }),
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(/ne seront pas enregistrées/);
    expect(dialog).toHaveTextContent("Ta dictée sera à refaire.");
    expect(
      screen.queryByRole("button", { name: "Revenir à l'adresse" }),
    ).not.toBeInTheDocument();
  });

  it("affiche la proposition de la source quand il ne reste plus d'ingrédient", async () => {
    const user = userEvent.setup();
    mount(VOICE_LABELS);
    await user.click(
      screen.getByRole("button", { name: "Retirer l'ingrédient Poireaux" }),
    );
    expect(screen.getByText(/Dicte au moins un ingrédient\./)).toBeVisible();
    expect(screen.queryByText(/Reviens à l'adresse/)).not.toBeInTheDocument();
  });

  it("complète le message du 404 avec l'indication de la source fictive", async () => {
    mocks.importConfirm.mockRejectedValue(new ApiError(404, "x"));
    const user = userEvent.setup();
    mount(VOICE_LABELS);
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Un ingrédient de ton catalogue est introuvable : il a peut-être été supprimé. Redicte la liste des ingrédients.",
    );
    expect(alert).not.toHaveTextContent(/adresse|analyse|quota|imports/i);
  });

  it("403 : message du catalogue et indication de la source fictive, dans la même alerte que le 404", async () => {
    mocks.importConfirm.mockRejectedValue(
      new ApiError(403, "Tu n'as pas accès à cette ressource"),
    );
    const user = userEvent.setup();
    mount(VOICE_LABELS);
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Un ingrédient de cette recette n'est pas dans ton catalogue. Redicte la liste des ingrédients.",
    );
    expect(alert).not.toHaveTextContent(/adresse|analyse|quota|imports|accès/i);
    // Le brouillon reste à l'écran : rien n'est perdu.
    expect(screen.getByLabelText(/^Titre/)).toHaveValue("Soupe");
    expect(mocks.importConfirm).toHaveBeenCalledTimes(1);
  });

  it("403 avec la source web : renvoie à l'adresse", async () => {
    mocks.importConfirm.mockRejectedValue(new ApiError(403, "x"));
    const user = userEvent.setup();
    mount(WEB_REVIEW_LABELS);
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /n'est pas dans ton catalogue\. Reviens à l'adresse et relance l'analyse/,
    );
  });

  it("n'écrit aucun mot propre à une adresse web ou au quota avec une autre source", async () => {
    const user = userEvent.setup();
    const { container } = mount(VOICE_LABELS);
    await user.click(
      screen.getByRole("button", { name: "Reprendre la dictée" }),
    );
    await user.click(within(screen.getByRole("dialog")).getByText("Annuler"));
    await user.click(
      screen.getByRole("button", { name: "Retirer l'ingrédient Poireaux" }),
    );
    expect(container.textContent).not.toMatch(
      /adresse|analyse|quota|imports?/i,
    );
  });

  it("la source web garde ses libellés", async () => {
    mocks.importConfirm.mockRejectedValue(new ApiError(404, "x"));
    const user = userEvent.setup();
    mount(WEB_REVIEW_LABELS);
    await user.click(
      screen.getByRole("button", { name: "Revenir à l'adresse" }),
    );
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Cette analyse reste comptée dans tes imports du jour.",
    );
    await user.click(within(screen.getByRole("dialog")).getByText("Annuler"));
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Reviens à l'adresse et relance l'analyse.*compte dans tes imports du jour/,
    );
  });
});

const text = (length: number) => "a".repeat(length);

const draftToCreate: ImportDraft = {
  title: "Soupe",
  description: "Une soupe.",
  ingredients: [
    {
      ingredientId: null,
      quantity: 2,
      unit: "PIECE",
      name: "Poireaux",
      rawText: "2 poireaux",
      toCreate: true,
      unitMismatch: false,
    },
  ],
  steps: [{ stepOrder: 1, instruction: "Cuire." }],
};

function mountWith(source: ImportDraft) {
  return render(
    <RecipeDraftReview
      draft={source}
      warnings={[]}
      onSaved={vi.fn()}
      onRestart={vi.fn()}
      labels={VOICE_LABELS}
    />,
  );
}

describe("RecipeDraftReview : longueur des textes (#111)", () => {
  it("limite le titre à 200 caractères : borne acceptée, texte collé tronqué", async () => {
    const user = userEvent.setup();
    mountWith(draftToCreate);
    const title = screen.getByLabelText(/^Titre/);
    expect(title).toHaveAttribute("maxlength", "200");
    await user.clear(title);
    await user.paste(text(200));
    expect(title).toHaveValue(text(200));
    await user.clear(title);
    await user.paste(text(300));
    expect(title).toHaveValue(text(200));
  });

  it("limite la description à 2000 caractères et tronque un texte collé", async () => {
    const user = userEvent.setup();
    mountWith(draftToCreate);
    const description = screen.getByLabelText("Description");
    expect(description).toHaveAttribute("maxlength", "2000");
    await user.clear(description);
    await user.paste(text(2500));
    expect(description).toHaveValue(text(2000));
  });

  it("description : compteur absent loin de la borne, présent à 80 %", async () => {
    const user = userEvent.setup();
    mountWith(draftToCreate);
    const description = screen.getByLabelText("Description");
    await user.clear(description);
    await user.paste(text(1599));
    expect(description).not.toHaveAccessibleDescription(/caractères/);
    await user.keyboard("a");
    expect(description).toHaveAccessibleDescription(
      /1.600 \/ 2.000 caractères/,
    );
  });

  it("limite chaque étape à 2000 caractères et montre le compteur près de la borne", async () => {
    const user = userEvent.setup();
    mountWith(draftToCreate);
    const step = screen.getByLabelText("Étape 1");
    expect(step).toHaveAttribute("maxlength", "2000");
    await user.clear(step);
    await user.paste(text(2200));
    expect(step).toHaveValue(text(2000));
    expect(step).toHaveAccessibleDescription(/limite atteinte/);
  });

  it("limite le nom d'un ingrédient à créer à 120 caractères, sans compteur", async () => {
    const user = userEvent.setup();
    mountWith(draftToCreate);
    const name = screen.getByLabelText(/^Nom/);
    expect(name).toHaveAttribute("maxlength", "120");
    await user.clear(name);
    await user.paste(text(121));
    expect(name).toHaveValue(text(120));
    expect(name).not.toHaveAccessibleDescription(/caractères/);
  });

  it("enregistre un titre exactement à la borne", async () => {
    mocks.importConfirm.mockResolvedValue({ recipe: { id: "r1" } });
    const user = userEvent.setup();
    mountWith(draftToCreate);
    const title = screen.getByLabelText(/^Titre/);
    await user.clear(title);
    await user.paste(text(200));
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(mocks.importConfirm).toHaveBeenCalledTimes(1));
    expect(mocks.importConfirm.mock.calls[0][0].title).toHaveLength(200);
  });

  it("affiche le refus « trop long » du serveur sans chemin brut", async () => {
    mocks.importConfirm.mockRejectedValue(
      new ApiError(400, "x", {
        messages: [
          "ingredients.0.Le nom ne peut pas dépasser 120 caractères",
          "steps.0.L'instruction ne peut pas dépasser 2000 caractères",
          "La description ne peut pas dépasser 2000 caractères",
        ],
      }),
    );
    const user = userEvent.setup();
    mountWith(draftToCreate);
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Ingrédient 1 : le nom ne peut pas dépasser 120 caractères",
    );
    expect(alert).toHaveTextContent(
      "Étape 1 : l'instruction ne peut pas dépasser 2000 caractères",
    );
    expect(alert).toHaveTextContent(
      "La description ne peut pas dépasser 2000 caractères",
    );
    expect(alert).not.toHaveTextContent(/steps\.|ingredients\./);
  });

  it("numérote l'étape fautive comme à l'écran quand une étape vide est ignorée", async () => {
    mocks.importConfirm.mockRejectedValue(
      new ApiError(400, "x", {
        messages: [
          "steps.1.L'instruction ne peut pas dépasser 2000 caractères",
        ],
      }),
    );
    const user = userEvent.setup();
    mountWith({
      ...draftToCreate,
      steps: [
        { stepOrder: 1, instruction: "Un" },
        { stepOrder: 2, instruction: "" },
        { stepOrder: 3, instruction: "Trois" },
      ],
    });
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Étape 3 : l'instruction",
    );
  });
});
