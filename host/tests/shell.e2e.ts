// The parts every program shares, driven in the built host as a user does.
import { expect, test } from "@playwright/test";

import { menu, settings } from "./drive";
import { launchHost, passFirstStart } from "./launch";

test("the shared parts work in the built host", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: false });

  await test.step("the company typed at the first start is in Ayarlar and is changed there", async () => {
    await settings(page, "Firma");
    await expect(page.getByRole("textbox", { name: /Firma adı/ })).toHaveValue(
      "Demir Ticaret"
    );
    await page
      .getByRole("textbox", { name: "İl", exact: true })
      .fill("Kocaeli");
    await page.getByRole("button", { name: "Kaydet" }).first().click();
    await expect(page.getByText("Firma bilgileri kaydedildi.")).toBeVisible();
  });

  await test.step("every menu item opens", async () => {
    await menu(page, "Raporlar");
    await expect(
      page.getByRole("heading", { name: "Raporlar" }).first()
    ).toBeVisible();
    await menu(page, "Bugün");
    await expect(
      page.getByRole("heading", { name: "Bugün" }).first()
    ).toBeVisible();
  });
  await app.close();
});
