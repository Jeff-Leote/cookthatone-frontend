import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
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
  errorHints: { notFound: "Redicte la liste des ingrédients." },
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
