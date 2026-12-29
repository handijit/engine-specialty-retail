// A button that works with a list waits for it: pressed before the answer it would write from
// nothing, or from the list asked for before.
import { DAILY_PRICES } from "@handijitcom/engine-specialty-retail";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";

import { CODES, openPharmacy } from "../support/pharmacy";
import { openJeweller } from "../support/jeweller";
import { onView, press, settled, show } from "../support/program";
import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";
import { cash, openCounter } from "../support/till";

/** The program whose `channel` answers only when it is let go. */
const showHolding = (shop: Pick<Shop, "answer">, channel: string) => {
  let isHeld = false;
  let waiting: (() => void)[] = [];
  show({
    answer: ((asked: string, input?: unknown) => {
      const given = shop.answer<unknown>(asked, input);
      return isHeld && asked === channel
        ? new Promise((resolve) => waiting.push(() => resolve(given)))
        : given;
    }) as Shop["answer"],
  });
  return {
    hold: () => {
      isHeld = true;
    },
    letGo: async () => {
      isHeld = false;
      act(() => {
        for (const answer of waiting) answer();
        waiting = [];
      });
      await settled();
    },
  };
};
const button = (name: string | RegExp): HTMLElement | null =>
  screen.queryByRole("button", { name });
const isOpen = (name: string | RegExp): boolean => {
  const found = button(name);
  return (
    found !== null &&
    !found.hasAttribute("disabled") &&
    found.getAttribute("aria-disabled") !== "true"
  );
};
const choose = async (name: string | RegExp): Promise<void> => {
  await press("button", "Diğer işlemler");
  fireEvent.click(await screen.findByRole("menuitem", { name }));
  await settled();
};
const write = (name: RegExp, value: string): void => {
  const [box] = screen.getAllByRole("textbox", { name });
  fireEvent.change(box as HTMLElement, { target: { value } });
  fireEvent.blur(box as HTMLElement);
};

/** "Ödenecek toplam" of Hurda alım, as it stands under the form. */
const buybackTotal = (): string | null | undefined =>
  screen.getByText("Ödenecek toplam").nextElementSibling?.textContent;

it("makes no order before the suggestion is there", async () => {
  const shop = openShop();
  shop.product({ name: "Süt", critical: 5 * ONE });
  const program = showHolding(shop, "replenish.suggest");
  await screen.findAllByRole("navigation");
  program.hold();
  await press("link", "Sipariş önerisi");
  expect(button("Siparişi oluştur")).toBeNull();
  await program.letGo();
  await screen.findByText("Süt");
  expect(isOpen("Siparişi oluştur")).toBe(true);
});

it("changes no price by a rate whose prices were not seen", async () => {
  const shop = openShop();
  shop.product({ name: "Süt", brand: "Ova" });
  const program = showHolding(shop, "pricing.bulkChange.preview");
  await press("link", "Ürünler");
  await choose("Toplu fiyat değiştir");
  write(/^Marka/u, "Ova");
  write(/^Oran/u, "10");
  await waitFor(() => expect(isOpen("Fiyatları değiştir")).toBe(true));
  program.hold();
  write(/^Oran/u, "50");
  await settled();
  expect(isOpen("Fiyatları değiştir")).toBe(false);
  await program.letGo();
  expect(isOpen("Fiyatları değiştir")).toBe(true);
});

it("adds a cooler only to the coolers it has read", async () => {
  const shop = openShop();
  const program = showHolding(shop, "cooler.state");
  await screen.findAllByRole("navigation");
  program.hold();
  await press("link", "Buzdolapları");
  await press("tab", /^Buzdolapları/u);
  expect(button("Yeni buzdolabı")).toBeNull();
  await program.letGo();
  expect(isOpen("Yeni buzdolabı")).toBe(true);
});

it("shows no price of another day under the day that was chosen", async () => {
  const shop = openShop();
  // The page opens on the computer's own day, whatever the shop's clock says.
  const day = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Europe/Istanbul",
  });
  shop.call("pricing.daily.save", {
    day,
    rows: [{ key: DAILY_PRICES[0]!.key, buy: 4_321 * ONE, sell: null }],
  });
  const program = showHolding(shop, "pricing.daily.list");
  await press("link", "Fiyatlar");
  await screen.findByText(/4\.321,00/u);
  program.hold();
  fireEvent.change(screen.getByLabelText("Gün"), {
    target: { value: "2026-12-01" },
  });
  await settled();
  expect(screen.queryByText(/4\.321,00/u)).toBeNull();
  // Whether that day has prices is not known yet.
  expect(screen.queryByText(/fiyatı girilmedi/u)).toBeNull();
  // The line keeps its place under the heading: the tabs below it do not move.
  expect(screen.getByText("Fiyatlar okunuyor")).toBeTruthy();
  expect(isOpen("Önceki günü kopyala")).toBe(false);
  await program.letGo();
  expect(screen.queryByText(/4\.321,00/u)).toBeNull();
  expect(screen.getByText(/fiyatı girilmedi/u)).toBeTruthy();
  expect(isOpen("Önceki günü kopyala")).toBe(true);
});

