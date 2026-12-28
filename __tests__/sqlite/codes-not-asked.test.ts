import { describe, expect, it } from "vitest";

import { openShop } from "../support/shop";

/** A code a shopkeeper has no use for is not on the form: the engine numbers the record itself. */
describe("a record saved without a code", () => {
  it.each([
    ["stock.warehouse", { kind: "warehouse" }],
    ["pricing.rule", { kind: "fixed" }],
    [
      "promotions.restriction",
      {
        kind: "time_window",
        scope: "flag",
        flag: "alcohol",
        time_from: "22:00",
        time_to: "06:00",
        message: "Bu saatte satılmaz.",
      },
    ],
  ])("%s takes the first free number and keeps it", (channel, values) => {
    const shop = openShop();
    const first = shop.save(channel, { ...values, name: "Birinci" });
    const second = shop.save(channel, { ...values, name: "İkinci" });
    expect(first["code"]).not.toBe("");
    expect(second["code"]).not.toBe(first["code"]);

    const renamed = shop.save(channel, { name: "Yeni ad" }, first);
    expect(renamed["code"]).toBe(first["code"]);
  });
});
