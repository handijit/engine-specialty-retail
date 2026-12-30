import { describe, expect, it } from "vitest";

import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";

const enter = (shop: Shop, product: Row, quantity: number, extra = {}) =>
  shop.call<{ source: string }>("stock.enter", {
    product: product.id,
    quantity: quantity * ONE,
    ...extra,
  });
const reason = (shop: Shop, scope = "scrap") =>
  shop.call<{ id: string }[]>("stock.reasons", { scope })[0]!.id;
const lots = (shop: Shop) => shop.rows("stock.lot");
const fields = (refusal: { fields: { field: string }[] }) =>
  refusal.fields.map(({ field }) => field);

describe("the warehouses", () => {
  it("start with the shop, which cannot go", () => {
    const shop = openShop();
    const [own] = shop.rows("stock.warehouse");
    expect(own).toMatchObject({ code: "MAĞAZA", kind: "store" });
    expect(
      shop.refused("stock.warehouse:remove", {
        id: own!.id,
        version: own!.version,
      }).code
    ).toBe("WRONG_STATUS");
    const back = shop.save("stock.warehouse", {
      code: "ARKA",
      name: "Arka depo",
    });
    const renamed = shop.save("stock.warehouse", { name: "Bodrum" }, back);
    expect(shop.rows("stock.warehouse", { search: "bod" })).toHaveLength(1);
    shop.call("stock.warehouse:remove", {
      id: renamed.id,
      version: renamed.version,
    });
    expect(shop.rows("stock.warehouse")).toHaveLength(1);
    expect(shop.answer("stock.warehouse:get", "yok")).toMatchObject({
      ok: false,
    });
  });
});

describe("pieces kept one by one", () => {
  it("cost what their card says and tell their own movements", () => {
    const shop = openShop();
    const ring = shop.product({
      tracking: "serial",
      purchase_price: 120 * ONE,
      vat_rate: 2_000,
    });
    const [first] = [1, 2].map(() =>
      shop.save("stock.unit", { product: ring.id, gross: ONE, net: ONE })
    ) as [Row, Row];
    expect(first["unit_cost"]).toBe(100 * ONE);
    expect(
      shop.call("stock.item.movements", { product: ring.id })
    ).toMatchObject({ total: 2 });
    expect(
      shop.call("stock.item.movements", { product: ring.id, unit: first.id })
    ).toMatchObject({ total: 1, rows: [{ serialNo: first["code"] }] });
  });
});

