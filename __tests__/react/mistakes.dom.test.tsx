// The slips of somebody who knows no computers, on the screens where they were made: each is asked
// about, said, or put right in its place.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { openJeweller } from "../support/jeweller";
import { CODES, openPharmacy } from "../support/pharmacy";
import { press, settled, show } from "../support/program";
import { ONE } from "../support/shop";
import type { Row, Shop } from "../support/shop";
import { cash, openCounter, tl } from "../support/till";

const write = async (name: string | RegExp, value: string): Promise<void> => {
  fireEvent.change(await screen.findByRole("textbox", { name }), {
    target: { value },
  });
  await settled();
};
const dialog = (name: string | RegExp): Promise<HTMLElement> =>
  screen.findByRole("dialog", { name });
const till = async (shop: Shop): Promise<void> => {
  show(shop);
  await press("link", "Kasa");
  await screen.findByTestId("register");
  await settled();
};

it("pays with Enter, and asks in the window whose debt it is", async () => {
  const shop = openCounter();
  shop.add(shop.stocked({ name: "Süt" }), 1);
  shop.save("party.contact", { name: "Ayşe Yılmaz", kind: "customer" });
  await till(shop);
  await press("button", /^Nakit/u);
  await waitFor(() => expect(document.activeElement?.tagName).toBe("INPUT"));
  const pay = await dialog(/ödeme$/u);
  expect(within(pay).queryByText("Kime borç yazılsın?")).toBeNull();
  fireEvent.click(within(pay).getByRole("button", { name: "Vazgeç" }));
  await settled();
  // A press right after another one is the same press: the second is made after a breath.
  await new Promise((resolve) => setTimeout(resolve, 800));
  await press("button", /^Veresiye/u);
  const owed = await dialog(/ödeme$/u);
  expect(within(owed).getAllByText("Kime borç yazılsın?")).not.toHaveLength(0);
  fireEvent.click(within(owed).getByRole("combobox", { name: /Kime borç/u }));
  await settled();
  fireEvent.click(await screen.findByRole("option", { name: "Ayşe Yılmaz" }));
  await settled();
  await press("button", "Ödemeyi al");
  // The amount and its currency never part at a line's end: the space between them is a no-break one.
  expect((await screen.findByTestId("sale-done")).textContent).toContain(
    "100,00\u00a0TL borç yazıldı: Ayşe Yılmaz."
  );
});

it("shows the change in the place of the total until the next sale", async () => {
  const shop = openCounter();
  shop.add(shop.stocked({ name: "Süt" }), 1);
  await till(shop);
  await press("button", /^Nakit/u);
  const pay = await dialog(/ödeme$/u);
  const amount = within(pay).getAllByRole("textbox")[0] as HTMLElement;
  fireEvent.change(amount, { target: { value: "250" } });
  fireEvent.blur(amount);
  await settled();
  await press("button", "Ödemeyi al");
  const register = await screen.findByTestId("register");
  await waitFor(() => expect(register.textContent).toContain("Para üstü"));
  expect(register.textContent).toContain("150,00");
});

it("asks before a held sale is deleted", async () => {
  const shop = openCounter();
  const { id, version } = shop.add(shop.stocked({ name: "Süt" }), 1);
  shop.call("pos.cart.hold", { cart: id, version });
  await till(shop);
  await press("button", "Bekleyenler (1)");
  await press("button", "Sil");
  expect(shop.call("pos.cart.held")).toHaveLength(1);
  await press("button", "Satışı sil");
  expect(shop.call("pos.cart.held")).toHaveLength(0);
});

it("asks the reason of a discount only while it is over the limit", async () => {
  const shop = openCounter();
  shop.add(shop.stocked({ name: "Süt" }), 1);
  await till(shop);
  await press("button", "Süt");
  await write("İskonto (%)", "100");
  await press("button", "Kaydet");
  expect(await screen.findByRole("textbox", { name: /^Neden/u })).toBeTruthy();
  await write("İskonto (%)", "5");
  expect(screen.queryByRole("textbox", { name: /^Neden/u })).toBeNull();
  await press("button", "Kaydet");
  expect(shop.cart().total).toBe(tl(95));
});

