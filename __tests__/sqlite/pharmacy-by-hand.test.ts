// What a pharmacist who knows no computers wrote wrongly: each is asked about, or put right in its
// place, and the till, the stock and the institution's account stay right.
import { describe, expect, it } from "vitest";

import { claimStageOf } from "@handijitcom/engine-specialty-retail";

import { CODES, openPharmacy } from "../support/pharmacy";
import type { ClaimView } from "../support/pharmacy";
import { ONE } from "../support/shop";
import type { Row } from "../support/shop";
import { cash, tl } from "../support/till";

type Refused = {
  readonly message: string;
  readonly details?: { readonly accept?: string };
  readonly fields?: readonly { readonly field: string }[];
};
type Pharmacy = ReturnType<typeof openPharmacy>;

const answer = (patient: number, institution: number, more: object = {}) => ({
  authNo: "T1",
  patientShare: tl(patient),
  institutionShare: tl(institution),
  ...more,
});
/** The one question asked; the next comes once this is answered. */
const wordsOf = (refused: unknown): readonly (string | undefined)[] => [
  (refused as Refused).details?.accept,
];
const closeDay = (shop: Pharmacy): void => {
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
const one = (shop: Pharmacy, code: string, serial: string): Row => {
  const row = shop.claim();
  shop.addBox(row, code, serial);
  return row;
};

describe("a count of boxes", () => {
  it("knows the box it reads: only what is not there is missing", () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["B1", "B2"]);
    const session = shop.call<Row>("count.session.open", {});
    shop.call("count.entry.add", {
      session: session.id,
      code: shop.matrix(CODES[1], "B1"),
    });
    const diff = shop.call<{ lines: object[]; missing: object[] }>(
      "count.session.diff",
      { session: session.id }
    );
    expect(diff.lines).toMatchObject([
      { serialNo: "B1", expected: ONE, counted: ONE, difference: 0 },
    ]);
    expect(diff.missing).toMatchObject([{ serialNo: "B2" }]);
    const done = shop.call<Row>("count.session.approve", {
      id: session.id,
      version: session.version,
      zeroMissing: true,
      reason: "Sayıldı",
    });
    expect(done).toMatchObject({ status: "approved" });
    expect(shop.onHand(shop.medicines[1]!.id)).toBe(ONE);
  });
});

describe("a prescription cancelled after the till closed", () => {
  it("gives the money back the way it was paid, or the way the user says", () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["B1", "B2"]);
    const rows = ["B1", "B2"].map((serial) => {
      const row = one(shop, CODES[1], serial);
      shop.call(
        "claims.claim.complete",
        shop.finish(row, {
          approval: answer(20, 80, { authNo: `T${serial}` }),
          payments: [{ method: "card", amount: tl(20) }],
        })
      );
      return row;
    });
    const refundOf = (row: Row) =>
      (shop.detail(row) as ClaimView & { refund: unknown }).refund;
    // Of the running day the sale is just undone: nothing is asked.
    expect(refundOf(rows[0]!)).toBeNull();
    const card = shop.held("POS");
    shop.funds(100);
    closeDay(shop);
    expect(refundOf(rows[0]!)).toMatchObject({
      amount: tl(20),
      ways: [
        { id: "as_paid", label: "Kart" },
        { id: "cash", label: "Nakit" },
        { id: "transfer", label: "Havale" },
      ],
    });
    const cancel = (row: Row, more: object = {}) =>
      shop.call("claims.claim.cancel", {
        claim: row.id,
        version: shop.detail(row).claim.version,
        ...more,
      });
    const till = shop.held("Kasa");
    cancel(rows[0]!);
    expect(shop.held("Kasa")).toBe(till);
    expect(shop.held("POS")).toBe(card - tl(20));
    cancel(rows[1]!, { refund: "cash" });
    expect(shop.held("Kasa")).toBe(till - tl(20));
    expect(claimStageOf(shop.detail(rows[1]!).claim as never)).toBe(
      "cancelled"
    );
  });
});

