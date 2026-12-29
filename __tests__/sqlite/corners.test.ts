// The counter's corners: prices that are not there, rules that change under an open sale, goods and
// money that go back by an unusual way, and the programs with fewer modules.
import {
  defineRetailProgram,
  finenessOf,
  MODULE_LIST,
  SETTING,
} from "@handijitcom/engine-specialty-retail";
import { ean13CheckDigit } from "@handijitcom/domain-product";
import { describe, expect, it } from "vitest";

import { openJeweller } from "../support/jeweller";
import { CODES, openPharmacy } from "../support/pharmacy";
import { ONE, openShop, writeAddress } from "../support/shop";
import type { Row } from "../support/shop";
import { cash, openCounter, request, tl } from "../support/till";
import type { CartView, Done } from "../support/till";

type Counter = ReturnType<typeof openCounter>;
const customer = (shop: Counter, values: object = {}): Row =>
  shop.save("party.contact", {
    name: "Ayşe Kara",
    kind: "customer",
    ...values,
  });
const ean = (body: string) => `${body}${String(ean13CheckDigit(body))}`;
const change = (shop: Counter, values: object, n = 0) => {
  const { id, version } = shop.cart().lines[n]!;
  return { line: id, version, ...values };
};
const html = (shop: Counter, output: string, record: string): string =>
  shop.call<{ html: string }>("outputs.render", { output, record }).html;
const setting = (shop: Counter, key: string, value: unknown) =>
  shop.call("core.settings.save", { key, value });
const closeDay = (shop: Counter): void => {
  const { tills } = shop.call<{
    tills: {
      summary: { session: { id: string }; expected: number };
      comparisons: { expected: number }[];
    }[];
  }>("treasury.session.read");
  shop.call("treasury.session.close", {
    counts: tills.map(({ comparisons, summary }) => ({
      sessionId: summary.session.id,
      counted: summary.expected,
      comparisons: comparisons.map((each) => ({
        ...each,
        reported: each.expected,
      })),
    })),
  });
};

describe("gold without the day's table", () => {
  it("has no price until it is written, and no labour until the table has it", () => {
    const shop = openCounter();
    const gold = (values: object): Row =>
      shop.product({ sale_price: null, carat: "22", ...values });
    const coin = gold({
      name: "Çeyrek",
      gold: "coin",
      price_key: "coin.quarter",
    });
    const scrap = gold({ name: "Hurda", gold: "scrap", unit: "g" });
    const bangle = gold({ name: "Bilezik", gold: "jewel", tracking: "serial" });
    const { id } = shop.cart();
    const add = { cart: id, product: coin.id };
    expect(shop.refused("pos.cart.add", add).message).toContain(
      "satış fiyatı girilmemiş"
    );
    const goods = { product: scrap.id, gross: ONE };
    expect(shop.refused("pos.goods.value", goods).message).toContain(
      "alış fiyatı girilmemiş"
    );
    expect(
      shop.refused("pos.goods.value", {
        ...goods,
        product: shop.product({ name: "Süt" }).id,
      }).message
    ).toContain("Süt altın ürünü değil");
    // A piece is not sold by its card alone.
    expect(
      shop.refused("pos.cart.add", { cart: id, product: bangle.id }).message
    ).toContain("satılan parçayı okutun");
    shop.call("pricing.daily.save", {
      day: "2026-12-22",
      rows: [{ key: "gold.24", buy: 5_900 * ONE, sell: 6_000 * ONE }],
    });
    const { id: unit } = shop.save("stock.unit", {
      product: bangle.id,
      code: "B1",
      gross: 10 * ONE,
      net: 10 * ONE,
      unit_cost: ONE,
    });
    // 10 g x 916 at our own price: no labour, no exchange price.
    expect(shop.add(bangle, 1, { unit })).toMatchObject({
      total: tl(54_960),
      lines: [{ gold: { labour: 0, bullionTotal: tl(54_960) } }],
    });
    expect(finenessOf("17")).toBe(0);
    expect(
      shop.refused("pricing.labour:save", { carat: "22", sell: 10, least: 20 })
        .fields
    ).toMatchObject([{ field: "least" }]);
  });

  it("goes back in gold when the shop gives gold back", () => {
    const shop = openJeweller();
    const quarter = shop.gold("coin");
    const other = shop.gold("coin", { name: "Gram", price_key: "coin.gram" });
    shop.add(quarter, 1);
    const sale = shop.complete([
      {
        method: "coin",
        amount: tl(5_900),
        goods: { product: other.id, gross: ONE },
      },
      cash(4_500),
    ]);
    shop.giveBack(sale, [1], {
      payments: [
        {
          method: "coin",
          amount: tl(5_900),
          goods: { product: other.id, gross: ONE },
        },
        cash(4_500),
      ],
    });
    expect([shop.onHand(quarter.id), shop.onHand(other.id)]).toEqual([0, 0]);
  });
});

