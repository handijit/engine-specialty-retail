// The host's sample is what the quality gates look at: it must load, and leave nothing behind.
import { describe, expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { openShop } from "../support/shop";

describe("the sample shop", () => {
  it("fills every list and is taken out whole", () => {
    const shop = openShop({ sector: { sample: SAMPLE } });
    expect(shop.call<{ rows: number }>("sample.load").rows).toBeGreaterThan(20);
    expect(shop.call("dashboard.today")).toMatchObject({
      products: 17,
      critical: 3,
      labels: 5,
      expired: 1,
      shortages: 1,
      receivings: [{ supplier: "Ova Süt Dağıtım" }],
      counts: [{ status: "open" }],
      returnLists: [{ status: "draft" }],
    });
    const [tea] = shop.rows("catalog.product", { search: "Çay" });
    expect(
      shop
        .call<{
          rows: { date: string }[];
        }>("stock.item.movements", { product: tea?.id })
        .rows.map(({ date }) => date)
    ).toEqual(["2026-12-17", "2026-11-12"]);
    shop.call("sample.clear");
    expect(shop.call("dashboard.today")).toMatchObject({
      products: 0,
      critical: 0,
      labels: 0,
      expiring: 0,
      shortages: 0,
      receivings: [],
      counts: [],
      returnLists: [],
    });
    expect(shop.rows("party.contact")).toEqual([]);
    expect(shop.rows("replenish.order")).toEqual([]);
    // The file is as new: the same sample goes in again.
    shop.call("sample.load");
    expect(shop.rows("catalog.product")).toHaveLength(17);
  });
});
