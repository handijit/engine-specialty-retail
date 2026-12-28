// A page whose read is refused never opens: the data process answers each read the records' pages
// wait for, over the sample, and again once everything that can be cancelled or taken back is.
import { ALL_RECORDS } from "@handijitcom/engine-specialty-retail";
import { expect, test } from "vitest";

import { SAMPLE } from "../host/sample";
import { openShop } from "./support/shop";
import type { Row } from "./support/shop";
import { cash, openCounter } from "./support/till";

/** What the page of a record and its tabs read, with the name the record is asked by. */
const PAGES = [
  ["pos.sale", "pos.sale.detail", "sale"],
  ["pos.sale", "billing.invoice.of", "sale"],
  ["billing.invoice", "billing.invoice.detail", "invoice"],
  ["claims.claim", "claims.claim.detail", "claim"],
  ["claims.period", "claims.period.detail", "period"],
  ["claims.notice", "claims.notice.boxes", "notice"],
  ["repairs.job", "repairs.detail", "job"],
  ["count.session", "count.session.diff", "session"],
  ["count.session", "count.entry.last", "session"],
  ["purchase.receiving", "purchase.receiving.compare", "id"],
  ["purchase.receiving", "purchase.receiving.scans", "id"],
  ["replenish.order", "replenish.order.lines", "id"],
  ["expiry.return-list", "expiry.returnList.lines", "list"],
  ["promotions.campaign", "promotions.result", "campaign"],
  ["party.contact", "party.account.state", "contact"],
  ["party.contact", "party.account.statement", "contact"],
  ["party.contact", "party.duplicates.merged", "contact"],
  ["party.contact", "party.duplicates.weigh", "contact"],
  ["party.contact", "party.sales", "contact"],
  ["party.contact", "purchase.documents", "supplier"],
  ["catalog.product", "stock.item.view", "product"],
  ["catalog.product", "stock.item.movements", "product"],
  ["catalog.product", "catalog.product.barcodes", "product"],
  ["catalog.product", "catalog.equivalents", "product"],
  ["catalog.product", "pricing.history", "product"],
] as const;
const PAID = { method: "cash", amount: 50_000 };
/** What finishes a record, in the order it can be done. */
const CLOSES = [
  [
    "purchase.receiving",
    "purchase.receiving.post",
    "id",
    { acceptExtras: true },
  ],
  ["count.session", "count.session.approve", "id", { reason: "Sayıldı" }],
  ["claims.period", "claims.period.check", "period", {}],
  [
    "claims.period",
    "claims.period.finalize",
    "period",
    { reference: "S1", accept: ["month_not_over"] },
  ],
  [
    "repairs.job",
    "repairs.deliver",
    "job",
    { requestId: "r1", quantity: 50_000, fee: 50_000, payments: [PAID] },
  ],
  ["expiry.return-list", "expiry.returnList.status", "id", { status: "final" }],
  ["expiry.return-list", "expiry.returnList.convert", "id", {}],
] as const;
const REASON = "Yanlış yazıldı";
/** What takes a record back, gives it up or closes it, in the order it can be done. */
const ENDS = [
  ["repairs.job", "repairs.takeBack", "job", {}],
  ["repairs.job", "repairs.cancel", "job", {}],
  ["billing.invoice", "billing.invoice.cancel", "invoice", {}],
  ["pos.sale", "pos.cart.void", "cart", {}],
  ["claims.claim", "claims.claim.cancel", "claim", {}],
  ["count.session", "count.session.status", "id", { status: "cancelled" }],
  ["purchase.receiving", "purchase.receiving.cancel", "id", {}],
  ["replenish.order", "replenish.order.cancel", "id", {}],
  ["replenish.shortage", "replenish.shortage.close", "id", {}],
  [
    "expiry.return-list",
    "expiry.returnList.status",
    "id",
    { status: "cancelled" },
  ],
  ["stock.item-debt", "stock.item-debt.close", "id", {}],
] as const;

test.each([
  ["what was given up", [], 10],
  ["what was finished, then taken back", CLOSES, 9],
] as const)("the pages of %s are read", (_, closes, ends) => {
  const shop = openCounter(openShop({ sector: { sample: SAMPLE } }));
  shop.call("sample.load");
  const isAnswered = (channel: string, input: unknown): boolean => {
    try {
      shop.call(channel, input);
      return true;
    } catch {
      return false;
    }
  };
  // What the sample may not have: a sale of a day still open.
  const milk = shop.stocked({ name: "Deneme ürünü" });
  shop.sale(milk, 1, [cash(100)], {
    customer: shop.rows("party.contact", { filters: { kind: ["customer"] } })[0]
      ?.id,
  });
  /** "İade al" is offered on the page of a sale that has something to take back. */
  const isReturnable = (id: string): boolean =>
    shop.call<{ canReturn: boolean }>("pos.sale.detail", { sale: id })
      .canReturn;
  const read = (known: readonly (readonly [string, Row])[]): void => {
    const reads: [string, unknown][] = known.flatMap(([record, { id }]) => [
      [`${record}:get`, id] as [string, unknown],
      ...PAGES.filter(([of]) => of === record).map(
        ([, channel, key]): [string, unknown] => [channel, { [key]: id }]
      ),
      ...(record === "pos.sale" && isReturnable(id)
        ? [["pos.return.lines", { sale: id }] as [string, unknown]]
        : []),
    ]);
    expect(
      reads.filter(([channel, input]) => !isAnswered(channel, input))
    ).toEqual([]);
  };
  const every = () =>
    ALL_RECORDS.flatMap(({ channel }) =>
      shop
        .rows(channel as string, { limit: 200 })
        .map((row) => [channel as string, row] as const)
    );
  /** The operations that changed at least one record each. */
  const done = (
    steps: readonly (readonly [string, string, string, object])[]
  ): readonly string[] =>
    steps
      .filter(
        ([record, channel, key, more]) =>
          shop.rows(record, { limit: 200 }).filter(({ id, version }) =>
            isAnswered(channel, {
              [key]: id,
              version,
              reason: REASON,
              ...more,
            })
          ).length > 0
      )
      .map(([, channel]) => channel);
  const before = every();
  read(before);
  expect(done(closes)).toHaveLength(closes.length);
  read(before);
  const ended = done(ENDS);
  const [keep, merge] = shop.rows("party.contact", {
    filters: { kind: ["customer"] },
  });
  shop.call("party.duplicates.merge", {
    keep: keep?.id,
    merge: merge?.id,
    version: merge?.version,
  });
  expect(ended).toHaveLength(ends);
  // A card that was merged is closed: nothing in the lists leads to it any more.
  const after = every();
  expect(
    after.filter(([, row]) => Object.values(row).includes(merge?.id))
  ).toEqual([]);
  read(after);
  // Every one that ended still opens by a link to it; a box's notice, which has no page, is gone
  // with the sale it was of.
  read(
    before.filter(
      ([record, { id }]) => record !== "claims.notice" && id !== merge?.id
    )
  );
});
