import { describe, expect, it } from "vitest";

import { ONE, writeAddress } from "../support/shop";
import type { Row } from "../support/shop";
import { cash } from "../support/till";
import type { CartView } from "../support/till";
import { CODES, openPharmacy } from "../support/pharmacy";

describe("the cooler's log", () => {
  it("takes a reading, asks what was done about one outside its limits, and is never changed", () => {
    const shop = openPharmacy();
    const state = () =>
      shop.call<{ name: string; isMissing: boolean; last: object | null }[]>(
        "cooler.state"
      );
    expect(state()).toMatchObject([
      { name: "Buzdolabı", isMissing: true, last: null },
    ]);
    const add = { cooler: "Buzdolabı", value: 45 };
    expect(shop.call("cooler.reading.add", add)).toMatchObject({
      isOut: false,
    });
    expect(state()).toMatchObject([
      { isMissing: false, last: { value: 45, text: "4,5 °C" } },
    ]);
    expect(
      shop.refused("cooler.reading.add", { ...add, value: 120 }).message
    ).toContain("2,0 °C ile 8,0 °C dışında");
    shop.call("cooler.reading.add", {
      ...add,
      value: 120,
      note: "Kapı açıktı",
    });
    expect(
      shop.refused("cooler.reading.add", { ...add, cooler: "Mahzen" }).code
    ).toBe("NOT_FOUND");
    const [row] = shop.rows("cooler.reading", { filters: { out: true } }) as [
      Row,
    ];
    expect(row).toMatchObject({ value: "12,0 °C", note: "Kapı açıktı" });
    expect(
      shop.rows("cooler.reading", { filters: { out: false } })
    ).toHaveLength(1);
    expect(shop.rows("cooler.reading", { search: "buzdolabı" })).toHaveLength(
      2
    );
    expect(
      shop.refusal("cooler.reading:remove", {
        id: row.id,
        version: row.version,
      })
    ).toBe("WRONG_STATUS");
    expect(
      shop.call<{ rows: { values: object }[] }>("dashboard.report.page", {
        id: "cooler.log",
        request: { filters: {}, limit: 5 },
      }).rows
    ).toHaveLength(2);
  });
});

describe("a medicine's usage", () => {
  it("is written on its label and calls the patient before it runs out", () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["B1"]);
    const { id } = shop.cart();
    shop.call("pos.cart.scan", { cart: id, text: shop.matrix(CODES[1], "B1") });
    const cart = shop.head({
      customer: shop.patient.id,
    });
    const line = cart.lines[0]?.id;
    const usage = {
      dose: ONE / 2,
      timesPerDay: 2,
      timing: "after_meal",
      days: 5,
      instructions: "Bol suyla",
    };
    expect(
      shop.refused("labels.usage", {
        usages: [{ type: "pos.cart_line", line }],
      }).code
    ).toBe("NOT_FOUND");
    expect(
      shop.refused("pos.lineUsage.save", { line, usage: {} }).fields
    ).toMatchObject([{ field: "timesPerDay" }]);
    shop.call("pos.lineUsage.save", { line, usage });
    shop.call("pos.lineUsage.save", { line, usage });
    expect(shop.call("pos.lineUsage.of", { line })).toMatchObject(usage);
    const [sheet] = shop.call<{ sheets: { html: string }[] }>("labels.usage", {
      usages: [{ type: "pos.cart_line", line }],
    }).sheets;
    expect(sheet?.html).toMatch(/Günde 2 × 0,5, tok karnına/);
    expect(sheet?.html).toContain("5 gün, Bol suyla");
    shop.complete([cash(100)]);
    shop.save("claims.report", {
      patient: shop.patient.id,
      report_no: "R1",
      ends_on: "2026-12-25",
    });
    shop.call("messaging.reminders.scan");
    type Waiting = { id: string; version: number; kind: string; name: string };
    const waiting = (kind?: string) =>
      shop.call<Waiting[]>("messaging.reminders.list", { kind });
    expect(
      waiting()
        .map(({ kind }) => kind)
        .sort()
    ).toEqual(["document-expiry", "refill"]);
    const [refill] = waiting("refill") as [Waiting];
    expect(refill).toMatchObject({ name: "Elif Kara", day: "2026-12-27" });
    shop.call("messaging.reminders.result", {
      reminder: refill.id,
      version: refill.version,
      outcome: "reached",
    });
    expect(waiting("refill")).toEqual([]);
  });
});

