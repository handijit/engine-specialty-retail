// What is taken back on a later day stays on its own day and is taken off on that one: in every
// report that asks for a period, in a customer's statement, and in a file of version 1.
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { packJournal } from "@handijitcom/data/sqlite";
import { REPORTS } from "@handijitcom/engine-specialty-retail";
import { describe, expect, it, onTestFinished } from "vitest";

import { openJeweller } from "../support/jeweller";
import { changedSince, DATED, reportsOn } from "../support/past";
import { CODES, openPharmacy } from "../support/pharmacy";
import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";
import { cash, openCounter, request, tl } from "../support/till";

const FIRST = "2026-12-22";
const NEXT = "2026-12-24";

type Values = Readonly<Record<string, unknown>>;
const valuesOf = (
  shop: Pick<Shop, "call">,
  id: string,
  filters: object
): Values[] =>
  shop
    .call<{ rows: { values: Values }[] }>("dashboard.report.page", {
      id,
      request: { filters, limit: 500, grouping: null },
    })
    .rows.map(({ values }) => values);
const between = (from: string, to: string) => ({
  period: { from, to },
});
const total = (rows: readonly Values[], key: string): number =>
  rows.reduce((sum, row) => sum + Number(row[key]), 0);
const voidSale = (shop: Pick<Shop, "call">, sale: string): void => {
  const { cart } = shop.call<{ cart: { id: string; version: number } }>(
    "pos.sale.detail",
    { sale }
  );
  shop.call("pos.cart.void", {
    cart: cart.id,
    version: cart.version,
    reason: "Yanlış",
  });
};

describe("a prescription taken back", () => {
  const shares = (shop: Pick<Shop, "call">, from: string, to: string) => {
    const rows = valuesOf(shop, "claims.list", between(from, to));
    return [total(rows, "patient_share"), total(rows, "institution_share")];
  };

  it("stays on the day it was answered and comes off on the day it was cancelled", () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["A1", "A2", "A3"]);
    const [first] = [shop.given("A1"), shop.given("A2")] as [Row, Row];
    const same = shop.given("A3");
    const cancel = ({ id }: Row): void => {
      shop.call("claims.claim.cancel", {
        claim: id,
        version: shop.detail({ id }).claim.version,
        reason: "Yanlış hasta",
      });
    };
    cancel(same);
    expect(shares(shop, FIRST, FIRST)).toEqual([tl(40), tl(160)]);

    shop.moveTo(NEXT);
    cancel(first);
    expect(shares(shop, FIRST, FIRST)).toEqual([tl(40), tl(160)]);
    expect(shares(shop, NEXT, NEXT)).toEqual([tl(-20), tl(-80)]);
    expect(shares(shop, FIRST, NEXT)).toEqual([tl(20), tl(80)]);
    expect(valuesOf(shop, "claims.list", between(NEXT, NEXT))).toMatchObject([
      { status_name: "Geri alındı", note: "Yanlış hasta", auth_no: "TA1" },
    ]);
  });

  it("is answered on the day the answer was written, and again when it is corrected", () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["A1"]);
    const [asked, refused] = [shop.claim(), shop.claim()] as [Row, Row];
    shop.addBox(asked, CODES[1], "A1");
    const answer = (patient: number): void => {
      shop.call("claims.claim.recordManual", {
        claim: asked.id,
        version: shop.detail(asked).claim.version,
        authNo: "T1",
        patientShare: tl(patient),
        institutionShare: tl(80),
      });
    };
    shop.moveTo("2026-12-23");
    answer(20);
    shop.call("claims.claim.reject", {
      claim: refused.id,
      version: refused.version,
      reason: "Rapor yok",
    });
    expect(shares(shop, FIRST, FIRST)).toEqual([0, 0]);
    expect(
      valuesOf(shop, "claims.list", between("2026-12-23", "2026-12-23")).map(
        ({ status_name }) => status_name
      )
    ).toEqual(expect.arrayContaining(["Onaylı", "Reddedildi"]));
    shop.moveTo(NEXT);
    answer(30);
    expect(shares(shop, "2026-12-23", "2026-12-23")).toEqual([tl(20), tl(80)]);
    expect(shares(shop, NEXT, NEXT)).toEqual([tl(10), 0]);
    expect(
      shop.refused("claims.claim.reject", {
        claim: refused.id,
        version: shop.detail(refused).claim.version,
        reason: "Yine",
      }).code
    ).toBe("WRONG_STATUS");
  });
});

