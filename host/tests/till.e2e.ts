// The till on the smallest screen a shop has: everything it offers is there without scrolling.
import { expect, test } from "@playwright/test";

import { button, dialog, field, find, menu } from "./drive";
import { launchHost, passFirstStart } from "./launch";

test("a sale with a debtor, a campaign, a discount and one waiting fits 1280×800", async () => {
  const { app, page } = await launchHost();
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 800)
  );
  await passFirstStart(page, { company: "Demir Market", isSample: true });
  await menu(page, "Kasa");
  const register = page.getByTestId("register").filter({ visible: true });
  const bar = register.getByRole("textbox", { name: /Barkod/ });
  const put = async (name: string): Promise<void> => {
    await bar.fill(name);
    await bar.press("Enter");
    await register.getByRole("button", { name, exact: true }).waitFor();
  };
  await put("Çay 1 kg");
  await button(page, "Beklet").click();
  await button(page, "Bekleyenler (1)").waitFor();
  await put("Makarna 500 g");
  await bar.press("+");
  await bar.press("+");
  await register.getByText("3 al 2 öde: Makarna").waitFor();
  await find(page.getByRole("combobox", { name: /^Müşteri/ }), "Hasan Çelik");
  await register.getByText(/^Borcu /).waitFor();
  await button(page, "İskonto uygula").click();
  await field(dialog(page), /^İskonto/).fill("5");
  await dialog(page).getByRole("button", { name: "İskontoyu uygula" }).click();
  await register.getByText("Ara toplam").waitFor();
  const totals = register.locator(".hd-sales__totals");
  const pay = button(register, /^Nakit/);
  expect((await totals.boundingBox())?.width).toBe(
    (await register.locator(".hd-sales__payments").boundingBox())?.width
  );
  for (const each of [
    pay,
    button(register, /^Veresiye/),
    button(register, "Beklet"),
    button(register, "Not ekle"),
    button(page, "Bekleyenler (1)"),
    button(register, "Satışı temizle"),
  ])
    await expect(each).toBeInViewport({ ratio: 1 });
  await app.close();
});
