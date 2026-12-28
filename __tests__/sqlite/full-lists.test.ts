// A list tells its sale without opening it, and a discount reads the same on screen and on paper.
import { expect, it } from "vitest";

import { discountRows } from "@handijitcom/engine-specialty-retail";

import { openCounter, tl } from "../support/till";

const open = () => {
  const shop = openCounter();
  const ayse = shop.save("party.contact", {
    name: "Ayşe Kara",
    kind: "customer",
    phone: "0532 111 22 33",
  });
  const give = (discount: object | null) => {
    const { id, version } = shop.cart();
    return shop.call<Parameters<typeof discountRows>[0]>("pos.cart.discount", {
      cart: id,
      version,
      discount,
    });
  };
  return { ayse, give, shop };
};

it("of sales and of customers says the goods, the money and the phone", () => {
  const { ayse, shop } = open();
  shop.sale(
    shop.stocked({ name: "Çay" }),
    2,
    [
      { method: "cash", amount: tl(50) },
      { method: "account", amount: tl(150) },
    ],
    { customer: ayse.id }
  );
  expect(shop.rows("pos.sale")).toMatchObject([
    { contents: "Çay", phone: "+905321112233", paid: tl(50) },
  ]);
  expect(
    shop.rows("party.contact").find(({ id }) => id === ayse.id)
  ).toMatchObject({ last_work: "Çay", last_total: tl(200) });
});

it("writes a share as İskonto (%10) between the subtotal and the total", () => {
  const { give, shop } = open();
  shop.add(shop.stocked({ name: "Çay" }), 2);
  expect(discountRows(give({ rate: 1_000 }))).toEqual([
    { label: "Ara toplam", amount: tl(200) },
    { label: "İskonto (%10)", amount: tl(-20) },
  ]);
  // Another line, and the share is of both.
  shop.add(shop.stocked({ name: "Süt" }), 1);
  expect(shop.cart().total).toBe(tl(270));
  const { id } = shop.complete([{ method: "cash", amount: tl(270) }]);
  const { html } = shop.call<{ html: string }>("outputs.render", {
    output: "sale-slip",
    record: id,
  });
  expect(html).toContain("Ara toplam");
  expect(html).toContain("İskonto (%10)");
});

it("writes an amount as İskonto, and nothing where none was given", () => {
  const { give, shop } = open();
  shop.add(shop.stocked({ name: "Çay" }), 2);
  expect(discountRows(give({ amount: tl(15) }))).toMatchObject([
    { label: "Ara toplam" },
    { label: "İskonto", amount: tl(-15) },
  ]);
  expect(discountRows(give(null))).toEqual([]);
});