describe("a price written at the register", () => {
  it("follows its rule: never, freely, or with a reason", () => {
    const shop = openCounter();
    const priced = (manual: string) => {
      const tea = shop.stocked({ name: manual, group: shop.group(manual) });
      shop.save("pricing.rule", {
        code: manual,
        name: manual,
        manual_price: manual,
        scopes: [{ type: "group", record: shop.group(manual) }],
      });
      shop.add(tea);
      const n = shop.cart().lines.length - 1;
      return (more: object = {}) =>
        change(shop, { unitPrice: 20 * ONE, ...more }, n);
    };
    const channel = "pos.cart.updateLine";
    expect(shop.refused(channel, priced("never")()).message).toContain(
      "elle değiştirilemez"
    );
    expect(shop.call<CartView>(channel, priced("free")()).lines[1]?.total).toBe(
      tl(20)
    );
    const asked = priced("reason");
    expect(shop.refused(channel, asked()).message).toContain(
      "elle değiştirildi"
    );
    expect(
      shop.call<CartView>(channel, asked({ reason: "Etiketi yanlış" })).lines[2]
        ?.total
    ).toBe(tl(20));
    // A quantity alone asks nothing.
    expect(
      shop.call<CartView>(channel, change(shop, { quantity: 2 * ONE }, 1))
        .lines[1]?.quantity
    ).toBe(2 * ONE);
  });

  it("takes the group's VAT, the nearest above it, as it is when it is sold", () => {
    const shop = openCounter();
    const food = shop.save("catalog.group", { name: "Gıda", vat_rate: 100 });
    const drink = shop.save("catalog.group", {
      name: "İçecek",
      parent: food.id,
    });
    const cola = shop.product({ group: drink.id });
    const taken = () => {
      const { vat, vat_rate: own } = shop.call<Row>(
        "catalog.product:get",
        cola.id
      );
      expect(own).toBeNull();
      const { groupName, rate, source } = (
        vat as { sale: { groupName: string; rate: number; source: string } }
      ).sale;
      return [rate, source, groupName];
    };
    expect(taken()).toEqual([100, "group", "Gıda"]);
    const own = shop.save(
      "catalog.group",
      { name: "İçecek", vat_rate: 1_000 },
      drink
    );
    expect(taken()).toEqual([1_000, "group", "İçecek"]);
    const without = shop.save("catalog.group", { vat_rate: null }, own);
    expect(taken()).toEqual([100, "group", "Gıda"]);
    shop.save("catalog.group", { parent: null }, without);
    expect(taken()).toEqual([2_000, "company", null]);
    shop.call("core.settings.save", {
      key: "company.vat_rate",
      value: 1_000,
    });
    expect(taken()).toEqual([1_000, "company", null]);
  });

  it("keeps a card's own rate only where it is not its group's", () => {
    const shop = openCounter();
    const bread = shop.save("catalog.group", { name: "Ekmek", vat_rate: 100 });
    const rate = (vat_rate: number) =>
      shop.product({ group: bread.id, vat_rate }).vat_rate;
    expect(rate(100)).toBeNull();
    // A cake at 20 % among breads at 1 %: 120 TL has 20,00 of VAT, not 1,19.
    expect(rate(2_000)).toBe(2_000);
    expect(rate(0)).toBe(0);
  });

  it("is a scale label's own amount, and needs one to be sold", () => {
    const shop = openCounter();
    shop.save("catalog.barcode-rule", {
      name: "Kasap",
      prefix: "28",
      measure: "price",
      decimals: 2,
      item_digits: 5,
      value_digits: 5,
    });
    const meat = shop.stocked({
      name: "Kıyma",
      unit: "kg",
      scale_plu: 7,
      sale_price: 40 * ONE,
    });
    const scan = (text: string) => ({ cart: shop.cart().id, text });
    const label = ean("280000702000");
    const read = shop.call<CartView | null>("pos.cart.scan", scan(label));
    expect(read?.lines).toMatchObject([{ total: tl(20), quantity: ONE / 2 }]);
    shop.head({ customer: customer(shop).id });
    const sale = shop.complete([cash(20)]);
    const draft = shop.call<Row>("billing.invoice.draft", { sale: sale.id });
    expect(
      shop.call("billing.invoice.detail", { invoice: draft.id })
    ).toMatchObject({ document: { totals: { payable: tl(20) } } });
    shop.save(
      "catalog.product",
      { sale_price: null },
      shop.call("catalog.product:get", meat.id)
    );
    expect(shop.refused("pos.cart.scan", scan(label)).message).toContain(
      "satış fiyatı girilmemiş"
    );
  });
});

