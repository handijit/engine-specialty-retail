import { describe, expect, it } from "vitest";

import { claimStageOf } from "@handijitcom/engine-specialty-retail";
import { ONE } from "../support/shop";
import type { Row } from "../support/shop";
import { cash, tl } from "../support/till";
import { CODES, openPharmacy } from "../support/pharmacy";

type PeriodView = {
  readonly period: Row;
  readonly issues: readonly { kind: string; text: string }[];
  readonly claims: readonly Row[];
  readonly deductions: readonly object[];
  readonly invoice: { id: string; number: string } | null;
};

const answer = (patient: number, institution: number, more: object = {}) => ({
  authNo: "T1",
  patientShare: tl(patient),
  institutionShare: tl(institution),
  ...more,
});

describe("a prescription", () => {
  it("is read, answered, paid and given in one go", () => {
    const shop = openPharmacy();
    for (const [n, code] of CODES.entries())
      shop.receive(code, [`K${String(n)}`]);
    const row = shop.claim();
    for (const [n, code] of CODES.entries())
      shop.addBox(row, code, `K${String(n)}`);
    shop.call(
      "claims.claim.complete",
      shop.finish(row, {
        approval: answer(60, 240, { priceDifference: tl(10), examFee: tl(20) }),
        payments: [cash(100)],
      })
    );
    const { claim, lines, sale } = shop.detail(row);
    expect(claim).toMatchObject({ number: "RC000001", status: "approved" });
    expect(sale).not.toBeNull();
    // Approved and handed over: the list tells it from one still waiting for its boxes.
    shop.claim();
    expect(
      shop.rows("claims.claim").map((each) => claimStageOf(each as never))
    ).toEqual(["draft", "completed"]);
    expect(
      lines.map(({ institution, patient }) => [institution, patient])
    ).toEqual([
      [tl(80), tl(20)],
      [tl(80), tl(20)],
      [tl(80), tl(20)],
    ]);
    // The patient's share and the visit fee in the till, the institution's among the claims.
    expect(shop.held("Kasa")).toBe(tl(80));
    expect(shop.held("Kurum alacağı")).toBe(tl(240));
    expect(shop.notices("sale")).toMatchObject([
      { box_count: 3, status: "pending" },
    ]);
    const [notice] = shop.notices("sale") as [Row];
    expect(
      shop.call<object[]>("claims.notice.boxes", { notice: notice.id })
    ).toHaveLength(3);
    const done = { notices: [notice.id], note: "İTS ekranında yapıldı" };
    expect(shop.call("claims.notice.markDone", done)).toEqual({ done: 1 });
    expect(shop.call("claims.notice.markDone", done)).toEqual({ done: 0 });
    expect(shop.notices("sale")).toMatchObject([{ status: "done_manual" }]);
    expect(
      shop.call<{ html: string }>("outputs.render", {
        output: "claim-back",
        record: row.id,
      }).html
    ).toContain("İlaç 1");
    const register = shop.call<{ rows: { values: object }[] }>(
      "dashboard.report.page",
      {
        id: "claims.controlled",
        request: { filters: {}, limit: 10, grouping: null },
      }
    ).rows;
    expect(register.map(({ values }) => values)).toMatchObject([
      { came: ONE, went: 0, remaining: ONE },
      { came: 0, went: ONE, remaining: 0, patient: "Elif Kara" },
    ]);
  });

  it("reads only a box that is here, once", () => {
    const shop = openPharmacy();
    shop.receive(CODES[0], ["A1"]);
    const row = shop.claim();
    const refused = (text: string) =>
      shop.refused("claims.claim.addLine", { claim: row.id, text });
    expect(refused("999").code).toBe("NOT_FOUND");
    expect(refused(shop.matrix(CODES[0], "YOK")).message).toContain(
      "bu kutu stokta yok"
    );
    shop.addBox(row, CODES[0], "A1");
    expect(refused(shop.matrix(CODES[0], "A1")).code).toBe("CONFLICT");
    expect(
      refused(
        shop.matrix(CODES[0], "A2").replace("1727013110K1", "1725013110K0")
      ).code
    ).toBe("RESTRICTED");
    expect(
      shop.refused("claims.claim.addLine", {
        claim: row.id,
        product: shop.medicines[0]?.id,
      }).message
    ).toContain("karekodunu okutun");
    const other = shop.claim();
    shop.call(
      "claims.claim.complete",
      shop.finish(row, { approval: answer(100, 0), payments: [cash(100)] })
    );
    expect(
      shop.refused("claims.claim.addLine", {
        claim: other.id,
        text: shop.matrix(CODES[0], "A1"),
      }).message
    ).toContain("satılmış");
  });

  it("keeps a line's quantity, dose, report and usage", () => {
    const shop = openPharmacy();
    shop.receive(CODES[0], ["A1"]);
    const cream = shop.stocked({ name: "Krem" });
    shop.save("claims.report", {
      patient: shop.patient.id,
      report_no: "R1",
      starts_on: "2026-01-01",
      ends_on: "2026-12-01",
    });
    const row = shop.claim();
    shop.addBox(row, CODES[0], "A1");
    shop.call("claims.claim.addLine", { claim: row.id, product: cream.id });
    const add = shop.call<ReturnType<typeof shop.detail>>(
      "claims.claim.addLine",
      { claim: row.id, product: cream.id, quantity: 2 * ONE }
    );
    expect(add.lines.map(({ quantity }) => quantity)).toEqual([ONE, 3 * ONE]);
    const line = (n: number) => {
      const { id, version } = shop.detail(row).lines[n]!;
      return { line: id, version };
    };
    expect(
      shop.refused("claims.claim.updateLine", { ...line(0), quantity: ONE })
        .message
    ).toContain("her kutu okutulur");
    shop.call("claims.claim.updateLine", {
      ...line(0),
      dosage: "2x1",
      reportNo: "R1",
      isEquivalent: true,
      usage: { timesPerDay: 2, days: 30 },
    });
    shop.call("claims.claim.updateLine", {
      ...line(1),
      quantity: ONE,
      reportNo: "R9",
    });
    const { lines } = shop.detail(row);
    expect(lines).toMatchObject([
      {
        dosage: "2x1",
        isEquivalent: true,
        usage: { timesPerDay: 2, days: 30 },
        warnings: ["Raporun süresi reçete tarihinden önce bitmiş."],
      },
      { quantity: ONE, warnings: ["Bu numarada kayıtlı rapor yok."] },
    ]);
    shop.call("claims.claim.removeLine", line(1));
    expect(shop.detail(row).lines).toHaveLength(1);
    expect(
      shop.refused("claims.claim.updateLine", { line: "yok", version: 1 }).code
    ).toBe("NOT_FOUND");
    expect(
      shop.call<{ sheets: { html: string }[] }>("labels.usage", {
        usages: [{ type: "retail.claim_line", line: lines[0]?.id }],
      }).sheets[0]?.html
    ).toContain("Günde 2 kez");
    shop.call("claims.claim.recordManual", {
      ...answer(20, 80),
      claim: row.id,
      version: shop.detail(row).claim.version,
    });
    for (const [operation, more] of [
      ["updateLine", { quantity: ONE }],
      ["removeLine", {}],
    ] as const)
      expect(
        shop.refused(`claims.claim.${operation}`, { ...line(0), ...more }).code
      ).toBe("WRONG_STATUS");
    expect(
      shop.refused("claims.claim.addLine", { claim: row.id, product: cream.id })
        .code
    ).toBe("WRONG_STATUS");
  });

  it("refuses an answer that does not add up", () => {
    const shop = openPharmacy();
    const cream = shop.stocked({ name: "Krem" });
    const row = shop.claim();
    const refused = (values: object) =>
      shop.refused("claims.claim.recordManual", {
        claim: row.id,
        version: shop.detail(row).claim.version,
        ...values,
      });
    expect(refused(answer(20, 80)).message).toContain("en az bir ilaç");
    expect(shop.refused("claims.claim.complete", shop.finish(row)).code).toBe(
      "WRONG_STATUS"
    );
    const { lines } = shop.call<ReturnType<typeof shop.detail>>(
      "claims.claim.addLine",
      { claim: row.id, product: cream.id, quantity: ONE }
    );
    const [first] = lines;
    shop.call("claims.claim.addLine", {
      claim: row.id,
      product: shop.stocked({ name: "Şurup" }).id,
    });
    expect(refused(answer(20, 80, { priceDifference: tl(30) })).code).toBe(
      "INVALID"
    );
    expect(refused(answer(0, 0)).fields).toMatchObject([
      { field: "institutionShare" },
    ]);
    expect(
      refused(
        answer(20, 80, {
          lines: [{ line: first?.id, institution: tl(70), patient: tl(20) }],
        })
      ).fields
    ).toMatchObject([{ field: "lines" }]);
    shop.call("claims.claim.recordManual", {
      ...answer(20, 80, {
        seqNo: 7,
        lines: [{ line: first?.id, institution: tl(80), patient: tl(20) }],
      }),
      claim: row.id,
      version: shop.detail(row).claim.version,
    });
    expect(shop.detail(row).lines).toMatchObject([
      { retail: tl(100) },
      { retail: 0 },
    ]);
    expect(
      shop.refusal("claims.claim:remove", {
        id: row.id,
        version: shop.detail(row).claim.version,
      })
    ).toBe("WRONG_STATUS");
    expect(
      shop.refusal("claims.claim:save", {
        id: row.id,
        version: shop.detail(row).claim.version,
        prescriber: "Dr. Can",
      })
    ).toBe("WRONG_STATUS");
  });

  it("shares by quantity when no medicine has a price", () => {
    const shop = openPharmacy();
    const row = shop.claim();
    for (const name of ["Majistral 1", "Majistral 2"])
      shop.call("claims.claim.addLine", {
        claim: row.id,
        product: shop.stocked({ name, sale_price: null }).id,
      });
    shop.call("claims.claim.recordManual", {
      ...answer(0, 100),
      claim: row.id,
      version: shop.detail(row).claim.version,
    });
    expect(shop.detail(row).lines).toMatchObject([
      { institution: tl(50) },
      { institution: tl(50) },
    ]);
  });

  it("is written, found, refused by the institution and removed while a draft", () => {
    const shop = openPharmacy();
    expect(
      shop.refused("claims.claim:save", {
        patient: shop.patient.id,
        institution: shop.institution.id,
        claim_on: "2027-01-01",
        kind: "normal",
      }).fields
    ).toMatchObject([{ field: "claim_on" }]);
    const row = shop.claim({ external_ref: "1ABC", prescriber: "Dr. Can" });
    expect(shop.rows("claims.claim", { search: "elif" })).toHaveLength(1);
    shop.save("claims.claim", { facility: "Devlet Hastanesi" }, row);
    const { version } = shop.detail(row).claim;
    shop.call("claims.claim.reject", {
      claim: row.id,
      version,
      reason: "Raporu yok",
    });
    const seen = shop.detail(row).claim;
    expect(seen).toMatchObject({ status: "rejected" });
    expect(
      shop.refused("claims.claim.reject", {
        claim: row.id,
        version: seen.version,
        reason: "x",
      }).code
    ).toBe("WRONG_STATUS");
    const draft = shop.claim();
    shop.call("claims.claim:remove", { id: draft.id, version: draft.version });
    expect(shop.rows("claims.claim")).toHaveLength(1);
  });

  it("is cancelled: the same day by voiding, later by a return", () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["B1", "B2", "B3"]);
    const first = shop.given("B1");
    const cancel = (row: Row) =>
      shop.call("claims.claim.cancel", {
        claim: row.id,
        version: shop.detail(row).claim.version,
        reason: "Hasta vazgeçti",
      });
    const sale = shop.detail(first).sale?.id;
    expect(
      shop.refused("pos.cart.void", { cart: sale, version: 1, reason: "x" })
        .message
    ).toContain("reçeteyi kendi sayfasından");
    cancel(first);
    expect(shop.held("Kasa")).toBe(0);
    expect(shop.held("Kurum alacağı")).toBe(0);
    expect(shop.notices("sale")).toHaveLength(0);
    expect(
      shop.refused("claims.claim.cancel", {
        claim: first.id,
        version: shop.detail(first).claim.version,
        reason: "x",
      }).code
    ).toBe("WRONG_STATUS");
    expect(
      shop.call<{ html: string }>("outputs.render", {
        output: "claim-back",
        record: first.id,
      }).html
    ).toContain("İPTAL EDİLDİ");

    const second = shop.given("B2", { examFee: 0 });
    shop.call("claims.notice.markDone", {
      notices: shop.notices("sale").map(({ id }) => id),
    });
    const day = shop.call<{
      day: string;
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
    shop.moveTo("2026-12-23");
    shop.funds(100);
    cancel(second);
    expect(shop.held("Kurum alacağı")).toBe(0);
    // Already reported to İTS: the box coming back is a notice of its own.
    expect(shop.notices("sale_cancel")).toMatchObject([{ box_count: 1 }]);
    const [back] = shop
      .rows("pos.sale")
      .filter(({ kind }) => kind === "return") as [Row];
    expect(
      shop.refused("pos.cart.void", {
        cart: back.id,
        version: back.version,
        reason: "x",
      }).message
    ).toContain("reçeteyi kendi sayfasından");
  });
});