it("says that the day's prices could not be read", async () => {
  const shop = openShop();
  show({
    answer: ((asked: string, input?: unknown) =>
      asked === "pricing.daily.list"
        ? { ok: false, code: "FAILED", message: "Okunamadı.", fields: [] }
        : shop.answer(asked, input)) as Shop["answer"],
  });
  await press("link", "Fiyatlar");
  expect(await screen.findByText("Fiyatlar okunamadı")).toBeTruthy();
});

it("neither shows nor writes a medicine's usage under the next one", async () => {
  const shop = openPharmacy();
  const [, first, second] = CODES;
  shop.receive(first, ["A1"]);
  shop.receive(second, ["B1"]);
  for (const text of [shop.matrix(first, "A1"), shop.matrix(second, "B1")])
    shop.call("pos.cart.scan", { cart: shop.cart().id, text });
  const [line] = shop.cart().lines;
  const sale = shop.complete([cash(200)]);
  shop.call("pos.lineUsage.save", {
    line: line!.id,
    usage: { timesPerDay: 3, instructions: "Bol suyla" },
  });
  const program = showHolding(shop, "pos.lineUsage.of");
  await press("link", "Kasa");
  await press("tab", /^Satışlar/u);
  fireEvent.click(await screen.findByText(sale.number));
  await settled();
  await choose("Kullanım etiketi");
  await screen.findByDisplayValue("Bol suyla");
  program.hold();
  fireEvent.click(screen.getByRole("combobox", { name: "İlaç" }));
  fireEvent.click(await screen.findByRole("option", { name: "İlaç 3" }));
  await settled();
  expect(screen.queryByDisplayValue("Bol suyla")).toBeNull();
  expect(isOpen("Kaydet ve bas")).toBe(false);
  await program.letGo();
  expect(isOpen("Kaydet ve bas")).toBe(true);
  expect(screen.queryByDisplayValue("Bol suyla")).toBeNull();
});

const wait = (time: number): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, time));
  });

it("pays for gold only what the grams on the screen are worth", async () => {
  const shop = openJeweller();
  shop.gold("scrap");
  const program = showHolding(shop, "pos.goods.value");
  await press("link", "Hurda alım");
  await screen.findByRole("combobox", { name: "Hurda" });
  // Nothing weighed yet is not a gold worth nothing.
  expect(buybackTotal()).toBe("–");
  fireEvent.click(await screen.findByRole("combobox", { name: "Hurda" }));
  fireEvent.click(await screen.findByRole("option", { name: "Hurda 22" }));
  write(/^Brüt gram/u, "10");
  await wait(300);
  expect(screen.getByText(/^Değeri [\d.,]+/u)).toBeTruthy();
  expect(buybackTotal()).toMatch(/^[1-9][\d.,]* TL$/u);
  program.hold();
  write(/^Brüt gram/u, "2");
  await wait(300);
  expect(buybackTotal()).toBe("Hesaplanıyor");
  expect(screen.queryByText(/^Değeri [\d.,]+/u)).toBeNull();
  await press("button", "Ödemeye geç");
  expect(screen.queryByTestId("pay-dialog")).toBeNull();
  expect(screen.queryByText("Altının değeri okunmadı.")).toBeNull();
  await program.letGo();
  expect(screen.getByText(/^Değeri [\d.,]+/u)).toBeTruthy();
  await press("button", "Ödemeye geç");
  expect(screen.getByTestId("pay-dialog")).toBeTruthy();
});

it("pays nothing before it is known whether an identity is asked", async () => {
  const shop = openJeweller();
  shop.gold("scrap");
  const program = showHolding(shop, "pos.types");
  await press("link", "Hurda alım");
  fireEvent.click(await screen.findByRole("combobox", { name: "Hurda" }));
  fireEvent.click(await screen.findByRole("option", { name: "Hurda 22" }));
  write(/^Brüt gram/u, "10");
  await wait(300);
  program.hold();
  await press("button", "Ödemeye geç");
  expect(isOpen("Ödemeyi yap")).toBe(false);
  // The dialog says that it is reading: it is no empty box.
  expect(
    screen.getByTestId("pay-dialog").querySelector("[aria-busy='true']")
  ).toBeTruthy();
  await program.letGo();
  expect(isOpen("Ödemeyi yap")).toBe(true);
});