describe("what may be sold", () => {
  it("is asked again when the sale ends", () => {
    const shop = openCounter();
    const wine = shop.stocked({ name: "Şarap" });
    shop.add(wine);
    shop.save("promotions.restriction", {
      code: "K1",
      name: "Satılmaz",
      kind: "blocked",
      scope: "variant",
      product: wine.id,
      message: "Bu ürün satılmıyor.",
    });
    expect(shop.refusedComplete([cash(100)]).message).toBe(
      "Şarap: Bu ürün satılmıyor."
    );
    expect(
      shop.refused("pos.cart.add", { cart: shop.cart().id, product: wine.id })
        .code
    ).toBe("RESTRICTED");
  });

  it("is no box that is not here, nor one out of date", () => {
    const shop = openPharmacy();
    const scan = (text: string) =>
      shop.refused("pos.cart.scan", { cart: shop.cart().id, text }).message;
    expect(scan(shop.matrix(CODES[1], "YOK"))).toContain("bu kutu stokta yok");
    shop.moveTo("2027-02-01");
    expect(scan(shop.matrix(CODES[1], "YOK"))).toContain(
      "son kullanma tarihi geçti"
    );
  });

  it("goes back to the lots it left, as much as comes back", () => {
    const shop = openCounter();
    const jam = shop.product({ name: "Reçel", tracking: "lot" });
    for (const [lot, expiresOn] of [
      ["A", "2027-01-01"],
      ["B", "2027-02-01"],
    ])
      shop.call("stock.enter", {
        product: jam.id,
        quantity: ONE,
        lot,
        expires_on: expiresOn,
      });
    const sale = shop.sale(jam, 2, [cash(200)]);
    shop.giveBack(sale, [1]);
    shop.giveBack(sale, [1]);
    expect(shop.onHand(jam.id)).toBe(2 * ONE);
  });
});

describe("the sales", () => {
  it("are listed by person and day, and found by their number", () => {
    const shop = openCounter();
    const tea = shop.stocked({ name: "Çay" });
    const ayse = customer(shop);
    const sale = shop.sale(tea, 1, [cash(100)], { customer: ayse.id });
    shop.sale(tea, 1, [cash(100)]);
    const listed = (filters: object) =>
      shop.rows("pos.sale", { filters }).length;
    expect(listed({ contact: [ayse.id] })).toBe(1);
    expect(listed({ day: { from: "2026-12-22", to: "2026-12-22" } })).toBe(2);
    expect(listed({ day: { to: "2026-12-21" } })).toBe(0);
    expect(shop.call("shell.search", { text: sale.number })).toMatchObject([
      { kind: "sale", id: sale.id },
    ]);
    // A person who never owed has nothing to say of an account.
    expect(html(shop, "sale-slip", sale.id)).toContain("Ayşe Kara");
  });

  it("offer the program's ways to pay with the day's rates", () => {
    const shop = openJeweller();
    const types = shop.call<{ id: string; rate: number | null }[]>("pos.types");
    const rate = (id: string) => types.find((type) => type.id === id)?.rate;
    expect([rate("cash"), rate("usd"), rate("eur")]).toEqual([
      null,
      40_000_000,
      null,
    ]);
  });

  it("take back a customer, and know an unknown one and an unknown line", () => {
    const shop = openCounter();
    shop.add(shop.stocked({ name: "Çay" }));
    shop.head({ customer: customer(shop).id, note: "Kapıda" });
    expect(shop.head({ customer: null })).toMatchObject({ customer: null });
    const { id, version } = shop.cart();
    expect(
      shop.refused("pos.cart.head", { cart: id, version, customer: "yok" }).code
    ).toBe("NOT_FOUND");
    expect(
      shop.refused("pos.lineUsage.save", {
        line: "yok",
        usage: { timesPerDay: 1 },
      }).code
    ).toBe("NOT_FOUND");
    shop.call("pos.cart.discount", {
      cart: id,
      version,
      discount: { rate: 100 },
    });
    const { version: next } = shop.cart();
    expect(
      shop.call("pos.cart.discount", {
        cart: id,
        version: next,
        discount: null,
      })
    ).toMatchObject({ total: tl(100) });
  });

  it("answer a return asked twice once, and name an exchange's own payment", () => {
    const shop = openCounter();
    const [tea, milk] = [
      shop.stocked({ name: "Çay" }),
      shop.stocked({ name: "Süt" }),
    ];
    const sale = shop.sale(tea, 1, [cash(100)]);
    const asked = { requestId: request(), payments: [cash(100)] };
    const first = shop.giveBack(sale, [1], asked);
    expect(shop.giveBack(sale, [1], asked)).toEqual(first);
    expect(shop.call("pos.cart.get", { cart: first.id })).toMatchObject({
      notices: [],
      vatBaseLines: [],
    });
    const other = shop.sale(tea, 1, [cash(100)]);
    const { cart } = shop.call<{ cart: CartView }>("pos.sale.detail", {
      sale: other.id,
    });
    shop.add(milk, 2);
    const swapped = shop.complete([cash(100)], {
      exchange: {
        sale: other.id,
        lines: [{ line: cart.lines[0]?.id, quantity: ONE }],
      },
    });
    expect(
      shop
        .call<{ payments: { label: string }[] }>("pos.sale.detail", {
          sale: swapped.id,
        })
        .payments.map(({ label }) => label)
    ).toContain("Değişim");
  });

  it("give change in lira for another currency", () => {
    const shop = openJeweller();
    shop.funds(1_000);
    shop.add(shop.gold("coin", { name: "Gram", price_key: "coin.gram" }), 1);
    const sale = shop.complete([{ method: "usd", amount: 16_000 }]);
    // 160 dolar x 40 = 6.400 lira for 6.100.
    expect(sale.change).toBe(tl(300));
    expect(shop.held("Kasa")).toBe(tl(700));
    expect(
      shop.refusedComplete([{ method: "institution", amount: 100 }]).code
    ).toBe("INVALID");
  });
});

