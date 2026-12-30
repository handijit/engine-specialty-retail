// What is asked for twice, too late or of the wrong thing is said in a sentence, and changes nothing.
import { describe, expect, it } from "vitest";

import { CODES, openPharmacy } from "../support/pharmacy";
import { ONE } from "../support/shop";
import type { Row } from "../support/shop";
import { cash, openCounter, tl } from "../support/till";

const closeDay = (shop: ReturnType<typeof openPharmacy>): void => {
  const day = shop.call<{
    tills: {
      summary: { session: { id: string }; expected: number };
      comparisons: { expected: number }[];
    }[];
  }>("treasury.session.read");
  shop.call("treasury.session.close", {
    counts: day.tills.map(({ comparisons, summary }) => ({
      sessionId: summary.session.id,
      counted: summary.expected,
      comparisons: comparisons.map((each) => ({
        ...each,
        reported: each.expected,
      })),
    })),
  });
};

describe("a month of prescriptions", () => {
  const bill = { reference: "S1", accept: ["month_not_over"] };
  const openMonth = () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["B1", "B2"]);
    const month = (): Row =>
      shop
        .rows("claims.period")
        .find((row) => row["period"] === "2026-12") as Row;
    const now = (more: object = {}) => ({
      period: month().id,
      version: month().version,
      ...more,
    });
    return { ...shop, now };
  };

  /** A prescription the institution pays nothing of; the patient pays its visit fee. */
  const feesAlone = (shop: ReturnType<typeof openMonth>): void => {
    const row = shop.claim();
    shop.addBox(row, CODES[1], "B1");
    shop.call(
      "claims.claim.complete",
      shop.finish(row, {
        approval: {
          authNo: "T1",
          patientShare: tl(100),
          institutionShare: 0,
          examFee: tl(10),
          accept: ["shares"],
        },
        payments: [cash(110)],
      })
    );
  };

  it("is not opened while it is open, nor once a deduction is written", () => {
    const shop = openMonth();
    shop.given("B1");
    expect(shop.refused("claims.period.reopen", shop.now()).message).toContain(
      "zaten açık"
    );
    shop.call("claims.period.check", shop.now());
    const { invoice } = shop.call<{ invoice: string }>(
      "claims.period.finalize",
      shop.now(bill)
    );
    shop.call("claims.period.deduction", {
      period: shop.now().period,
      amount: tl(10),
      reason: "Eksik imza",
    });
    shop.call("billing.invoice.cancel", { invoice });
    expect(shop.refused("claims.period.reopen", shop.now()).message).toContain(
      "Önce onu geri alın"
    );
  });

  it("with nothing for the institution to pay has a new paper once billed anew", () => {
    const shop = openMonth();
    feesAlone(shop);
    const paper = (): string =>
      shop.call<{ html: string }>("outputs.render", {
        output: "period-summary",
        record: shop.now().period,
      }).html;
    shop.call("claims.period.check", shop.now());
    expect(shop.call("claims.period.finalize", shop.now(bill))).toEqual({
      invoice: null,
    });
    // The visit's fee is owed to the institution.
    expect(
      shop.rows("claims.period").find(({ id }) => id === shop.now().period)
    ).toMatchObject({ status: "paid", institution_total: tl(-10) });
    const first = paper();
    shop.call("claims.period.reopen", shop.now());
    shop.given("B2");
    shop.call("claims.period.check", shop.now());
    shop.call("claims.period.finalize", shop.now({ ...bill, reference: "S2" }));
    expect(paper()).not.toBe(first);
  });

  it("of visit fees alone, billed twice, has two papers too", () => {
    const shop = openMonth();
    feesAlone(shop);
    const papers = (): number =>
      shop.engine.read.one<{ n: number }>(
        "SELECT COUNT(*) AS n FROM doctemplate_print WHERE output = 'period-summary'"
      )?.n as number;
    const finalize = (reference: string) => {
      shop.call("claims.period.check", shop.now());
      shop.call("claims.period.finalize", shop.now({ ...bill, reference }));
    };
    finalize("S1");
    const first = papers();
    shop.call("claims.period.reopen", shop.now());
    finalize("S2");
    expect(papers()).toBe(first + 1);
  });
});

