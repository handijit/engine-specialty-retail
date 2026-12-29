// Ctrl+N presses the button that opens a new record, also where its name does not begin with "Yeni".
import { expect } from "@playwright/test";

import { menu, tab } from "./drive";
import { launchHost, passFirstStart, test } from "./launch";

test("Ctrl+N opens what a list's button opens", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Market", isSample: true });
  await menu(page, "Kasa");
  await tab(page, /^Satışlar/);
  await expect(page.getByRole("button", { name: "İade al" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+n");
  await expect(
    page.getByTestId("return-page").filter({ visible: true })
  ).toBeVisible();
  await menu(page, "Ürünler");
  await page.getByRole("button", { name: "Diğer işlemler" }).first().click();
  await page.getByRole("menuitem", { name: "Sayımlar", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Sayım başlat" })
  ).toBeVisible();
  await page.keyboard.press("ControlOrMeta+n");
  await expect(
    page.getByTestId("new-count").filter({ visible: true })
  ).toBeVisible();
  await app.close();
});
