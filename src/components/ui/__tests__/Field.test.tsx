import "@testing-library/jest-dom/vitest";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Field } from "../Field";

describe("Field", () => {
  it("porte min-h-11 dans sa classe de base (cible de 44 px)", () => {
    render(<Field label="Nom" />);
    expect(screen.getByLabelText("Nom")).toHaveClass("min-h-11");
  });

  it("garde min-h-11 quand un className est passé et quand le champ est en erreur", () => {
    render(<Field label="Nom" className="w-20" error="Obligatoire" />);
    expect(screen.getByLabelText("Nom")).toHaveClass(
      "min-h-11",
      "w-20",
      "border-danger",
    );
  });

  it("relie le label, l'aide et l'erreur au champ", () => {
    render(<Field label="Nom" hint="Facultatif" required />);
    const input = screen.getByLabelText(/^Nom/);
    expect(input).toBeRequired();
    expect(input).toHaveAttribute("aria-required", "true");
    expect(input).toHaveAccessibleDescription("Facultatif");
  });
});
