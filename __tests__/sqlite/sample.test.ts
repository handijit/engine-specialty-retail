// The host's sample is what the quality gates look at: it must load, and leave nothing behind.
import {
  defineRetailProgram,
  MODULE_LIST,
  ALL_RECORDS,
} from "@handijitcom/engine-specialty-retail";
import { describe, expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { openShop } from "../support/shop";
import type { Row } from "../support/shop";
import { cash, openCounter, tl } from "../support/till";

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

  it("says why it stays while a sale of the user's own stands on it", () => {
    const shop = openCounter(openShop({ sector: { sample: SAMPLE } }));
    shop.call("sample.load");
    const [tea] = shop.rows("catalog.product", { search: "Çay" }) as [Row];
    const price = tea["sale_price"] as number;
    const own = shop.sale(tea, 1, [cash(price / 10_000)]);
    const { code, message } = shop.refused("sample.clear");
    expect(code).toBe("CONFLICT");
    expect(message).not.toContain("constraint");
    expect(message.length).toBeGreaterThan(20);
    expect(
      shop.rows("pos.sale").filter(({ number }) => number === own.number)
    ).toHaveLength(1);
  });

  it("a copy of any of its records is written or refused in a sentence", () => {
    const shop = openCounter(openShop({ sector: { sample: SAMPLE } }));
    shop.call("sample.load");
    const raw: string[] = [];
    let copied = 0;
    for (const { channel, fields } of ALL_RECORDS) {
      if (channel === undefined) continue;
      for (const row of shop.rows(channel, { limit: 30 })) {
        const values = Object.fromEntries(
          Object.entries(fields)
            .filter(([, field]) => !("readOnly" in field && field.readOnly))
            .map(([name]) => [name, row[name]])
        );
        // A refusal is an answer; what the database says itself is thrown.
        try {
          shop.answer(`${channel}:save`, values);
          copied += 1;
        } catch (error) {
          raw.push(`${channel}: ${(error as Error).message}`);
        }
      }
    }
    expect([...new Set(raw)]).toEqual([]);
    expect(copied).toBeGreaterThan(40);
    const [{ code, gross, net, product }] = shop.rows("stock.unit") as [Row];
    const { fields: given, message } = shop.refused("stock.unit:save", {
      code,
      gross,
      net,
      product,
    });
    expect(message).toContain("kodu başka bir kayıtta kullanılıyor.");
    expect(given).toMatchObject([{ field: "code" }]);
  });

  describe("with the user's own till open", () => {
    /** The user's own sale of the day, for cash; it opens the till when none is open. */
    const sell = (shop: ReturnType<typeof openCounter>, name: string) =>
      shop.sale(shop.stocked({ name }), 1, [cash(100)]);
    /** What the lira till's running day began with, and what is in it. */
    const till = (shop: ReturnType<typeof openCounter>) => {
      const { tills } = shop.call<{
        tills: {
          name: string;
          summary: {
            expected: number;
            session: { id: string; openingCount: number };
          };
        }[];
      }>("treasury.session.read");
      return tills.map(({ summary: { expected, session } }) => [
        session.openingCount,
        expected,
      ]);
    };

    it("loads over the user's day, and goes without touching it", () => {
      const shop = openCounter(openShop({ sector: { sample: SAMPLE } }));
      const own = sell(shop, "Benim çayım");
      shop.call("sample.load");
      shop.call("sample.clear");
      expect(shop.rows("pos.sale")).toMatchObject([{ number: own.number }]);
      expect(shop.rows("catalog.product")).toHaveLength(1);
      expect(till(shop)).toEqual([[0, tl(100)]]);
      sell(shop, "İkinci çayım");
      expect(shop.rows("pos.sale")).toHaveLength(2);
    });

    it("goes when the user sold and took cash beside it", () => {
      const shop = openCounter(openShop({ sector: { sample: SAMPLE } }));
      shop.call("sample.load");
      const own = sell(shop, "Benim çayım");
      shop.call("sample.clear");
      expect(shop.rows("pos.sale")).toMatchObject([{ number: own.number }]);
      expect(till(shop)).toEqual([[0, tl(100)]]);
      sell(shop, "İkinci çayım");
      expect(till(shop)).toEqual([[0, tl(200)]]);
    });

    it("keeps a day's end the user counted with the sample in it", () => {
      const shop = openCounter(openShop({ sector: { sample: SAMPLE } }));
      shop.call("sample.load");
      sell(shop, "Benim çayım");
      const { tills } = shop.call<{
        tills: { summary: { expected: number; session: { id: string } } }[];
      }>("treasury.session.read");
      const counts = tills.map(({ summary: { expected, session } }) => ({
        sessionId: session.id,
        counted: expected,
      }));
      shop.call("treasury.session.close", { counts });
      const days = () =>
        shop.call<{ rows: Row[] }>("treasury.day.list", {}).rows;
      const [counted] = days();
      shop.call("sample.clear");
      // The day stays as it was counted, the gold till in it too; the next one begins with the
      // user's own money.
      expect(days()).toEqual([counted]);
      expect(till(shop)).toEqual([
        [tl(100), tl(100)],
        [0, 0],
      ]);
    });
  });
});