it("a prescription paid in two ways offers both when it is cancelled on a later day", () => {
  const shop = openPharmacy();
  shop.receive(CODES[1], ["B1"]);
  const row = shop.claim();
  shop.addBox(row, CODES[1], "B1");
  shop.call(
    "claims.claim.complete",
    shop.finish(row, {
      approval: {
        authNo: "T1",
        patientShare: tl(20),
        institutionShare: tl(80),
        accept: ["shares"],
      },
      payments: [cash(5), { method: "card", amount: tl(15) }],
    })
  );
  closeDay(shop);
  shop.moveTo("2026-12-24");
  const said = JSON.stringify(shop.detail(row)).replaceAll("\u00a0", " ");
  expect(said).toMatch(/Nakit 5,00 TL, Kart\S* 15,00 TL/u);
});

describe("a box", () => {
  const loanOf = (shop: ReturnType<typeof openPharmacy>, more: object) =>
    shop.refused("stock.item-debt.open", {
      contact: shop.patient.id,
      product: shop.medicines[1]?.id,
      kind: "short_given",
      ...more,
    }).message;

  it("is lent by its own code, one at a time", () => {
    const shop = openPharmacy();
    shop.receive(CODES[0], ["A1"]);
    shop.receive(CODES[1], ["B1"]);
    expect(loanOf(shop, { code: shop.matrix(CODES[0], "A1") })).toContain(
      "okutulan kod İlaç 1 ürününün"
    );
    expect(loanOf(shop, { code: CODES[1] })).toContain("ürünün barkodu");
    expect(
      loanOf(shop, { code: shop.matrix(CODES[1], "B1"), quantity: 2 * ONE })
    ).toContain("tek tek okutulur");
  });

  it("is not opened again while it is still out", () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["B1"]);
    const { id, version } = shop.call<Row>("stock.item-debt.open", {
      contact: shop.patient.id,
      product: shop.medicines[1]?.id,
      kind: "short_given",
      code: shop.matrix(CODES[1], "B1"),
    });
    expect(
      shop.refused("stock.item-debt.reopen", { id, version }).message
    ).toContain("zaten açık");
  });

  it("is counted once, and only an approved count is opened again", () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["B1"]);
    const { id, version } = shop.call<Row>("count.session.open", {});
    const read = { session: id, code: shop.matrix(CODES[1], "B1") };
    shop.call("count.entry.add", read);
    expect(shop.refused("count.entry.add", read).message).toContain(
      "bu parça sayıldı"
    );
    expect(
      shop.refused("count.session.reopen", { id, version }).message
    ).toContain("onaylı değil");
  });
});

it("a day end that is not there is not opened again", () => {
  expect(
    openCounter().refused("treasury.day.reopen", { id: "yok", version: 1 }).code
  ).toBe("NOT_FOUND");
});

it("goods brought back for others go back with the sale they were given for", () => {
  const shop = openCounter();
  const [tea, milk] = [
    shop.stocked({ name: "Çay" }),
    shop.stocked({ name: "Süt" }),
  ];
  const sale = shop.sale(tea, 1, [cash(100)]);
  const [line] = shop.call<{ line: { id: string } }[]>("pos.return.lines", {
    sale: sale.id,
  });
  shop.add(milk, 2);
  shop.complete([cash(100)], {
    exchange: {
      sale: sale.id,
      lines: [{ line: line?.line.id, quantity: ONE }],
    },
  });
  const [back] = shop.read<{ id: string }>(
    "SELECT id FROM pos_cart WHERE kind = 'return'"
  );
  expect(shop.call("pos.sale.detail", { sale: back?.id })).toMatchObject({
    voidProblem: expect.stringContaining("Önce yeni satışı iptal edin"),
  });
});

it("a person without a name is asked for it, not taken for the one with that number", () => {
  expect(
    openCounter()
      .refused("party.contact:save", {
        kind: "customer",
        phone: "0532 111 22 33",
      })
      .fields.map(({ field }) => field)
  ).toContain("name");
});
