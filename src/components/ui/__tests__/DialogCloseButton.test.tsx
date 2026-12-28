import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DialogCloseButton } from "../DialogCloseButton";

describe("DialogCloseButton", () => {
  it("est un bouton nommé « Fermer » de 44 px au minimum", () => {
    render(<DialogCloseButton onClick={() => {}} />);
    const button = screen.getByRole("button", { name: "Fermer" });
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveClass("min-h-11", "min-w-11");
  });

  it("masque l'icône aux technologies d'assistance", () => {
    render(<DialogCloseButton onClick={() => {}} />);
    const icon = screen
      .getByRole("button", { name: "Fermer" })
      .querySelector("svg");
    expect(icon).toHaveAttribute("aria-hidden", "true");
  });

  it("appelle onClick au clic", async () => {
    const onClick = vi.fn();
    render(<DialogCloseButton onClick={onClick} />);
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Fermer" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