describe("the register of controlled medicines", () => {
  const listed = (shop: Pick<Shop, "call">): unknown[] =>
    valuesOf(shop, "claims.controlled", {}).map(({ day, name }) => [name, day]);

  it("reads each day by the mark of that day", () => {
    const shop = openPharmacy();
    const [marked, plain] = shop.medicines as [Row, Row];
    shop.receive(CODES[0], ["A1"]);
    shop.receive(CODES[1], ["B1"]);
    expect(listed(shop)).toEqual([["İlaç 1", FIRST]]);

    shop.moveTo(NEXT);
    const card = ({ id }: Row): Row =>
      shop.call<Row>("catalog.product:get", id);
    const change = (row: Row, values: object): Row =>
      shop.save("catalog.product", values, card(row));
    change(marked, { controlled: false });
    expect(change(plain, { controlled: true })).toMatchObject({
      controlled: true,
      controlled_from: null,
      controlled_since: NEXT,
    });
    shop.receive(CODES[0], ["A2"]);
    shop.receive(CODES[1], ["B2"]);
    expect(listed(shop)).toEqual([
      ["İlaç 1", FIRST],
      ["İlaç 2", NEXT],
    ]);

    // The mark was wrong from the start: its day goes back, and the register with it.
    change(plain, { controlled_from: FIRST });
    change(marked, { controlled: true, controlled_from: "2026-12-23" });
    expect(card(marked)["controlled_since"]).toBe("2026-12-23");
    expect(listed(shop)).toHaveLength(4);
    change(plain, { controlled: false, controlled_from: FIRST });
    expect(listed(shop)).toEqual([
      ["İlaç 1", FIRST],
      ["İlaç 1", NEXT],
    ]);
    // Another change of the card leaves its days alone.
    change(marked, { name: "İlaç 1" });
    expect(listed(shop)).toHaveLength(2);
    expect(
      shop.refused("catalog.product:save", {
        id: plain.id,
        version: card(plain).version,
        controlled: true,
        controlled_from: "2026-12-25",
      }).fields
    ).toMatchObject([{ field: "controlled_from" }]);
  });
});

