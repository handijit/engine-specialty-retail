// A large purchase of scrap: the law asks who sold it, with a photo of their document.
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { qaFolder } from "@handijitcom/qa";
import { expect } from "@playwright/test";

import {
  answerDialogs,
  button,
  choose,
  dialog,
  field,
  find,
  menu,
  said,
} from "./drive";
import { launchHost, passFirstStart, test } from "./launch";

/** One dark pixel. */
const PHOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);

test("a large purchase keeps the seller's identity with its photo", async () => {
  test.setTimeout(120_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Demir Kuyum", isSample: true });
  const photo = join(qaFolder("qa-identity-"), "kimlik.png");
  writeFileSync(photo, PHOTO);
  await answerDialogs(app, { open: photo, save: photo });

  // A gold added and left empty is nothing to lose: the menu goes on without a question.
  await menu(page, "Hurda alım");
  await button(page, "Altın ekle").click();
  await menu(page, "Fiyatlar");
  await expect(
    page.getByTestId("buyback-page").filter({ visible: true })
  ).toHaveCount(0);
  await menu(page, "Hurda alım");
  // The tab kept the gold that was added.
  await button(page, "2. altını çıkar").click();
  await find(page.getByRole("combobox", { name: "Müşteri" }), "Ayşe");
  await choose(
    page.getByRole("combobox", { name: "Hurda", exact: true }),
    "Hurda 22 ayar"
  );
  await field(page, /^Brüt gram/).fill("120");
  await said(page, /^Değeri/);
  // What was weighed is not lost by a press on the menu.
  await menu(page, "Bugün");
  await expect(field(page, /^Brüt gram/)).toHaveCount(0);
  await menu(page, "Hurda alım");
  await expect(field(page, /^Brüt gram/)).toHaveValue("120");
  await button(page, "Ödemeye geç").click();
  const paying = dialog(page);
  await choose(
    paying.getByRole("combobox", { name: "1. ödemenin şekli" }),
    "Veresiye"
  );
  await field(paying, /^Adı soyadı/).fill("Ayşe Yılmaz");
  await field(paying, /^T\.C\. kimlik no/).fill("10000000146");
  await button(paying, "Ödemeyi yap").click();
  await said(page, "Kimliğin görüntüsünü ekleyin.");
  await button(paying, "Dosya ekle").click();
  await expect(
    page.getByText("kimlik", { exact: true }).filter({ visible: true })
  ).toBeVisible();
  await button(paying, "Ödemeyi yap").click();
  await said(page, "Alım kaydedildi.");
  // Nothing is left to lose: the purchase opens without a question.
  await expect(
    page.getByRole("heading", { name: "Kimliğin görüntüsü" })
  ).toBeVisible();
  await said(page, "Ayşe Yılmaz");
  await app.close();
});
