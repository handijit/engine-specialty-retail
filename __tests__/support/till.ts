import { ONE, openShop } from "./shop";
import type { Row, Shop } from "./shop";

type Line = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly quantity: number;
  readonly unitPrice: number;
  readonly total: number;
  readonly vat: number;
  readonly specialVatBase: number | null;
};
type CartView = {
  readonly id: string;
  readonly version: number;
  readonly total: number;
  readonly lines: readonly Line[];
  readonly totals: { readonly vat: number; readonly total: number };
  readonly notices: readonly string[];
  readonly requiredFields: readonly string[];
  readonly vatBaseLines: readonly string[];
  readonly offers: readonly { label: string; amount: number }[];
  readonly account: { balance: number } | null;
};
type Pay = Readonly<Record<string, unknown>>;
type Done = {
  readonly id: string;
  readonly number: string;
  readonly total: number;
  readonly change: number;
};

let asked = 0;
const request = (): string => `istek-${String(++asked)}`;
/** Kuruş of an amount in lira. */
const tl = (value: number): number => Math.round(value * 100);
const cash = (amount: number, more: object = {}): Pay => ({
  method: "cash",
  amount: tl(amount),
  ...more,
});

/** The register's steps as a cashier takes them. */
type Counter = {
  /** Goods in stock, bought at half their price. */
  readonly stocked: (values: object, quantity?: number) => Row;
  readonly cart: () => CartView;
  readonly add: (product: Row, quantity?: number, more?: object) => CartView;
  readonly head: (values: object) => CartView;
  readonly complete: (payments: readonly Pay[], more?: object) => Done;
  readonly refusedComplete: (
    payments: readonly Pay[],
    more?: object
  ) => ReturnType<Shop["refused"]>;
  readonly sale: (
    product: Row,
    quantity: number,
    payments: readonly Pay[],
    head?: object
  ) => Done;
  readonly giveBack: (
    sale: Done,
    quantities: readonly number[],
    more?: object
  ) => Done;
  readonly debt: (contact: Row) => number;
  /** What an account of the treasury holds, by its name. */
  readonly held: (name: string) => number;
  /** Money put into the lira till by hand, in lira. */
  readonly funds: (amount: number) => void;
};

const openCounter = (shop: Shop = openShop()): Shop & Counter => {
  const cart: Counter["cart"] = () => shop.call<CartView>("pos.cart.current");
  const paid = (payments: readonly Pay[], more: object) => {
    const { id, version } = cart();
    return { cart: id, version, requestId: request(), payments, ...more };
  };
  const counter: Counter = {
    stocked: (values, quantity = 10) => {
      const product = shop.product({ purchase_price: 50 * ONE, ...values });
      shop.call("stock.enter", {
        product: product.id,
        quantity: Math.round(quantity * ONE),
      });
      return product;
    },
    cart,
    add: (product, quantity = 1, more = {}) =>
      shop.call<CartView>("pos.cart.add", {
        cart: cart().id,
        product: product.id,
        quantity: Math.round(quantity * ONE),
        ...more,
      }),
    head: (values) => {
      const { id, version } = cart();
      return shop.call<CartView>("pos.cart.head", {
        cart: id,
        version,
        ...values,
      });
    },
    complete: (payments, more = {}) =>
      shop.call<Done>("pos.cart.complete", paid(payments, more)),
    refusedComplete: (payments, more = {}) =>
      shop.refused("pos.cart.complete", paid(payments, more)),
    sale: (product, quantity, payments, head) => {
      counter.add(product, quantity);
      if (head !== undefined) counter.head(head);
      return counter.complete(payments);
    },
    giveBack: (sale, quantities, more = {}) => {
      const { cart: sold } = shop.call<{ cart: CartView }>("pos.sale.detail", {
        sale: sale.id,
      });
      return shop.call<Done>("pos.return.create", {
        requestId: request(),
        sale: sale.id,
        reason: "Vazgeçti",
        lines: quantities.flatMap((quantity, n) =>
          quantity === 0
            ? []
            : [
                {
                  line: sold.lines[n]?.id,
                  quantity: Math.round(quantity * ONE),
                },
              ]
        ),
        ...more,
      });
    },
    debt: (contact) =>
      shop.read<{ total: number | null }>(
        `SELECT SUM(CASE m.side WHEN 'debit' THEN m.amount ELSE -m.amount END) AS total
          FROM party_movement m JOIN party_account a ON a.id = m.account_id
          WHERE a.contact_id = ? AND a.currency = 'TRY'`,
        contact.id
      )[0]?.total ?? 0,
    held: (name) =>
      (shop.rows("treasury.account").find((row) => row.name === name)
        ?.balance ?? 0) as number,
    funds: (amount) => {
      const { tills } = shop.call<{ tills: { accountId: string }[] }>(
        "treasury.session.read"
      );
      shop.call("treasury.expense", {
        account: tills[0]?.accountId,
        amount: tl(amount),
        kind: "income",
        description: "Kasaya konan",
      });
    },
  };
  return { ...shop, ...counter };
};

export type { CartView, Done, Pay };
export { cash, openCounter, request, tl };
