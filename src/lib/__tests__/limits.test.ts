import { describe, it, expect } from "vitest";
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_INGREDIENT_NAME_LENGTH,
  MAX_STEP_LENGTH,
  MAX_TITLE_LENGTH,
  lengthLevel,
} from "../limits";

describe("limits : bornes de l'API", () => {
  it("reprend les valeurs du ticket API #133", () => {
    expect(MAX_TITLE_LENGTH).toBe(200);
    expect(MAX_DESCRIPTION_LENGTH).toBe(2000);
    expect(MAX_STEP_LENGTH).toBe(2000);
    expect(MAX_INGREDIENT_NAME_LENGTH).toBe(120);
  });
});

describe("lengthLevel", () => {
  it.each([
    [0, "far"],
    [1599, "far"],
    [1600, "near"],
    [1999, "near"],
    [2000, "full"],
    [2001, "over"],
  ] as const)("%i caractères sur 2000 : %s", (length, level) => {
    expect(lengthLevel(length, 2000)).toBe(level);
  });

  it("compte un emoji pour 2 unités, comme maxLength", () => {
    expect("😀".length).toBe(2);
    expect(lengthLevel("😀".repeat(1000).length, 2000)).toBe("full");
  });
});