describe("the papers", () => {
  it("say what an invoice is of, and take a collection back after its day", () => {
    let at = Date.parse("2026-12-22T09:00:00.000Z");
    const shop = openCounter(openShop({ now: () => at }));
    const ayse = customer(shop);
    const tea = shop.stocked({ name: "Çay", vat_rate: 1_000 });
    const of = (sale: string) => shop.call("billing.invoice.of", { sale });
    expect(of("yok")).toBeNull();
    const sale = shop.sale(tea, 1, [{ method: "account", amount: tl(100) }], {
      customer: ayse.id,
    });
    expect(of(sale.id)).toBeNull();
    const draft = shop.call<Row>("billing.invoice.draft", { sale: sale.id });
    expect(of(sale.id)).toMatchObject({ id: draft.id, isDraft: true });
    shop.call("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
    shop.call("billing.invoice.eDocument", {
      invoice: draft.id,
      number: "GIB2026000000001",
      uuid: "0193a3c4-7e21-4a3b-9c4d-000000000001",
    });
    const back = shop.giveBack(sale, [1]);
    expect(of(back.id)).toBeNull();
    shop.sale(tea, 1, [{ method: "account", amount: tl(100) }], {
      customer: ayse.id,
    });
    const paid = shop.call<{ id: string }>("billing.collect", {
      contact: ayse.id,
      amount: tl(100),
      method: "cash",
    });
    closeDay(shop);
    at = Date.parse("2026-12-23T09:00:00.000Z");
    shop.funds(200);
    shop.call("billing.collect.reverse", {
      movement: paid.id,
      reason: "Karşılıksız",
    });
    expect(shop.debt(ayse)).toBe(tl(100));
    expect(
      shop.refused("outputs.render", { output: "claim-back", record: "yok" })
        .code
    ).toBe("NOT_FOUND");
  });

  it("take money of another currency to that account", () => {
    const shop = openJeweller();
    const ayse = customer(shop);
    shop.call("billing.collect", {
      contact: ayse.id,
      amount: 10_000,
      method: "usd",
      accept: ["over_debt"],
    });
    expect(shop.held("Dolar kasası")).toBe(10_000);
    expect(shop.rows("party.contact")).toHaveLength(1);
  });

  it("of a jewel sold by weight and partly given back keep the special base", () => {
    const shop = openJeweller();
    const quarter = shop.gold("coin");
    shop.add(quarter, 3);
    shop.head({ customer: customer(shop).id });
    const sale = shop.complete([cash(31_200)]);
    shop.giveBack(sale, [1]);
    const draft = shop.call<Row>("billing.invoice.draft", { sale: sale.id });
    expect(
      shop.call("billing.invoice.detail", { invoice: draft.id })
    ).toMatchObject({ document: { totals: { payable: tl(20_800) } } });
  });
});

describe("the people", () => {
  it("are looked for by what is known, and refused when unknown", () => {
    const shop = openCounter();
    const ayse = customer(shop, {
      phone: "0532 111 22 33",
      tax_number: "1234567890",
    });
    const find = (asked: object) =>
      shop.call<Row[]>("party.duplicates.find", asked).map(({ id }) => id);
    expect(find({ phone: "05321112233" })).toEqual([ayse.id]);
    expect(find({ taxNumber: "1234567890" })).toEqual([ayse.id]);
    expect(find({ name: "Ayşe Kara", exclude: ayse.id })).toEqual([]);
    expect(
      shop.refused("party.duplicates.merge", {
        keep: ayse.id,
        merge: "yok",
        version: 1,
      }).code
    ).toBe("NOT_FOUND");
  });
});

describe("the identity rules", () => {
  it("come and go; without one nothing is asked", () => {
    const shop = openJeweller();
    const asked = { operation: "sale", amount: tl(1_000_000) };
    for (const { id, version } of shop.rows("idcheck.rule"))
      shop.call("idcheck.rule:remove", { id, version });
    expect(shop.call("idcheck.required", asked)).toMatchObject({
      required: false,
    });
    shop.save("idcheck.rule", {
      operation: "sale",
      threshold: tl(1_000),
      valid_from: "2026-01-01",
      source_note: "Deneme",
    });
    expect(shop.call("idcheck.required", asked)).toMatchObject({
      required: true,
    });
  });
});

describe("a campaign's list", () => {
  it("is in the order of the names; a removed one comes back", () => {
    const shop = openCounter();
    const add = (name: string) =>
      shop.save("promotions.campaign", { name, kind: "basket", percent: 500 });
    const [second, first] = [add("Şubat"), add("Çarşamba")];
    const names = (filters: object = {}) =>
      shop.rows("promotions.campaign", { filters }).map(({ name }) => name);
    expect(names()).toEqual(["Çarşamba", "Şubat"]);
    expect(names({ status: ["active"] })).toHaveLength(2);
    shop.save("promotions.campaign", { name: "Şubat sonu" }, second);
    shop.call("promotions.campaign:remove", {
      id: first?.id,
      version: first?.version,
    });
    expect(names()).toEqual(["Şubat sonu"]);
    shop.call("promotions.campaign:restore", {
      id: first?.id,
      version: (first?.version ?? 0) + 1,
    });
    expect(names()).toHaveLength(2);
  });
});

describe("the settings of the counter", () => {
  it("hold a cooler with a name of its own and limits in order", () => {
    const shop = openCounter();
    const cooler = (name: string, min = 20, max = 80) => ({ name, min, max });
    const refused = (value: unknown) =>
      shop.refused("core.settings.save", { key: SETTING.coolers, value }).code;
    expect(refused([cooler("A", 80, 20)])).toBe("INVALID");
    expect(refused([cooler("A"), cooler("A")])).toBe("INVALID");
    setting(shop, SETTING.coolers, [cooler("A"), cooler("B")]);
    expect(shop.call<object[]>("cooler.state")).toHaveLength(2);
  });
});

describe("a prescription's corners", () => {
  it("know their people, reports and papers", () => {
    const shop = openPharmacy();
    const [, second] = CODES;
    shop.receive(second, ["B1", "B2"]);
    expect(
      shop.refused("claims.claim:save", {
        patient: "yok",
        institution: shop.institution.id,
        claim_on: "2026-12-22",
        kind: "normal",
      }).fields
    ).toMatchObject([{ field: "patient" }]);
    const staff = shop.save("staff.employee", { name: "Can Er" });
    shop.save("claims.report", {
      patient: shop.patient.id,
      report_no: "R1",
      ends_on: "2027-12-01",
    });
    const row = shop.claim();
    expect(shop.refused("claims.claim.addLine", { claim: row.id }).code).toBe(
      "NOT_FOUND"
    );
    const { lines } = shop.addBox(row, second, "B1");
    shop.call("claims.claim.updateLine", {
      line: lines[0]?.id,
      version: lines[0]?.version,
      reportNo: "R1",
      isEquivalent: false,
      usage: { timesPerDay: 1, continuous: true },
    });
    expect(shop.detail(row).lines[0]?.warnings).toEqual([]);
    // Printed before the institution's answer: no amount is made up.
    expect(html(shop, "claim-back", row.id)).toContain(
      "Tutarlar henüz hesaplanmadı."
    );
    expect(html(shop, "claim-back", row.id)).not.toContain("0,00");
    shop.call(
      "claims.claim.complete",
      shop.finish(row, {
        staff: staff.id,
        approval: { authNo: "T1", patientShare: 0, institutionShare: tl(100) },
        payments: [],
      })
    );
    expect(html(shop, "claim-back", row.id)).toContain("Rapor R1");
    expect(html(shop, "claim-back", row.id)).toContain("100,00 TL");
    const [found] = shop
      .call<{ kind: string }[]>("shell.search", {
        text: "Elif Kara",
      })
      .filter(({ kind }) => kind === "claim");
    expect(found).toMatchObject({ title: `Reçete ${String(row.number)}` });
    expect(
      shop.rows("claims.claim", {
        sort: { field: "claim_on", direction: "asc" },
      })
    ).toHaveLength(1);
    expect(shop.refused("claims.claim.detail", { claim: "yok" }).code).toBe(
      "NOT_FOUND"
    );
    // Everything the patient pays nothing of goes back to the institution alone.
    closeDay(shop);
    shop.moveTo("2026-12-23");
    shop.call("claims.claim.cancel", {
      claim: row.id,
      version: shop.detail(row).claim.version,
      reason: "Yanlış hasta",
    });
    expect(shop.held("Kurum alacağı")).toBe(0);
  });

  it("without an answer is cancelled as it is, and one of a checked month opens it", () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["B1", "B2"]);
    const cancel = (row: Pick<Row, "id">) =>
      shop.call("claims.claim.cancel", {
        claim: row.id,
        version: shop.detail(row).claim.version,
        reason: "Vazgeçildi",
      });
    const draft = shop.claim();
    cancel(draft);
    expect(shop.detail(draft).claim.status).toBe("cancelled");
    const given = shop.given("B1", { examFee: 0 });
    const period = () => shop.rows("claims.period")[0] as Row;
    shop.call("claims.period.check", {
      period: period().id,
      version: period().version,
    });
    cancel(given);
    expect(period().status).toBe("open");
  });
});