describe("goods by the count", () => {
  it("say they were entered by hand, a lot too, at the card's cost", () => {
    const shop = openShop();
    const milk = shop.product({
      tracking: "lot",
      purchase_price: 101 * ONE,
      vat_rate: 100,
    });
    enter(shop, milk, 2, { lot: "L1", expires_on: "2027-03-01", note: "Raf" });
    expect(
      shop.call("stock.item.movements", { product: milk.id })
    ).toMatchObject({ rows: [{ kind: "opening", lotNo: "L1", note: "Raf" }] });
    expect(shop.call("stock.item.view", { product: milk.id })).toMatchObject({
      averageCost: 100 * ONE,
    });
  });

  it("come in on a shelf, are scrapped with a reason and come back when undone", () => {
    const shop = openShop();
    const milk = shop.product();
    enter(shop, milk, 10, { shelf: "A1", note: "Sayımdan" });
    expect(shop.onHand(milk.id)).toBe(10 * ONE);
    const { source } = shop.call<{ source: string }>("stock.scrap", {
      product: milk.id,
      quantity: 4 * ONE,
      reason: reason(shop),
    });
    expect(shop.onHand(milk.id)).toBe(6 * ONE);
    expect(shop.call("stock.movement.reverse", { source })).toEqual({
      reversed: 1,
    });
    expect(shop.onHand(milk.id)).toBe(10 * ONE);
    expect(shop.refused("stock.movement.reverse", { source: "SH9" }).code).toBe(
      "NOT_FOUND"
    );
    expect(
      shop.refused("stock.scrap", {
        product: milk.id,
        quantity: 11 * ONE,
        reason: reason(shop),
      })
    ).toMatchObject({ details: { reason: "shortage", onHand: 10 * ONE } });
    expect(shop.call("stock.item.view", { product: milk.id })).toMatchObject({
      stock: { onHand: 10 * ONE },
    });
    expect(
      shop.call<{ rows: unknown[] }>("stock.item.movements", {
        product: milk.id,
      }).rows
    ).toHaveLength(3);
  });

  it("say which paper moved them", () => {
    const shop = openShop();
    const milk = shop.product();
    enter(shop, milk, 10);
    const supplier = shop.supplier();
    const receiving = shop.call<Row>("purchase.receiving.start", {
      source: "manual",
      supplier: supplier.id,
      document_no: "ABC1",
    });
    shop.call("purchase.receiving.scan", {
      id: receiving.id,
      product: milk.id,
      quantity: 5 * ONE,
    });
    shop.call("purchase.receiving.post", {
      id: receiving.id,
      version: receiving.version,
    });
    const papers = () =>
      shop
        .call<{ rows: { document: object | null }[] }>("stock.item.movements", {
          product: milk.id,
        })
        .rows.map(({ document }) => document);
    expect(papers()).toEqual([
      expect.objectContaining({ view: "receiving", id: receiving.id }),
      null,
    ]);
  });

  it("move between warehouses without a change in the whole", () => {
    const shop = openShop();
    const milk = shop.product();
    const [own] = shop.rows("stock.warehouse");
    const back = shop.save("stock.warehouse", { code: "ARKA", name: "Arka" });
    enter(shop, milk, 10);
    shop.call("stock.transfer", {
      product: milk.id,
      quantity: 3 * ONE,
      to: back.id,
    });
    expect(shop.onHand(milk.id)).toBe(10 * ONE);
    shop.call("stock.transfer", {
      product: milk.id,
      quantity: ONE,
      warehouse: back.id,
      to: own!.id,
    });
    expect(
      fields(
        shop.refused("stock.transfer", {
          product: milk.id,
          quantity: ONE,
          to: own!.id,
        })
      )
    ).toEqual(["to"]);
    expect(
      shop.refused("stock.transfer", {
        product: milk.id,
        quantity: 3 * ONE,
        warehouse: back.id,
        to: own!.id,
      }).code
    ).toBe("INVALID");
  });
});

describe("a batch", () => {
  it("leaves in the order it expires and keeps where it comes from", () => {
    const shop = openShop();
    const milk = shop.product({ tracking: "lot" });
    enter(shop, milk, 5, { lot: "B2", expires_on: "2027-03-01" });
    enter(shop, milk, 5, { lot: "A1", expires_on: "2027-01-01", shelf: "R1" });
    expect(lots(shop).map(({ lot_no }) => lot_no)).toEqual(["A1", "B2"]);
    shop.call("stock.scrap", {
      product: milk.id,
      quantity: 6 * ONE,
      reason: reason(shop),
    });
    expect(lots(shop)).toMatchObject([{ lot_no: "B2", quantity: 4 * ONE }]);
    const [batch] = shop.rows("stock.lot", { search: "b2" });
    const kept = shop.save(
      "stock.lot",
      { ref_no: "3401", origin: "Isparta" },
      batch
    );
    expect(kept).toMatchObject({ ref_no: "3401", origin: "Isparta" });
    const changed = shop.save("stock.lot", { ref_no: "3402" }, kept);
    expect(changed).toMatchObject({ ref_no: "3402", origin: "Isparta" });
    expect(
      fields(
        shop.refused("stock.lot:save", {
          id: changed.id,
          version: changed.version,
          ref_no: "",
        })
      )
    ).toEqual(["ref_no"]);
    const bare = shop.save("stock.lot", { ref_no: "", origin: "" }, changed);
    expect(bare).toMatchObject({ ref_no: null, origin: null });
    shop.save("stock.lot", { ref_no: "" }, bare);
    expect(shop.refused("stock.lot:save", { ref_no: "1" }).code).toBe(
      "INVALID"
    );
    const [last] = lots(shop);
    expect(
      shop.refused("stock.lot:remove", { id: last!.id, version: last!.version })
        .code
    ).toBe("WRONG_STATUS");
    expect(
      shop.rows("stock.lot", {
        sort: { field: "expires_on", direction: "desc" },
      })
    ).toHaveLength(1);
  });

  it("moves to another warehouse as the same batch", () => {
    const shop = openShop();
    const milk = shop.product({ tracking: "lot" });
    const back = shop.save("stock.warehouse", { code: "ARKA", name: "Arka" });
    enter(shop, milk, 5, { lot: "A1", expires_on: "2027-01-01" });
    const [batch] = lots(shop);
    shop.call("stock.transfer", {
      product: milk.id,
      quantity: 2 * ONE,
      lot: batch!.id,
      to: back.id,
    });
    expect(lots(shop)).toMatchObject([{ quantity: 5 * ONE }]);
  });
});

