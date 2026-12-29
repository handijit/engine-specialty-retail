import { createTestWorld } from "@handijitcom/engine-specialty-retail/testing";
import type {
  TestWorld,
  TestWorldOptions,
} from "@handijitcom/engine-specialty-retail/testing";
import type { RetailWorld } from "@handijitcom/engine-specialty-retail/sqlite";
import { onTestFinished } from "vitest";

/** 1 in `Qty4` and one lira in `Price4`. */
const ONE = 10_000;

/** The moment a test file is opened at, for the data and the screens alike. */
const NOW = Date.parse("2026-12-22T09:00:00.000Z");

type Row = Record<string, unknown> & {
  readonly id: string;
  readonly version: number;
};

type Shop = TestWorld & {
  /** The open file's own services, for what no operation of the engine does yet (a sale). */
  readonly engine: RetailWorld;
  /** Goods sold: what a finished sale will post. */
  readonly sell: (product: string, quantity: number, serial?: string) => void;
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
  ) => {
    code: string;
    message: string;
    fields: { field: string }[];
    details?: Readonly<Record<string, unknown>>;
  };
};

/** A shop to test in: 22 December 2026, Turkish noon. */
const openShop = (options: TestWorldOptions = {}): Shop => {
  let engine: RetailWorld | undefined;
  const world = createTestWorld({
    now: () => NOW,
    sector: {
      operations: (opened) => {
        engine = opened;
        return {};
      },
    },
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
  let sold = 0;
  const inside = engine as unknown as RetailWorld;
  return {
    ...world,
    engine: inside,
    sell: (product, quantity, serial) => {
      const { variantId } = inside.variantOf(product);
      inside.stock.post({ type: "test.sale", id: String(++sold) }, [
        {
          variantId,
          warehouseId: inside.shop(),
          direction: -1,
          quantity: (quantity * ONE) as never,
          kind: "issue",
          serialId: serial ?? null,
        },
      ]);
    },
    save,
    rows: (channel, query = {}) =>
      world.call<{ rows: Row[] }>(`${channel}:list`, query).rows,
    group,
    product: (values: { readonly tracking?: string } = {}) =>
      save("catalog.product", {
        name: `Ürün ${String(++made)}`,
        group: group("Genel"),
        sale_price: 100 * ONE,
        ...(values.tracking === "lot" ? { expiry_kind: "use_by" } : {}),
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

/** The shop's name and address as Ayarlar › Firma has them. */
const writeAddress = (shop: Pick<Shop, "call">, more: object = {}): void => {
  const { version } = shop.call<Row>("core.company.get");
  shop.call("core.company.save", {
    version,
    name: "Demir Ticaret",
    address: "Çarşı Cad. 4",
    ...more,
  });
};

export type { Row, Shop };
export { NOW, ONE, openShop, writeAddress };