describe("a prescription's answer", () => {
  it("is asked about when the shares, the number or the kind look wrong", () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["B1", "B2"]);
    shop.receive(CODES[0], ["A1"]);
    shop.given("B1", { authNo: "3J1" });
    const row = one(shop, CODES[1], "B2");
    const complete = (approval: object, more: object = {}) =>
      shop.finish(row, { approval, payments: [cash(20)], ...more });
    const far = shop.refused(
      "claims.claim.complete",
      complete(answer(20, 99_999, { authNo: "3J1" }))
    );
    expect(wordsOf(far)).toEqual(["shares"]);
    expect(far.message).toContain("ilaçların fiyatı 100,00 TL");
    expect(
      wordsOf(
        shop.refused(
          "claims.claim.complete",
          complete(answer(20, 80, { authNo: "abc" }))
        )
      )
    ).toEqual(["auth_no"]);
    shop.call(
      "claims.claim.complete",
      complete(answer(20, 80, { authNo: "abc" }), { accept: ["auth_no"] })
    );
    // A controlled medicine wants its doctor and number, and a kind of its own.
    const bare = shop.claim({
      kind: "normal",
      prescriber: null,
      external_ref: null,
    });
    shop.addBox(bare, CODES[0], "A1");
    expect(shop.detail(bare)).toMatchObject({ needsPrescriber: true });
    const asked = (more: object = {}) =>
      shop.refused(
        "claims.claim.complete",
        shop.finish(bare, {
          approval: answer(20, 80, more),
          payments: [cash(20)],
        })
      );
    expect(asked()).toMatchObject({ fields: [{ field: "prescriber" }] });
    expect(asked({ prescriber: "Dr. Can Er" })).toMatchObject({
      fields: [{ field: "externalRef" }],
    });
    expect(
      wordsOf(asked({ prescriber: "Dr. Can Er", externalRef: "E1" }))
    ).toEqual(["normal_kind"]);
  });

  it("is asked about when the shelf has less than it says", () => {
    const shop = openPharmacy();
    const cream = shop.stocked({ name: "Krem" }, 8);
    const row = shop.claim();
    shop.call("claims.claim.addLine", {
      claim: row.id,
      product: cream.id,
      quantity: 50 * ONE,
    });
    const input = shop.finish(row, {
      approval: answer(0, 5_000),
      payments: [],
    });
    const refused = shop.refused("claims.claim.complete", input);
    expect(wordsOf(refused)).toEqual(["shortage"]);
    expect(refused.message).toContain("stokta 8 adet var, 50 adet yazılmış");
    expect(shop.onHand(cream.id)).toBe(8 * ONE);
    shop.call("claims.claim.complete", { ...input, accept: ["shortage"] });
    expect(shop.onHand(cream.id)).toBe(-42 * ONE);
  });

  it("is taken back before the medicines are given, and a refusal is too", () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["B1", "B2"]);
    const row = one(shop, CODES[1], "B1");
    const at = () => shop.detail(row).claim;
    const step = (name: string, more: object = {}) =>
      shop.call(`claims.claim.${name}`, {
        claim: row.id,
        version: at().version,
        ...more,
      });
    step("recordManual", answer(20, 80));
    step("reopen");
    expect(at()).toMatchObject({ status: "draft" });
    expect(
      shop.refused("claims.claim.reopen", {
        claim: row.id,
        version: at().version,
      }).message
    ).toContain("taslağa döndürülmez");
    const [line] = shop.detail(row).lines;
    shop.call("claims.claim.removeLine", {
      line: line!.id,
      version: line!.version,
    });
    shop.addBox(row, CODES[1], "B2");
    step("reject", { reason: "Rapor yok" });
    step("reopen");
    expect(at()).toMatchObject({ status: "draft", note: null });
    shop.call(
      "claims.claim.complete",
      shop.finish(row, { approval: answer(20, 80), payments: [cash(20)] })
    );
    expect(
      shop.refused("claims.claim.reopen", {
        claim: row.id,
        version: at().version,
      }).message
    ).toContain("iptal edin");
  });

  it("says to read the data matrix when the plain barcode is read", () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["B1"]);
    expect(
      shop.refused("claims.claim.addLine", {
        claim: shop.claim().id,
        text: CODES[1],
      }).message
    ).toContain("kutunun karekodunu okutun");
  });
});