describe("a prescription answered again", () => {
  const answer = (patient: number, institution: number, more: object = {}) => ({
    authNo: "T1",
    patientShare: tl(patient),
    institutionShare: tl(institution),
    ...more,
  });
  it("keeps its number in its group and takes a new one in another", () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["B1", "B2"]);
    const row = shop.claim();
    shop.addBox(row, CODES[1], "B1");
    // A second box of the same medicine is on the same line.
    expect(shop.addBox(row, CODES[1], "B2").lines).toMatchObject([
      { boxes: 2 },
    ]);
    const say = (more: object) => {
      shop.call("claims.claim.recordManual", {
        ...answer(40, 160, more),
        claim: row.id,
        version: shop.detail(row).claim.version,
      });
      return shop.detail(row).claim.seq_no;
    };
    expect(say({ group: "A", seqNo: 7 })).toBe(7);
    expect(say({ group: "A" })).toBe(7);
    expect(say({ group: "B" })).toBe(1);
    shop.call(
      "claims.claim.complete",
      shop.finish(row, { payments: [cash(40)] })
    );
    expect(
      shop.refused("claims.claim.recordManual", {
        ...answer(40, 160),
        claim: row.id,
        version: shop.detail(row).claim.version,
      }).code
    ).toBe("WRONG_STATUS");
  });

  it("paid by the patient alone goes back to the patient alone", () => {
    const shop = openPharmacy();
    const cream = shop.stocked({ name: "Krem", barcode: ean("869000000099") });
    const row = shop.claim();
    const { lines } = shop.call<ReturnType<typeof shop.detail>>(
      "claims.claim.addLine",
      { claim: row.id, text: ean("869000000099") }
    );
    expect(lines).toMatchObject([{ boxes: 0, quantity: ONE }]);
    shop.call("claims.claim.updateLine", {
      line: lines[0]?.id,
      version: lines[0]?.version,
      dosage: "2x1",
    });
    shop.call(
      "claims.claim.complete",
      shop.finish(row, {
        approval: answer(100, 0, { group: "A" }),
        payments: [cash(100)],
      })
    );
    const [month] = shop.rows("claims.period") as [Row];
    expect(
      shop.call("claims.period.check", {
        period: month.id,
        version: month.version,
      })
    ).toEqual({ issues: [] });
    closeDay(shop);
    shop.moveTo("2026-12-23");
    shop.funds(200);
    shop.call("claims.claim.cancel", {
      claim: row.id,
      version: shop.detail(row).claim.version,
      reason: "Yanlış hasta",
    });
    expect(shop.held("Kasa")).toBe(tl(200));
    expect(shop.onHand(cream.id)).toBe(10 * ONE);
  });

  it("is on its month's invoice, which is of no one sale", () => {
    const shop = openPharmacy();
    const cream = shop.stocked({ name: "Krem" });
    const row = shop.claim();
    shop.call("claims.claim.addLine", { claim: row.id, product: cream.id });
    shop.call(
      "claims.claim.complete",
      shop.finish(row, {
        approval: answer(20, 80, { group: "A" }),
        payments: [cash(20)],
      })
    );
    const month = () => shop.rows("claims.period")[0] as Row;
    for (const [step, more] of [
      ["check", {}],
      ["finalize", { reference: "S1", accept: ["month_not_over"] }],
    ] as const)
      shop.call(`claims.period.${step}`, {
        period: month().id,
        version: month().version,
        ...more,
      });
    const [invoice] = shop.rows("billing.invoice") as [Row];
    expect(invoice).toMatchObject({ sale: null });
    expect(
      shop.call("billing.invoice.detail", { invoice: invoice.id })
    ).toMatchObject({ sale: null });
    expect(
      shop.call("party.account.state", { contact: shop.institution.id })
    ).toMatchObject([{ debts: [{ label: "2026-12 A dönemi", open: tl(80) }] }]);
  });

  it("says a usage without a number of times, and calls who has no phone", () => {
    const shop = openPharmacy();
    const cream = shop.stocked({ name: "Krem" });
    const [ayse] = [customer(shop)];
    shop.add(cream);
    const cart = shop.head({ customer: ayse.id });
    const line = cart.lines[0]?.id;
    const label = (usage: object): string => {
      shop.call("pos.lineUsage.save", { line, usage });
      return shop.call<{ sheets: { html: string }[] }>("labels.usage", {
        usages: [{ type: "pos.cart_line", line }],
      }).sheets[0]!.html;
    };
    const free = label({ instructions: "Gerektikçe" });
    expect(free).toContain("Gerektikçe");
    expect(free).not.toContain("Günde");
    expect(label({ timesPerDay: 1, days: 5 })).toContain("5 gün");
    shop.complete([cash(100)]);
    shop.call("messaging.reminders.scan");
    expect(shop.call("messaging.reminders.list", {})).toMatchObject([
      { name: "Ayşe Kara", phone: null },
    ]);
  });

  it("has a box thrown away by hand among the notices", () => {
    const shop = openJeweller();
    const bangle = shop.gold("jewel");
    const piece = shop.piece(bangle, 10);
    shop.call("stock.scrap", {
      product: bangle.id,
      unit: piece.id,
      quantity: ONE,
      reason: shop.call<Row[]>("stock.reasons", { scope: "scrap" })[0]?.id,
    });
    expect(shop.rows("claims.notice")).toMatchObject([
      { kind: "destroy", source: "Stok hareketi", source_view: null },
    ]);
  });
});