it("an invoice cancelled on a later day stays in its day's statement", () => {
  let day = FIRST;
  const shop = openCounter(
    openShop({ now: () => Date.parse(`${day}T09:00:00.000Z`) })
  );
  const ayse = shop.save("party.contact", { name: "Ayşe", kind: "customer" });
  const tea = shop.stocked({ name: "Çay" });
  const issue = () => {
    const sale = shop.sale(tea, 1, [cash(100)], { customer: ayse.id });
    const draft = shop.call<Row>("billing.invoice.draft", { sale: sale.id });
    return shop.call<{ id: string; number: string }>("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
  };
  const cancel = (invoice: string): void => {
    shop.call("billing.invoice.cancel", { invoice, reason: "Yanlış" });
  };
  const lines = (from: string, to: string): string[] =>
    shop
      .call<{ rows: { label: string }[] }>("party.account.statement", {
        contact: ayse.id,
        from,
        to,
      })
      .rows.map(({ label }) => label);
  const kept = issue();
  cancel(issue().id);
  expect(lines(FIRST, FIRST)).toEqual([`Fatura ${kept.number}`]);
  day = NEXT;
  cancel(kept.id);
  expect(lines(FIRST, FIRST)).toEqual([`Fatura ${kept.number}`]);
  expect(lines(NEXT, NEXT)).toEqual([`Fatura ${kept.number} iptal edildi`]);
  expect(lines(FIRST, NEXT)).toHaveLength(2);
});

it("the reports of what is there now ask for no day", () => {
  for (const id of ["repairs.jobs", "claims.notices"])
    expect(
      (REPORTS.find((report) => report.id === id)?.filters ?? []).map(
        ({ type }) => type
      )
    ).not.toContain("dateRange");
});

describe("a day of each trade", () => {
  /** Counts every till as it should be and closes the day. */
  const closeDay = (shop: Pick<Shop, "call">): void => {
    const { items, tills } = shop.call<{
      items: { product: string; expected: number }[];
      tills: {
        summary: { expected: number; session: { id: string } };
        comparisons: { expected: number }[];
      }[];
    }>("treasury.session.read");
    shop.call("treasury.session.close", {
      counts: tills.map(({ comparisons, summary }) => ({
        sessionId: summary.session.id,
        counted: summary.expected,
        comparisons: comparisons.map((row) => ({
          ...row,
          reported: row.expected,
        })),
      })),
      ...(items.length === 0
        ? {}
        : {
            items: items.map(({ expected, product }) => ({
              product,
              counted: expected,
            })),
          }),
    });
  };

  const pharmacy = () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["A1", "A2"]);
    shop.receive(CODES[0], ["K1"]);
    const claim = shop.given("A1");
    shop.call("cooler.reading.add", { cooler: "Buzdolabı", value: 45 });
    return {
      shop,
      moveTo: shop.moveTo,
      undo: (): void => {
        shop.call("claims.claim.cancel", {
          claim: claim.id,
          version: shop.detail(claim).claim.version,
          reason: "Yanlış",
        });
        shop.save(
          "catalog.product",
          { controlled: false },
          shop.call<Row>("catalog.product:get", shop.medicines[0]?.id)
        );
        shop.call("cooler.reading.add", { cooler: "Buzdolabı", value: 50 });
      },
    };
  };
  const market = () => {
    let day = FIRST;
    const shop = openCounter(
      openShop({ now: () => Date.parse(`${day}T09:00:00.000Z`) })
    );
    const ayse = shop.save("party.contact", { name: "Ayşe", kind: "customer" });
    const tea = shop.stocked({ name: "Çay" });
    shop.save("promotions.campaign", {
      name: "Hafta sonu",
      kind: "percent",
      percent: 1_000,
      products: [tea.id],
      valid_from: "2026-12-01",
      valid_to: "2026-12-31",
    });
    const receiving = shop.call<Row>("purchase.receiving.start", {
      source: "manual",
      supplier: shop.supplier().id,
      number: "F1",
    });
    shop.call("purchase.receiving.line", {
      id: receiving.id,
      product: tea.id,
      quantity: 3 * ONE,
      unitPrice: 50 * ONE,
    });
    shop.call("purchase.receiving.scan", {
      id: receiving.id,
      product: tea.id,
      quantity: 3 * ONE,
    });
    const version = () =>
      shop.call<Row>("purchase.receiving:get", receiving.id).version;
    shop.call("purchase.receiving.post", {
      id: receiving.id,
      version: version(),
    });
    const [broken] = shop.call<{ id: string }[]>("stock.reasons", {
      scope: "scrap",
    });
    const { source } = shop.call<{ source: string }>("stock.scrap", {
      product: tea.id,
      quantity: ONE,
      reason: broken?.id,
    });
    const { id, version: cart } = shop.add(tea, 2);
    shop.call("pos.cart.discount", {
      cart: id,
      version: cart,
      discount: { amount: tl(20), reason: "Eski müşteri" },
    });
    shop.head({ customer: ayse.id });
    const sold = shop.complete([
      { method: "card", amount: tl(100) },
      { method: "account", amount: tl(60) },
    ]);
    return {
      shop,
      moveTo: (to: string): void => {
        day = to;
      },
      undo: (): void => {
        voidSale(shop, sold.id);
        shop.call("stock.movement.reverse", { source });
        shop.call("purchase.receiving.cancel", {
          id: receiving.id,
          version: version(),
          reason: "Yanlış fatura",
        });
      },
    };
  };
  const jeweller = () => {
    let day = FIRST;
    const shop = openJeweller({
      now: () => Date.parse(`${day}T09:00:00.000Z`),
    });
    const scrap = shop.gold("scrap");
    shop.funds(200_000);
    const [rule] = shop.rows("idcheck.rule");
    shop.save("idcheck.rule", { threshold: tl(50_000), image: false }, rule);
    shop.call("pos.buyback", {
      requestId: request(),
      items: [{ product: scrap.id, gross: 10 * ONE }],
      payments: [cash(54_044)],
      identity: { fullName: "Ali Er", nationalId: "10000000146" },
    });
    closeDay(shop);
    return {
      shop,
      moveTo: (to: string): void => {
        day = to;
      },
      // A closed day's sales are never voided: the next day only adds to it.
      undo: (): void => shop.funds(1_000),
    };
  };

  it("reads the same after everything of it was taken back, and after its journal was packed", () => {
    const seen = new Set<string>();
    for (const open of [pharmacy, market, jeweller]) {
      const { moveTo, shop, undo } = open();
      const before = reportsOn(shop, FIRST);
      for (const [id, rows] of Object.entries(before))
        if (rows !== "") seen.add(id);
      moveTo(NEXT);
      undo();
      expect(changedSince(shop, FIRST, before)).toEqual([]);

      const after = reportsOn(shop, NEXT);
      moveTo("2027-04-01");
      const pen = shop.product({ name: "Kalem" });
      const { data, store } = shop.engine;
      // A block is a thousand entries, and the last two blocks are never packed.
      data.transaction(() => {
        for (let turn = 0; turn < 3_000; turn += 1)
          store("controlled_mark").insert({
            product_id: pen.id,
            valid_from: "2027-04-01",
            is_controlled: 0,
          });
      });
      expect(
        packJournal(data.db as never, data.transaction as never, {
          before: "2027-05-01T00:00:00.000Z",
          limit: 100,
        })
      ).toBeGreaterThan(0);
      expect(changedSince(shop, FIRST, before)).toEqual([]);
      expect(changedSince(shop, NEXT, after)).toEqual([]);
    }
    // A report with a period that no day here fills is one nobody has asked this of.
    expect(DATED.map(({ id }) => id).filter((id) => !seen.has(id))).toEqual([]);
  });
});

