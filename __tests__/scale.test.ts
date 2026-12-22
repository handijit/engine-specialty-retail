// How fast a shop with 50.000 products answers (engine doc section 11). It takes minutes, so it
// runs only when asked for: `SCALE=50000 npx vitest run __tests__/scale.test.ts --silent=false`.
import { REPORTS } from "@handijitcom/engine-specialty-retail";
import { describe, expect, it } from "vitest";

import { invoiceXml } from "./support/invoice";
import { ONE, openShop } from "./support/shop";

const COUNT = Number(process.env["SCALE"] ?? 0);

const WORDS = [
  "Bisküvi",
  "Çikolata",
  "Deterjan",
  "Makarna",
  "Peynir",
  "Zeytin",
];
/** What a report cannot be opened without. */
const required = (
  filters: NonNullable<(typeof REPORTS)[number]["filters"]>
): object =>
  Object.fromEntries(
    filters
      .filter((filter) => filter.required)
      .map(({ key, type }) => [
        key,
        type === "dateRange"
          ? { from: "2026-12-01", to: "2026-12-22" }
          : type === "date"
            ? "2026-12-22"
            : 60,
      ])
  );
const barcodeOf = (index: number): string => {
  const body = `869${String(index).padStart(9, "0")}`;
  const sum = [...body].reduce(
    (total, digit, at) => total + Number(digit) * (at % 2 === 0 ? 1 : 3),
    0
  );
  return `${body}${String((10 - (sum % 10)) % 10)}`;
};

describe.skipIf(COUNT === 0)("a shop with many products", () => {
  it("answers in time", { timeout: 60 * 60_000 }, () => {
    const shop = openShop();
    const groups = Array.from({ length: 40 }, (_, at) =>
      shop.group(`Grup ${String(at)}`)
    );
    const ids = Array.from(
      { length: COUNT },
      (_, at) =>
        shop.product({
          code: `K${String(at)}`,
          name: `${WORDS[at % WORDS.length] as string} ${String(at)}`,
          group: groups[at % groups.length],
          barcode: barcodeOf(at),
          purchase_price: 60 * ONE,
          critical: at % 10 === 0 ? 20 * ONE : null,
          tracking: at % 20 === 0 ? "lot" : "none",
          ...(at % 20 === 0 ? {} : { opening_stock: ((at % 50) + 1) * ONE }),
        }).id
    );
    for (let at = 0; at < COUNT; at += 20)
      shop.call("stock.enter", {
        product: ids[at],
        quantity: 5 * ONE,
        lot: `L${String(at)}`,
        expires_on: at % 40 === 0 ? "2027-01-05" : "2027-09-01",
      });
    const receiving = shop.call<{ id: string }>("purchase.receiving.start", {
      source: "xml",
      createSupplier: true,
      xml: invoiceXml(
        Array.from({ length: 100 }, (_, at) => ({
          name: `Kalem ${String(at)}`,
          quantity: 5,
          price: 60,
          gtin: barcodeOf(at * 7 + 1),
        }))
      ),
    }).id;

    const taken: Record<string, number> = {};
    const over: string[] = [];
    /**
     * The middle one of ten answers, in ms of the processor's own time: the engine answers on one
     * thread, and what other programs of the computer take is not its slowness.
     */
    const time = (
      name: string,
      limit: number,
      ask: (turn: number) => unknown,
      turns = 10
    ): void => {
      const times = Array.from({ length: turns }, (_, turn) => {
        const start = process.threadCpuUsage();
        ask(turn);
        const { system, user } = process.threadCpuUsage(start);
        return (system + user) / 1_000;
      });
      taken[name] =
        Math.round(
          (times.toSorted((a, b) => a - b)[turns >> 1] as number) * 10
        ) / 10;
      if (taken[name] > limit) over.push(`${name}: ${String(taken[name])} ms`);
    };
    const at = (turn: number): number => ((turn + 1) * 4_567) % COUNT;
    time("scan", 150, (turn) =>
      shop.call("catalog.scan.resolve", { code: barcodeOf(at(turn)) })
    );
    time("search box", 150, (turn) =>
      shop.call("shell.search", { text: `peynir ${String(turn)}` })
    );
    time("product list", 150, () => shop.rows("catalog.product"));
    time("product list, searched", 150, (turn) =>
      shop.rows("catalog.product", { search: `zeytin ${String(turn)}` })
    );
    time("quote, one line", 10, (turn) =>
      shop.call("pricing.quote", {
        product: ids[at(turn)],
      })
    );
    time("receiving scan", 100, (turn) =>
      shop.call("purchase.receiving.scan", {
        id: receiving,
        code: barcodeOf(turn * 7 + 1),
      })
    );
    // Rows of a supplier's price list: a tenth of them with a code of their own.
    time(
      "import of 1.000 products",
      5_000,
      () =>
        shop.answer("catalog.product:import-commit", {
          fileName: "liste.xlsx",
          rows: Array.from({ length: 1_000 }, (_, row) => [
            `Yeni ürün ${String(row)}`,
            `Grup ${String(row % groups.length)}`,
            "24",
            "42,50",
            row % 10 === 0 ? `T${String(row)}` : "",
          ]),
          mapping: {
            name: 0,
            group: 1,
            opening_stock: 2,
            sale_price: 3,
            code: 4,
          },
        }),
      1
    );
    time("Bugün", 1_000, () => shop.call("dashboard.today"));
    time("expiry list", 1_000, () => shop.call("expiry.list", {}));
    time("order suggestion", 1_000, () => shop.call("replenish.suggest", {}));
    for (const { filters = [], id, title } of REPORTS)
      time(`report ${title}`, 1_000, () =>
        shop.call("dashboard.report.page", {
          id,
          request: { filters: required(filters), limit: 50 },
        })
      );
    time(
      "bulk change preview",
      3_000,
      () =>
        shop.call("pricing.bulkChange.preview", {
          groups: groups.slice(0, 10),
          change: { kind: "percent", percent: 1_000 },
        }),
      3
    );
    time(
      "bulk change of a quarter",
      30_000,
      () =>
        shop.call("pricing.bulkChange", {
          groups: groups.slice(0, 10),
          change: { kind: "percent", percent: 1_000 },
        }),
      1
    );
    time("bulk change undone", 30_000, () => shop.call("core.undo"), 1);
    process.stdout.write(`${JSON.stringify(taken, null, 2)}\n`);
    expect(over).toEqual([]);
  });
});