it("asks how much of weighed goods a quick key sells", async () => {
  const shop = openCounter();
  const cheese = shop.stocked({ name: "Peynir", unit: "kg" });
  shop.save("catalog.quick-key", { product: cheese.id, page: 1, position: 1 });
  await till(shop);
  await press("button", "Peynir");
  expect(shop.cart().lines).toHaveLength(0);
  await write(/^Miktar/u, "0,35");
  await press("button", "Satışa ekle");
  expect(shop.cart().lines).toMatchObject([{ quantity: 3_500 }]);
});

it("opens the return with everything chosen when a sale is not cancelled any more", async () => {
  const shop = openCounter();
  const sold = shop.sale(shop.stocked({ name: "Süt" }), 3, [cash(300)]);
  shop.giveBack(sold, [1]);
  show(shop);
  await press("link", "Kasa");
  await press("tab", /^Satışlar/u);
  fireEvent.click(await screen.findByText(sold.number));
  await settled();
  await press("button", "Diğer işlemler");
  fireEvent.click(await screen.findByRole("menuitem", { name: "İptal et" }));
  await settled();
  expect((await dialog("Satış iptal edilemez")).textContent).toContain(
    "Bu satıştan iade alındı"
  );
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "İade al",
    })
  );
  await settled();
  const box = await screen.findByRole<HTMLInputElement>("textbox", {
    name: /Süt/u,
  });
  expect(box.value).toBe("2");
});

it("takes a wrong collection back from the person's own account", async () => {
  const shop = openCounter();
  const person = shop.save("party.contact", {
    name: "Ayşe Yılmaz",
    kind: "customer",
  });
  shop.sale(
    shop.stocked({ name: "Süt" }),
    2,
    [{ method: "account", amount: tl(200) }],
    { customer: person.id }
  );
  shop.call("billing.collect", {
    contact: person.id,
    amount: tl(150),
    method: "cash",
  });
  show(shop);
  await press("link", "Kişiler");
  await press("tab", /^Müşteriler/u);
  fireEvent.click(await screen.findByText("Ayşe Yılmaz"));
  await settled();
  await press("tab", /^Hesap/u);
  const paid = (await screen.findAllByRole("row")).find(({ textContent }) =>
    textContent.includes("Tahsilat")
  );
  fireEvent.click(paid as HTMLElement);
  await settled();
  await press("button", "Tahsilatı iptal et");
  const ask = await dialog("Tahsilat iptal edilsin mi?");
  fireEvent.click(
    within(ask).getByRole("button", { name: "Tahsilatı iptal et" })
  );
  await settled();
  expect(shop.debt(person)).toBe(tl(200));
});

it("says what taking the uncounted as gone comes to before the count is approved", async () => {
  const shop = openCounter();
  const milk = shop.stocked({ name: "Süt" }, 10);
  shop.stocked({ name: "Çay" }, 100);
  const session = shop.call<Row>("count.session.open", {});
  shop.call("count.entry.set", {
    session: session.id,
    product: milk.id,
    total: 10 * ONE,
  });
  show(shop);
  await press("link", "Ürünler");
  await press("button", "Diğer işlemler");
  fireEvent.click(await screen.findByRole("menuitem", { name: /^Sayımlar/u }));
  await settled();
  fireEvent.click(await screen.findByText("SY00001"));
  await settled();
  await press("button", "Saymayı bitir");
  await press("button", "Sayımı onayla");
  const ask = await dialog("Sayımı onayla");
  expect(ask.textContent).toContain("eksik 0,00");
  fireEvent.click(within(ask).getByRole("checkbox"));
  await settled();
  expect(ask.textContent).toContain("Sayılmayan 1 ürünün stoğu sıfırlanacak.");
  expect(ask.textContent).not.toContain("eksik 0,00");
});

