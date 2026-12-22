// The host's sample is what the quality gates look at: it must load, and leave nothing behind.
import { describe, expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { openShop } from "../support/shop";
import { openCounter } from "../support/till";

/** What the menu's pages list; the sample has something for each. */
const LISTS = [
  "party.contact",
  "replenish.order",
  "pos.sale",
  "promotions.campaign",
  "repairs.job",
  "claims.claim",
  "claims.report",
  "claims.period",
  "claims.notice",
  "cooler.reading",
  "staff.employee",
  "stock.unit",
] as const;

describe("the sample shop", () => {
  it("fills every list and is taken out whole", () => {
    const shop = openCounter(openShop({ sector: { sample: SAMPLE } }));
    expect(shop.call<{ rows: number }>("sample.load").rows).toBeGreaterThan(20);
    expect(shop.call("dashboard.today")).toMatchObject({
      products: 23,
      critical: 3,
      labels: 8,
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
    ).toEqual(expect.arrayContaining(["2026-12-17", "2026-11-12"]));
    for (const list of LISTS)
      expect([list, shop.rows(list).length > 0]).toEqual([list, true]);
    // A phone in a report reads as it does on the screens.
    for (const [id, filters] of [
      ["party.debtors", { as_of: "2026-12-22" }],
      ["claims.deposits", {}],
    ] as const)
      expect(
        shop
          .call<{ rows: { values: { phone: string } }[] }>(
            "dashboard.report.page",
            { id, request: { filters, limit: 50, grouping: null } }
          )
          .rows.map(({ values }) => values.phone)
      ).toContain("0535 555 06 06");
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
    for (const list of LISTS)
      expect([list, shop.rows(list)]).toEqual([list, []]);
    expect(shop.held("Kasa")).toBe(0);
    // The file is as new: the same sample goes in again.
    shop.call("sample.load");
    expect(shop.rows("catalog.product")).toHaveLength(23);
  });
});