describe("an institution's month", () => {
  const openMonth = () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["B1", "B2", "B3"]);
    const month = (period: string): Row =>
      shop
        .rows("claims.period")
        .find((row) => (row as { period?: unknown }).period === period) as Row;
    const step = (name: string, period: string, more: object = {}) =>
      shop.call(`claims.period.${name}`, {
        period: month(period).id,
        version: month(period).version,
        ...more,
      });
    return { ...shop, month, step };
  };
  const bill = { reference: "S1", accept: ["month_not_over"] };

  it("closed too early is opened again, takes a prescription and is billed anew", () => {
    const shop = openMonth();
    shop.given("B1");
    shop.step("check", "2026-12");
    shop.step("reopen", "2026-12");
    expect(shop.month("2026-12")).toMatchObject({ status: "open" });
    shop.step("check", "2026-12");
    expect(
      wordsOf(
        shop.refused("claims.period.finalize", {
          period: shop.month("2026-12").id,
          version: shop.month("2026-12").version,
          reference: "S1",
        })
      )
    ).toEqual(["month_not_over"]);
    const { invoice } = shop.step("finalize", "2026-12", bill) as {
      invoice: string;
    };
    const summary = (): string =>
      shop.call<{ html: string }>("outputs.render", {
        output: "period-summary",
        record: shop.month("2026-12").id,
      }).html;
    const first = summary();
    expect(
      shop.refused("claims.period.reopen", {
        period: shop.month("2026-12").id,
        version: shop.month("2026-12").version,
      }).message
    ).toContain("faturasını iptal edin");
    shop.call("billing.invoice.cancel", { invoice });
    shop.step("reopen", "2026-12");
    expect(shop.debt(shop.institution)).toBe(0);
    expect(shop.held("Kurum alacağı")).toBe(tl(80));
    shop.given("B2", { examFee: tl(10) });
    shop.step("check", "2026-12");
    shop.step("finalize", "2026-12", { ...bill, reference: "S2" });
    expect(shop.debt(shop.institution)).toBe(tl(150));
    expect(shop.month("2026-12")).toMatchObject({
      claim_count: 2,
      open_debt: tl(150),
    });
    // The new month has a paper of its own.
    expect(summary()).not.toBe(first);
    expect(summary()).toContain("150,00 TL");
  });

  it("keeps the visit fee it held back to itself", () => {
    const shop = openMonth();
    shop.moveTo("2026-12-23");
    shop.given("B1", {}, { claim_on: "2026-11-20" });
    shop.given("B2", { examFee: tl(10), authNo: "T9" });
    for (const period of ["2026-11", "2026-12"]) {
      shop.step("check", period);
      shop.step("finalize", period, bill);
    }
    expect(shop.month("2026-11")).toMatchObject({ open_debt: tl(80) });
    expect(shop.month("2026-12")).toMatchObject({ open_debt: tl(70) });
  });

  it("gets a wrong deduction back", () => {
    const shop = openMonth();
    shop.given("B1");
    shop.step("check", "2026-12");
    shop.step("finalize", "2026-12", bill);
    const { id } = shop.month("2026-12");
    shop.call("claims.period.deduction", {
      period: id,
      amount: tl(80),
      reason: "Yanlış",
    });
    expect(shop.month("2026-12")).toMatchObject({ status: "paid" });
    const deductions = () =>
      shop.call<{ deductions: { id: string; isUndone: number }[] }>(
        "claims.period.detail",
        { period: id }
      ).deductions;
    const [wrong] = deductions();
    expect(wrong).toMatchObject({ isUndone: 0 });
    shop.call("claims.period.deduction.reverse", { deduction: wrong!.id });
    expect(shop.month("2026-12")).toMatchObject({
      status: "finalized",
      open_debt: tl(80),
    });
    expect(deductions()).toMatchObject([{ isUndone: 1 }]);
    expect(
      shop.refusal("claims.period.deduction.reverse", { deduction: wrong!.id })
    ).toBe("WRONG_STATUS");
  });

  it("says a prescription on its invoice is not cancelled before the reason is asked", () => {
    const shop = openMonth();
    const row = shop.given("B1");
    const problem = () =>
      (shop.detail(row) as ClaimView & { cancelProblem: string | null })
        .cancelProblem;
    expect(problem()).toBeNull();
    shop.step("check", "2026-12");
    shop.step("finalize", "2026-12", bill);
    expect(problem()).toContain("Aralık 2026 döneminin faturasında");
  });
});

