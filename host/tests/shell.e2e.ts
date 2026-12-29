// The parts every program shares, driven in the built host as a user does.
import { readdirSync } from "node:fs";

import { expect } from "@playwright/test";

import { menu, settings } from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart, test } from "./launch";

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
    await expect(
      page.getByText("Firma bilgileri kaydedildi.").filter({ visible: true })
    ).toBeVisible();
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

/** The backup files under a data folder, with their folders. */
const backupsIn = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((path) =>
    /[\\/]backups[\\/][^\\/]+\.zip$/.test(path)
  );

test("closing the program takes a whole backup", async () => {
  const { app, page, folder } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  // The automatic backup of the start is a file too: the one at close comes beside it.
  await expect.poll(() => backupsIn(folder).length).toBeGreaterThan(0);
  const before = backupsIn(folder);
  await app.close();
  const added = backupsIn(folder).filter((path) => !before.includes(path));
  expect(added).toHaveLength(1);

  const again = await launchHost({ folder });
  await again.page.getByRole("heading", { name: "Bugün" }).first().waitFor();
  const sound = await again.page.evaluate(() =>
    (
      window as unknown as {
        desktop: {
          invoke: Record<string, () => Promise<{ fileName: string }[]>>;
        };
      }
    ).desktop.invoke["backup:sound"]?.()
  );
  expect(
    sound?.some(({ fileName }) => (added[0] as string).endsWith(fileName))
  ).toBe(true);
  await again.app.close();
});

test("a read-only register says why it is shut and keeps its day end in sight, greyed", async () => {
  const { app, page } = await launchReadOnlyHost("Demir Ticaret");
  await menu(page, "Kasa");
  await expect(
    page
      .getByText(/Program salt okunur; yeni satış yapılamaz/)
      .filter({ visible: true })
  ).toBeVisible();
  await expect(
    page.getByRole("button").filter({ hasText: "Gün sonu" }).first()
  ).toBeDisabled();
  await app.close();
});

test("Ayarlar has the choices of the documents, the size of the text and the wipe of all data", async () => {
  test.setTimeout(120_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });

  await test.step("a choice of the documents is kept", async () => {
    await settings(page, "Belge seçenekleri");
    const phone = page.getByRole("switch", { name: "Telefon" });
    await expect(phone).toBeChecked();
    await phone.press("Space");
    await page
      .locator(".hd-settings-page__card")
      .filter({ visible: true })
      .filter({ has: phone })
      .getByRole("button", { name: "Kaydet" })
      .click();
    await menu(page, "Bugün");
    await settings(page, "Belge seçenekleri");
    await expect(phone).not.toBeChecked();
    await expect(
      page.getByRole("switch", { name: "İmza alanı" })
    ).toBeChecked();
  });

  await test.step("the text grows with the whole window", async () => {
    const width = () => page.evaluate("window.innerWidth");
    const before = Number(await width());
    await settings(page, "Görünüm");
    await page
      .getByText("Çok büyük", { exact: true })
      .filter({ visible: true })
      .click();
    await expect.poll(async () => Number(await width())).toBeLessThan(before);
    await page
      .getByText("Normal", { exact: true })
      .filter({ visible: true })
      .click();
    await expect.poll(width).toBe(before);
  });

  await test.step("everything goes, and the program starts anew", async () => {
    await menu(page, "Personel");
    await expect(page.getByRole("row").nth(1)).toBeVisible();
    await settings(page, "Yedekleme");
    await page.getByRole("button", { name: "Tüm verileri sil" }).click();
    await page.getByRole("button", { name: "Devam et" }).click();
    await page.getByRole("textbox", { name: /SİL yazın/ }).fill("SİL");
    // The page is read anew once all is gone: nothing is typed before that.
    await Promise.all([
      page.waitForEvent("load"),
      page.getByRole("button", { name: "Hepsini sil" }).click(),
    ]);
    await passFirstStart(page, { company: "Yeni Ticaret", isSample: false });
    await menu(page, "Personel");
    await expect(page.getByRole("row").nth(1)).toBeHidden();
    await settings(page, "Belge seçenekleri");
    await expect(page.getByRole("switch", { name: "Telefon" })).toBeChecked();
  });
  await app.close();
});
