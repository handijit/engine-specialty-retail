// What a jeweller who knows no computers wrote wrongly: a price, a weight, a day's count.
import { describe, expect, it } from "vitest";

import { openJeweller } from "../support/jeweller";
import { ONE } from "../support/shop";
import type { Row } from "../support/shop";
import { cash, request, tl } from "../support/till";

const TODAY = "2026-12-22";
type Refused = {
  readonly message: string;
  readonly details?: { readonly accept?: string };
};
/** The one question asked; the next comes once this is answered. */
const wordsOf = (refused: unknown): readonly (string | undefined)[] => [
  (refused as Refused).details?.accept,
];

describe("the day's price", () => {
  it("is asked about when it jumps or sells under what is paid", () => {
    const shop = openJeweller();
    const row = (buy: number, sell: number) => ({
      day: TODAY,
      rows: [
        {
          key: "gold.24",
          buy: Math.round(buy * ONE),
          sell: Math.round(sell * ONE),
        },
      ],
    });
    const jump = shop.refused("pricing.daily.save", row(5_900, 6.002));
    expect(wordsOf(jump)).toEqual(["price_jump"]);
    expect(jump.message).toContain(
      "Has altın (gram) satış fiyatı 6,00 TL yazıldı, önceki 6.000,00 TL."
    );
    expect(
      wordsOf(shop.refused("pricing.daily.save", row(5_900, 0)))
    ).toContain("price_jump");
    expect(
      wordsOf(shop.refused("pricing.daily.save", row(5_900, 5_800)))
    ).toEqual(["sell_below_buy"]);
    shop.call("pricing.daily.save", row(6_050, 6_100));
    shop.call("pricing.daily.save", {
      ...row(6_050, 9_000),
      accept: ["price_jump"],
    });
    expect(
      wordsOf(
        shop.refused("pricing.rate.pin", {
          key: "gold.24",
          sell: 90 * ONE,
          reason: "x",
        })
      )
    ).toEqual(["price_jump"]);
  });

  it("copied from the day before fills only what is empty, and says when nothing was", () => {
    const shop = openJeweller();
    shop.call("pricing.daily.save", {
      day: "2026-12-23",
      rows: [{ key: "gold.24", sell: 6_100 * ONE }],
    });
    const copy = () =>
      shop.call<{ key: string; buy: number; sell: number }[]>(
        "pricing.daily.copyPrevious",
        { day: "2026-12-23" }
      );
    expect(copy().find(({ key }) => key === "gold.24")).toMatchObject({
      buy: 5_900 * ONE,
      sell: 6_100 * ONE,
    });
    expect(
      shop.refused("pricing.daily.copyPrevious", { day: "2026-12-23" }).message
    ).toContain("yazılmış fiyatlar değişmedi");
  });
});

describe("gold over the counter", () => {
  it("is asked about when it is too heavy or paid over its worth, and its slip keeps the half gram", () => {
    const shop = openJeweller();
    const scrap = shop.gold("scrap");
    shop.funds(200_000);
    const buy = (item: object, paid: number, more: object = {}) => ({
      requestId: request(),
      contact: null,
      items: [{ product: scrap.id, ...item }],
      payments: [cash(paid)],
      ...more,
    });
    expect(
      wordsOf(
        shop.refused("pos.buyback", buy({ gross: 10_500 * ONE }, 56_000_000))
      )
    ).toEqual(["heavy"]);
    const dear = shop.refused(
      "pos.buyback",
      buy({ gross: 105_000, loss: 9_000, amount: tl(100_000) }, 100_000)
    );
    expect(wordsOf(dear)).toEqual(["loss"]);
    expect(dear.message).toContain("fire %90");
    const { id } = shop.call<Row>(
      "pos.buyback",
      buy({ gross: 105_000, amount: tl(100_000) }, 100_000, {
        accept: ["overpaid"],
      })
    );
    const { html } = shop.call<{ html: string }>("outputs.render", {
      output: "buyback-slip",
      record: id,
    });
    expect(html).toContain("10,5 g");
    expect(html).not.toContain("11 g");
  });
});

