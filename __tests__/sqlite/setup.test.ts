// A sector's ready lists: the file's own from its first opening, written once.
import { defineRetailProgram } from "@handijitcom/engine-specialty-retail";
import {
  createSectorWriter,
  ean13,
} from "@handijitcom/engine-specialty-retail/sqlite";
import type { RetailSetupScript } from "@handijitcom/engine-specialty-retail/sqlite";
import { createTestWorld } from "@handijitcom/engine-specialty-retail/testing";
import { expect, it, onTestFinished } from "vitest";

import { openShop } from "../support/shop";

const SETUP: RetailSetupScript = (call, context) => {
  const { group, save } = createSectorWriter(call, context);
  group("Manav", { vat_rate: 100, parent: group("Gıda") });
  save("catalog.product", { name: "Poşet", group: group("Gıda") });
  // An operation answers its value, a record its row.
  expect(call("core.settings.save", { key: "expiry.days", value: 30 })).toBe(1);
};

it("gives a new file its ready lists before anything is asked", () => {
  const shop = openShop({
    sector: {
      setup: SETUP,
      sample: (call, context) => {
        const { group, save } = createSectorWriter(call, context);
        save("catalog.product", { name: "Domates", group: group("Manav") });
      },
    },
  });
  const names = () => shop.rows("catalog.group").map((row) => row["name"]);
  expect(names()).toEqual(["Gıda", "Manav"]);
  expect(shop.call("shell.firstRun")).toMatchObject({ due: true });
  expect(shop.call("core.undo.peek")).toBeNull();
  // A product of the shop's own makes it a file in use.
  const own = shop.save("catalog.product", {
    name: "Kendi ürünüm",
    group: shop.rows("catalog.group")[0]?.id,
  });
  expect(shop.call("shell.firstRun")).toMatchObject({ due: false });
  shop.call("catalog.product:remove", { id: own.id, version: own.version });
  // The sample uses them and leaves them.
  shop.call("sample.load");
  expect(names()).toEqual(["Gıda", "Manav"]);
  shop.call("sample.clear");
  expect(names()).toEqual(["Gıda", "Manav"]);
});

it("sells a sample's piece for money of two kinds, the rest in lira", () => {
  const shop = openShop({
    sector: {
      sample: (call, context) => {
        const { save, sell } = createSectorWriter(call, context);
        call("pricing.daily.save", {
          day: context.today,
          rows: [{ key: "currency.usd", buy: 400_000, sell: 410_000 }],
        });
        const { id } = save("catalog.product", {
          name: "Kolye",
          tracking: "none",
          sale_price: 1_000_000,
          vat_rate: 2_000,
        });
        // 1 dolar is 40 lira of the 100.
        sell(
          [[id, 1]],
          [{ method: "usd", amount: 100, worth: 4_000 }, { method: "cash" }]
        );
      },
    },
  });
  shop.call("sample.load");
  const [sale] = shop.rows("pos.sale");
  expect(sale).toMatchObject({ total: 10_000 });
});

it("never writes them again, also when the user removed them", () => {
  const world = createTestWorld({ sector: { setup: SETUP } });
  onTestFinished(world.close);
  const rows = () =>
    world.answer<{ rows: { id: string; version: number; name: string }[] }>(
      "catalog.group:list",
      {}
    ).rows;
  const produce = rows().find(({ name }) => name === "Manav");
  world.call("catalog.group:remove", {
    id: produce?.id,
    version: produce?.version,
  });
  world.restart();
  expect(rows().map(({ name }) => name)).toEqual(["Gıda"]);
});

it("leaves a file that was in use as it is", () => {
  const sector: { setup?: RetailSetupScript } = {};
  const world = createTestWorld({ sector });
  onTestFinished(world.close);
  world.call("catalog.group:save", { name: "Kendi grubum" });
  // The next version of its program has ready lists.
  sector.setup = SETUP;
  world.restart();
  expect(world.answer<{ total: number }>("catalog.group:list", {}).total).toBe(
    1
  );
});

it("does not open on a list its own engine refuses", () => {
  expect(() =>
    createTestWorld({
      program: defineRetailProgram({
        id: "deneme",
        name: "Deneme",
        glyph: "program-frame",
      }),
      sector: {
        setup: (call) => {
          call("catalog.group:save", { name: "" });
        },
      },
    })
  ).toThrow();
});

it("completes a barcode with its check digit", () => {
  expect(ean13("869000000001")).toMatch(/^869000000001\d$/u);
  expect(ean13("400638133393")).toBe("4006381333931");
});
