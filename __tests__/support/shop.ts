import { createTestWorld } from "@handijitcom/engine-specialty-retail/testing";
import type {
  TestWorld,
  TestWorldOptions,
} from "@handijitcom/engine-specialty-retail/testing";
import { onTestFinished } from "vitest";

/** 1 in `Qty4` and one lira in `Price4`. */
const ONE = 10_000;

type Row = Record<string, unknown> & {
  readonly id: string;
  readonly version: number;
};

type Shop = TestWorld & {
  readonly save: (channel: string, values: object, row?: Row) => Row;
  readonly rows: (channel: string, query?: object) => Row[];
  readonly group: (name: string, parent?: string) => string;
  /** A product with 100 lira on its card unless told otherwise. */
  readonly product: (values?: object) => Row;
  readonly supplier: (name?: string) => Row;
  readonly onHand: (product: string) => number;
  /** The whole refusal of a channel, its sentence and its fields. */
  readonly refused: (
    channel: string,
    input?: unknown
  ) => { code: string; message: string; fields: { field: string }[] };
};

/** A shop to test in: 22 December 2026, Turkish noon. */
const openShop = (options: TestWorldOptions = {}): Shop => {
  const world = createTestWorld({
    now: () => Date.parse("2026-12-22T09:00:00.000Z"),
    ...options,
  });
  onTestFinished(world.close);
  const save: Shop["save"] = (channel, values, row) =>
    world.call<Row>(`${channel}:save`, {
      ...(row === undefined ? {} : { id: row.id, version: row.version }),
      ...values,
    });
  const groups = new Map<string, string>();
  const group: Shop["group"] = (name, parent) => {
    const kept = groups.get(name);
    if (kept !== undefined) return kept;
    const { id } = save("catalog.group", {
      name,
      ...(parent === undefined ? {} : { parent }),
    });
    groups.set(name, id);
    return id;
  };
  let made = 0;
  return {
    ...world,
    save,
    rows: (channel, query = {}) =>
      world.call<{ rows: Row[] }>(`${channel}:list`, query).rows,
    group,
    product: (values = {}) =>
      save("catalog.product", {
        name: `Ürün ${String(++made)}`,
        group: group("Genel"),
        sale_price: 100 * ONE,
        ...values,
      }),
    supplier: (name = "Yıldız Toptan") =>
      save("party.contact", { name, kind: "supplier" }),
    onHand: (product) =>
      world.call("catalog.product:get", product)["on_hand"] as number,
    refused: (channel, input) => {
      const given = world.answer<{ ok: boolean } & ReturnType<Shop["refused"]>>(
        channel,
        input
      );
      if (given.ok) throw new Error(`${channel} was not refused`);
      return given;
    },
  };
};

export type { Row, Shop };
export { ONE, openShop };
