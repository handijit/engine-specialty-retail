// S18: how fast a shop with 50.000 products, ten boxes and forty slip lines to each of them answers.
// It takes minutes and gigabytes, so it runs only when asked for: `SCALE=50000 npx vitest run __tests__/scale.test.ts --silent=false`.
import { REPORTS } from "@handijitcom/engine-specialty-retail";
import { describe, expect, it } from "vitest";

import { invoiceXml } from "./support/invoice";
import { openPharmacy } from "./support/pharmacy";
import type { Row } from "./support/shop";
import { ONE } from "./support/shop";
import { cash } from "./support/till";
import { fillVolume } from "./support/volume";

const COUNT = Number(process.env["SCALE"] ?? 0);
/** The measurements to take, by a part of their names: `SCALE_ONLY="sales list|search box"`. */
const ONLY = new RegExp(process.env["SCALE_ONLY"] ?? "");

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
      .map((filter) => [
        filter.key,
        filter.type === "choice"
          ? filter.default
          : filter.type === "dateRange"
            ? { from: "2026-12-01", to: "2026-12-22" }
            : filter.type === "date"
              ? "2026-12-22"
              : 60,
      ])
  );
const barcodeOf = (index: number): string => {
  const body = `868${String(index).padStart(9, "0")}`;
  const sum = [...body].reduce(
    (total, digit, at) => total + Number(digit) * (at % 2 === 0 ? 1 : 3),
    0
  );
  return `${body}${String((10 - (sum % 10)) % 10)}`;
};

