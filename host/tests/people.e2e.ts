// The same person written twice becomes one, driven in the built host as a user does.
import { expect } from "@playwright/test";

import { button, dialog, field, menu, openRow, said } from "./drive";
import { launchHost, passFirstStart, test } from "./launch";

test("a person written twice becomes one", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: false });
  await menu(page, "Kişiler");
  for (const name of ["Ayşe Kara", "Ayse Kara"]) {
    await button(page, /^Yeni/).click();
    await field(dialog(page), "Ad").fill(name);
    await field(dialog(page), /Telefon/).fill("05321112233");
    await button(dialog(page), "Kaydet").click();
    // The second one has the telephone of the first: the program asks before it writes them.
    if (name === "Ayse Kara") await button(page, "Evet, yine de").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await menu(page, "Kişiler");
  }
  await openRow(page, /Ayşe Kara/);
  await button(page, "Diğer işlemler").click();
  await page.getByRole("menuitem", { name: "Birleştir", exact: true }).click();
  await said(page, "Aynı kişi olabilecek kayıtlar");
  // The one found is taken with a press; nothing is typed.
  await button(dialog(page), /Bunu kullan|Kullan|Seç/).click();
  // What goes over is said before it is asked.
  await said(page, /0 satış, 0 borç ve ödeme hareketi ve 0 belge/);
  await button(dialog(page), "Birleştir").click();
  await said(page, "İki kayıt birleştirildi.");
  await menu(page, "Kişiler");
  await expect(page.getByRole("row", { name: /Kara/ })).toHaveCount(1);
  // The wrong two were chosen: the card that closed opens again.
  await openRow(page, /Ayşe Kara/);
  await button(page, "Diğer işlemler").click();
  await page.getByRole("menuitem", { name: "Birleştirmeyi geri al" }).click();
  await button(dialog(page), "Birleştirmeyi geri al").click();
  await said(page, /yeniden açıldı/);
  await menu(page, "Kişiler");
  await expect(page.getByRole("row", { name: /Kara/ })).toHaveCount(2);
  await app.close();
});
