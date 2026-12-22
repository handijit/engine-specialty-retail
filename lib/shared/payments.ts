import type { PaymentMethodInput } from "@handijitcom/domain-pos";

/** How a payment's money moves: into a till, a claim on a third party, goods, or a debt. */
type PaymentKind = "cash" | "claim" | "bank" | "goods" | "debt";

type PaymentType = {
  readonly id: string;
  readonly label: string;
  readonly kind: PaymentKind;
  /** The only currency it is counted in; left out: lira. */
  readonly currency?: string;
};

/** The ways to pay a shop may take, in the order the till shows them. */
const PAYMENT_TYPES = Object.freeze([
  { id: "cash", label: "Nakit", kind: "cash" },
  { id: "card", label: "Kart", kind: "claim" },
  { id: "meal_card", label: "Yemek kartı", kind: "claim" },
  { id: "transfer", label: "Havale", kind: "bank" },
  { id: "usd", label: "Dolar", kind: "cash", currency: "USD" },
  { id: "eur", label: "Euro", kind: "cash", currency: "EUR" },
  { id: "gold", label: "Has altın", kind: "cash", currency: "HAS-G" },
  { id: "scrap", label: "Hurda altın", kind: "goods" },
  { id: "coin", label: "Sarrafiye", kind: "goods" },
  { id: "institution", label: "Kurum payı", kind: "claim" },
  { id: "account", label: "Veresiye", kind: "debt" },
] as const satisfies readonly PaymentType[]);

type PaymentId = (typeof PAYMENT_TYPES)[number]["id"];

const TYPES: ReadonlyMap<string, PaymentType> = new Map(
  PAYMENT_TYPES.map((type) => [type.id, type])
);

/** A way to pay by its id; `exchange` and the like of domain-pos have none. */
const paymentType = (id: string): PaymentType | undefined => TYPES.get(id);

/** The ways to pay as domain-pos takes them; what is not lira or money is refunded in cash. */
const PAYMENT_METHODS: readonly PaymentMethodInput[] = PAYMENT_TYPES.map(
  ({ id, kind, label }): PaymentMethodInput => ({
    id,
    label,
    givesChange: id === "cash" || id === "usd" || id === "eur",
    isOnAccount: kind === "debt",
    isRefundCapped: kind === "claim",
    refundAs:
      kind === "goods" || ["usd", "eur", "gold"].includes(id) ? "cash" : id,
  })
);

/** The same way to pay in domain-treasury's words. */
const TREASURY_METHODS: Readonly<Record<PaymentKind, string>> = Object.freeze({
  cash: "cash",
  claim: "card",
  bank: "wire_transfer",
  goods: "cash",
  debt: "cash",
});

export type { PaymentId, PaymentKind, PaymentType };
export { PAYMENT_METHODS, PAYMENT_TYPES, paymentType, TREASURY_METHODS };
