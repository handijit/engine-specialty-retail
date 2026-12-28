import { OUTPUT, paymentType } from "@handijitcom/engine-specialty-retail";
import type { Kurus, Rate6 } from "@handijitcom/decimal";
import type { Cart, JsonObject, PaymentInput } from "@handijitcom/domain-pos";
import { z } from "zod";

import { IN, refuse } from "./kit";
import type { GoodsDetail, Sales } from "./sales";
import { CONTACT } from "./sources";
import type { Till } from "./till";
import type { RetailWorld } from "./world";

const goodsInput = z.object({
  product: IN.id,
  gross: IN.quantity,
  loss: z.number().int().min(0).max(10_000).default(0),
  source: z.enum(["scale", "manual"]).default("manual"),
});
const paymentInput = z.object({
  method: z.string().min(1).max(40),
  /** The currency's minor unit; of goods, the lira they are taken for. */
  amount: z.number().int().positive("Tutar sıfırdan büyük olmalı.").max(1e13),
  dueOn: IN.day.nullable().default(null),
  reason: z.string().trim().max(300).nullable().default(null),
  goods: goodsInput.nullable().default(null),
});

type PaymentAsked = z.output<typeof paymentInput>;

/** A sale made on another page than the register, in one step. */
type SideSale = {
  readonly requestId: string;
  readonly contact: string;
  readonly note: string;
  readonly staff: string | null;
  /** Puts the lines on the cart it opened. */
  readonly fill: (cart: string) => void;
  readonly payments: readonly PaymentInput[];
  /** The engine's questions the user said yes to. */
  readonly accept: readonly string[];
};

/** What every page that takes money does the same way. */
type Checkout = {
  /** The payments as domain-pos takes them, a currency's at the day's price. */
  readonly payments: (asked: readonly PaymentAsked[]) => PaymentInput[];
  /** Keeps the slip of a finished cart as it was handed over. */
  readonly printed: (cart: Cart) => void;
  /** Whether a finished cart is still of the running day, whose money can be taken back. */
  readonly isOfToday: (cart: Cart) => boolean;
  /** The register's open sale is left as it is. */
  readonly sell: (sale: SideSale) => Cart;
};

const createCheckout = (
  world: RetailWorld,
  { sales: { pos }, till }: { readonly sales: Sales; readonly till: Till }
): Checkout => {
  const { clock, contacts, outputs, rateOf, staffName } = world;
  const printed: Checkout["printed"] = ({ id, kind }) => {
    outputs.render({
      output: kind === "purchase" ? OUTPUT.buybackSlip : OUTPUT.saleSlip,
      record: id,
    });
  };
  return {
    payments: (asked) =>
      asked.map(({ amount, dueOn, goods, method, reason }) => {
        const type = paymentType(method);
        const currency = type?.currency;
        const rate = currency === undefined ? null : rateOf(currency);
        if (type?.currency !== undefined && rate === null)
          refuse(
            "INVALID",
            `${type.label}: önce günün fiyatını Fiyatlar'a yazın.`,
            { field: "payments", details: { reason: "rateMissing" } }
          );
        if (method === "institution")
          refuse("INVALID", "Kurum payı yalnız reçetede yazılır.", {
            field: "payments",
          });
        if (dueOn !== null && dueOn < clock.today())
          refuse("INVALID", "Ödeme tarihi bugünden önce olamaz.", {
            field: "dueOn",
          });
        return {
          method,
          amount: amount as Kurus,
          dueOn,
          reason,
          ...(currency === undefined ? {} : { currency, rate: rate as Rate6 }),
          ...(goods === null
            ? {}
            : { detail: goods satisfies GoodsDetail as JsonObject }),
        };
      }),
    printed,
    isOfToday: ({ sessionRef }) => {
      const running = till.session();
      return (
        sessionRef === running ||
        (running !== null &&
          sessionRef !== null &&
          till.sessionIds(running).includes(sessionRef))
      );
    },
    sell: ({ accept, contact, fill, note, payments, requestId, staff }) => {
      const { id } = pos.carts.open({
        customer: { type: CONTACT, id: contact },
        customerName: contacts.get(contact)?.name as string,
        staff: staff === null ? null : { id: staff, name: staffName(staff) },
        note,
      });
      fill(id);
      const { cart } = world.answering(accept, () =>
        pos.carts.complete(id, (pos.carts.get(id) as Cart).version, {
          requestId,
          payments,
          exchange: null,
        })
      );
      printed(cart);
      return cart;
    },
  };
};

export type { Checkout, PaymentAsked };
export { createCheckout, goodsInput, paymentInput };
