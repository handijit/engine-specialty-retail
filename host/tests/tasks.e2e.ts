// A shop's own work, driven in the built host as a user does (program-docs ux/specialty-retail.md
// section 4): a product and its carton, a scale's label, a raise taken back, a delivery read
// against its invoice, a batch reduced before its last day, a count, the labels and an order.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { qaFolder } from "@handijitcom/qa";
import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { invoiceXml } from "../../__tests__/support/invoice";
import {
  answerDialogs,
  closeMessages,
  inDays,
  menu,
  openRow,
  scan,
} from "./drive";
import { launchHost, passFirstStart, test } from "./launch";

const OLIVE = "8691234567890";
const CARTON = "18691234567897";
/** Reyon terazisi's label of the sample: prefix 27, PLU 12 (Domates), 1,250 kg. */
const SCALE_LABEL = "2700012012500";

const button = (page: Page | Locator, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" }).first();
const dialog = (page: Page) => page.getByRole("dialog").last();
const row = (page: Page | Locator, text: string | RegExp) =>
  page.getByRole("row", { name: text }).first();
const tab = (page: Page, name: RegExp) =>
  page.getByRole("tab", { name }).click();
const more = async (page: Page, name: string): Promise<void> => {
  await button(page, "Diğer işlemler").click();
  await page.getByRole("menuitem", { name, exact: true }).click();
};
/** Picks a row of a list that is searched as it is typed. */
const pick = async (
  page: Page,
  box: Page | Locator,
  label: string,
  text: string
): Promise<void> => {
  await box.getByRole("combobox", { name: label }).first().click();
  await page.keyboard.type(text, { delay: 60 });
  await page
    .getByRole("option", { name: new RegExp(text) })
    .first()
    .click();
};
/** Waits until what was read is said. */
const said = (page: Page, text: string | RegExp) =>
  expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();
/** Closes the previews of the labels, one for each kind of label. */
const closePreview = async (page: Page): Promise<void> => {
  const previews = page.getByRole("dialog");
  await previews.first().waitFor();
  while ((await previews.count()) > 0) {
    const title = await previews.last().getAttribute("aria-labelledby");
    await button(dialog(page), "Kapat").click();
    await expect(
      page.locator(`[aria-labelledby="${title}"]`).filter({ visible: true })
    ).toHaveCount(0);
  }
};

test("a shop's day", async () => {
  test.setTimeout(240_000);
  const folder = qaFolder("qa-tasks-");
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Demir Market", isSample: true });

  await test.step("a product is made from a barcode nobody knows, with its carton", async () => {
    await scan(app, OLIVE);
    await said(page, `${OLIVE} kayıtlı değil.`);
    await button(page, "Yeni ürün").click();
    await expect(
      page.getByLabel(/^Barkod/).filter({ visible: true })
    ).toHaveValue(OLIVE);
    await page
      .getByLabel(/^Ad/)
      .filter({ visible: true })
      .fill("Yeşil zeytin 1 kg");
    await page
      .getByLabel(/^Satış fiyatı/)
      .filter({ visible: true })
      .fill("180");
    await page
      .getByLabel(/^Açılış stoğu/)
      .filter({ visible: true })
      .fill("5");
    await button(page, "Kaydet").click();
    await said(page, "Stokta 5 adet");
    await button(page, "Yeni barkod").click();
    await dialog(page)
      .getByLabel(/^Barkod/)
      .first()
      .fill(CARTON);
    await dialog(page)
      .getByRole("combobox", { name: "Barkod neyin üstünde" })
      .click();
    await page.getByRole("option", { name: "Koli" }).click();
    await dialog(page)
      .getByLabel(/^İçindeki miktar/)
      .fill("12");
    await button(dialog(page), "Barkodu ekle").click();
    await said(page, "Koli, içinde 12 adet");
  });

  await test.step("which day the package has is asked of a product with lots, and named after it", async () => {
    await menu(page, "Ürünler");
    await button(page, "Yeni ürün").click();
    await expect(
      page.getByLabel(/^Tarihin türü/).filter({ visible: true })
    ).toHaveCount(0);
    await page
      .getByLabel(/^Ad/)
      .filter({ visible: true })
      .fill("Ezine peyniri 350 g");
    await page
      .getByLabel(/^İzleme/)
      .filter({ visible: true })
      .click();
    await page.getByRole("option", { name: "Lot ve son tarih" }).click();
    await button(page, "Kaydet").click();
    await expect(
      page.getByLabel(/^Tarihin türü/).filter({ visible: true })
    ).toHaveAttribute("aria-invalid", "true");
    await page
      .getByLabel(/^Tarihin türü/)
      .filter({ visible: true })
      .click();
    await page
      .getByRole("option", { name: "Tavsiye edilen tüketim tarihi" })
      .click();
    await button(page, "Kaydet").click();
    await button(page, "Diğer işlemler").click();
    await page.getByRole("menuitem", { name: "Stok gir" }).click();
    await expect(
      dialog(page)
        .getByLabel(/^Tavsiye edilen tüketim tarihi/)
        .first()
    ).toBeVisible();
    await button(dialog(page), "Vazgeç").click();
  });

  await test.step("a read code opens its product from any screen", async () => {
    await menu(page, "Bugün");
    await scan(app, CARTON);
    await expect(
      page.getByRole("heading", { name: "Yeşil zeytin 1 kg" }).first()
    ).toBeVisible();
  });

  await test.step("a group is raised, and the raise is taken back", async () => {
    await menu(page, "Ürünler");
    await more(page, "Toplu fiyat değiştir");
    await pick(page, page, "Ürün grubu", "Kuru gıda");
    await page.getByRole("textbox", { name: /^Oran/ }).fill("10");
    await said(page, "5 ürünün fiyatı değişecek");
    await button(page, "Fiyatları değiştir").click();
    await said(page, "5 ürünün fiyatı değişti.");
    await menu(page, "Ürünler");
    await expect(row(page, /Çay 1 kg/)).toContainText("285,90 TL");
    await button(page, "Geri al").click();
    await said(page, "5 ürünün fiyatı geri alındı.");
    // The list that is open shows the old price again.
    await expect(row(page, /Çay 1 kg/)).toContainText("259,90 TL");
  });

  await test.step("a delivery is read against its invoice and goes to the stock", async () => {
    const file = join(folder, "fatura.xml");
    writeFileSync(
      file,
      invoiceXml(
        [
          { name: "YESIL ZEYTIN KOLI", quantity: 24, price: 110, vat: 1 },
          { name: "SUT 1LT", quantity: 6, price: 33, vat: 1, code: "S1" },
        ],
        { supplier: "Ege Zeytincilik", taxNumber: "4561237896" }
      )
    );
    await menu(page, "Mal kabul");
    await button(page, "Mal kabul başlat").click();
    await page.locator('input[type="file"]').setInputFiles(file);
    await said(page, "fatura.xml");
    await button(page, "Ürünleri okutmaya geç").click();
    await said(page, /Ege Zeytincilik/);
    await button(page, "Yeni tedarikçi olarak ekle").click();
    await said(page, "Gelen ürünleri okutun");
    await tab(page, /^Belge/);
    for (const [line, product] of [
      ["YESIL ZEYTIN KOLI", "Yeşil zeytin"],
      ["SUT 1LT", "Günlük süt"],
    ] as const) {
      await button(page, `Ürünü seç: ${line}`).click();
      await pick(page, dialog(page), "Ürün", product);
      await button(dialog(page), "Eşle").click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    await tab(page, /^Okutma/);
    await expect(
      page.getByTestId("scan-box").filter({ visible: true })
    ).toBeFocused();
    await scan(app, CARTON);
    await said(page, "Yeşil zeytin 1 kg: 12 adet");
    await scan(app, OLIVE);
    await said(page, "Yeşil zeytin 1 kg: 13 adet");
    // The milk is kept by batch: its barcode asks for the batch and its last day.
    await scan(app, "8690000000012");
    await dialog(page)
      .getByLabel(/^Lot no/)
      .fill("S-1300");
    await dialog(page)
      .getByLabel(/^Kaç kez/)
      .fill("6");
    await dialog(page)
      .getByLabel(/^Son tüketim tarihi/)
      .fill(inDays(23));
    await button(dialog(page), "Ekle").click();
    await expect(row(page, /S-1300/)).toContainText("6 adet");
    await tab(page, /^Belge/);
    await expect(row(page, /Yeşil zeytin/)).toContainText("Eksik");
    await expect(row(page, /Günlük süt/)).toContainText("Tamam");
    await button(page, "Kesinleştir").click();
    await said(page, /1 ürün eksik geldi/);
    await button(dialog(page), "Kesinleştir").click();
    await said(page, "Ürünler stoğa girdi.");
    await menu(page, "Bugün");
    await scan(app, OLIVE);
    await said(page, "Stokta 18 adet");
  });

  await test.step("a batch is reduced before its last day and its labels are shown", async () => {
    await menu(page, "Ürünler");
    await tab(page, /^Miadı/);
    await row(page, /Y-91/).getByRole("checkbox").click();
    await button(page, "İndirim uygula").click();
    await dialog(page)
      .getByLabel(/^İndirim oranı/)
      .fill("40");
    await button(dialog(page), "Uygula ve etiketleri bas").click();
    await said(page, /etiket hazır/);
    await closePreview(page);
    await expect(row(page, /Y-91/)).toContainText("47,35 TL");
  });

  await test.step("a count reads a scale's label and corrects the stock", async () => {
    await more(page, "Sayım başlat");
    await page
      .getByText("Seçilen ürünler", { exact: true })
      .filter({ visible: true })
      .click();
    await pick(page, page, "Sayılacak ürünler", "Domates");
    await button(page, "Saymaya başla").click();
    await said(page, "Ürünleri okutun");
    await scan(app, SCALE_LABEL);
    await said(page, /Domates.*1,25 kg/);
    await button(page, "Saymayı bitir").click();
    await button(page, "Sayımı onayla").click();
    const box = dialog(page);
    await box.getByLabel(/^Farkın nedeni/).fill("Tartım kaybı");
    await button(box, "Onayla ve stoğa yaz").click();
    await said(page, "Onaylandı");
    // The menu goes back to the list that was left there.
    await menu(page, "Ürünler");
    await tab(page, /^Tümü/);
    await expect(row(page, /Domates/)).toContainText("1,25 kg");
  });

  await test.step("the labels that wait are printed and leave the queue", async () => {
    await tab(page, /^Etiket bekleyen/);
    await button(page, "Etiketleri bas").click();
    await said(page, /etiket hazır/);
    await closePreview(page);
    await said(page, /Basılacak etiket yok|etiket yok/i);
  });

  await test.step("an order is made of the suggestion, given and saved as a file", async () => {
    await closeMessages(page);
    await menu(page, "Sipariş önerisi");
    await button(page, "Tedarikçiyi seç: Simit").click();
    await pick(page, dialog(page), "Tedarikçi", "Yıldız");
    await button(dialog(page), "Seç").click();
    await button(page, "Siparişi oluştur").click();
    await said(page, /Sipariş taslağı ·/);
    await button(page, "Siparişi ver").click();
    await said(page, /^Verildi/);
    const saved = join(folder, "siparis.csv");
    await answerDialogs(app, { open: saved, save: saved });
    await button(page, "Dosyaya kaydet (CSV)").click();
    await expect
      .poll(() => {
        try {
          return readFileSync(saved, "utf8");
        } catch {
          return "";
        }
      })
      .toContain("Simit");
  });

  await test.step("the suppliers' page has the papers with them", async () => {
    await menu(page, "Mal kabul");
    await more(page, "Tedarikçiler");
    await openRow(page, /Ege Zeytincilik/);
    await tab(page, /^Belgeler/);
    await said(page, /Mal kabul ABC2026000000001/);
  });
  await app.close();
});
