import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ShoppingPage from "../page";
import { ApiError } from "@/lib/api";
import { toIsoDate } from "@/lib/date";
import type { ShoppingList } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  get: vi.fn(),
  validate: vi.fn(),
  unvalidate: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    shopping: {
      ...original.shopping,
      list: mocks.list,
      get: mocks.get,
      validate: mocks.validate,
      unvalidate: mocks.unvalidate,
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

const today = toIsoDate(new Date());

function shoppingList(validated: boolean): ShoppingList {
  return {
    id: "l1",
    periodStart: today,
    periodEnd: today,
    validated,
    createdAt: `${today}T08:00:00.000Z`,
    items: [
      {
        id: "it1",
        ingredientId: "i1",
        quantityNeeded: 300,
        quantityInStock: 0,
        unit: "G",
        checked: true,
        ingredient: { id: "i1", name: "Carotte", defaultUnit: "G" },
      },
    ],
  };
}

const REFUSALS = [
  [
    409,
    "Une autre opération est en cours sur cet élément, réessaie dans un instant",
  ],
  [429, "Trop d'opérations de stock sont en cours, réessaie dans un instant"],
  [503, "Le serveur est occupé, réessaie dans un instant"],
] as const;

const THROTTLED = new ApiError(429, "ThrottlerException: Too Many Requests");
const RATE_LIMIT_TEXT =
  "Trop de demandes en peu de temps : réessaie dans une minute";

function mockList(validated: boolean) {
  mocks.list.mockResolvedValue([shoppingList(validated)]);
  mocks.get.mockResolvedValue(shoppingList(validated));
}

const validateButton = () => screen.findByRole("button", { name: /^Valider/ });

async function unvalidate(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Dévalider" }));
  const dialog = await screen.findByRole("dialog");
  await user.click(within(dialog).getByRole("button", { name: "Dévalider" }));
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("Courses : validation d'une liste (#116)", () => {
  it.each(REFUSALS)(
    "affiche le message du serveur pour un refus %i et bloque le bouton",
    async (status, message) => {
      mockList(false);
      mocks.validate.mockRejectedValue(new ApiError(status, message));
      const user = userEvent.setup();
      render(<ShoppingPage />);
      await user.click(await validateButton());
      expect(await screen.findByRole("alert")).toHaveTextContent(message);
      expect((await validateButton()).getAttribute("aria-disabled")).toBe(
        "true",
      );
      // Pendant le blocage, un clic ne rejoue pas la demande.
      await user.click(await validateButton());
      expect(mocks.validate).toHaveBeenCalledTimes(1);
    },
  );

  it("libère le bouton après le délai", async () => {
    mockList(false);
    mocks.validate.mockRejectedValue(new ApiError(409, "x, réessaie"));
    const user = userEvent.setup();
    render(<ShoppingPage />);
    await user.click(await validateButton());
    await screen.findByRole("alert");
    await waitFor(
      async () =>
        expect(
          (await validateButton()).getAttribute("aria-disabled"),
        ).toBeNull(),
      { timeout: 3000 },
    );
  });

  it("affiche le texte fixe pour le 429 du limiteur global", async () => {
    mockList(false);
    mocks.validate.mockRejectedValue(THROTTLED);
    const user = userEvent.setup();
    render(<ShoppingPage />);
    await user.click(await validateButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(RATE_LIMIT_TEXT);
    expect((await validateButton()).getAttribute("aria-disabled")).toBe("true");
  });
});

describe("Courses : dévalidation d'une liste (#116)", () => {
  it.each(REFUSALS)(
    "affiche le message du serveur pour un refus %i et bloque le bouton",
    async (status, message) => {
      mockList(true);
      mocks.unvalidate.mockRejectedValue(new ApiError(status, message));
      const user = userEvent.setup();
      render(<ShoppingPage />);
      await unvalidate(user);
      expect(await screen.findByRole("alert")).toHaveTextContent(message);
      const button = screen.getByRole("button", { name: "Dévalider" });
      expect(button.getAttribute("aria-disabled")).toBe("true");
    },
  );

  it("affiche le texte fixe pour le 429 du limiteur global", async () => {
    mockList(true);
    mocks.unvalidate.mockRejectedValue(THROTTLED);
    const user = userEvent.setup();
    render(<ShoppingPage />);
    await unvalidate(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(RATE_LIMIT_TEXT);
  });
});

describe("Courses : cibles tactiles de 44 px (#120)", () => {
  it("donne min-h-11 au bouton « Tout cocher »", async () => {
    mockList(false);
    render(<ShoppingPage />);
    expect(
      await screen.findByRole("button", { name: "Tout décocher" }),
    ).toHaveClass("min-h-11");
  });

  it("donne min-h-11 aux champs et à la fermeture du formulaire de génération", async () => {
    mockList(false);
    const user = userEvent.setup();
    render(<ShoppingPage />);
    await user.click(
      await screen.findByRole("button", {
        name: /Générer une liste de courses/,
      }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText(/^Du/)).toHaveClass("min-h-11");
    expect(within(dialog).getByLabelText(/^Au/)).toHaveClass("min-h-11");
    expect(within(dialog).getByRole("button", { name: "Fermer" })).toHaveClass(
      "min-h-11",
      "min-w-11",
    );
  });
});
