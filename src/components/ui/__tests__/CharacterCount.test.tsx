import "@testing-library/jest-dom/vitest";
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { CharacterCount } from "../CharacterCount";

function live(container: HTMLElement) {
  return container.querySelector('[aria-live="polite"]') as HTMLElement;
}

describe("CharacterCount", () => {
  it("n'affiche rien loin de la borne et garde la cible de aria-describedby", () => {
    const { container } = render(
      <CharacterCount id="c" length={1599} max={2000} />,
    );
    expect(container.querySelector("#c")).toBeEmptyDOMElement();
    expect(container).not.toHaveTextContent(/caractères/);
  });

  it("affiche le compteur à 80 % de la borne", () => {
    const { container } = render(
      <CharacterCount id="c" length={1600} max={2000} />,
    );
    expect(container.querySelector("#c")).toHaveTextContent(
      /1.600 \/ 2.000 caractères/,
    );
  });

  it("dit la borne atteinte avec des mots, pas seulement une couleur", () => {
    const { container } = render(
      <CharacterCount id="c" length={2000} max={2000} />,
    );
    expect(container.querySelector("#c")).toHaveTextContent(
      /2.000 \/ 2.000 caractères : limite atteinte/,
    );
  });

  it("signale un texte déjà plus long que la borne", () => {
    const { container } = render(
      <CharacterCount id="c" length={2300} max={2000} />,
    );
    expect(container.querySelector("#c")).toHaveTextContent(/300 en trop/);
  });

  it("n'annonce rien au montage, même près de la borne", () => {
    const { container } = render(
      <CharacterCount id="c" length={1900} max={2000} />,
    );
    expect(live(container)).toBeEmptyDOMElement();
  });

  it("annonce seulement le franchissement d'un seuil, pas chaque caractère", () => {
    const { container, rerender } = render(
      <CharacterCount id="c" length={1590} max={2000} />,
    );
    expect(live(container)).toBeEmptyDOMElement();

    rerender(<CharacterCount id="c" length={1600} max={2000} />);
    const near = live(container).textContent;
    expect(near).toMatch(/Il te reste 400 caractères sur 2.000\./);

    // Pas de nouvelle annonce tant que le seuil ne change pas.
    rerender(<CharacterCount id="c" length={1601} max={2000} />);
    expect(live(container).textContent).toBe(near);

    rerender(<CharacterCount id="c" length={2000} max={2000} />);
    expect(live(container)).toHaveTextContent(
      /Limite de 2.000 caractères atteinte\./,
    );

    rerender(<CharacterCount id="c" length={100} max={2000} />);
    expect(live(container)).toBeEmptyDOMElement();
  });

  it("la région d'annonce est polie et masquée à l'écran", () => {
    const { container } = render(
      <CharacterCount id="c" length={0} max={2000} />,
    );
    expect(live(container)).toHaveAttribute("aria-live", "polite");
    expect(live(container)).toHaveClass("sr-only");
  });
});
