import { watchScans } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

import { openPharmacy } from "../support/pharmacy";
import { ONE } from "../support/shop";
import type { Row } from "../support/shop";
import { cash } from "../support/till";

/** The tables a shop of some years has a hundred thousand rows in. */
const GROWING = [
  "commercialdocument_document",
  "commercialdocument_line",
  "party_allocation",
  "party_movement",
  "party_open_item",
  "pos_cart",
  "pos_cart_line",
  "pos_payment",
  "product_barcode",
  "product_price",
  "product_product",
  "product_variant",
  "retail_claim",
  "retail_claim_line",
  "retail_cooler_reading",
  "retail_label_queue",
  "retail_receiving",
  "retail_receiving_scan",
  "stock_movement",
  "treasury_movement",
];

it("reads no growing table whole in a day's work", () => {
  const shop = openPharmacy();
  const watch = watchScans(shop.engine.data.db, GROWING);
  const { id: customer } = shop.patient;
  const tea = shop.stocked({ name: "Çay", barcode: "8690000000999" });

  const sale = shop.sale(tea, 2, [cash(200)], { customer });
  shop.call("pos.sale.detail", { sale: sale.id });
  shop.giveBack(sale, [1]);
  shop.receive("8690000000029", ["S1", "S2"]);
  shop.given("S1");

  const { orders } = shop.call<{ orders: [string] }>("replenish.createOrders", {
    rows: [{ product: tea.id, supplier: shop.depot.id, quantity: 4 * ONE }],
  });
  const { version } = shop.call<Row>("replenish.order:get", orders[0]);
  shop.call("replenish.order.finalize", { id: orders[0], version });
  const receiving = shop.call<Row>("purchase.receiving.start", {
    source: "manual",
    supplier: shop.depot.id,
    order: orders[0],
    number: "A-1",
  });
  shop.call("purchase.receiving.fill", { id: receiving.id });
  shop.call("purchase.receiving.post", {
    id: receiving.id,
    version: receiving.version,
  });

  shop.call("dashboard.today");
  shop.call("catalog.scan.resolve", { code: "8690000000999" });
  shop.rows("catalog.product", { search: "çay" });
  shop.rows("party.contact", { search: "elif" });
  shop.call("party.sales", { contact: customer });
  shop.call("purchase.documents", { supplier: shop.depot.id });
  for (const channel of [
    "labels.queue",
    "claims.claim",
    "cooler.reading",
    "purchase.receiving",
  ])
    shop.rows(channel);

  expect(watch.findings()).toEqual([]);
});