describe("goods cheaper than a kuruş", () => {
  it("are invoiced as sold and as given back when no unit price says it", () => {
    const shop = openCounter();
    const pin = shop.stocked({ name: "Raptiye", sale_price: 1 }, 500);
    const dot = shop.stocked({ name: "Pul", sale_price: 17 });
    const tea = shop.stocked({ name: "Çay" });
    const ayse = customer(shop);
    const sold = (goods: Row, quantity: number) => {
      shop.add(goods, quantity);
      shop.add(tea);
      shop.head({ customer: ayse.id });
      return shop.complete([cash(101)]);
    };
    const invoiced = (sale: Done, kind: string) => {
      const { id } = shop.call<Row>(`billing.invoice.${kind}`, {
        sale: sale.id,
      });
      return shop.call<{ document: { totals: { payable: number } } }>(
        "billing.invoice.detail",
        { invoice: id }
      ).document.totals.payable;
    };
    // 150 of 206 for two kuruş are one kuruş; their own price would say two.
    const whole = sold(pin, 206);
    const { id, version } = shop.call<Row>("billing.invoice.draft", {
      sale: whole.id,
    });
    shop.call("billing.invoice.issue", { invoice: id, version });
    const back = shop.giveBack(whole, [150, 1]);
    expect(back.total).toBe(tl(100.01));
    expect(invoiced(back, "return")).toBe(back.total);
    // Three for a kuruş, one back for nothing: the two left are still a kuruş.
    const partly = sold(dot, 3);
    shop.giveBack(partly, [1, 1]);
    expect(invoiced(partly, "draft")).toBe(1);
  });
});

