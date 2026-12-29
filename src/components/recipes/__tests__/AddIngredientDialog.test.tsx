import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AddIngredientDialog } from "../AddIngredientDialog";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

const text = (length: number) => "a".repeat(length);

function mount(onSubmit = vi.fn()) {
  render(<AddIngredientDialog open onSubmit={onSubmit} onClose={vi.fn()} />);
  return onSubmit;
}

describe("AddIngredientDialog : longueur du nom (#111)", () => {
  it("limite le nom à 120 caractères", () => {
    mount();
    expect(screen.getByLabelText(/^Nom/)).toHaveAttribute("maxlength", "120");
  });

  it("accepte exactement 120 caractères et les envoie", async () => {
    const user = userEvent.setup();
    const onSubmit = mount();
    const name = screen.getByLabelText(/^Nom/);
    await user.click(name);
    await user.paste(text(120));
    expect(name).toHaveValue(text(120));
    await user.click(
      screen.getByRole("button", { name: "Ajouter à la recette" }),
    );
    expect(onSubmit).toHaveBeenCalledWith({
      name: text(120),
      defaultUnit: "G",
    });
  });

  it("tronque un nom collé plus long que la borne", async () => {
    const user = userEvent.setup();
    const onSubmit = mount();
    const name = screen.getByLabelText(/^Nom/);
    await user.click(name);
    await user.paste(text(300));
    expect(name).toHaveValue(text(120));
    await user.click(
      screen.getByRole("button", { name: "Ajouter à la recette" }),
    );
    expect(onSubmit.mock.calls[0][0].name).toHaveLength(120);
  });
});
