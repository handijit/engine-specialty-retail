// Whoever opens another page while a record is being written stays there: the end of the writing
// never pulls the user back.
import { expect, test } from "@playwright/test";

import { menu } from "./drive";
import { launchHost, passFirstStart } from "./launch";

test("a page left while it was writing does not come back", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Market", isSample: true });
  await menu(page, "Ürünler");
  await page.getByRole("button", { name: "Diğer işlemler" }).first().click();
  await page
    .getByRole("menuitem", { name: "Sayım başlat", exact: true })
    .click();
  const start = page.getByRole("button", { name: "Saymaya başla" });
  await start.waitFor();
  // Both presses in one breath: the answer comes once the other page is open.
  await start.evaluate((node) => {
    (node as HTMLElement).click();
    [...document.querySelectorAll<HTMLElement>("nav a")]
      .find(({ textContent }) => textContent.trim() === "Bugün")
      ?.click();
  });
  const today = page.getByRole("heading", { name: "Bugün" }).first();
  await expect(today).toBeVisible();
  await page.waitForTimeout(1_500);
  await expect(today).toBeVisible();
  // It was written all the same.
  await menu(page, "Ürünler");
  await page.getByRole("button", { name: "Diğer işlemler" }).first().click();
  await page.getByRole("menuitem", { name: "Sayımlar", exact: true }).click();
  await expect(page.getByRole("row", { name: /Açık|Sayılıyor/ })).toHaveCount(
    2
  );
  await app.close();
});
