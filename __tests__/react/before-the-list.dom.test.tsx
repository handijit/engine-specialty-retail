// A button that works with a list waits for it: pressed before the answer it would write from
// nothing, or from the list asked for before.
import { DAILY_PRICES } from "@handijitcom/engine-specialty-retail";
import { act, fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { CODES, openPharmacy } from "../support/pharmacy";
import { press, settled, show } from "../support/program";
import { ONE, openShop } from "../support/shop";
import type { Shop } from "../support/shop";
import { cash } from "../support/till";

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
const isOpen = (name: string): boolean => {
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
  await screen.findByText("Süt");
  expect(isOpen("Fiyatları değiştir")).toBe(true);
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
  await program.letGo();
  expect(screen.queryByText(/4\.321,00/u)).toBeNull();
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
