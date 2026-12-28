import { BAR_FIGURES } from "@handijitcom/engine-specialty-retail";

import { expect, it } from "vitest";

import { PROGRAM } from "../../host/program";
import { SAMPLE } from "../../host/sample";
import { openShop } from "../support/shop";
import type { Shop } from "../support/shop";
import { cash, openCounter, tl } from "../support/till";

type Line = Readonly<Record<string, unknown>>;
type List = readonly [
  channel: string,
  query: object,
  of: (row: Line) => number,
];

const every = (shop: Shop, channel: string, query: object): readonly Line[] => {
  const { rows } = shop.call<{ rows: readonly Line[] }>(channel, query);
  return rows;
};
const lira = (row: Line): number =>
  row["currency"] === "TRY" ? (row["balance"] as number) : 0;
const balance = (row: Line): number => row["balance"] as number;
const one = (): number => 1;

/** What each figure's list shows, by the operation and the filter its screen asks with. */
const LISTS: Readonly<Record<(typeof BAR_FIGURES)[number], List>> = {
  "sold-today": [
    "pos.sales.today",
    { limit: 200 },
    (row) => row["total"] as number,
  ],
  cash: [
    "treasury.account:list",
    { limit: 200 },
    (row) => (row["kind"] === "cash" ? lira(row) : 0),
  ],
  bank: [
    "treasury.account:list",
    { limit: 200 },
    (row) => (row["kind"] === "bank" ? lira(row) : 0),
  ],
  receivable: [
    "party.contact:list",
    { limit: 200, filters: { kind: ["customer", "patient"], debtor: true } },
    balance,
  ],
  institutions: [
    "party.contact:list",
    { limit: 200, filters: { kind: ["institution"] } },
    balance,
  ],
  payable: [
    "party.contact:list",
    {
      limit: 200,
      filters: { kind: ["supplier", "wholesaler", "workshop"] },
    },
    (row) => Math.max(-balance(row), 0),
  ],
  critical: [
    "catalog.product:list",
    { limit: 200, filters: { critical: true } },
    one,
  ],
  expiring: ["expiry.list", {}, one],
};

it("shows for each figure of the bottom bar the total of the list it opens", () => {
  const shop = openCounter(
    openShop({
      sector: { sample: SAMPLE },
      program: {
        ...PROGRAM,
        bar: BAR_FIGURES.map((id) => ({ id, label: id })),
      },
    })
  );
  shop.call("sample.load");
  const tea = shop.stocked({ name: "Çay" }, 10);
  shop.sale(tea, 2, [cash(200)]);

  const bar = shop.call<Record<string, number>>("dashboard.bar");
  for (const id of BAR_FIGURES) {
    const [channel, query, of] = LISTS[id];
    const total = every(shop, channel, query).reduce(
      (sum, row) => sum + of(row),
      0
    );
    expect([id, bar[id]]).toEqual([id, total]);
  }
  expect(bar["sold-today"]).toBe(
    shop.call<{ sold: number }>("dashboard.today").sold
  );
  expect(bar["sold-today"]).toBeGreaterThanOrEqual(tl(200));
  for (const id of [
    "cash",
    "receivable",
    "institutions",
    "payable",
    "critical",
    "expiring",
  ])
    expect([id, (bar[id] as number) > 0]).toEqual([id, true]);
});
