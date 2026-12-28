import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import StockPage from "../page";
import { ApiError } from "@/lib/api";
import type { Ingredient, StockItem } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  ingredients: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    stock: {
      ...original.stock,
      list: mocks.list,
      create: mocks.create,
      update: mocks.update,
      remove: mocks.remove,
    },
    ingredients: { ...original.ingredients, list: mocks.ingredients },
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

const carotte: Ingredient = { id: "i1", name: "Carotte", defaultUnit: "G" };
const stockItem: StockItem = {
  id: "s1",
  ingredientId: "i1",
  quantity: 200,
  unit: "G",
  expiresAt: null,
  updatedAt: "2026-12-01T10:00:00.000Z",
  ingredient: carotte,
};

const REFUSALS = [
  [
    409,
    "Une autre opération est en cours sur cet élément, réessaie dans un instant",
  ],
  [429, "Trop d'opérations de stock sont en cours, réessaie dans un instant"],
  [503, "Le serveur est occupé, réessaie dans un instant"],
] as const;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.list.mockResolvedValue([stockItem]);
  mocks.ingredients.mockResolvedValue([carotte]);
});

async function openAddDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: /^Ajouter$/ }));
  return screen.findByRole("dialog");
}

describe("Stock : ajout d'un article (#116)", () => {
  it.each(REFUSALS)(
    "affiche le message du serveur pour un refus %i, sans perdre la saisie",
    async (status, message) => {
      mocks.create.mockRejectedValue(new ApiError(status, message));
      const user = userEvent.setup();
      render(<StockPage />);
      const dialog = await openAddDialog(user);
      const quantity = within(dialog).getByLabelText(/^Quantité/);
      await user.clear(quantity);
      await user.type(quantity, "350");
      await user.click(within(dialog).getByRole("button", { name: "Ajouter" }));

      expect(await within(dialog).findByRole("alert")).toHaveTextContent(
        message,
      );
      // Le formulaire reste ouvert avec sa saisie ; le bouton est bloqué un instant.
      expect(dialog).toHaveAttribute("open");
      expect(quantity).toHaveValue(350);
      expect(
        within(dialog).getByRole("button", { name: "Ajouter" }),
      ).toBeDisabled();
    },
  );

  it("garde le message générique pour une erreur qui ne vient pas de l'API", async () => {
    mocks.create.mockRejectedValue(new Error("Failed to fetch"));
    const user = userEvent.setup();
    render(<StockPage />);
    const dialog = await openAddDialog(user);
    await user.click(within(dialog).getByRole("button", { name: "Ajouter" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Impossible d'ajouter cet article.",
    );
  });

  it.each([
    [403, "Tu n'as pas accès à cette ressource"],
    [404, "Ingrédient introuvable"],
  ] as const)(
    "%i : message neutre, formulaire ouvert sans ingrédient choisi, saisie conservée, puis nouvel ajout",
    async (status, serverMessage) => {
      const farine: Ingredient = {
        id: "i2",
        name: "Farine",
        defaultUnit: "KG",
      };
      mocks.create.mockRejectedValueOnce(new ApiError(status, serverMessage));
      mocks.create.mockResolvedValue(undefined);
      const user = userEvent.setup();
      render(<StockPage />);
      const dialog = await openAddDialog(user);
      const quantity = within(dialog).getByLabelText(/^Quantité/);
      await user.clear(quantity);
      await user.type(quantity, "350");
      // Le catalogue rechargé ne contient plus l'ingrédient choisi.
      mocks.ingredients.mockResolvedValue([farine]);
      await user.click(within(dialog).getByRole("button", { name: "Ajouter" }));

      const alert = await within(dialog).findByRole("alert");
      expect(alert).toHaveTextContent(
        "Cet ingrédient n'est plus disponible dans ton catalogue.",
      );
      expect(alert).not.toHaveTextContent(/accès|introuvable/);
      expect(dialog).toHaveAttribute("open");
      expect(quantity).toHaveValue(350);
      expect(mocks.ingredients).toHaveBeenCalledTimes(2);

      // Aucun repli sur un autre ingrédient : le choix est vide, l'ajout bloqué.
      const select = within(dialog).getByLabelText("Ingrédient");
      await waitFor(() => expect(select).toHaveValue(""));
      expect(
        within(dialog).getByRole("option", { name: "Choisis un ingrédient" }),
      ).toBeDisabled();
      expect(
        within(dialog).getByRole("button", { name: "Ajouter" }),
      ).toBeDisabled();
      expect(dialog).toHaveTextContent("—");
      expect(quantity).toHaveValue(350);
      expect(mocks.create).toHaveBeenCalledTimes(1);

      // Après un nouveau choix, l'ajout part avec cet ingrédient et la saisie.
      await user.selectOptions(select, "i2");
      const add = within(dialog).getByRole("button", { name: "Ajouter" });
      expect(add).toBeEnabled();
      await user.click(add);
      await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
      expect(mocks.create.mock.calls[1][0]).toMatchObject({
        ingredientId: "i2",
        quantity: 350,
        unit: "KG",
      });
    },
  );

  it("efface le refus quand le formulaire est rouvert", async () => {
    mocks.create.mockRejectedValue(new ApiError(503, "Le serveur est occupé"));
    const user = userEvent.setup();
    render(<StockPage />);
    const dialog = await openAddDialog(user);
    await user.click(within(dialog).getByRole("button", { name: "Ajouter" }));
    await within(dialog).findByRole("alert");
    await user.click(within(dialog).getByRole("button", { name: "Fermer" }));
    await openAddDialog(user);
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("Stock : quantité et retrait (#116)", () => {
  it.each(REFUSALS)(
    "affiche le message du serveur pour un refus %i sur la quantité",
    async (status, message) => {
      mocks.update.mockRejectedValue(new ApiError(status, message));
      const user = userEvent.setup();
      render(<StockPage />);
      const field = await screen.findByLabelText("Quantité de Carotte");
      await user.clear(field);
      await user.type(field, "450");
      await user.tab();
      expect(await screen.findByRole("alert")).toHaveTextContent(message);
      expect(field).toHaveValue(450);
    },
  );

  it("garde le message générique pour un autre statut sur la quantité", async () => {
    mocks.update.mockRejectedValue(new ApiError(500, "Internal server error"));
    const user = userEvent.setup();
    render(<StockPage />);
    const field = await screen.findByLabelText("Quantité de Carotte");
    await user.clear(field);
    await user.type(field, "450");
    await user.tab();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Impossible de mettre à jour la quantité.",
    );
  });

  it("affiche le message du serveur pour un refus au retrait d'un article", async () => {
    mocks.remove.mockRejectedValue(
      new ApiError(503, "Le serveur est occupé, réessaie dans un instant"),
    );
    const user = userEvent.setup();
    render(<StockPage />);
    await user.click(
      await screen.findByRole("button", { name: "Retirer Carotte du stock" }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Retirer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Le serveur est occupé, réessaie dans un instant",
    );
  });
});

describe("Stock : retrait de la sélection, un article après l'autre (#116)", () => {
  const farine: Ingredient = { id: "i2", name: "Farine", defaultUnit: "G" };
  const sel: Ingredient = { id: "i3", name: "Sel", defaultUnit: "G" };
  const items: StockItem[] = [
    stockItem,
    { ...stockItem, id: "s2", ingredientId: "i2", ingredient: farine },
    { ...stockItem, id: "s3", ingredientId: "i3", ingredient: sel },
  ];

  async function selectAllAndConfirm(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByLabelText("Tout sélectionner"));
    await user.click(
      screen.getByRole("button", { name: /Supprimer la sélection \(3\)/ }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Retirer" }));
  }

  beforeEach(() => {
    mocks.list.mockResolvedValue(items);
  });

  it("n'envoie jamais deux suppressions en même temps", async () => {
    let active = 0;
    let maxActive = 0;
    mocks.remove.mockImplementation(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
    });
    const user = userEvent.setup();
    render(<StockPage />);
    await selectAllAndConfirm(user);
    await vi.waitFor(() => expect(mocks.remove).toHaveBeenCalledTimes(3));
    expect(maxActive).toBe(1);
    // Succès total : aucune alerte et la sélection est vidée.
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: /Supprimer la sélection/ }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mocks.remove.mock.calls.map((c) => c[0])).toEqual([
      "s1",
      "s2",
      "s3",
    ]);
  });

  it.each([
    [
      409,
      "Une autre opération est en cours sur cet élément, réessaie dans un instant",
    ],
    [429, "Trop d'opérations de stock sont en cours, réessaie dans un instant"],
    [503, "Le serveur est occupé, réessaie dans un instant"],
  ] as const)(
    "s'arrête au premier refus %i : « 1 sur 3 articles retirés » et le message du serveur",
    async (status, message) => {
      mocks.remove
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new ApiError(status, message));
      mocks.list
        .mockResolvedValueOnce(items)
        .mockResolvedValue([items[1], items[2]]);
      const user = userEvent.setup();
      render(<StockPage />);
      await selectAllAndConfirm(user);
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(`1 sur 3 articles retirés. ${message}`);
      // Le troisième article n'est pas tenté ; les deux restants restent sélectionnés.
      expect(mocks.remove).toHaveBeenCalledTimes(2);
      expect(
        await screen.findByRole("button", {
          name: /Supprimer la sélection \(2\)/,
        }),
      ).toBeInTheDocument();
    },
  );

  it("compte un 404 comme un retrait réussi", async () => {
    mocks.remove
      .mockRejectedValueOnce(new ApiError(404, "Article introuvable"))
      .mockResolvedValue(undefined);
    mocks.list.mockResolvedValueOnce(items).mockResolvedValue([]);
    const user = userEvent.setup();
    render(<StockPage />);
    await selectAllAndConfirm(user);
    await vi.waitFor(() => expect(mocks.remove).toHaveBeenCalledTimes(3));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Supprimer la sélection/ }),
    ).not.toBeInTheDocument();
  });

  it("s'arrête sur une autre erreur avec le message générique", async () => {
    mocks.remove
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new ApiError(500, "Internal server error"));
    const user = userEvent.setup();
    render(<StockPage />);
    await selectAllAndConfirm(user);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "1 sur 3 articles retirés. Impossible de retirer les articles sélectionnés.",
    );
    expect(alert).not.toHaveTextContent("Internal server error");
    expect(mocks.remove).toHaveBeenCalledTimes(2);
  });

  it("affiche le texte fixe pour le 429 du limiteur global", async () => {
    mocks.remove.mockRejectedValueOnce(
      new ApiError(429, "ThrottlerException: Too Many Requests"),
    );
    const user = userEvent.setup();
    render(<StockPage />);
    await selectAllAndConfirm(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "0 sur 3 articles retirés. Trop de demandes en peu de temps : réessaie dans une minute",
    );
  });
});