describe("the last corners of the day", () => {
  it("count gold by its weight and notes one by one", () => {
    const shop = openJeweller();
    const quarter = shop.gold("coin");
    shop.call("stock.enter", { product: quarter.id, quantity: ONE });
    shop.save("treasury.account", {
      name: "Has kasası",
      kind: "cash",
      currency: "HAS-G",
    });
    shop.funds(200);
    const day = shop.call<{
      tills: {
        count: string;
        summary: { session: { id: string }; expected: number };
      }[];
    }>("treasury.session.read");
    expect(day.tills.map(({ count }) => count)).toContain("total");
    shop.call("treasury.session.close", {
      counts: day.tills.map(({ count, summary }) => ({
        sessionId: summary.session.id,
        counted: summary.expected,
        comparisons: [],
        ...(count === "total" || summary.expected === 0
          ? {}
          : { breakdown: [{ value: tl(200), count: 1 }] }),
      })),
      items: [{ product: quarter.id, counted: ONE }],
    });
    expect(shop.onHand(quarter.id)).toBe(ONE);
  });

  it("know a person's gold from before, and nobody who works here", () => {
    const shop = openJeweller();
    const ayse = customer(shop, { opening_balance_has_g: 5 * ONE });
    expect(shop.call("party.contact:get", ayse.id)).toMatchObject({
      opening_balance_has_g: 5 * ONE,
    });
    shop.save("staff.employee", { name: "Can Er", phone: "0532 999 88 77" });
    expect(shop.call("party.duplicates.find", { name: "Can Er" })).toEqual([]);
    expect(
      shop.refused("pos.buyback", {
        requestId: request(),
        contact: "yok",
        items: [{ product: shop.gold("coin").id, gross: ONE }],
        payments: [cash(10_000)],
      }).fields
    ).toMatchObject([{ field: "contact" }]);
    // Labour with no floor of its own may be lowered to nothing.
    expect(
      shop.save("pricing.labour", { carat: "18", sell: 50, least: null })
    ).toMatchObject({ least: 0 });
  });

  it("open an old debt under its own name", () => {
    const shop = openCounter();
    const ayse = customer(shop, { opening_balance: tl(50) });
    expect(
      shop.call("party.account.state", { contact: ayse.id })
    ).toMatchObject([{ debts: [{ label: "Önceki borç", open: tl(50) }] }]);
  });

  it("keep a rule that asks for facts, and a repair with no fee yet", () => {
    const shop = openCounter();
    const tea = shop.stocked({ name: "Çay" });
    shop.save("promotions.restriction", {
      code: "K2",
      name: "Müşteri gerekir",
      kind: "required_fields",
      scope: "variant",
      product: tea.id,
      required_fields: "customer,note",
      message: "Müşteriyi seçin.",
    });
    expect(shop.add(tea).requiredFields).toEqual(["customer", "note"]);
    const { id: job } = shop.call<{ id: string }>("repairs.intake", {
      contact: customer(shop).id,
      piece: "Kolye",
      wanted: "Kilit",
      quantity: 3 * ONE,
    });
    const of = () => shop.call<{ job: Row }>("repairs.detail", { job }).job;
    shop.save("repairs.job", { piece: "14 ayar kolye" }, of());
    expect(of()).toMatchObject({ fee: null, piece: "14 ayar kolye" });
    const slip = html(shop, "repair-slip", job);
    expect(slip).toContain("14 ayar kolye");
    // Words break inside the 80 mm paper; a cell of amounts would push them off it.
    expect(slip).not.toMatch(/class="num">[^<]*kolye/u);
  });
});

