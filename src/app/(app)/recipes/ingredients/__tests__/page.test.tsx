import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import IngredientsPage from "../page";
import { ApiError } from "@/lib/api";

const mocks = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn() }));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    ingredients: {
      ...original.ingredients,
      list: mocks.list,
      create: mocks.create,
    },
  };
});

const text = (length: number) => "a".repeat(length);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.list.mockResolvedValue([]);
});

describe("Catalogue d'ingrédients : longueur du nom (#111)", () => {
  it("limite le nom à 120 caractères et tronque un texte collé", async () => {
    const user = userEvent.setup();
    render(<IngredientsPage />);
    const name = await screen.findByLabelText("Nom de l'ingrédient");
    expect(name).toHaveAttribute("maxlength", "120");
    await user.click(name);
    await user.paste(text(300));
    expect(name).toHaveValue(text(120));
    await user.keyboard("b");
    expect(name).toHaveValue(text(120));
  });

  it("envoie un nom d'exactement 120 caractères", async () => {
    mocks.create.mockResolvedValue({
      id: "i1",
      name: text(120),
      defaultUnit: "G",
    });
    const user = userEvent.setup();
    render(<IngredientsPage />);
    const name = await screen.findByLabelText("Nom de l'ingrédient");
    await user.click(name);
    await user.paste(text(120));
    await user.click(screen.getByRole("button", { name: "Ajouter" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(mocks.create.mock.calls[0][0].name).toHaveLength(120);
  });

  it("affiche le refus « trop long » du serveur dans l'alerte", async () => {
    mocks.create.mockRejectedValue(
      new ApiError(400, "Le nom ne peut pas dépasser 120 caractères"),
    );
    const user = userEvent.setup();
    render(<IngredientsPage />);
    await user.type(await screen.findByLabelText("Nom de l'ingrédient"), "Sel");
    await user.click(screen.getByRole("button", { name: "Ajouter" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Le nom ne peut pas dépasser 120 caractères",
    );
  });
});