describe("two cards of one patient, wrongly joined", () => {
  it("go back with their own reminders, unless one was answered since", () => {
    const shop = openPharmacy();
    const twin = shop.save("party.contact", {
      name: "Elif Karaca",
      kind: "patient",
    });
    const report = (patient: string, report_no: string, ends_on: string) =>
      shop.save("claims.report", { patient, report_no, ends_on });
    const scan = () => shop.call("messaging.reminders.scan");
    type Waiting = {
      id: string;
      version: number;
      contact: string;
      day: string;
    };
    const waiting = () =>
      shop
        .call<Waiting[]>("messaging.reminders.list", {})
        .sort((a, b) => a.day.localeCompare(b.day));
    const whose = () => waiting().map(({ contact, day }) => [contact, day]);
    const merge = () =>
      shop.call("party.duplicates.merge", {
        keep: shop.patient.id,
        merge: twin.id,
        version: shop.call<Row>("party.contact:get", twin.id).version,
      });
    const unmerge = { merge: twin.id };
    report(shop.patient.id, "R1", "2026-12-25");
    report(twin.id, "R2", "2026-12-26");
    scan();
    const before = whose();
    expect(before).toHaveLength(2);

    merge();
    // The day's own scan writes for the card that stayed; the user wrote nothing.
    scan();
    expect(new Set(whose().map(([contact]) => contact))).toEqual(
      new Set([shop.patient.id])
    );
    shop.call("party.duplicates.unmerge", unmerge);
    expect(whose()).toEqual(before);

    merge();
    report(shop.patient.id, "R3", "2026-12-27");
    expect(shop.refused("party.duplicates.unmerge", unmerge).code).toBe(
      "BLOCKED"
    );
  });

  it("stay joined once a reminder the scan opened was answered", () => {
    const shop = openPharmacy();
    const twin = shop.save("party.contact", {
      name: "Elif Karaca",
      kind: "patient",
    });
    shop.save("claims.report", {
      patient: twin.id,
      report_no: "R2",
      ends_on: "2026-12-26",
    });
    shop.call("party.duplicates.merge", {
      keep: shop.patient.id,
      merge: twin.id,
      version: twin.version,
    });
    shop.call("messaging.reminders.scan");
    const [reminder] = shop.call<{ id: string; version: number }[]>(
      "messaging.reminders.list",
      {}
    );
    shop.call("messaging.reminders.result", {
      reminder: reminder?.id,
      version: reminder?.version,
      outcome: "reached",
    });
    expect(
      shop.refused("party.duplicates.unmerge", { merge: twin.id }).code
    ).toBe("BLOCKED");
  });
});

describe("a medicine kept for a patient", () => {
  it("has its slip; one the patient owes does not", () => {
    const shop = openPharmacy();
    const cream = shop.stocked({ name: "Krem" });
    const debt = (kind: string): Row =>
      shop.save("stock.item-debt", {
        kind,
        contact: shop.patient.id,
        product: cream.id,
        quantity: ONE,
      });
    const slip = (record: string) => ({ output: "deposit-slip", record });
    const { html } = shop.call<{ html: string }>(
      "outputs.render",
      slip(debt("held_for_customer").id)
    );
    expect(html).toContain("EMANET İLAÇ FİŞİ");
    expect(html).toContain("Mali değeri yoktur, bilgi amaçlıdır.");
    expect(
      shop.refused("outputs.render", slip(debt("short_given").id)).code
    ).toBe("WRONG_STATUS");
  });

  it("is told of the pharmacy by its legal name and address, not before it has one", () => {
    const shop = openPharmacy();
    const notice = { output: "privacy-notice", record: shop.patient.id };
    expect(shop.refused("outputs.render", notice).message).toContain(
      "Ayarlar › Firma"
    );
    writeAddress(shop);
    const words = () =>
      shop.call<{ html: string }>("outputs.render", notice).html;
    expect(words()).toContain("reçete, rapor ve ilaç bilginiz");
    expect(words()).toMatch(
      /Veri sorumlusu:<\/strong> Demir Ticaret, Çarşı Cad\. 4/
    );
    writeAddress(shop, { legal_name: "Demir Eczacılık Ltd. Şti." });
    expect(words()).toMatch(
      /Veri sorumlusu:<\/strong> Demir Eczacılık Ltd\. Şti\., Çarşı/
    );
  });
});

describe("a supplier's document", () => {
  it("is printed as what came in, never as an invoice of ours", () => {
    const shop = openPharmacy();
    const { id } = shop.receive(CODES[1], ["B1"]);
    const print = (output: string) => ({ output, record: id });
    expect(
      shop.call<{ html: string }>("outputs.render", print("receiving-slip"))
        .html
    ).toContain("MAL KABUL FİŞİ");
    expect(shop.refused("outputs.render", print("invoice")).message).toBe(
      "Fatura bulunamadı."
    );
  });
});

describe("the reports of the counter", () => {
  it("say what was sold, paid, given away and is still owed", () => {
    const shop = openPharmacy();
    const page = (id: string, filters: object = {}) =>
      shop
        .call<{ rows: { values: Record<string, unknown> }[] }>(
          "dashboard.report.page",
          { id, request: { filters, limit: 20, grouping: null } }
        )
        .rows.map(({ values }) => values);
    const cream = shop.stocked({ name: "Krem" });
    shop.add(cream, 2);
    const line = shop.cart().lines[0];
    shop.call<CartView>("pos.cart.updateLine", {
      line: line?.id,
      version: line?.version,
      unitPrice: 90 * ONE,
      reason: "Komşu",
    });
    shop.head({ customer: shop.patient.id });
    const sale = shop.complete([
      cash(100),
      { method: "account", amount: 8_000 },
    ]);
    shop.giveBack(sale, [1]);
    const period = { period: { from: "2026-12-01", to: "2026-12-31" } };
    expect(page("pos.turnover", period)).toMatchObject([
      { hour: "12:00", sales: 1, sold: 18_000, returned: 9_000, net: 9_000 },
    ]);
    expect(page("pos.products", period)).toMatchObject([
      { name: "Krem", quantity: ONE, gross: 9_000 },
    ]);
    expect(page("pos.discounts", period)).toMatchObject([
      { kind_name: "Fiyat değişti", amount: 2_000, reason: "Komşu" },
    ]);
    expect(page("treasury.cashiers", period)).toMatchObject([
      { cashier: "–", sales: 1, sold: 18_000, returned: 9_000 },
    ]);
    expect(
      page("treasury.payments", period).reduce(
        (sum, { net }) => sum + (net as number),
        0
      )
    ).toBe(9_000);
    expect(page("party.debtors", { as_of: "2026-12-22" })).toSatisfy(
      (rows: { days: number }[]) => rows.every(({ days }) => days === 0)
    );
  });
});