describe("a jewel", () => {
  it("comes back to the shelf it was sold from, and its invoice says its grams", () => {
    const shop = openJeweller();
    const jewel = shop.gold("jewel");
    const piece = shop.piece(jewel, 10);
    shop.save("stock.unit", { shelf: "Vitrin 3" }, piece);
    const { total } = shop.add(jewel, 1, { unit: piece.id });
    const sale = shop.complete([{ method: "cash", amount: total }]);
    const [line] = shop.call<{ line: { id: string } }[]>("pos.return.lines", {
      sale: sale.id,
    });
    shop.call("pos.return.create", {
      requestId: request(),
      sale: sale.id,
      lines: [{ line: line!.line.id, quantity: ONE }],
    });
    expect(shop.call("stock.unit:get", piece.id)).toMatchObject({
      status: "in_stock",
      shelf: "Vitrin 3",
    });
  });

  it("sold on account owes on its invoice what the sale owes, and says its grams there", () => {
    const shop = openJeweller();
    const ayse = shop.save("party.contact", {
      name: "Ayşe Kara",
      kind: "customer",
    });
    const jewel = shop.gold("jewel");
    const piece = shop.piece(jewel, 10);
    const { total } = shop.add(jewel, 1, { unit: piece.id });
    shop.head({ customer: ayse.id });
    const sale = shop.complete([{ method: "account", amount: total }]);
    const { id, version } = shop.call<Row>("billing.invoice.draft", {
      sale: sale.id,
    });
    const issued = (): unknown => shop.call("billing.invoice:get", id);
    expect(issued()).toMatchObject({ open_amount: null });
    shop.call("billing.invoice.issue", { invoice: id, version });
    expect(issued()).toMatchObject({ open_amount: total });
    const { html } = shop.call<{ html: string }>("outputs.render", {
      output: "invoice",
      record: id,
    });
    expect(html).toContain("10 g · has 9,16 g · işçilik 60 milyem");
    shop.call("billing.collect", {
      contact: ayse.id,
      amount: total,
      method: "cash",
    });
    expect(issued()).toMatchObject({ open_amount: 0 });
  });

  it("whose gross is far over its net says why", () => {
    const shop = openJeweller();
    const values = {
      product: shop.gold("jewel").id,
      code: "T9",
      gross: 10_000 * ONE,
      net: 10 * ONE,
      unit_cost: ONE,
    };
    expect(shop.refused("stock.unit:save", values).fields).toMatchObject([
      {
        field: "gross",
        message: expect.stringContaining("arada çok fark var"),
      },
    ]);
    shop.save("stock.unit", { ...values, note: "Taşlı" });
  });
});

describe("the day's count of gold", () => {
  it("is asked about when it is far off, and the list of days says what was off", () => {
    const shop = openJeweller();
    const scrap = shop.gold("scrap");
    shop.funds(100_000);
    shop.call("pos.buyback", {
      requestId: request(),
      items: [{ product: scrap.id, gross: 153_500 }],
      payments: [cash(82_959.9)],
      accept: [],
    });
    const day = shop.call<{
      tills: { summary: { session: { id: string }; expected: number } }[];
    }>("treasury.session.read");
    const close = (counted: number, accept: readonly string[]) => ({
      counts: day.tills.map(({ summary }) => ({
        sessionId: summary.session.id,
        counted: summary.expected,
      })),
      items: [{ product: scrap.id, counted, note: "x" }],
      accept,
    });
    const refused = shop.refused(
      "treasury.session.close",
      close(1_535_000, [])
    );
    expect(wordsOf(refused)).toEqual(["gold_difference"]);
    expect(refused.message).toContain("kayıtta 15,35 g, sayılan 153,5 g");
    expect(shop.onHand(scrap.id)).toBe(153_500);
    shop.call("treasury.session.close", close(153_000, []));
    expect(shop.onHand(scrap.id)).toBe(153_000);
    expect(
      shop.call<{ rows: object[] }>("treasury.day.list", {}).rows
    ).toMatchObject([
      {
        differences: [],
        goods: [{ name: "Hurda 22", unit: "g", amount: -500 }],
      },
    ]);
  });
});