describe("Stock : touche Entrée sur la quantité (#116)", () => {
  it("valide la saisie une seule fois", async () => {
    mocks.update.mockResolvedValue(stockItem);
    const user = userEvent.setup();
    render(<StockPage />);
    const field = await screen.findByLabelText("Quantité de Carotte");
    await user.clear(field);
    await user.type(field, "450{Enter}");
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
    expect(mocks.update).toHaveBeenCalledWith("s1", { quantity: 450 });
  });

  it("ne renvoie rien pendant le blocage, garde le focus et la valeur, puis rejoue après", async () => {
    mocks.update
      .mockRejectedValueOnce(
        new ApiError(503, "Le serveur est occupé, réessaie dans un instant"),
      )
      .mockResolvedValue(stockItem);
    const user = userEvent.setup();
    render(<StockPage />);
    const field = await screen.findByLabelText("Quantité de Carotte");
    await user.clear(field);
    await user.type(field, "450{Enter}");
    await screen.findByRole("alert");

    // Pendant le blocage : lecture seule, focalisable, valeur conservée.
    expect(field).toHaveAttribute("aria-disabled", "true");
    expect(field).toHaveAttribute("readonly");
    expect(field).not.toBeDisabled();
    await user.click(field);
    expect(field).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(field).toHaveValue(450);
    expect(mocks.update).toHaveBeenCalledTimes(1);

    // Le blocage levé, Entrée rejoue la saisie conservée.
    await waitFor(() => expect(field).not.toHaveAttribute("readonly"), {
      timeout: 3000,
    });
    await user.click(field);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(2));
    expect(mocks.update).toHaveBeenLastCalledWith("s1", { quantity: 450 });
  });

  it("affiche le texte fixe pour le 429 du limiteur global", async () => {
    mocks.update.mockRejectedValue(
      new ApiError(429, "ThrottlerException: Too Many Requests"),
    );
    const user = userEvent.setup();
    render(<StockPage />);
    const field = await screen.findByLabelText("Quantité de Carotte");
    await user.clear(field);
    await user.type(field, "450{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Trop de demandes en peu de temps : réessaie dans une minute",
    );
  });
});