describe("an institution's month", () => {
  const openMonth = () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["B1", "B2", "B3", "B4"]);
    const month = (): Row => shop.rows("claims.period")[0] as Row;
    const view = (): PeriodView =>
      shop.call<PeriodView>("claims.period.detail", { period: month().id });
    const step = (operation: string, more: object = {}) => ({
      channel: `claims.period.${operation}`,
      input: {
        period: month().id,
        version: month().version,
        ...(operation === "finalize" ? { accept: ["month_not_over"] } : {}),
        ...more,
      },
    });
    return {
      ...shop,
      month,
      view,
      run: (operation: string, more?: object) => {
        const { channel, input } = step(operation, more);
        return shop.call(channel, input);
      },
      refusedStep: (operation: string, more?: object) => {
        const { channel, input } = step(operation, more);
        return shop.refused(channel, input);
      },
    };
  };

  it("is invoiced a line for each reason of a sale without VAT", () => {
    const shop = openMonth();
    const cards = ["351", null, "350"].map((exemption, n) =>
      shop.stocked({
        name: `Krem ${String(n + 1)}`,
        medicine: true,
        vat_rate: 0,
        exemption,
      })
    );
    const row = shop.claim();
    for (const { id } of cards)
      shop.call("claims.claim.addLine", { claim: row.id, product: id });
    shop.call(
      "claims.claim.complete",
      shop.finish(row, { approval: answer(0, 300) })
    );
    shop.run("check");
    expect(shop.refusedStep("finalize", { reference: "S1" }).message).toContain(
      "“Krem 2” KDV'siz satılıyor."
    );
    shop.save(
      "catalog.product",
      { exemption: "351" },
      shop.call<Row>("catalog.product:get", cards[1]?.id)
    );
    shop.run("finalize", { reference: "S1" });
    expect(
      shop.call<{ document: { lines: object[] } }>("billing.invoice.detail", {
        invoice: shop.view().invoice?.id,
      }).document.lines
    ).toMatchObject([
      { exemptionCode: "350", unitPrice: 100 * ONE },
      { exemptionCode: "351", unitPrice: 200 * ONE },
    ]);
  });

  it("lists what is wrong, is billed once, takes a deduction and is paid", () => {
    const shop = openMonth();
    shop.given("B1", { examFee: 0, group: "A" });
    shop.given("B2", { group: "A", seqNo: 4 });
    const cream = shop.stocked({ name: "Şurup", medicine: true, vat_rate: 0 });
    const bare = shop.claim();
    shop.call("claims.claim.addLine", { claim: bare.id, product: cream.id });
    shop.call(
      "claims.claim.complete",
      shop.finish(bare, { approval: answer(0, 100, { group: "A" }) })
    );
    shop.claim();
    const refused = shop.claim();
    shop.call("claims.claim.reject", {
      claim: refused.id,
      version: refused.version,
      reason: "Rapor yok",
    });
    expect(shop.view().issues.map(({ kind }) => kind)).toEqual([
      "draft",
      "rejected",
      "notice",
      "notice",
      "boxes",
      "gap",
      "gap",
    ]);
    expect(shop.refusedStep("finalize", { reference: "S1" }).message).toContain(
      "kontrol listesini"
    );
    expect(
      shop.refused("claims.period.deduction", {
        period: shop.month().id,
        amount: 1,
        reason: "x",
      }).message
    ).toContain("henüz faturalanmadı");
    shop.run("check");
    // A prescription after the check opens the month again.
    shop.given("B3", { examFee: tl(20), group: "A" }, {});
    expect(shop.month()).toMatchObject({ status: "open" });
    shop.run("check");
    // The institution's invoice needs why the cream has no VAT; the program does not suppose it.
    expect(shop.refusedStep("finalize", { reference: "S1" }).message).toContain(
      "“Şurup” KDV'siz satılıyor."
    );
    shop.save(
      "catalog.product",
      { exemption: "351" },
      shop.call<Row>("catalog.product:get", cream.id)
    );
    shop.run("finalize", { reference: "S1" });
    expect(shop.view()).toMatchObject({
      issues: [],
      invoice: { number: expect.any(String) },
    });
    expect(shop.held("Kurum alacağı")).toBe(0);
    // 80 + 80 + 100 + 80, less the visit fee the pharmacy collected.
    expect(shop.debt(shop.institution)).toBe(tl(320));
    expect(shop.month()).toMatchObject({ status: "finalized" });
    expect(shop.refusedStep("check").code).toBe("WRONG_STATUS");
    expect(shop.refusedStep("finalize", { reference: "S2" }).message).toBe(
      "Bu dönem sonlandırılmış."
    );
    const money = (amount: number, more: object) => ({
      period: shop.month().id,
      amount: tl(amount),
      ...more,
    });
    const late = shop.claim();
    shop.addBox(late, CODES[1], "B4");
    expect(
      shop.refused("claims.claim.recordManual", {
        ...answer(20, 80, { group: "A" }),
        claim: late.id,
        version: shop.detail(late).claim.version,
      }).fields
    ).toMatchObject([{ field: "group" }]);
    expect(
      shop.refused("claims.claim.cancel", {
        claim: shop.view().claims[0]?.id,
        version: shop.view().claims[0]?.version,
        reason: "x",
      }).code
    ).toBe("WRONG_STATUS");
    expect(
      shop.refused("claims.period.deduction", money(999, { reason: "x" }))
        .fields
    ).toMatchObject([{ field: "amount" }]);
    shop.call(
      "claims.period.deduction",
      money(20, { reason: "Eksik rapor", claim: shop.view().claims[0]?.id })
    );
    expect(shop.view().deductions).toMatchObject([
      { amount: tl(20), reason: "Eksik rapor", claim: "RC000001" },
    ]);
    const paid = { date: "2026-12-22" };
    expect(
      shop.refused("claims.period.markPaid", money(999, paid)).fields
    ).toMatchObject([{ field: "amount" }]);
    expect(
      shop.refused("claims.period.markPaid", money(1, { date: "2027-01-01" }))
        .fields
    ).toMatchObject([{ field: "date" }]);
    shop.call("claims.period.markPaid", money(300, paid));
    expect(shop.debt(shop.institution)).toBe(0);
    expect(shop.month()).toMatchObject({ status: "paid" });
    expect(
      shop.call<{ html: string }>("outputs.render", {
        output: "period-summary",
        record: shop.month().id,
      }).html
    ).toContain("DÖNEM İCMALİ");
    // The paper's own sum closes: the total, less what the patients paid and the fees.
    const amountOf = (label: string): number => {
      const found = new RegExp(
        `<td>${label}</td><td class="num">(-?[\\d.,]+) TL`
      ).exec(
        shop.call<{ html: string }>("outputs.render", {
          output: "period-summary",
          record: shop.month().id,
        }).html
      )?.[1] as string;
      return Number(found.replaceAll(".", "").replace(",", "."));
    };
    expect(amountOf("Hasta payı")).toBeLessThan(0);
    expect(amountOf("Muayene payı")).toBe(-20);
    expect(
      amountOf("Reçete toplamı") +
        amountOf("Hasta payı") +
        amountOf("Muayene payı")
    ).toBe(amountOf("Kurumdan alacak"));
    const [values] = shop
      .call<{ rows: { values: object }[] }>("dashboard.report.page", {
        id: "claims.periods",
        request: { filters: {}, limit: 5, grouping: null },
      })
      .rows.map((row) => row.values);
    expect(values).toMatchObject({
      period: expect.stringMatching(/^\d{2}\.\d{4}$/) as string,
      claims: 4,
      billed: tl(340),
      fees: tl(20),
      deducted: tl(20),
      open: 0,
    });
  });

  it("closes its account with what the summary asks for: the invoice less the fees collected", () => {
    const shop = openMonth();
    shop.given("B1", { examFee: tl(20) });
    shop.given("B2", { examFee: tl(20) });
    shop.run("check");
    shop.run("finalize", { reference: "S1" });
    const month = shop.month();
    expect(month).toMatchObject({ institution_total: tl(120) });
    expect(shop.debt(shop.institution)).toBe(tl(120));
    const htmlOf = (output: string, record: unknown): string =>
      shop.call<{ html: string }>("outputs.render", { output, record }).html;
    const invoice = htmlOf("invoice", shop.view().invoice?.id);
    // 80 + 80 billed; the 40 the patients paid for the visit came off it.
    expect(invoice).toMatch(/Ödenen<\/td><td class="num">40,00 TL/u);
    expect(invoice).toMatch(/Kalan<\/td><td class="num">120,00 TL/u);
    expect(htmlOf("period-summary", month.id)).toContain("120,00 TL");
    const statement = htmlOf("account-statement", shop.institution.id);
    expect(statement).toContain("Hastadan alınan muayene payı");
    expect(htmlOf("reconciliation", shop.institution.id)).toContain(
      "Hastadan alınan muayene payı"
    );
    shop.call("claims.period.markPaid", {
      period: month.id,
      amount: tl(120),
      date: "2026-12-22",
    });
    expect(shop.debt(shop.institution)).toBe(0);
    expect(shop.month()).toMatchObject({ status: "paid" });
  });

  it("whose invoice was cancelled is invoiced again, and owes the same", () => {
    const shop = openMonth();
    shop.given("B1");
    shop.run("check");
    shop.run("finalize", { reference: "S1" });
    const owed = shop.debt(shop.institution);
    const first = shop.view().invoice as { id: string; number: string };
    expect(shop.refusedStep("invoice").message).toContain("zaten var");
    shop.call("billing.invoice.cancel", { invoice: first.id });
    expect(shop.view().invoice).toMatchObject({ isCancelled: true });
    shop.run("invoice");
    const second = shop.view().invoice as { id: string; number: string };
    expect(second.id).not.toBe(first.id);
    expect(shop.debt(shop.institution)).toBe(owed);
    const { html } = shop.call<{ html: string }>("outputs.render", {
      output: "account-statement",
      record: shop.institution.id,
    });
    expect(html).toContain(second.number);
    expect(html).not.toContain(first.number);
  });

  it("without anything given has no invoice", () => {
    const shop = openMonth();
    const only = shop.given("B1");
    shop.call("claims.claim.cancel", {
      claim: only.id,
      version: only.version,
      reason: "x",
    });
    shop.run("check");
    expect(shop.refusedStep("finalize", { reference: "S1" }).message).toContain(
      "tamamlanan reçete yok"
    );
    expect(
      shop.refusal("claims.period:save", {
        id: shop.month().id,
        version: shop.month().version,
      })
    ).toBe("WRONG_STATUS");
    expect(shop.refused("claims.period.detail", { period: "yok" }).code).toBe(
      "NOT_FOUND"
    );
  });

  it("the patients paid themselves is closed without an invoice", () => {
    const shop = openMonth();
    shop.given("B1", { patientShare: tl(20), institutionShare: 0 });
    shop.run("check");
    // A cancelled prescription opens a checked month as well.
    const second = shop.given("B2", {
      patientShare: tl(20),
      institutionShare: 0,
    });
    shop.run("check");
    shop.call("claims.claim.cancel", {
      claim: second.id,
      version: shop.detail(second).claim.version,
      reason: "x",
    });
    expect(shop.month()).toMatchObject({ status: "open" });
    shop.run("check");
    expect(shop.run("finalize", { reference: "S1" })).toEqual({
      invoice: null,
    });
  });
});

