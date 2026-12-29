import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CalendarPage from "../page";
import { ApiError } from "@/lib/api";
import { getWeekStart, toIsoDate } from "@/lib/date";
import type { CalendarEntry } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  range: vi.fn(),
  validate: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    calendar: {
      ...original.calendar,
      range: mocks.range,
      validate: mocks.validate,
      remove: mocks.remove,
    },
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

// Lundi de la semaine affichée : le repas y est toujours visible, quel que
// soit le jour où les tests tournent.
const monday = toIsoDate(getWeekStart(new Date()));

function entry(done: boolean): CalendarEntry {
  return {
    id: "e1",
    recipeId: "r1",
    plannedDate: monday,
    mealSlot: "MIDI",
    servings: 2,
    done,
    actualRecipeId: null,
    validatedAt: done ? `${monday}T12:00:00.000Z` : null,
    createdAt: `${monday}T08:00:00.000Z`,
    recipe: { id: "r1", title: "Gratin" },
  };
}

const REMOVE_LABEL = /^Retirer du calendrier/;
const VALIDATE_LABEL = /^Valider — /;
const STOCK_RESTORED =
  "Ce repas est validé : le stock consommé sera remis dans ton stock.";

const REFUSALS = [
  [
    409,
    "Une autre opération est en cours sur cet élément, réessaie dans un instant",
  ],
  [429, "Trop d'opérations de stock sont en cours, réessaie dans un instant"],
  [503, "Le serveur est occupé, réessaie dans un instant"],
] as const;

// La grille (bureau) et le bandeau (mobile) sont tous deux dans le DOM : css
// est désactivé en test, on prend le premier bouton trouvé.
async function firstButton(name: RegExp) {
  return (await screen.findAllByRole("button", { name }))[0];
}

async function openRemoval(user: ReturnType<typeof userEvent.setup>) {
  render(<CalendarPage />);
  await user.click(await firstButton(REMOVE_LABEL));
  return screen.findByRole("dialog");
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("Calendrier : retrait d'un repas (#116)", () => {
  it("précise que le stock sera remis quand le repas est validé", async () => {
    mocks.range.mockResolvedValue([entry(true)]);
    const dialog = await openRemoval(userEvent.setup());
    expect(
      within(dialog).getByText("Retirer « Gratin » du calendrier ?"),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(STOCK_RESTORED)).toBeInTheDocument();
  });

  it("laisse la confirmation inchangée quand le repas n'est pas validé", async () => {
    mocks.range.mockResolvedValue([entry(false)]);
    const dialog = await openRemoval(userEvent.setup());
    expect(
      within(dialog).getByText("Retirer « Gratin » du calendrier ?"),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/stock/i)).not.toBeInTheDocument();
  });

  it.each(REFUSALS)(
    "affiche le message du serveur pour un refus %i, sans retirer le repas",
    async (status, message) => {
      mocks.range.mockResolvedValue([entry(true)]);
      mocks.remove.mockRejectedValue(new ApiError(status, message));
      const user = userEvent.setup();
      const dialog = await openRemoval(user);
      await user.click(within(dialog).getByRole("button", { name: "Retirer" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(message);
      expect(screen.getByRole("alert")).not.toHaveTextContent(
        "Impossible de retirer ce repas.",
      );
      // Le repas est toujours là et son bouton de retrait est bloqué un instant.
      expect(
        (await firstButton(REMOVE_LABEL)).getAttribute("aria-disabled"),
      ).toBe("true");
    },
  );

  it("garde le message générique pour un autre statut", async () => {
    mocks.range.mockResolvedValue([entry(true)]);
    mocks.remove.mockRejectedValue(new ApiError(500, "Internal server error"));
    const user = userEvent.setup();
    const dialog = await openRemoval(user);
    await user.click(within(dialog).getByRole("button", { name: "Retirer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Impossible de retirer ce repas.",
    );
    expect(screen.getByRole("alert")).not.toHaveTextContent(
      "Internal server error",
    );
    expect(
      (await firstButton(REMOVE_LABEL)).getAttribute("aria-disabled"),
    ).toBeNull();
  });

  it("n'appelle pas l'API quand le bouton est bloqué après un refus", async () => {
    mocks.range.mockResolvedValue([entry(true)]);
    mocks.remove.mockRejectedValue(new ApiError(503, "Le serveur est occupé"));
    const user = userEvent.setup();
    const dialog = await openRemoval(user);
    await user.click(within(dialog).getByRole("button", { name: "Retirer" }));
    await screen.findByRole("alert");
    await user.click(await firstButton(REMOVE_LABEL));
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(mocks.remove).toHaveBeenCalledTimes(1);
  });
});

describe("Calendrier : validation d'un repas (#116)", () => {
  it.each(REFUSALS)(
    "affiche le message du serveur pour un refus %i",
    async (status, message) => {
      mocks.range.mockResolvedValue([entry(false)]);
      mocks.validate.mockRejectedValue(new ApiError(status, message));
      const user = userEvent.setup();
      render(<CalendarPage />);
      await user.click(await firstButton(VALIDATE_LABEL));
      expect(await screen.findByRole("alert")).toHaveTextContent(message);
      expect(screen.getByRole("alert")).not.toHaveTextContent(
        "Impossible de valider ce repas.",
      );
      expect(
        (await firstButton(VALIDATE_LABEL)).getAttribute("aria-disabled"),
      ).toBe("true");
    },
  );

  it("garde le message générique pour un autre statut", async () => {
    mocks.range.mockResolvedValue([entry(false)]);
    mocks.validate.mockRejectedValue(
      new ApiError(500, "Internal server error"),
    );
    const user = userEvent.setup();
    render(<CalendarPage />);
    await user.click(await firstButton(VALIDATE_LABEL));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Impossible de valider ce repas.",
    );
  });

  it("laisse rejouer la validation une fois le délai passé", async () => {
    mocks.range.mockResolvedValue([entry(false)]);
    mocks.validate
      .mockRejectedValueOnce(
        new ApiError(409, "Une autre opération est en cours"),
      )
      .mockResolvedValueOnce({ ...entry(true) });
    const user = userEvent.setup();
    render(<CalendarPage />);
    await user.click(await firstButton(VALIDATE_LABEL));
    await screen.findByRole("alert");
    await waitFor(
      async () =>
        expect(
          (await firstButton(VALIDATE_LABEL)).getAttribute("aria-disabled"),
        ).toBeNull(),
      { timeout: 3000 },
    );
    await user.click(await firstButton(VALIDATE_LABEL));
    await waitFor(() => expect(mocks.validate).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByRole("alert")).not.toBeInTheDocument(),
    );
  });
});
