import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ThemeSelector } from "../ThemeSelector";
import {
  THEME_ATTRIBUTE,
  THEME_STORAGE_KEY,
  readStoredTheme,
} from "@/lib/theme";

function renderSelector() {
  return render(
    <>
      <h2 id="titre">Apparence</h2>
      <ThemeSelector labelledBy="titre" />
    </>,
  );
}

const html = document.documentElement;

afterEach(() => {
  vi.restoreAllMocks();
  html.removeAttribute(THEME_ATTRIBUTE);
  window.localStorage.clear();
});

describe("ThemeSelector", () => {
  it("rend un groupe nommé « Apparence » avec trois options", () => {
    renderSelector();
    expect(screen.getByRole("radiogroup", { name: "Apparence" })).toBeVisible();
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.textContent)).toEqual([
      "Automatique",
      "Clair",
      "Sombre",
    ]);
  });

  it("affiche l'aide sous le groupe et la relie au groupe", () => {
    renderSelector();
    const help = screen.getByText(
      "Automatique suit le réglage de ton appareil.",
    );
    expect(screen.getByRole("radiogroup")).toHaveAccessibleDescription(
      help.textContent!,
    );
  });

  it("Automatique est coché par défaut, sans attribut", () => {
    renderSelector();
    expect(screen.getByRole("radio", { name: "Automatique" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Clair" })).not.toBeChecked();
    expect(html.hasAttribute(THEME_ATTRIBUTE)).toBe(false);
  });

  it("reflète le choix déjà appliqué par le script", () => {
    html.setAttribute(THEME_ATTRIBUTE, "dark");
    renderSelector();
    expect(screen.getByRole("radio", { name: "Sombre" })).toBeChecked();
  });

  it("une seule option est dans l'ordre de tabulation", () => {
    renderSelector();
    const tabbable = screen
      .getAllByRole("radio")
      .filter((r) => r.getAttribute("tabindex") === "0");
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0]).toHaveTextContent("Automatique");
  });

  it("un clic change le choix, l'applique et le mémorise", async () => {
    const user = userEvent.setup();
    renderSelector();
    await user.click(screen.getByRole("radio", { name: "Sombre" }));
    expect(screen.getByRole("radio", { name: "Sombre" })).toBeChecked();
    expect(html.getAttribute(THEME_ATTRIBUTE)).toBe("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    await user.click(screen.getByRole("radio", { name: "Clair" }));
    expect(html.getAttribute(THEME_ATTRIBUTE)).toBe("light");

    await user.click(screen.getByRole("radio", { name: "Automatique" }));
    expect(html.hasAttribute(THEME_ATTRIBUTE)).toBe(false);
    expect(readStoredTheme()).toBe("system");
  });

  it("les flèches déplacent le choix et le focus, en boucle", async () => {
    const user = userEvent.setup();
    renderSelector();
    screen.getByRole("radio", { name: "Automatique" }).focus();

    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Clair" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Clair" })).toHaveFocus();
    expect(html.getAttribute(THEME_ATTRIBUTE)).toBe("light");

    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("radio", { name: "Sombre" })).toBeChecked();

    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Automatique" })).toBeChecked();

    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("radio", { name: "Sombre" })).toBeChecked();

    await user.keyboard("{ArrowUp}");
    expect(screen.getByRole("radio", { name: "Clair" })).toBeChecked();
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  it("Fin et Début vont au dernier et au premier choix", async () => {
    const user = userEvent.setup();
    renderSelector();
    screen.getByRole("radio", { name: "Automatique" }).focus();

    await user.keyboard("{End}");
    expect(screen.getByRole("radio", { name: "Sombre" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Sombre" })).toHaveFocus();

    await user.keyboard("{Home}");
    expect(screen.getByRole("radio", { name: "Automatique" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Automatique" })).toHaveFocus();
  });

  it("une autre touche ne change rien", async () => {
    const user = userEvent.setup();
    renderSelector();
    screen.getByRole("radio", { name: "Automatique" }).focus();
    await user.keyboard("a");
    expect(screen.getByRole("radio", { name: "Automatique" })).toBeChecked();
  });

  it("un stockage en échec n'empêche pas le changement visuel", async () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new Error("accès refusé");
    });
    const user = userEvent.setup();
    renderSelector();
    await user.click(screen.getByRole("radio", { name: "Sombre" }));
    expect(screen.getByRole("radio", { name: "Sombre" })).toBeChecked();
    expect(html.getAttribute(THEME_ATTRIBUTE)).toBe("dark");
  });

  it("rétablit le choix mémorisé si l'attribut a disparu au montage", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    renderSelector();
    expect(html.getAttribute(THEME_ATTRIBUTE)).toBe("light");
    expect(screen.getByRole("radio", { name: "Clair" })).toBeChecked();
  });

  it("suit un changement fait dans un autre onglet", async () => {
    renderSelector();
    window.dispatchEvent(
      new StorageEvent("storage", { key: THEME_STORAGE_KEY, newValue: "dark" }),
    );
    expect(await screen.findByRole("radio", { name: "Sombre" })).toBeChecked();
  });

  it("garde des cibles de 44 px et un texte d'au moins 12 px", () => {
    renderSelector();
    for (const radio of screen.getAllByRole("radio")) {
      expect(radio.className).toContain("min-h-11");
      expect(radio.className).toContain("text-sm");
    }
  });

  it("les icônes sont masquées aux lecteurs d'écran", () => {
    const { container } = renderSelector();
    const icons = container.querySelectorAll("svg");
    expect(icons.length).toBeGreaterThanOrEqual(6);
    icons.forEach((icon) =>
      expect(icon).toHaveAttribute("aria-hidden", "true"),
    );
  });
});