describe("a piece", () => {
  const piece = (shop: Shop, values: object = {}) => {
    const ring = shop.product({ tracking: "serial" });
    return shop.save("stock.unit", {
      product: ring.id,
      gross: 5 * ONE,
      net: 4.5 * ONE,
      ...values,
    });
  };

  it("gets a code and a shelf, and leaves once", () => {
    const shop = openShop();
    const taken = shop.product({ tracking: "serial" });
    const first = shop.save("stock.unit", {
      product: taken.id,
      code: "T000001",
      gross: ONE,
      net: ONE,
    });
    expect(first).toMatchObject({ code: "T000001", status: "in_stock" });
    const ring = piece(shop, { shelf: "V1", unit_cost: 900 * ONE });
    expect(ring).toMatchObject({
      code: "T000002",
      shelf: "V1",
      unit_cost: 900 * ONE,
      hold: "none",
    });
    const moved = shop.save(
      "stock.unit",
      { shelf: "V2", hold: "melt_reserved", note: "Çizik" },
      ring
    );
    expect(moved).toMatchObject({
      shelf: "V2",
      hold: "melt_reserved",
      note: "Çizik",
    });
    const back = shop.save("stock.unit", { shelf: "v1" }, moved);
    expect(back.shelf).toBe("V1");
    expect(shop.save("stock.unit", { shelf: "" }, back).shelf).toBeNull();
    expect(
      shop.rows("stock.unit", {
        filters: { status: ["in_stock"], hold: ["melt_reserved"] },
        sort: { field: "code", direction: "desc" },
      })
    ).toHaveLength(1);
    expect(shop.rows("stock.unit", { search: "t000002" })).toHaveLength(1);
    expect(shop.call("shell.search", { text: "T000002" })).toBeDefined();
    const scrap = {
      product: ring.product,
      quantity: ONE,
      reason: reason(shop),
    };
    expect(fields(shop.refused("stock.scrap", scrap))).toEqual(["serial"]);
    shop.call("stock.scrap", { ...scrap, unit: ring.id });
    const gone = shop.call<Row>("stock.unit:get", ring.id);
    expect(gone.status).toBe("out");
    expect(shop.refused("stock.scrap", { ...scrap, unit: ring.id }).code).toBe(
      "INVALID"
    );
    expect(
      fields(
        shop.refused("stock.unit:save", {
          id: gone.id,
          version: gone.version,
          shelf: "V9",
        })
      )
    ).toEqual(["shelf"]);
    expect(
      shop.refused("stock.unit:remove", { id: gone.id, version: gone.version })
        .code
    ).toBe("WRONG_STATUS");
  });

  it("keeps what it came in with, and goes with its movement", () => {
    const shop = openShop();
    const ring = piece(shop);
    expect(
      fields(
        shop.refused("stock.unit:save", {
          id: ring.id,
          version: ring.version,
          code: "X",
        })
      )
    ).toEqual(["code"]);
    expect(
      fields(
        shop.refused("stock.unit:save", {
          product: ring.product,
          gross: ONE,
          net: 2 * ONE,
        })
      )
    ).toEqual(["net"]);
    expect(
      fields(
        shop.refused("stock.unit:save", {
          product: shop.product().id,
          gross: ONE,
          net: ONE,
        })
      )
    ).toEqual(["product"]);
    expect(
      fields(
        shop.refused("stock.enter", { product: ring.product, quantity: ONE })
      )
    ).toEqual(["product"]);
    shop.call("stock.unit:remove", { id: ring.id, version: ring.version });
    expect(shop.onHand(ring.product as string)).toBe(0);
  });
});

