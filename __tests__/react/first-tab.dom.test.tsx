// A page with tabs opens on the first of them: what is seen first is what is pressed.
import { fireEvent, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { openPharmacy } from "../support/pharmacy";
import { settled, show } from "../support/program";

it("opens every page of the menu on its first tab", async () => {
  show(openPharmacy());
  await screen.findAllByRole("navigation");
  const pages = within(
    screen.getAllByRole("navigation")[0] as HTMLElement
  ).getAllByRole("link");
  const wrong: string[] = [];
  let withTabs = 0;
  for (const page of pages) {
    fireEvent.click(page);
    await settled();
    for (const list of screen.queryAllByRole("tablist")) {
      withTabs += 1;
      const [first] = within(list).getAllByRole("tab");
      if (first?.getAttribute("aria-selected") !== "true")
        wrong.push(`${page.textContent}: ${String(first?.textContent)}`);
    }
  }
  expect(wrong).toEqual([]);
  // The pages were really opened, not skipped.
  expect(withTabs).toBeGreaterThan(3);
}, 60_000);