describe("Stock : cibles tactiles de 44 px (#120)", () => {
  it("donne min-h-11 à la quantité, au retrait et à la case de sélection", async () => {
    render(<StockPage />);
    const quantity = await screen.findByLabelText("Quantité de Carotte");
    expect(quantity).toHaveClass("min-h-11");
    expect(
      screen.getByRole("button", { name: "Retirer Carotte du stock" }),
    ).toHaveClass("min-h-11", "min-w-11");
    // Les cases à cocher sont portées par un libellé de 44 px.
    expect(
      screen.getByLabelText("Sélectionner Carotte").closest("label"),
    ).toHaveClass("min-h-[44px]", "min-w-[44px]");
  });

  it("garde min-h-11 sur la quantité pendant le blocage (lecture seule)", async () => {
    mocks.update.mockRejectedValue(
      new ApiError(503, "Le serveur est occupé, réessaie dans un instant"),
    );
    const user = userEvent.setup();
    render(<StockPage />);
    const field = await screen.findByLabelText("Quantité de Carotte");
    await user.clear(field);
    await user.type(field, "450{Enter}");
    await screen.findByRole("alert");
    expect(field).toHaveAttribute("readonly");
    expect(field).toHaveAttribute("aria-disabled", "true");
    expect(field).toHaveClass("min-h-11");
  });

  it("donne min-h-11 aux champs et au bouton de fermeture du formulaire d'ajout", async () => {
    const user = userEvent.setup();
    render(<StockPage />);
    const dialog = await openAddDialog(user);
    expect(within(dialog).getByLabelText("Ingrédient")).toHaveClass("min-h-11");
    expect(within(dialog).getByLabelText(/^Quantité/)).toHaveClass("min-h-11");
    expect(within(dialog).getByLabelText("Date de péremption")).toHaveClass(
      "min-h-11",
    );
    expect(within(dialog).getByRole("button", { name: "Fermer" })).toHaveClass(
      "min-h-11",
      "min-w-11",
    );
  });
});