describe.skipIf(COUNT === 0)("a shop with many products", () => {
  it("answers in time", { timeout: 60 * 60_000 }, () => {
    const shop = openPharmacy();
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

    // One sale and one box by the engine itself, which the volume is copied from.
    shop.sale({ id: ids[1] as string } as Row, 1, [cash(1_000)]);
    shop.receive("8690000000012", ["ILK"]);
    // And one customer in debt.
    shop.sale(
      { id: ids[1] as string } as Row,
      1,
      [{ method: "account", amount: 10_000 }],
      {
        customer: shop.save("party.contact", { name: "Ayşe", kind: "customer" })
          .id,
      }
    );
    // The invoice of that sale, and one order.
    const invoice = shop.call<Row>("billing.invoice.draft", {
      sale: shop.rows("pos.sale")[0]?.id,
    });
    shop.call("billing.invoice.issue", {
      invoice: invoice.id,
      version: invoice.version,
    });
    const {
      orders: [ordered],
    } = shop.call<{ orders: string[] }>("replenish.createOrders", {
      rows: [
        {
          product: ids[1],
          supplier: shop.supplier().id,
          quantity: 10 * ONE,
          unitPrice: 60 * ONE,
        },
      ],
    });
    const { id: order, version } = shop.call<Row>(
      "replenish.order:get",
      ordered
    );
    shop.call("replenish.order.finalize", { id: order, version });
    // And one prescription, whose answer is taken back on a later day for every tenth copy.
    shop.receive("8690000000029", ["RECETE"]);
    shop.given("RECETE");
    for (let n = 0; n < COUNT / 100; n += 1)
      shop.product({
        name: `İlaç kutusu ${String(n)}`,
        tracking: "box",
        medicine: true,
        controlled: n % 10 === 0,
      });
    fillVolume({
      directory: shop.directory,
      sales: COUNT * 4,
      lines: 10,
      boxes: COUNT * 10,
      debts: COUNT / 2.5,
      claims: COUNT * 2,
      invoices: COUNT * 1.2,
      orders: COUNT / 8,
    });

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
      if (!ONLY.test(name)) return;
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
    time("cold start", 3_000, () => shop.restart(), 3);
    time("sale of three lines", 1_000, (turn) => {
      for (const step of [1, 2, 3])
        shop.add({ id: ids[at(turn) - (at(turn) % 20) + step] } as Row, 1);
      const { total } = shop.cart();
      shop.complete([{ method: "cash", amount: total }]);
    });
    // The till's own answers: a barcode read into the basket and a product picked, a dated one too.
    for (const [kind, first] of [
      ["plain", 1],
      ["dated", 0],
    ] as const) {
      const row = (turn: number): number => at(turn) - (at(turn) % 20) + first;
      time(`till scan, ${kind}`, 150, (turn) =>
        shop.call("pos.cart.scan", {
          cart: shop.cart().id,
          text: barcodeOf(row(turn)),
        })
      );
      time(`till add, ${kind}`, 150, (turn) =>
        shop.add({ id: ids[row(turn + 10)] } as Row, 1)
      );
    }
    const readDay = () =>
      shop.call<{
        tills: {
          summary: { expected: number; session: { id: string } };
          comparisons: { label: string; expected: number }[];
        }[];
      }>("treasury.session.read");
    time("day end, opened", 1_000, readDay);
    let closed = "";
    time("day end, closed", 1_000, () => {
      closed = shop.call<{ id: string }>("treasury.session.close", {
        counts: readDay().tills.map(({ comparisons, summary }) => ({
          sessionId: summary.session.id,
          counted: summary.expected,
          comparisons: comparisons.map((row) => ({
            ...row,
            reported: row.expected,
          })),
        })),
      }).id;
    });
    time("day end's paper", 1_000, () =>
      shop.call("outputs.render", { output: "cash-close", record: closed })
    );
    time("day ends", 1_000, () => shop.call("treasury.day.list", {}));
    // Every filter the lists of invoices and orders have, and the words typed over them.
    const debtor = shop.rows("party.contact", { search: "borclu 7" })[0]?.id;
    for (const [list, ways] of [
      [
        "billing.invoice",
        {
          "every one": {},
          searched: { search: "h4567" },
          drafts: { filters: { status: ["draft"] } },
          issued: { filters: { status: ["final"] } },
          cancelled: { filters: { status: ["cancelled"] } },
          "of a month": {
            filters: { date: { from: "2026-12-01", to: "2026-12-22" } },
          },
          "of a kind": { filters: { type: ["sales_return"] } },
          "without an e-document": { filters: { "no-e-document": true } },
          "of a person": { filters: { contact: [debtor] } },
        },
      ],
      [
        "replenish.order",
        {
          "every one": {},
          searched: { search: "h4567" },
          drafts: { filters: { status: ["draft"] } },
          given: { filters: { status: ["final"] } },
          "come in part": { filters: { status: ["partial"] } },
          "every one, one row": { limit: 1 },
        },
      ],
    ] as const)
      for (const [way, query] of Object.entries(ways))
        time(
          `list ${list}, ${way}`,
          1_000,
          () => shop.rows(list, { limit: 50, ...query }),
          3
        );
    time("sales list", 1_000, () => shop.rows("pos.sale"));
    time("sales list, searched", 1_000, (turn) =>
      shop.rows("pos.sale", { search: `h${String(at(turn))}` })
    );
    for (const list of [
      "catalog.group",
      "labels.queue",
      "purchase.receiving",
      "treasury.account",
      "party.contact",
    ])
      time(`list ${list}`, 1_000, () => shop.rows(list));
    time("a till's movements", 1_000, () =>
      shop.call("treasury.movements", { limit: 50 })
    );
    time("a product's movements", 1_000, (turn) =>
      shop.call("stock.item.movements", { product: ids[at(turn)] })
    );
    time("Bugün", 1_000, () => shop.call("dashboard.today"));
    time("expiry list", 1_000, () => shop.call("expiry.list", {}));
    time("order suggestion", 1_000, () => shop.call("replenish.suggest", {}));
    // As it opens, and as a plain list.
    for (const { filters = [], id, title } of REPORTS)
      for (const plain of [{}, { grouping: null }])
        time(
          `report ${title}${"grouping" in plain ? ", plain" : ""}`,
          1_000,
          () =>
            shop.call("dashboard.report.page", {
              id,
              request: { filters: required(filters), limit: 50, ...plain },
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
    // Written a slice at a time: no call may keep the others waiting for long.
    type Run = { readonly id: string; readonly isFinished: boolean };
    let run = { id: "", isFinished: false };
    const step = (first: string, input: object) => (turn: number) => {
      run =
        turn === 0
          ? shop.call<Run>(first, input)
          : run.isFinished
            ? run
            : shop.call<Run>("pricing.bulkChange.continue");
    };
    const slices = Math.ceil(COUNT / 4 / 250) + 1;
    time(
      "a slice of a bulk change",
      1_000,
      step("pricing.bulkChange", {
        groups: groups.slice(0, 10),
        change: { kind: "percent", percent: 1_000 },
      }),
      slices
    );
    expect(run.isFinished).toBe(ONLY.test("a slice of a bulk change"));
    time(
      "a slice of its undo",
      1_000,
      step("pricing.bulkChange.undo", { id: run.id }),
      slices
    );
    expect(run.isFinished).toBe(ONLY.test("a slice of its undo"));
    process.stdout.write(`${JSON.stringify(taken, null, 2)}\n`);
    expect(over).toEqual([]);
  });
});
