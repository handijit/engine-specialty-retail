import type { SampleCall } from "@handijitcom/engine-kit/sqlite";

import { omit } from "@handijitcom/engine-specialty-retail";

type Values = Readonly<Record<string, unknown>>;
/** A saved record, as the next write names it. */
type SectorRow = { readonly id: string; readonly version: number };
/** A product and how much of it: pieces, kilograms or grams; a tagged piece by its own id. */
type SectorLine = readonly [product: string, quantity: number, unit?: string];
/**
 * A payment in kuruş; without an amount it takes the rest. One counted in cents or in milligrams
 * of gold says beside it what it is worth in kuruş.
 */
type SectorPayment = Values & {
  readonly method: string;
  readonly amount?: number;
  readonly worth?: number;
};

/** One in the fixed point of quantities and prices (`Qty4`, `Price4`). */
const ONE = 10_000;
/** A quantity, a weight or a unit price as the engine keeps it. */
const fixed4 = (value: number): number => Math.round(value * ONE);
/** An amount of lira in kuruş. */
const kurus = (lira: number): number => Math.round(lira * 100);
/** `days` after a day, or before it. */
const daysFrom = (day: string, days: number): string =>
  new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
/** An EAN-13 of twelve digits with its check digit. */
const ean13 = (body: string): string => {
  const sum = [...body].reduce(
    (total, digit, at) => total + Number(digit) * (at % 2 === 0 ? 1 : 3),
    0
  );
  return `${body}${String((10 - (sum % 10)) % 10)}`;
};

/** The day's tills as its end reads them. */
type Evening = {
  readonly tills: readonly {
    readonly accountId: string;
    readonly summary: {
      readonly session: { readonly id: string };
      readonly expected: number;
    };
    readonly comparisons: readonly { readonly expected: number }[];
  }[];
};

/** What `createSectorWriter` answers. */
type SectorWriter = {
  /** Saves a record by its channel. */
  readonly save: (channel: string, values: Values) => SectorRow;
  /** A record as it is now. */
  readonly row: <Row extends SectorRow>(channel: string, id: string) => Row;
  /** A product group by its name: the ready one, or a new one. */
  readonly group: (name: string, more?: Values) => string;
  /** A sale at the till; its id. Paid in cash unless `payments` says otherwise. */
  readonly sell: (
    lines: readonly SectorLine[],
    payments?: readonly SectorPayment[],
    head?: Values
  ) => string;
  /** A receiving typed by hand, open: `[product, quantity, unit price in lira]`. */
  readonly receive: (
    supplier: SectorRow,
    number: string,
    lines: readonly (readonly [string, number, number])[]
  ) => string;
  readonly post: (receiving: string) => void;
  /** The till's own account. */
  readonly till: () => string;
  /** Counts the evening: all that should be there is there. */
  readonly closeDay: () => void;
};

/**
 * How a sector's ready lists and its sample write (engine document sections 8 and 10): the
 * engine's own operations with the names and the sums a person would use.
 */
const createSectorWriter = (
  call: SampleCall,
  { today }: { readonly today: string }
): SectorWriter => {
  let asked = 0;
  const groups = new Map<string, string>();
  const evening = () => call<Evening>("treasury.session.read");
  const save: SectorWriter["save"] = (channel, values) =>
    call<{ readonly row: SectorRow }>(`${channel}:save`, values).row;
  const row: SectorWriter["row"] = <Row extends SectorRow>(
    channel: string,
    id: string
  ) => call<{ readonly row: Row }>(`${channel}:get`, id).row;
  return {
    save,
    row,
    group: (name, more = {}) => {
      if (groups.size === 0)
        for (const ready of call<{
          readonly rows: readonly { readonly id: string; name: string }[];
        }>("catalog.group:list", { limit: 1_000 }).rows)
          groups.set(ready.name, ready.id);
      const id =
        groups.get(name) ?? save("catalog.group", { name, ...more }).id;
      groups.set(name, id);
      return id;
    },
    sell: (lines, payments = [{ method: "cash" }], head = {}) => {
      type Cart = SectorRow & { readonly total: number };
      let cart = call<Cart>("pos.cart.current");
      const { id } = cart;
      for (const [product, quantity, unit = null] of lines)
        cart = call("pos.cart.add", {
          cart: id,
          product,
          quantity: fixed4(quantity),
          unit,
        });
      if (Object.keys(head).length > 0)
        cart = call("pos.cart.head", {
          cart: id,
          version: cart.version,
          ...head,
        });
      const said = payments.reduce(
        (sum, { amount = 0, worth = amount }) => sum + worth,
        0
      );
      asked += 1;
      return call<SectorRow>("pos.cart.complete", {
        cart: id,
        version: cart.version,
        requestId: `ornek-${today}-${String(asked)}`,
        payments: payments.map((payment) => ({
          amount: cart.total - said,
          ...omit(payment, "worth"),
        })),
      }).id;
    },
    receive: (supplier, number, lines) => {
      const { id } = call<SectorRow>("purchase.receiving.start", {
        source: "manual",
        supplier: supplier.id,
        number,
      });
      for (const [product, quantity, price] of lines)
        call("purchase.receiving.line", {
          id,
          product,
          quantity: fixed4(quantity),
          unitPrice: fixed4(price),
        });
      return id;
    },
    post: (id) => {
      call("purchase.receiving.post", {
        id,
        version: row("purchase.receiving", id).version,
      });
    },
    till: () => evening().tills[0]?.accountId as string,
    closeDay: () => {
      call("treasury.session.close", {
        counts: evening().tills.map(({ comparisons, summary }) => ({
          sessionId: summary.session.id,
          counted: summary.expected,
          comparisons: comparisons.map((comparison) => ({
            ...comparison,
            reported: comparison.expected,
          })),
        })),
      });
    },
  };
};

export type { SectorLine, SectorPayment, SectorRow, SectorWriter };
export { createSectorWriter, daysFrom, ean13, fixed4, kurus };