describe("a program with fewer modules", () => {
  it("shows what it has on Bugün and prints the shop's own privacy text", () => {
    const small = openCounter(
      openShop({
        program: defineRetailProgram({
          id: "small",
          name: "Small",
          glyph: "program-frame",
          modules: MODULE_LIST.filter(
            (module) =>
              ![
                "claims",
                "repairs",
                "idcheck",
                "cooler",
                "promotions",
              ].includes(module)
          ),
        }),
      })
    );
    expect(small.call("dashboard.today")).toMatchObject({
      sold: 0,
      notices: 0,
      goldPrice: null,
    });
    const tea = small.stocked({ name: "Çay" });
    small.sale(tea, 1, [cash(100)]);
    writeAddress(small);
    expect(html(small, "privacy-notice", customer(small).id)).not.toContain(
      "reçete"
    );
    const bare = openShop({
      program: defineRetailProgram({
        id: "bare",
        name: "Bare",
        glyph: "program-frame",
        modules: ["core", "dashboard"],
      }),
    });
    expect(bare.call("dashboard.today")).toMatchObject({ sold: 0 });
  });

  it("in a month's last days has the running period among the waiting", () => {
    const shop = openPharmacy();
    shop.receive(CODES[1], ["B1"]);
    shop.given("B1");
    const periods = () =>
      shop.call<{ periods: object[] }>("dashboard.today").periods;
    expect(periods()).toEqual([]);
    shop.moveTo("2026-12-30");
    expect(periods()).toHaveLength(1);
  });
});

export type { Done };