describe("what is kept for a customer or owed by one", () => {
  it("leaves the stock only when it was given before it was sold", () => {
    const shop = openShop();
    const drug = shop.product();
    enter(shop, drug, 10);
    const contact = shop.supplier("Ayşe Kaya").id;
    const open = (kind: string, quantity = 2 * ONE) =>
      shop.save("stock.item-debt", {
        contact,
        product: drug.id,
        quantity,
        kind,
      });
    const kept = open("held_for_customer");
    expect(shop.onHand(drug.id)).toBe(10 * ONE);
    // Its slip says the note as it is now.
    const said = shop.save("stock.item-debt", { note: "Akşam alacak" }, kept);
    expect(
      shop.call<{ html: string }>("outputs.render", {
        output: "deposit-slip",
        record: said.id,
      }).html
    ).toContain("Akşam alacak");
    const owed = open("short_given");
    expect(shop.onHand(drug.id)).toBe(8 * ONE);
    expect(
      fields(
        shop.refused("stock.item-debt:save", {
          id: owed.id,
          version: owed.version,
          quantity: ONE,
        })
      )
    ).toEqual(["quantity"]);
    expect(
      shop.rows("stock.item-debt", {
        filters: { contact: [owed.contact as string] },
      })
    ).toHaveLength(2);
    const noted = shop.save("stock.item-debt", { note: "Yarın" }, owed);
    const close = { id: noted.id, version: noted.version, returned: true };
    expect(shop.call("stock.item-debt.close", close)).toMatchObject({
      is_open: false,
      closed_on: "2026-12-22",
      note: "Yarın",
    });
    expect(shop.onHand(drug.id)).toBe(10 * ONE);
    expect(
      shop.refused("stock.item-debt.close", {
        ...close,
        version: close.version + 1,
      }).code
    ).toBe("WRONG_STATUS");
    // Said to have come back by mistake: it is out again.
    const again = shop.call<Row>("stock.item-debt.reopen", {
      id: noted.id,
      version: close.version + 1,
    });
    expect(shop.onHand(drug.id)).toBe(8 * ONE);
    shop.call("stock.item-debt.close", { ...close, version: again.version });
    expect(shop.onHand(drug.id)).toBe(10 * ONE);
    shop.call("stock.item-debt.close", {
      id: said.id,
      version: said.version,
      returned: true,
    });
    const third = open("short_given", ONE);
    expect(
      shop.rows("stock.item-debt", { filters: { open: true } })
    ).toHaveLength(1);
    expect(
      shop.rows("stock.item-debt", {
        filters: { open: false, kind: ["short_given"] },
        search: "ayşe",
        sort: { field: "opened_on", direction: "asc" },
      })
    ).toHaveLength(1);
    shop.call("stock.item-debt:remove", {
      id: third.id,
      version: third.version,
    });
    expect(shop.onHand(drug.id)).toBe(10 * ONE);
  });
});
