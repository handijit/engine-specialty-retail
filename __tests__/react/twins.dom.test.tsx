// The same name and number again: the program asks, and a yes opens the second card.
import { fireEvent, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { press, settled, show } from "../support/program";
import { openShop } from "../support/shop";

it("asks before a second card of the same person, and writes it on a yes", async () => {
  const shop = openShop();
  shop.save("party.contact", {
    name: "Ayşe Kara",
    phone: "05321112233",
    kind: "customer",
  });
  show(shop);
  await press("link", "Kişiler");
  await press("tab", /^Müşteriler/u);
  await press("button", /^Yeni müşteri/u);
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByRole("textbox", { name: /^Ad/u }), {
    target: { value: "Ayse Kara" },
  });
  fireEvent.change(dialog.getByRole("textbox", { name: /^Telefon/u }), {
    target: { value: "05321112233" },
  });
  fireEvent.click(dialog.getByRole("button", { name: "Kaydet" }));
  await settled();
  await press("button", "Evet, yine de");
  expect(shop.rows("party.contact", { search: "kara" })).toHaveLength(2);
}, 60_000);