/** The indexes of the third step: what names a person, a product or an employee. */
const namedIndexes = (db: DatabaseSync): string[] =>
  db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name GLOB 'retail_*_named_idx'"
    )
    .all()
    .map((row) => String(row["name"]));

it("a file of version 2 keeps every row when its indexes are made", () => {
  const shop = openPharmacy();
  shop.receive(CODES[1], ["A1", "A2"]);
  shop.given("A1");
  const { directory } = shop;
  const rows = (db: DatabaseSync) =>
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name GLOB 'retail_*' AND name <> 'retail_schema' ORDER BY name"
      )
      .all()
      .map(({ name }) => [
        name,
        db.prepare(`SELECT * FROM ${String(name)} ORDER BY id`).all(),
      ]);
  const file = new DatabaseSync(join(directory, "data", "data.sqlite"));
  const before = rows(file);
  for (const name of namedIndexes(file)) file.exec(`DROP INDEX ${name}`);
  file.exec("UPDATE retail_schema SET version = 2");
  file.close();
  shop.restart();
  const opened = new DatabaseSync(join(directory, "data", "data.sqlite"));
  onTestFinished(() => {
    opened.close();
  });
  expect(rows(opened)).toEqual(before);
  expect(namedIndexes(opened)).toHaveLength(6);
});

it("a file of version 1 opens with the days it knows", () => {
  const shop = openPharmacy();
  shop.receive(CODES[1], ["A1", "A2"]);
  shop.receive(CODES[0], ["K1"]);
  shop.given("A1");
  const gone = shop.given("A2");
  const refused = shop.claim();
  shop.call("claims.claim.reject", {
    claim: refused.id,
    version: refused.version,
    reason: "Rapor yok",
  });
  shop.moveTo(NEXT);
  shop.call("claims.claim.cancel", {
    claim: gone.id,
    version: shop.detail(gone).claim.version,
    reason: "Yanlış",
  });
  const reports = () =>
    ["claims.list", "claims.controlled"].map((id) =>
      [FIRST, NEXT].map((day) =>
        valuesOf(shop, id, between(day, day))
          .map((row) => JSON.stringify({ ...row, id: null }))
          .sort()
      )
    );
  const before = reports();
  const file = new DatabaseSync(join(shop.directory, "data", "data.sqlite"));
  file.exec(`DROP TABLE retail_claim_answer; DROP TABLE retail_controlled_mark; DROP INDEX retail_claim_search_idx;
    ${namedIndexes(file)
      .map((name) => `DROP INDEX ${name};`)
      .join("\n")}
    UPDATE retail_schema SET version = 1;`);
  file.close();
  shop.restart();
  expect(reports()).toEqual(before);
});
