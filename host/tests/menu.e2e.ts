// The left menu as a person meets it: the general tour lights every item of it, and the tabs of a
// page stay where they are while they are gone through and when the page is opened again.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { launchHost, passFirstStart } from "./launch";

const START = { company: "Demir Market", isSample: true };

/** The items of the left menu from top to bottom, Ayarlar and Yardım included. */
const menuItems = (page: Page): Promise<string[]> =>
  page.locator("nav a:visible, nav button:visible").evaluateAll((all) =>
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
  await page.getByText("Yardım", { exact: true }).first().click();
  await page.getByText("Programı tanıyın").first().click();
  const lit: string[] = [];
  for (const [index] of items.entries()) {
    const place = `${String(index + 1)} / ${String(items.length)}`;
    await expect(page.getByText(place, { exact: true })).toBeVisible();
    const target = page.locator("[data-ui-tour-target]");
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

test("the tabs of a page stay in their place", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, START);
  const tabs = page.getByRole("tablist").first().getByRole("tab");
  // From the first tab: a row wider than the page scrolls whole to the chosen one.
  const places = (): Promise<readonly number[]> =>
    tabs.evaluateAll((all) => {
      const lefts = all.map((tab) => tab.getBoundingClientRect().left);
      return lefts.map((left) => left - (lefts[0] ?? 0));
    });
  /** The tabs that left their place; a record page's chosen tab is up to two pixels wider (ui's Tabs). */
  const movedFrom = async (first: readonly number[]): Promise<number[]> =>
    (await places()).filter(
      (left, index) => Math.abs(left - (first[index] ?? left)) > 2
    );
  let seen = 0;
  for (const item of (await menuItems(page)).slice(0, -2)) {
    await page.getByRole("link", { name: item, exact: true }).first().click();
    await page.getByRole("heading").first().waitFor();
    const isTabbed = await tabs
      .first()
      .waitFor({ timeout: 1500 })
      .then(() => true)
      .catch(() => false);
    if (!isTabbed) continue;
    seen += 1;
    // The first time a number of three digits may widen its tab: what is held is what comes after.
    await page.waitForTimeout(700);
    const first = await places();
    for (const tab of await tabs.all()) {
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      await page.waitForTimeout(300);
      expect(await movedFrom(first), item).toEqual([]);
    }
    await page
      .getByRole("link", { name: "Bugün", exact: true })
      .first()
      .click();
    await page.getByRole("link", { name: item, exact: true }).first().click();
    await tabs.first().waitFor();
    expect(await movedFrom(first), `${item}, opened again`).toEqual([]);
  }
  expect(seen).toBeGreaterThan(0);
  await app.close();
});
