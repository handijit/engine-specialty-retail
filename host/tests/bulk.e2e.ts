// A bulk price change of a big shop, driven in the built host: the user sees how far it is, works
// on another screen meanwhile, and one that was cut off half way finishes it at the next start.
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { qaFolder } from "@handijitcom/qa";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { answerDialogs, button, field, menu, said, settings } from "./drive";
import { launchHost, passFirstStart } from "./launch";

/** Eight slices: long enough to be seen and to be left. */
const PRODUCTS = 2_000;

const raise = async (page: Page): Promise<void> => {
  await menu(page, "Ürünler");
  await button(page, "Diğer işlemler").click();
  await page.getByRole("menuitem", { name: "Toplu fiyat değiştir" }).click();
  await field(page, "Marka").fill("Hacim");
  await field(page, "Oran").fill("10");
  await said(page, /2\.000 ürünün fiyatı değişecek/);
  await button(page, "Fiyatları değiştir").click();
};

test("a bulk price change shows its progress and outlives the program", async () => {
  test.setTimeout(120_000);
  const { app, folder, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Market", isSample: false });
  const file = join(qaFolder("qa-"), "urunler.csv");
  writeFileSync(
    file,
    [
      "Ürün adı;Birim;Marka;KDV %;Satış fiyatı",
      ...Array.from(
        { length: PRODUCTS },
        (_, at) => `Ürün ${String(at + 1)};Adet;Hacim;20;100,00`
      ),
    ].join("\r\n")
  );
  await answerDialogs(app, { open: file, save: file });
  await settings(page, "İçe ve dışa aktarma");
  await button(page, "İçe aktarmayı başlat").click();
  await page
    .locator('[data-chip-value="catalog.product"]')
    .filter({ visible: true })
    .click();
  const wizard = page.getByTestId("record-import").filter({ visible: true });
  await wizard.locator("[data-qa-native]").click();
  await button(wizard, "İleri").click();
  await button(wizard, "İleri").click();
  await said(page, /2\.000 yeni kayıt eklenecek/);
  await button(wizard, "İçe aktar").click();
  await expect(
    page.getByText(/İçe aktarıldı/).filter({ visible: true })
  ).toBeVisible({
    timeout: 30_000,
  });

  await raise(page);
  const progress = page.getByRole("progressbar", { name: "Değişen ürünler" });
  await expect(progress).toBeVisible();
  // Another screen opens while the prices are written, and the message comes there.
  await menu(page, "Kişiler");
  await expect(
    page.getByRole("heading", { name: "Kişiler" }).first()
  ).toBeVisible();
  await said(page, "2.000 ürünün fiyatı değişti.");

  await raise(page);
  await expect(progress).toBeVisible();
  // The computer went off: a program closed the usual way finishes first, while its backup is taken.
  const ended = app.waitForEvent("close");
  app.process().kill("SIGKILL");
  await ended;
  const again = await launchHost({ folder });
  await expect(
    again.page
      .getByText("2.000 ürünün fiyatı değişti.")
      .filter({ visible: true })
  ).toBeVisible({ timeout: 30_000 });
  // 100 TL raised twice, each product once a time.
  await menu(again.page, "Ürünler");
  await again.page.getByRole("tab", { name: /^Tümü/ }).click();
  await said(again.page, "121,00 TL");
  await expect(
    again.page.getByText("110,00 TL").filter({ visible: true })
  ).toHaveCount(0);
  await again.app.close();
});