describe("a patient's report", () => {
  it("is kept with its days left; its end is not before its start", () => {
    const shop = openPharmacy();
    const values = {
      patient: shop.patient.id,
      report_no: "R1",
      ends_on: "2027-01-01",
    };
    shop.save("claims.report", values);
    expect(shop.rows("claims.report")).toMatchObject([
      { days_left: 10, patient_name: "Elif Kara" },
    ]);
    expect(
      shop.rows("claims.report", {
        filters: { patient: [shop.patient.id], ends: { from: "2027-02-01" } },
      })
    ).toHaveLength(0);
    expect(
      shop.refused("claims.report:save", { ...values, starts_on: "2027-03-01" })
        .fields
    ).toMatchObject([{ field: "ends_on" }]);
  });
});

describe("the İTS notices", () => {
  it("follow a box back to the depot, thrown away and taken back", () => {
    const shop = openPharmacy();
    const receipt = shop.receive(CODES[1], ["B1", "B2"]);
    expect(shop.notices()).toMatchObject([{ kind: "purchase", box_count: 2 }]);
    expect(receipt.id).toBeDefined();
    const list = shop.call<{ rows: { lot: string }[] }>("expiry.list", {});
    expect(list.rows).toHaveLength(1);
    expect(shop.refused("claims.notice.boxes", { notice: "yok" }).code).toBe(
      "NOT_FOUND"
    );
    const [notice] = shop.notices() as [Row];
    expect(
      shop.refusal("claims.notice:remove", {
        id: notice.id,
        version: notice.version,
      })
    ).toBe("WRONG_STATUS");
    // A sale taken back before it was reported leaves nothing to report.
    const sale = (): string => {
      const { id } = shop.cart();
      shop.call("pos.cart.scan", {
        cart: id,
        text: shop.matrix(CODES[1], "B1"),
      });
      return shop.complete([cash(100)]).id;
    };
    const voided = (cart: string) =>
      shop.call("pos.cart.void", {
        cart,
        version: shop.call<{ cart: { version: number } }>("pos.sale.detail", {
          sale: cart,
        }).cart.version,
        reason: "Yanlış",
      });
    voided(sale());
    expect(shop.notices("sale")).toHaveLength(0);
    const second = sale();
    shop.call("claims.notice.markDone", {
      notices: shop.notices("sale").map(({ id }) => id),
    });
    voided(second);
    expect(shop.notices("sale_cancel")).toHaveLength(1);
    // Given back and the return undone: the box is out, as İTS was told; nothing is left to say.
    const third = sale();
    const { cart } = shop.call<{ cart: { lines: { id: string }[] } }>(
      "pos.sale.detail",
      { sale: third }
    );
    const back = shop.call<{ id: string }>("pos.return.create", {
      requestId: "iade-1",
      sale: third,
      reason: "Yanlış",
      lines: [{ line: cart.lines[0]?.id, quantity: 10_000 }],
    });
    expect(shop.notices("sale_cancel")).toHaveLength(1);
    voided(back.id);
    expect(shop.notices("sale_cancel")).toHaveLength(0);
    expect(shop.notices("sale")).toHaveLength(1);
  });
});
