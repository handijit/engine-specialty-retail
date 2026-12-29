// A reader is a fast hand: every key within a few milliseconds, then Enter. Different codes read
// one after the other each land once, and none on the product of the one before (ui 4.18.7).
import { expect, test } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";

import { inDays, isFocused, menu, scan } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).first();
const dialog = (page: Page) => page.getByRole("dialog").last();
const row = (page: Page, text: string) =>
  page.getByRole("row", { name: text }).first();
const said = (page: Page, text: string | RegExp) =>
  expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();

/** The sample's barcodes. */
const MILK = "8690000000012";
const YOGHURT = "8690000000029";
const TEA = "8690000000074";
const RICE = "8690000000081";
const PASTA = "8690000000098";
const UNKNOWN = "8699999999991";
const LOOSE = [
  { code: TEA, name: "Çay 1 kg" },
  { code: RICE, name: "Pirinç 1 kg" },
  { code: PASTA, name: "Makarna 500 g" },
] as const;

/** Reads the codes without waiting for the screen in between. */
const read = async (
  app: ElectronApplication,
  ...codes: readonly string[]
): Promise<void> => {
  for (const code of codes) await scan(app, code);
};

/** Reads each code into the open product picker of a dialog; it must choose its own product. */
const pickByReader = async (
  app: ElectronApplication,
  page: Page
): Promise<void> => {
  const box = dialog(page).getByRole("combobox", { name: "Ürün" });
  for (const { code, name } of [...LOOSE, ...LOOSE]) {
    await box.click();
    await isFocused(
      page
        .getByPlaceholder("Ürün adı, kodu ya da barkodu")
        .filter({ visible: true })
    );
    await scan(app, code);
    await expect(box).toContainText(name);
  }
  await page.keyboard.press("Escape");
  await button(page, "Kaydetmeden kapat").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
};

test("codes read in a burst each land on their own product", async () => {
  test.setTimeout(180_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Demir Market", isSample: true });

  await test.step("the till", async () => {
    await menu(page, "Kasa");
    await page.getByRole("textbox", { name: /Barkod/ }).waitFor();
    await read(app, TEA, RICE, UNKNOWN, PASTA, TEA, RICE);
    const lines = page
      .getByTestId("register")
      .filter({ visible: true })
      .getByRole("table");
    await expect(lines.getByRole("row")).toHaveCount(4);
    for (const [name, count] of [
      ["Çay 1 kg", "2"],
      ["Pirinç 1 kg", "2"],
      ["Makarna 500 g", "1"],
    ] as const)
      await expect(lines.getByRole("row", { name })).toContainText(
        `${count} adet`
      );
    // The code after it did not wipe away what was said of the unknown one.
    await said(page, `${UNKNOWN} kayıtlı değil.`);
  });

  await test.step("a code read while paying is told, and is no amount", async () => {
    await page.getByRole("textbox", { name: /Barkod/ }).click();
    await page.keyboard.press("F8");
    const box = dialog(page);
    await box.waitFor();
    const fields = box.locator("input:not([type=checkbox]):not([type=date])");
    await fields.first().waitFor();
    for (const [index, field] of (await fields.all()).entries()) {
      const { code } = LOOSE[index % LOOSE.length] as (typeof LOOSE)[number];
      const before = await field.inputValue();
      await field.click();
      await scan(app, code);
      await said(page, `${code} satışa eklenmedi`);
      await expect(field).toHaveValue(before);
      // The reader's Enter took no payment.
      await expect(box).toBeVisible();
    }
    await box.getByRole("button", { name: "Vazgeç", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const lines = page
      .getByTestId("register")
      .filter({ visible: true })
      .getByRole("table");
    await expect(lines.getByRole("row")).toHaveCount(4);
    await scan(app, PASTA);
    await expect(
      lines.getByRole("row", { name: "Makarna 500 g" })
    ).toContainText("2 adet");
  });

  await test.step("a delivery, also when a code asks for its batch", async () => {
    await menu(page, "Mal kabul");
    await button(page, "Mal kabul başlat").click();
    await page
      .getByText("Elle", { exact: false })
      .filter({ visible: true })
      .first()
      .click();
    await page.getByRole("combobox", { name: /^Tedarikçi/ }).click();
    await page.keyboard.type("Yıldız");
    await page.keyboard.press("Enter");
    await button(page, "Ürünleri okutmaya geç").click();
    await isFocused(page.getByTestId("scan-box").filter({ visible: true }));
    await read(app, TEA, MILK, YOGHURT, RICE);
    for (const [lot, name] of [
      ["S-1", "Günlük süt 1 L"],
      ["Y-1", "Yoğurt 1 kg"],
    ] as const) {
      await expect(dialog(page)).toContainText(name);
      await dialog(page)
        .getByLabel(/^Lot no/)
        .fill(lot);
      await dialog(page)
        .getByLabel(/^Son tüketim tarihi/)
        .fill(inDays(23));
      await dialog(page)
        .getByRole("button", { name: "Ekle", exact: true })
        .click();
      await expect(row(page, lot)).toContainText(name);
    }
    await said(page, "Pirinç 1 kg: 1 adet");
    await expect(row(page, "Çay 1 kg")).toContainText("1 adet");
    await button(page, "Elle ekle").click();
    await pickByReader(app, page);
  });

  await test.step("a count", async () => {
    await menu(page, "Ürünler");
    await button(page, "Diğer işlemler").click();
    await page.getByRole("menuitem", { name: "Sayım başlat" }).click();
    await button(page, "Saymaya başla").click();
    await isFocused(page.getByTestId("scan-box").filter({ visible: true }));
    await read(app, TEA, RICE, PASTA, TEA, UNKNOWN, RICE);
    await said(page, "Pirinç 1 kg: 2 adet");
    await said(page, new RegExp(UNKNOWN));
    await button(page, "Miktar yaz").click();
    await pickByReader(app, page);
  });

  await test.step("the labels: a code opens its own product", async () => {
    for (const { code, name } of LOOSE) {
      await menu(page, "Ürünler");
      await page.getByRole("tab", { name: /^Etiket bekleyen/ }).click();
      await scan(app, code);
      await expect(page.getByRole("heading", { name }).first()).toBeVisible();
    }
  });
  await app.close();
});
