// What is typed on a page filled from the data stands when its tab is left and seen again, also
// when the data changed meanwhile.
import { fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { onView, press, settled, show } from "../support/program";
import { openShop } from "../support/shop";
import { openCounter, tl } from "../support/till";

it("keeps a rule and a count that are half written", async () => {
  const shop = openCounter(openShop());
  const milk = shop.stocked({ name: "Süt" });
  show(shop);
  const box = (name: RegExp): HTMLInputElement =>
    onView(screen.getAllByLabelText<HTMLInputElement>(name))[0]!;
  const type = (name: RegExp, value: string): void => {
    box(name).focus();
    fireEvent.input(box(name), { target: { value } });
    fireEvent.blur(box(name));
  };

  await press("link", "Ürünler");
  await press("tab", "Kurallar");
  const [rule] = onView([
    ...document.querySelectorAll<HTMLInputElement>("main input[inputmode]"),
  ]);
  const label = new RegExp(`^${rule?.labels?.[0]?.textContent ?? "?"}`, "u");
  type(label, "77");
  await press("link", "Kasa");
  await press("button", "Gün sonu");
  await screen.findAllByLabelText(/^Sayılan tutar/u);
  type(/^Sayılan tutar/u, "1234");

  // Something is sold from another window while both wait behind.
  await press("link", "Kişiler");
  shop.sale(milk, 1, [{ method: "cash", amount: tl(100) }]);
  await press("button", "Gün sonu");
  await settled();
  expect(box(/^Sayılan tutar/u).value).toMatch(/^1\.?234/u);
  await press("button", "Ürünler");
  await settled();
  expect(box(label).value).toBe("77");
}, 60_000);
