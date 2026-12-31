// Each figure at the foot of the program opens the list it is the total of.
import { BAR_FIGURES } from "@handijitcom/engine-specialty-retail";
import type { BarFigureId } from "@handijitcom/engine-specialty-retail";
import { fireEvent, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { openPharmacy } from "../support/pharmacy";
import { settled, show } from "../support/program";

vi.mock("../../host/program", async () => {
  const engine = await import("@handijitcom/engine-specialty-retail");
  return {
    PROGRAM: engine.defineRetailProgram({
      id: "bar",
      name: "Mağaza",
      glyph: "program-frame",
      bar: engine.BAR_FIGURES.map((id) => ({ id, label: `Rakam ${id}` })),
    }),
  };
});

/** The page and the tab each opens; null where the page has no tabs. */
const LISTS: Readonly<Record<BarFigureId, readonly [string, RegExp | null]>> = {
  "sold-today": ["till", /^Bugünkü satışlar/u],
  cash: ["till", /^Kasalar/u],
  bank: ["till", /^Kasalar/u],
  receivable: ["people", /^Borçlu/u],
  institutions: ["institutions", null],
  payable: ["suppliers", null],
  critical: ["products", /^Kritik|^Azalan/u],
  expiring: ["products", /^Miadı|^Son kullanma|^Tarihi/u],
};

it("opens the list of every figure of the bar", async () => {
  show(openPharmacy());
  await screen.findAllByRole("navigation");
  for (const id of BAR_FIGURES) {
    fireEvent.click(
      within(screen.getByRole("region", { name: "Durum çubuğu" })).getByRole(
        "button",
        {
          name: new RegExp(`^Rakam ${id}`, "u"),
        }
      )
    );
    await settled();
    const [page, tab] = LISTS[id];
    // The pages of the other tabs stay in the document, undrawn.
    expect(
      screen
        .getAllByTestId(page)
        .some((each) => each.closest('[style*="none"]') === null),
      id
    ).toBe(true);
    if (tab !== null)
      expect(
        screen.getAllByRole("tab", { selected: true })[0]?.textContent,
        id
      ).toMatch(tab);
  }
}, 60_000);
