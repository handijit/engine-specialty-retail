// The host's sample is what the quality gates look at: it must load, and leave nothing behind.
import {
  defineRetailProgram,
  MODULE_LIST,
} from "@handijitcom/engine-specialty-retail";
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
    // Bugün has its reminder at the first look.
    expect(shop.call("messaging.reminders.list", {})).toMatchObject([
      { kind: "document-expiry", name: "Elif Kara" },
    ]);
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

  it("has its reminders at once, and leaves none behind, not even a later night's", () => {
    let at = Date.parse("2026-12-22T09:00:00.000Z");
    const shop = openShop({
      now: () => at,
      sector: {
        sample: (call) => {
          const { id } = call<{ row: { id: string } }>("party.contact:save", {
            name: "Elif Kara",
            kind: "customer",
          }).row;
          for (const [report_no, ends_on, substances] of [
            ["R1", "2026-12-25", "Metformin"],
            ["R2", "2027-03-01", "Ramipril"],
          ])
            call("claims.report:save", {
              patient: id,
              report_no,
              ends_on,
              substances,
            });
        },
      },
    });
    const days = () =>
      shop
        .call<{ day: string }[]>("messaging.reminders.list", {})
        .map(({ day }) => day);
    shop.call("sample.load");
    expect(days()).toEqual(["2026-12-25"]);
    at = Date.parse("2027-02-27T09:00:00.000Z");
    shop.call("messaging.reminders.scan");
    expect(days()).toContain("2027-03-01");
    shop.call("sample.clear");
    expect(days()).toEqual([]);
  });

  it("loads and goes where the program writes to nobody", () => {
    const shop = openShop({
      program: defineRetailProgram({
        id: "sessiz",
        name: "Sessiz",
        glyph: "program-frame",
        modules: MODULE_LIST.filter((module) => module !== "messaging"),
      }),
      sector: {
        sample: (call) => {
          call("party.contact:save", { name: "Elif Kara", kind: "customer" });
        },
      },
    });
    shop.call("sample.load");
    expect(shop.rows("party.contact")).toHaveLength(1);
    shop.call("sample.clear");
    expect(shop.rows("party.contact")).toEqual([]);
  });
});