describe("boxes", () => {
  it("past their day are taken from the supplier only when the user says so", () => {
    const shop = openPharmacy();
    const receiving = shop.call<Row>("purchase.receiving.start", {
      source: "manual",
      supplier: shop.depot.id,
    });
    const scan = {
      id: receiving.id,
      code: shop.matrix(CODES[1], "B1").replace("17270131", "17250101"),
    };
    const refused = shop.refused("purchase.receiving.scan", scan);
    expect(wordsOf(refused)).toEqual(["expired"]);
    expect(refused.message).toContain("01.01.2025");
    shop.call("purchase.receiving.scan", { ...scan, accept: ["expired"] });
  });

  it("are lent to a patient, thrown away and sent back by their number", () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["B1", "B2", "B3"]);
    const product = shop.medicines[1]!.id;
    const loan = {
      contact: shop.patient.id,
      product,
      kind: "short_given",
    };
    expect(shop.refused("stock.item-debt.open", loan).message).toContain(
      "karekodunu okutun"
    );
    const lent = shop.call<Row>("stock.item-debt.open", {
      ...loan,
      code: shop.matrix(CODES[1], "B1"),
    });
    expect(shop.onHand(product)).toBe(2 * ONE);
    const closed = shop.call<Row>("stock.item-debt.close", {
      id: lent.id,
      version: lent.version,
      returned: true,
    });
    expect(shop.onHand(product)).toBe(3 * ONE);
    shop.call("stock.item-debt.reopen", {
      id: closed.id,
      version: closed.version,
    });
    expect(shop.onHand(product)).toBe(2 * ONE);
    const [reason] = shop.call<{ id: string }[]>("stock.reasons", {
      scope: "scrap",
    });
    const { source } = shop.call<{ source: string }>("stock.scrap", {
      product,
      quantity: ONE,
      reason: reason!.id,
      code: "B2",
    });
    expect(shop.onHand(product)).toBe(ONE);
    shop.call("stock.movement.reverse", { source });
    expect(shop.call("stock.box", { product, code: "B2" })).toEqual({
      serialNo: "B2",
    });
    expect(
      shop.refused("stock.box", { product, code: "B1" }).message
    ).toContain("satılmış ya da çıkmış");
    shop.call("purchase.return.create", {
      supplier: shop.depot.id,
      lines: [{ product, quantity: ONE, code: "B3" }],
    });
    expect(shop.onHand(product)).toBe(ONE);
  });

  it("kept for a patient are not a hundred when there are three", () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["B1", "B2", "B3"]);
    const kept = {
      contact: shop.patient.id,
      product: shop.medicines[1]!.id,
      kind: "held_for_customer",
      quantity: 100 * ONE,
    };
    expect(wordsOf(shop.refused("stock.item-debt.open", kept))).toEqual([
      "over_stock",
    ]);
    shop.call("stock.item-debt.open", { ...kept, quantity: 3 * ONE });
  });

  it("said to be reported by mistake wait again", () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["B1"]);
    const notices = shop.notices("purchase").map(({ id }) => id);
    shop.call("claims.notice.markDone", { notices });
    expect(shop.call("claims.notice.markPending", { notices })).toEqual({
      done: notices.length,
    });
    // Those that wait already are left as they are.
    expect(shop.call("claims.notice.markPending", { notices })).toEqual({
      done: 0,
    });
    // The list names the medicine and whom it came from, not only the paper's number.
    expect(shop.notices("purchase")).toMatchObject([
      {
        status: "pending",
        done_at: null,
        medicines: shop.medicines[1]!.name,
        person: shop.depot.name,
      },
    ]);
  });
});

describe("goods that did not come", () => {
  it("are said on the receipt once it is final", () => {
    const shop = openPharmacy();
    const food = shop.product({ name: "Mama", sale_price: 100 * ONE });
    const cream = shop.product({ name: "Krem", sale_price: 100 * ONE });
    const receiving = shop.call<Row>("purchase.receiving.start", {
      source: "manual",
      supplier: shop.depot.id,
    });
    shop.call("purchase.receiving.line", {
      id: receiving.id,
      product: food.id,
      quantity: 12 * ONE,
      unitPrice: 50 * ONE,
    });
    shop.call("purchase.receiving.scan", {
      id: receiving.id,
      product: cream.id,
      quantity: ONE,
    });
    const { version } = shop.call<Row>("purchase.receiving:get", receiving.id);
    shop.call("purchase.receiving.post", { id: receiving.id, version });
    expect(
      shop.call("purchase.receiving.compare", { id: receiving.id })
    ).toMatchObject({ shortNote: "Mama (12 adet yazıldı, 0 adet geldi)" });
  });
});