it("takes nothing back before its worth is on the screen", async () => {
  const shop = openCounter();
  const sale = shop.sale(shop.stocked({ name: "Süt" }), 2, [cash(200)]);
  const program = showHolding(shop, "pos.return.preview");
  await press("link", "Kasa");
  await press("tab", /^Satışlar/u);
  fireEvent.click(await screen.findByText(sale.number));
  await settled();
  await choose("İade al");
  program.hold();
  write(/^Süt/u, "1");
  await settled();
  expect(screen.getByText("Hesaplanıyor")).toBeTruthy();
  await press("button", "İadeyi al");
  expect(shop.call<{ rows: unknown[] }>("pos.sale:list", {}).rows).toHaveLength(
    1
  );
  await program.letGo();
  await press("button", "İadeyi al");
  expect(shop.call<{ rows: unknown[] }>("pos.sale:list", {}).rows).toHaveLength(
    2
  );
});

it("pays an exchange only with the worth of what is on the screen", async () => {
  const shop = openCounter();
  const milk = shop.stocked({ name: "Süt" });
  const sale = shop.sale(milk, 1, [cash(100)]);
  const program = showHolding(shop, "pos.return.preview");
  await press("link", "Kasa");
  await press("tab", /^Satışlar/u);
  fireEvent.click(await screen.findByText(sale.number));
  await settled();
  await choose("İade al");
  write(/^Süt/u, "1");
  await settled();
  fireEvent.click(screen.getByRole("radio", { name: /^Değişim/u }));
  await press("button", "Yeni satışa geç");
  await screen.findByTestId("exchange");
  program.hold();
  const scan = screen.getByRole("textbox", { name: /barkod/iu });
  fireEvent.change(scan, { target: { value: milk.code } });
  fireEvent.keyDown(scan, { key: "Enter" });
  await wait(300);
  expect(isOpen(/^Nakit/u)).toBe(false);
  expect(screen.getByTestId("exchange").textContent).toMatch(
    /Tutar hesaplanıyor\./u
  );
  await program.letGo();
  await press("button", /^Nakit/u);
  expect(screen.getByTestId("pay-dialog")).toBeTruthy();
});

it("adds no product to a receipt before it is known how it is tracked", async () => {
  const shop = openShop();
  shop.product({ name: "Süt" });
  shop.product({ name: "Yoğurt", tracking: "lot" });
  shop.call("purchase.receiving.start", {
    source: "manual",
    supplier: shop.supplier().id,
    number: "F1",
  });
  const program = showHolding(shop, "catalog.product:get");
  await press("link", "Mal kabul");
  fireEvent.click(await screen.findByText("F1"));
  await settled();
  await press("button", "Elle ekle");
  const pick = async (name: string): Promise<void> => {
    fireEvent.click(await screen.findByRole("combobox", { name: /^Ürün/u }));
    fireEvent.click(
      await screen.findByRole("option", { name: new RegExp(name, "u") })
    );
    await settled();
  };
  await pick("Yoğurt");
  write(/^Lot no/u, "L1");
  // The lot of the product before is not this one's, nor is that it has one.
  await pick("Süt");
  expect(screen.queryByRole("textbox", { name: /^Lot no/u })).toBeNull();
  expect(isOpen("Ekle")).toBe(true);
  program.hold();
  await pick("Yoğurt");
  expect(isOpen("Ekle")).toBe(false);
  await program.letGo();
  expect(isOpen("Ekle")).toBe(true);
  expect(
    screen.getByRole<HTMLInputElement>("textbox", { name: /^Lot no/u }).value
  ).toBe("");
});

it("starts a receipt of an order only once the order is read", async () => {
  const shop = openShop();
  const milk = shop.product({ name: "Süt" });
  const { orders } = shop.call<{ orders: [string] }>("replenish.createOrders", {
    rows: [
      { product: milk.id, supplier: shop.supplier().id, quantity: 10 * ONE },
    ],
  });
  const [id] = orders;
  const { version } = shop.call<Row>("replenish.order:get", id);
  shop.call("replenish.order.finalize", { id, version });
  const { number } = shop.call<Row>("replenish.order:get", id);
  const program = showHolding(shop, "replenish.order:get");
  await press("link", "Sipariş önerisi");
  await press("tab", /^Siparişler/u);
  fireEvent.click(await screen.findByText(number as string));
  await settled();
  program.hold();
  await press("button", "Mal kabul başlat");
  expect(isOpen("Ürünleri okutmaya geç")).toBe(false);
  // An order still read is not one without a number or a supplier.
  expect(onView(screen.queryAllByText("–"))).toHaveLength(0);
  await press("button", "Ürünleri okutmaya geç");
  expect(shop.rows("purchase.receiving")).toHaveLength(0);
  await program.letGo();
  await press("button", "Ürünleri okutmaya geç");
  expect(shop.rows("purchase.receiving")).toHaveLength(1);
});

