// The left menu as a person meets it: the general tour lights every item of it, and the tabs of a
// page stay where they are while they are gone through and when the page is opened again.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { launchHost, passFirstStart, test } from "./launch";

const START = { company: "Demir Market", isSample: true };

/** The items of the left menu from top to bottom, Ayarlar and Yardım included. */
const menuItems = (page: Page): Promise<string[]> =>
  page
    .locator("nav a:visible, nav button:visible")
    .filter({ visible: true })
    .evaluateAll((all) =>
      all
        .map((item) => ({
          name: (item.getAttribute("aria-label") ?? item.textContent)
            .replace(/\s+/g, " ")
            .trim(),
          box: item.getBoundingClientRect(),
        }))
        .filter(({ box, name }) => name !== "" && box.right <= 260)
        .map(({ name }) => name)
    );

test("the general tour lights every item of the left menu", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, START);
  const items = await menuItems(page);
  expect(items.slice(-2)).toEqual(["Ayarlar", "Yardım"]);
  await page
    .getByText("Yardım", { exact: true })
    .filter({ visible: true })
    .first()
    .click();
  await page
    .getByText("Programı tanıyın")
    .filter({ visible: true })
    .first()
    .click();
  const lit: string[] = [];
  for (const [index] of items.entries()) {
    const place = `${String(index + 1)} / ${String(items.length)}`;
    await expect(
      page.getByText(place, { exact: true }).filter({ visible: true })
    ).toBeVisible();
    const target = page
      .locator("[data-ui-tour-target]")
      .filter({ visible: true });
    await expect(target).toHaveCount(1);
    await expect(target).toBeVisible();
    lit.push((await target.innerText()).replace(/\s+/g, " ").trim());
    await page
      .getByRole("button", {
        name: index === items.length - 1 ? "Bitir" : "İleri",
        exact: true,
      })
      .last()
      .click();
  }
  expect(lit).toEqual(items);
  await app.close();
});

/** How far a tab may be from its place (px): the rounding of the page's own scale. */
const STILL = 0.5;

type Place = {
  readonly name: string;
  readonly left: number;
  readonly top: number;
};

/**
 * Where the page's tabs stand, frame by frame for `forMs`. How far a row or the page was scrolled
 * is added back: a row wider than the page may scroll to the chosen tab, a tab may not move in it.
 */
const watchTabs = (page: Page, forMs: number): Promise<Place[][]> =>
  page.evaluate(async (wait) => {
    const frames: Place[][] = [];
    const end = performance.now() + wait;
    do {
      // The screens left open stand behind, hidden, with tabs of their own.
      const row = [...document.querySelectorAll('[role="tablist"]')].find(
        (list) => list.checkVisibility()
      );
      let [x, y] = [0, 0];
      for (
        let at: Element | null = row ?? null;
        at !== null;
        at = at.parentElement
      ) {
        x += at.scrollLeft;
        y += at.scrollTop;
      }
      frames.push(
        [...(row?.querySelectorAll('[role="tab"]') ?? [])].map((tab) => {
          const { left, top } = tab.getBoundingClientRect();
          return {
            name: tab.textContent.replace(/\d+$/, ""),
            left: left + x,
            top: top + y,
          };
        })
      );
      await new Promise(requestAnimationFrame);
    } while (performance.now() < end);
    return frames;
  }, forMs);

const isAway = (one: Place, other: Place): boolean =>
  Math.abs(one.left - other.left) > STILL ||
  Math.abs(one.top - other.top) > STILL;

/** What stands elsewhere than in `held`: "Kurallar 214.7 > 213.4". */
const movedFrom = (held: readonly Place[], now: readonly Place[]): string[] =>
  held.flatMap((place, index) => {
    const at = now[index];
    return at === undefined || at.name !== place.name || !isAway(place, at)
      ? []
      : [
          `${place.name} ${place.left.toFixed(1)},${place.top.toFixed(1)} > ${at.left.toFixed(1)},${at.top.toFixed(1)}`,
        ];
  });

test("the tabs of a page stay in their place", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, START);
  const link = (name: string) =>
    page.getByRole("link", { name, exact: true }).first();
  const moved: string[] = [];
  let seen = 0;
  for (const item of (await menuItems(page)).slice(0, -2)) {
    const [opening] = await Promise.all([
      watchTabs(page, 1500),
      link(item).click(),
    ]);
    const held = opening.at(-1) ?? [];
    if (held.length === 0) continue;
    seen += 1;
    // The page left behind may stand for a frame yet: its tabs are other tabs.
    const namesOf = (row: readonly Place[]): string =>
      row.map(({ name }) => name).join();
    const jumps = opening
      .filter((frame) => namesOf(frame) === namesOf(held))
      .flatMap((frame) => movedFrom(held, frame));
    moved.push(...new Set(jumps.map((jump) => `${item}, opening: ${jump}`)));
    for (const tab of await page
      .getByRole("tablist")
      .first()
      .getByRole("tab")
      .all()) {
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      const after = (await watchTabs(page, 300)).at(-1) ?? [];
      moved.push(
        ...movedFrom(held, after).map((jump) => `${item}, chosen: ${jump}`)
      );
    }
    await link("Bugün").click();
    const [again] = await Promise.all([
      watchTabs(page, 800),
      link(item).click(),
    ]);
    const jumped = again.flatMap((frame) => movedFrom(held, frame));
    moved.push(
      ...new Set(jumped.map((jump) => `${item}, opened again: ${jump}`))
    );
  }
  expect(moved).toEqual([]);
  expect(seen).toBeGreaterThan(0);
  await app.close();
});
