// The main tasks of the three programs within their budget of clicks (program-docs
// ux/specialty-retail.md section 5), done as a user does them: from the menu, on the sample.
// What is read, typed or chosen by the keyboard is no click.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import type { ElectronApplication, Locator, Page } from "@playwright/test";

import { invoiceXml } from "../../__tests__/support/invoice";
import { answerDialogs, menu, openRow, scan, settings } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const button = (page: Page | Locator, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" }).first();
const dialog = (page: Page) => page.getByRole("dialog").last();
const field = (box: Page | Locator, name: string | RegExp) =>
  box.getByRole("textbox", { name }).first();
const tab = (page: Page, name: RegExp) =>
  page.getByRole("tab", { name }).click();
const said = (page: Page, text: string | RegExp) =>
  expect(page.getByText(text).first()).toBeVisible();
/** Finds a record by typing, as the keyboard does it: the list opens, Enter takes the first. */
const find = async (box: Locator, text: string): Promise<void> => {
  const page = box.page();
  await box.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type(text);
  await page
    .getByRole("option", { name: new RegExp(text) })
    .first()
    .waitFor();
  await page.keyboard.press("Enter");
  await expect(box).toContainText(text);
};
/** Takes an option of a short list with the keyboard. */
const choose = async (box: Locator, text: string): Promise<void> => {
  const page = box.page();
  await box.focus();
  await page.keyboard.press("Enter");
  const option = page.getByRole("option", { name: text }).first();
  await option.waitFor();
  // Down to it: letters typed at once would be a scanner's.
  for (let at = 0; at < 30; at += 1) {
    const isOn = await option.evaluate(
      (node, box) =>
        node.id !== "" &&
        box?.getAttribute("aria-activedescendant") === node.id,
      await box.elementHandle()
    );
    if (isOn) break;
    await page.keyboard.press("ArrowDown");
  }
  await page.keyboard.press("Enter");
  await expect(box).toContainText(text);
};
/** The preview a slip opens in, closed as the user does; not a click of the task. */
const closePreview = async (page: Page): Promise<void> => {
  await page.getByRole("dialog").first().waitFor();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
};

const MARKET = ["8690000000074", "8690000000081", "8690000000098"] as const;
/** Sold out in the sample: its delivery asks for a shelf label. */
const SUGAR = "8690000000173";
/** The karekod of a box of the sample's Parol that is not in stock yet. */
const box = (serial: string, day = "271130"): string =>
  `]d20108699500000010` + `21${serial}\u001D17${day}10P9`;

type Shop = {
  readonly app: ElectronApplication;
  readonly page: Page;
  readonly folder: string;
};
type Task = {
  readonly id: string;
  readonly budget: number;
  readonly run: (shop: Shop) => Promise<void>;
};

const TASKS: readonly Task[] = [
  {
    // Ten goods, paid with cash and by card, with its slip.
    id: "M1",
    budget: 4,
    run: async ({ app, page }) => {
      await menu(page, "Kasa");
      await field(page, /Barkod/).waitFor();
      for (let at = 0; at < 10; at += 1)
        await scan(app, MARKET[at % MARKET.length] as string);
      await expect(
        page.getByTestId("register").getByRole("row", { name: /Çay 1 kg/ })
      ).toContainText("4 adet");
      await button(page, /^Nakit/).click();
      await field(dialog(page), "1. ödemenin tutarı").fill("1000");
      await button(dialog(page), /Ödeme ekle$/).focus();
      await page.keyboard.press("Enter");
      await choose(
        dialog(page).getByRole("combobox", { name: "2. ödemenin şekli" }),
        "Kart"
      );
      await button(dialog(page), "Ödemeyi al").click();
      await said(page, /^Satış .* tamamlandı/);
      await button(page, "Fişi yazdır").click();
      await closePreview(page);
    },
  },
  {
    id: "M2",
    budget: 7,
    run: async ({ app, page }) => {
      await menu(page, "Kasa");
      await field(page, /Barkod/).waitFor();
      await scan(app, MARKET[0]);
      await find(page.getByRole("combobox", { name: "Müşteri" }), "Elif Kara");
      await button(page, /^Veresiye/).click();
      await button(dialog(page), "Ödemeyi al").click();
      await said(page, /^Satış .* tamamlandı/);
      await menu(page, "Kişiler");
      // The host is a goldsmith's, too: only there the customers are the second tab.
      await page.getByRole("tab", { name: /^Müşteri/ }).focus();
      await page.keyboard.press("Enter");
      await openRow(page, /Elif Kara/);
      await button(page, "Tahsil et").click();
      await button(dialog(page), "Tahsil et").click();
      await said(page, /tahsil edildi/);
    },
  },
  {
    id: "M3",
    budget: 8,
    run: async ({ app, folder, page }) => {
      const file = join(folder, "fatura.xml");
      writeFileSync(
        file,
        invoiceXml(
          [
            {
              name: "Toz şeker 1 kg",
              quantity: 2,
              price: 34,
              vat: 1,
              gtin: SUGAR,
            },
          ],
          { supplier: "Yıldız Toptan Gıda", taxNumber: "1234567890" }
        )
      );
      await menu(page, "Mal kabul");
      await button(page, "Mal kabul başlat").click();
      await page.locator('input[type="file"]').setInputFiles(file);
      await said(page, "fatura.xml");
      await button(page, "Ürünleri okutmaya geç").click();
      const isNew = button(page, "Yeni tedarikçi olarak ekle");
      await isNew.or(page.getByTestId("scan-box")).first().waitFor();
      if (await isNew.isVisible()) await isNew.click();
      await page.getByTestId("scan-box").waitFor();
      await scan(app, SUGAR);
      await scan(app, SUGAR);
      await said(page, "Toz şeker 1 kg: 2 adet");
      await button(page, "Kesinleştir").click();
      await button(dialog(page), "Kesinleştir").click();
      await said(page, "Ürünler stoğa girdi.");
      await button(page, "Etiketleri bas").click();
      await said(page, /etiket hazır/);
    },
  },
  {
    id: "M4",
    budget: 5,
    run: async ({ page }) => {
      await menu(page, "Ürünler");
      await tab(page, /^Miadı/);
      await page
        .getByRole("row", { name: /Y-91/ })
        .getByRole("checkbox")
        .click();
      await button(page, "İndirim uygula").click();
      await field(dialog(page), /^İndirim oranı/).fill("40");
      await button(dialog(page), "Uygula ve etiketleri bas").click();
      await said(page, /etiket hazır/);
    },
  },
  {
    id: "M5",
    budget: 4,
    run: async ({ page }) => {
      await menu(page, "Sipariş önerisi");
      await button(page, "Siparişi oluştur").click();
      await said(page, /Sipariş taslağı ·/);
    },
  },
  {
    id: "M7",
    budget: 6,
    run: async ({ app, folder, page }) => {
      const saved = join(folder, "fatura-kesilen.xml");
      await answerDialogs(app, { open: saved, save: saved });
      await menu(page, "Kasa");
      await tab(page, /^Satışlar/);
      await openRow(page, /Hasan Çelik/);
      await button(page, "Fatura kes").click();
      await button(page, "Faturayı kes").click();
      await said(page, "Fatura kesildi.");
      await button(page, /XML/).click();
      await expect
        .poll(() => {
          try {
            return readFileSync(saved, "utf8");
          } catch {
            return "";
          }
        })
        .toContain("<Invoice");
    },
  },
  {
    id: "K1",
    budget: 4,
    run: async ({ page }) => {
      await menu(page, "Fiyatlar");
      await button(page, "Önceki günü kopyala").click();
      await page
        .getByRole("row", { name: /^Has altın \(gram\)/ })
        .getByRole("gridcell")
        .nth(1)
        .click();
      await page.keyboard.type("6100");
      await page.keyboard.press("Enter");
      await expect(
        page.getByRole("row", { name: /^Has altın \(gram\)/ })
      ).toContainText("6.100,00 TL");
    },
  },
  {
    id: "K2",
    budget: 8,
    run: async ({ page }) => {
      await menu(page, "Kasa");
      const bar = field(page, /Barkod/);
      await bar.fill("Alyans");
      await bar.press("Enter");
      await button(dialog(page), /^Satışa ekle: Alyans/).click();
      await page
        .getByTestId("register")
        .getByRole("row", { name: /Alyans/ })
        .waitFor();
      await find(page.getByRole("combobox", { name: "Müşteri" }), "Ayşe");
      await button(page, /^Nakit/).click();
      await choose(
        dialog(page).getByRole("combobox", { name: "1. ödemenin şekli" }),
        "Hurda"
      );
      await choose(
        dialog(page).getByRole("combobox", { name: "Hurda", exact: true }),
        "Hurda 22 ayar"
      );
      await field(dialog(page), /^Brüt gram/).fill("1");
      await said(page, /has/);
      await button(dialog(page), /Ödeme ekle$/).click();
      await button(dialog(page), "Ödemeyi al").click();
      await said(page, /^Satış .* tamamlandı/);
    },
  },
  {
    id: "K3",
    budget: 8,
    run: async ({ page }) => {
      await menu(page, "Tamir ve emanet");
      await button(page, "Yeni kayıt").click();
      await find(page.getByRole("combobox", { name: "Müşteri" }), "Ayşe");
      await field(page, /^Ürün/).fill("Küpe");
      await button(page, "İleri").click();
      await field(page, /^Tartı/).fill("3,2");
      await button(page, "Kaydet").click();
      await said(page, /^Kaydedildi/);
      await button(page, "Hazır").click();
      await said(page, "Hazır yazıldı.");
      await button(page, "Teslim et").click();
      await field(dialog(page), /^Tartı/).fill("3,2");
      await button(dialog(page), "Teslim et").click();
      await said(page, /^Teslim edildi/);
    },
  },
  {
    id: "K4",
    budget: 5,
    run: async ({ page }) => {
      await menu(page, "Kişiler");
      await tab(page, /^Toptancı/);
      await openRow(page, /Usta Atölyesi/);
      await button(page, "Ödeme yap").click();
      const paying = dialog(page);
      await choose(
        paying.getByRole("combobox", { name: "Nasıl ödendi" }),
        "Has"
      );
      await field(paying, /^(Tutar|Miktar)/).fill("5");
      await button(paying, "Ödemeyi kaydet").click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    },
  },
  {
    id: "E1",
    budget: 8,
    run: async ({ page }) => {
      await menu(page, "Reçeteler");
      await openRow(page, /Hasan Çelik/);
      await button(page, "Tamamla").click();
      const given = dialog(page);
      await field(given, /^Takip no/).fill("4KT81B2");
      await field(given, "Kurum payı").fill("80");
      await field(given, "Hasta payı").fill("16,20");
      await button(given, "Tamamla").click();
      await said(page, /[Tt]amamland/);
    },
  },
  {
    id: "E2",
    budget: 4,
    run: async ({ app, page }) => {
      await menu(page, "Kasa");
      await field(page, /Barkod/).waitFor();
      await scan(
        app,
        // A box of the sample: Parol, its second.
        box("K2")
      );
      await button(page, /^Nakit/).click();
      await button(dialog(page), "Ödemeyi al").click();
      await said(page, /^Satış .* tamamlandı/);
      await button(page, "Kullanım etiketi").click();
      await field(dialog(page), /^Günde/).fill("2");
      await page.keyboard.press("Enter");
      await expect(
        page.getByRole("dialog", { name: "Kullanım etiketi" })
      ).toHaveCount(0);
    },
  },
  {
    id: "E3",
    budget: 7,
    run: async ({ app, folder, page }) => {
      const file = join(folder, "depo.xml");
      writeFileSync(
        file,
        invoiceXml(
          [
            {
              name: "Parol 500 mg",
              quantity: 2,
              price: 53,
              vat: 10,
              gtin: "8699500000010",
            },
          ],
          { supplier: "Marmara Ecza Deposu", taxNumber: "6120345678" }
        )
      );
      await menu(page, "Mal kabul");
      await button(page, "Mal kabul başlat").click();
      await page.locator('input[type="file"]').setInputFiles(file);
      await said(page, "depo.xml");
      await button(page, "Ürünleri okutmaya geç").click();
      const isNew = button(page, "Yeni tedarikçi olarak ekle");
      await isNew.or(page.getByTestId("scan-box")).first().waitFor();
      if (await isNew.isVisible()) await isNew.click();
      await page.getByTestId("scan-box").waitFor();
      await scan(app, box("901"));
      await scan(app, box("902"));
      await said(page, /Parol.*2 adet/);
      await button(page, "Kesinleştir").click();
      await button(dialog(page), "Kesinleştir").click();
      await said(page, "Ürünler stoğa girdi.");
    },
  },
  {
    id: "E4",
    budget: 4,
    run: async ({ page }) => {
      await menu(page, "Reçeteler");
      await tab(page, /^İTS/);
      await page.getByRole("checkbox", { name: /Tümünü|Hepsini/ }).click();
      await button(page, "Yapıldı yaz").click();
      await said(page, /bekleyen bildirim yok|Bekleyen bildirim yok/i);
    },
  },
  {
    id: "E5",
    budget: 7,
    run: async ({ page }) => {
      await menu(page, "Dönem sonu");
      await openRow(page, /SGK/);
      await button(page, "Kontrol et").click();
      await button(page, "Sonlandır ve faturala").click();
      await field(dialog(page), /^Sonlandırma no/).fill("SNL-1");
      await button(dialog(page), "Faturayı kes").click();
      await said(page, "Dönem sonlandı, faturası kesildi.");
    },
  },
  {
    id: "E6",
    budget: 3,
    run: async ({ page }) => {
      await menu(page, "Buzdolapları");
      await button(page, "Sıcaklık gir").click();
      await field(dialog(page), /^Sıcaklık/).fill("4,8");
      await button(dialog(page), "Kaydet").click();
      await said(page, "Sıcaklık kaydedildi.");
    },
  },
  {
    // The last ones: they close the day. The host is a market (5 with the report) and a
    // goldsmith's (6 with the gold's own till and its count) in one: both are asked here.
    id: "M6, K5",
    budget: 7,
    run: async ({ page }) => {
      await menu(page, "Kasa");
      await button(page, "Gün sonu").click();
      await field(page, "200,00 TL adedi").fill("10");
      await button(page, "İleri").click();
      await field(page, /^(Sayılan|Has)/).fill("35");
      await button(page, "İleri").click();
      await field(page, "Çeyrek altın").fill("25");
      await field(page, "Hurda 22 ayar").fill("0");
      for (const note of await page
        .getByRole("textbox", { name: /nedeni/ })
        .all())
        await note.fill("Eritmeye gitti");
      await button(page, "İleri").click();
      await field(page, /^Fark nedeni/).fill("Bankaya yatırıldı");
      await button(page, "Kasayı kapat").click();
      await button(page, /[Yy]azdır/).click();
      await closePreview(page);
    },
  },
];

test("the main tasks stay within their clicks", async () => {
  test.setTimeout(300_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  // An invoice names its issuer in full.
  await settings(page, "Firma");
  for (const [name, value] of [
    ["Ünvan", "Demir Ticaret Ltd. Şti."],
    ["Vergi dairesi", "Kadıköy"],
    ["Vergi no", "1234567890"],
    ["Adres", "Bahariye Cad. No: 8"],
    ["İlçe", "Kadıköy"],
    ["İl", "İstanbul"],
  ] as const)
    await page.getByRole("textbox", { name, exact: true }).fill(value);
  await button(page, "Kaydet").click();
  await said(page, "Firma bilgileri kaydedildi.");
  const folder = mkdtempSync(join(tmpdir(), "budget-"));
  const only = process.env["TASK"];
  const over: string[] = [];
  for (const { budget, id, run } of TASKS) {
    if (only !== undefined && !new RegExp(only).test(id)) continue;
    await page.reload();
    await page.evaluate(() => {
      const counted = window as unknown as { clicks: number };
      counted.clicks = 0;
      window.addEventListener("pointerdown", () => (counted.clicks += 1), true);
    });
    try {
      await test.step(id, () => run({ app, page, folder }));
      const clicks = await page.evaluate("window.clicks");
      if (Number(clicks) > budget)
        over.push(`${id}: ${String(clicks)} clicks, not ${String(budget)}`);
      else console.log(`${id}: ${String(clicks)}/${String(budget)}`);
    } catch (error) {
      await page.screenshot({ path: join(folder, `${id}.png`) });
      over.push(`${id}: ${String(error).slice(0, 400)} (${folder}/${id}.png)`);
    }
  }
  await app.close();
  expect(over).toEqual([]);
});