it("takes gold for a sale only at what the grams on the screen are worth", async () => {
  const shop = openJeweller();
  shop.gold("scrap");
  shop.add(shop.stocked({ name: "Kutu", sale_price: 100_000 * ONE }));
  const program = showHolding(shop, "pos.goods.value");
  await press("link", "Kasa");
  await press("button", /^Nakit/u);
  // The ways to pay come after the window.
  const way = await waitFor(() => {
    const found = screen
      .getAllByRole("combobox")
      .find((each) =>
        `${each.textContent}${(each as HTMLInputElement).value}`.includes(
          "Nakit"
        )
      );
    expect(found).toBeDefined();
    return found;
  });
  fireEvent.click(way as HTMLElement);
  fireEvent.click(await screen.findByRole("option", { name: /^Hurda/u }));
  await settled();
  fireEvent.click(await screen.findByRole("combobox", { name: "Hurda" }));
  fireEvent.click(await screen.findByRole("option", { name: "Hurda 22" }));
  write(/^Brüt gram/u, "100");
  await wait(300);
  expect(isOpen("Ödemeyi al")).toBe(true);
  program.hold();
  write(/^Brüt gram/u, "50");
  await wait(300);
  expect(isOpen("Ödemeyi al")).toBe(false);
  // The amount of the grams before is not left standing.
  const paid = screen.getByRole<HTMLInputElement>("textbox", {
    name: /1\. ödemenin tutarı|tutar/iu,
  });
  expect(paid.value).toBe("");
  await program.letGo();
  expect(isOpen("Ödemeyi al")).toBe(true);
  expect(paid.value).not.toBe("");
  // Another way than gold not weighed yet pays what is left.
  program.hold();
  write(/^Brüt gram/u, "20");
  await wait(300);
  fireEvent.click(way as HTMLElement);
  fireEvent.click(await screen.findByRole("option", { name: "Nakit" }));
  await settled();
  expect(paid.value).toBe("100.000,00");
  expect(isOpen("Ödemeyi al")).toBe(true);
});

it("asks a value that was not read again", async () => {
  const shop = openJeweller();
  shop.gold("scrap");
  let isDown = false;
  show({
    answer: ((asked: string, input?: unknown) =>
      isDown && asked === "pos.goods.value"
        ? { ok: false, code: "DOWN", message: "Değer okunamadı." }
        : shop.answer<unknown>(asked, input)) as Shop["answer"],
  });
  await press("link", "Hurda alım");
  fireEvent.click(await screen.findByRole("combobox", { name: "Hurda" }));
  fireEvent.click(await screen.findByRole("option", { name: "Hurda 22" }));
  isDown = true;
  write(/^Brüt gram/u, "10");
  await wait(300);
  expect(screen.getByRole("button", { name: "Yeniden dene" })).toBeTruthy();
  expect(isOpen("Ödemeye geç")).toBe(false);
  expect(buybackTotal()).toBe("–");
  // An amount agreed on is what is paid, whatever the gold is worth.
  write(/^Ödenecek/u, "500");
  expect(buybackTotal()).toBe("500,00 TL");
  write(/^Ödenecek/u, "");
  expect(buybackTotal()).toBe("–");
  isDown = false;
  await press("button", "Yeniden dene");
  await wait(300);
  expect(screen.getByText(/^Değeri [\d.,]+/u)).toBeTruthy();
  expect(isOpen("Ödemeye geç")).toBe(true);
});

it("says a sale that is not there was not found", async () => {
  show(openCounter());
  await press("link", "Kasa");
  await press("tab", /^Satışlar/u);
  await press("button", "İade al");
  const scan = await screen.findByTestId("scan-box");
  fireEvent.change(scan, { target: { value: "yok" } });
  fireEvent.keyDown(scan, { key: "Enter" });
  await wait(300);
  expect(screen.getAllByText("yok: Satış bulunamadı.").length).toBeGreaterThan(
    0
  );
});

it("gives a way on when what an exchange gives back was not read", async () => {
  const shop = openCounter();
  const sale = shop.sale(shop.stocked({ name: "Süt" }), 1, [cash(100)]);
  let isDown = false;
  show({
    answer: ((asked: string, input?: unknown) =>
      isDown && asked === "pos.return.preview"
        ? { ok: false, code: "DOWN", message: "İade okunamadı." }
        : shop.answer<unknown>(asked, input)) as Shop["answer"],
  });
  await press("link", "Kasa");
  await press("tab", /^Satışlar/u);
  fireEvent.click(await screen.findByText(sale.number));
  await settled();
  await choose("İade al");
  write(/^Süt/u, "1");
  await settled();
  fireEvent.click(screen.getByRole("radio", { name: /^Değişim/u }));
  isDown = true;
  await press("button", "Yeni satışa geç");
  await screen.findByText("İade okunamadı.");
  isDown = false;
  await press("button", "Yeniden dene");
  expect(screen.getByTestId("exchange")).toBeTruthy();
});