it("writes a new supplier where one is picked", async () => {
  const shop = openCounter();
  show(shop);
  await press("link", "Mal kabul");
  await press("button", "Mal kabul başlat");
  fireEvent.click(await screen.findByText("Elle"));
  await settled();
  await press("button", "Yeni tedarikçi");
  await write(/^Ad/u, "Yeni Toptan");
  await press("button", "Kaydet");
  expect(shop.rows("party.contact", { search: "Yeni Toptan" })).toHaveLength(1);
});

it("asks about a price a tenth off the last one, and writes it only when it is right", async () => {
  const shop = openJeweller();
  const day = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Europe/Istanbul",
  });
  shop.call("pricing.daily.save", {
    day,
    rows: [{ key: "gold.24", buy: 5_900 * ONE, sell: 6_000 * ONE }],
  });
  const sells = () =>
    shop
      .call<{ key: string; sell: number }[]>("pricing.daily.list", { day })
      .find(({ key }) => key === "gold.24")?.sell;
  show(shop);
  await press("link", "Fiyatlar");
  await screen.findByText(/6\.000,00/u);
  const grid = await screen.findByRole("grid", { name: "Günün fiyatı" });
  const row = within(grid)
    .getAllByRole("row")
    .find(({ textContent }) => textContent?.startsWith("Has altın (gram)"));
  const cell = within(row as HTMLElement).getByRole("gridcell", {
    name: "6.000,00 TL",
  });
  fireEvent.click(cell);
  cell.focus();
  fireEvent.keyDown(cell, { key: "F2" });
  const box = document.querySelector(".hd-grid__editor") as HTMLInputElement;
  fireEvent.change(box, { target: { value: "7000" } });
  fireEvent.keyDown(box, { key: "Enter" });
  await settled();
  const asked = await screen.findByRole("dialog");
  expect(asked.textContent).toContain("önceki 6.000,00 TL");
  expect(sells()).toBe(6_000 * ONE);
  await press("button", "Evet, yine de");
  await waitFor(() => expect(sells()).toBe(7_000 * ONE));
});

it("closes no day on a far count of gold before it is said to be right", async () => {
  const shop = openJeweller();
  const scrap = shop.gold("scrap");
  shop.gold("coin");
  shop.funds(100_000);
  shop.call("pos.buyback", {
    requestId: crypto.randomUUID(),
    items: [{ product: scrap.id, gross: 15 * ONE }],
    payments: [cash(81_066)],
  });
  show(shop);
  await press("link", "Kasa");
  await press("tab", /^Gün sonları/u);
  await press("button", "Gün sonu yap");
  await write(/^Hurda 22/u, "150");
  expect(
    screen.getByRole("checkbox", {
      name: "Kayıtta 15 g, sayılan 150 g. Sayım doğru.",
    })
  ).toBeTruthy();
  await write(/^Hurda 22(?!:)/u, "15");
  expect(screen.queryByRole("checkbox", { name: /Sayım doğru/u })).toBeNull();
  // Of the coins the shop has none: nothing has to be written of them.
  expect(screen.getByText("Kayıtta yok; varsa yazın")).toBeTruthy();
});

it("offers no meal card for a prescription", async () => {
  const shop = openPharmacy();
  shop.receive(CODES[1], ["B1"]);
  const claim = shop.claim();
  shop.addBox(claim, CODES[1], "B1");
  show(shop);
  await press("link", "Reçeteler");
  fireEvent.click(await screen.findByText("Taslak", { selector: "td *" }));
  await settled();
  await press("button", "Tamamla");
  const given = await dialog(/^Reçeteyi tamamla/u);
  expect(within(given).queryByText("Yemek kartı")).toBeNull();
});
