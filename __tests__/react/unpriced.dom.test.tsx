// Goods without a price say so on the screens that buy them; 0,00 TL is a price.
import { fireEvent, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { onView, press, settled, show } from "../support/program";
import { ONE, openShop } from "../support/shop";

const rowOf = (name: string): HTMLElement =>
  onView(screen.getAllByText(name))[0]?.closest(
    "[role=row], tr"
  ) as HTMLElement;

it("shows a suggested product without a price as one, in its total and its order too", async () => {
  const shop = openShop();
  shop.product({ name: "Süt", critical: ONE, purchase_price: 24 * ONE });
  shop.product({ name: "Çay", critical: ONE });
  const supplier = shop.supplier();
  const { rows } = shop.call<{ rows: { product: string }[] }>(
    "replenish.suggest",
    {}
  );
  show(shop);
  await press("link", "Sipariş önerisi");
  await screen.findByText("Çay");
  // Nobody has given its price.
  expect(within(rowOf("Çay")).getAllByText("–")).toHaveLength(1);
  expect(rowOf("Çay").textContent).not.toContain("0,00");
  expect(
    screen.getByText("2 ürün, 40,00 TL (KDV hariç), 1 ürünün fiyatı yok")
  ).toBeTruthy();

  shop.call("replenish.createOrders", {
    rows: rows.map(({ product }) => ({
      product,
      supplier: supplier.id,
      quantity: ONE,
    })),
  });
  await press("tab", /^Siparişler/u);
  fireEvent.click(await screen.findByText(/24,00 TL · 1 ürünün fiyatı yok/u));
  await settled();
  expect(await screen.findByTestId("order")).toBeTruthy();
  expect(rowOf("Çay").textContent).not.toContain("0,00");
  expect(
    onView(screen.getAllByText(/24,00 TL · 1 ürünün fiyatı yok/u))
  ).toHaveLength(1);
});
