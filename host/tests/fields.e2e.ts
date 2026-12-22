// The fields a page's own dialog asks for, driven in the built host as a user does: each is
// typed, saved, said on the page and found again when the dialog opens once more.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { button, dialog, menu, openRow, said, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";

/** A field of the open dialog by how its label starts; a day has no textbox of its own. */
const asked = (page: Page, name: string) =>
  dialog(page)
    .getByLabel(new RegExp(`^${name}`))
    .first();

/** Types into the open dialog, saves it, opens it again and finds what was typed. */
const keeps = async (
  page: Page,
  open: () => Promise<void>,
  values: Readonly<Record<string, string>>
): Promise<void> => {
  await open();
  for (const [name, value] of Object.entries(values)) {
    const box = asked(page, name);
    // A menu that is still closing takes the keyboard back from what is typed at once.
    await expect(async () => {
      await box.fill(value);
      await expect(box).toHaveValue(value, { timeout: 200 });
    }).toPass({ timeout: 5_000 });
  }
  await button(dialog(page), "Kaydet").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await open();
  for (const [name, value] of Object.entries(values))
    await expect(asked(page, name)).toHaveValue(value);
  await button(dialog(page), "Vazgeç").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
};

test("every field a dialog asks for is kept", async () => {
  test.setTimeout(240_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });

  await test.step("a person: the e-Fatura mark, the district, the note, the dollars", async () => {
    await menu(page, "Kişiler");
    await tab(page, /^Müşteri/);
    await openRow(page, /Hasan Çelik/);
    const edit = () => button(page, "Düzenle").click();
    await edit();
    await dialog(page).getByText("e-Fatura", { exact: false }).first().click();
    await button(dialog(page), "Kaydet").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await keeps(page, edit, {
      İlçe: "Beşiktaş",
      Not: "Akşam aranır",
      "Önceki borcu .*(USD|Dolar)": "250,00",
    });
    await said(page, "Beşiktaş");
    await said(page, "Akşam aranır");
    await said(page, "Evet");
  });

  await test.step("a draft invoice: its day and its note", async () => {
    await tab(page, /^Satışlar/);
    await page.getByRole("row").nth(1).getByRole("cell").first().click();
    await button(page, /^Fatura(yı aç| kes)$/).click();
    await keeps(
      page,
      async () => {
        await button(page, "Diğer işlemler").click();
        await page.getByRole("menuitem", { name: "Bilgileri düzenle" }).click();
      },
      { Not: "Kapıda teslim" }
    );
    await said(page, "Kapıda teslim");
  });

  await test.step("a batch: its künye", async () => {
    await menu(page, "Ürünler");
    await tab(page, /^Tümü/);
    await openRow(page, /Beyaz peynir/);
    await tab(page, /^Stok/);
    await keeps(page, () => button(page, /^Künyeyi yaz/).click(), {
      "Künye no": "3401200000000000017",
      Menşe: "Edirne",
    });
    await said(page, "3401200000000000017");
  });

  await test.step("a waiting label: how many", async () => {
    await menu(page, "Ürünler");
    await tab(page, /^Etiket bekleyen/);
    await keeps(page, () => button(page, /^Etiket adedini değiştir/).click(), {
      Adet: "12",
    });
  });

  await test.step("an accepted piece: its day and what is wanted", async () => {
    await menu(page, "Tamir ve emanet");
    await openRow(page, /Tektaş yüzük/);
    await keeps(page, () => button(page, "Düzenle").click(), {
      "İstenen işlem": "İki numara büyütülecek",
      "Teslim günü": "2026-12-31",
    });
    await said(page, "İki numara büyütülecek");
    await said(page, "31.12.2026");
  });

  await test.step("a draft order: its day and its note", async () => {
    await menu(page, "Sipariş önerisi");
    await button(page, "Siparişi oluştur").click();
    await said(page, /Sipariş taslağı/);
    await keeps(page, () => button(page, "Düzenle").click(), {
      "Teslim tarihi": "2026-12-30",
      Not: "Sabah getirilsin",
    });
    await said(page, "Sabah getirilsin");
  });
  await app.close();
});
