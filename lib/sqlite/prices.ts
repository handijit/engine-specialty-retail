import { lineAmount, mulDiv } from "@handijitcom/decimal";
import type { Price4, Qty4 } from "@handijitcom/decimal";

import type { Gold, GoldBasis } from "./gold";
import { refuse } from "./kit";
import type { RetailWorld, VariantHead } from "./world";

/** Where a line's price came from; it stays with the line (`price_basis_json`). */
type PriceBasis = {
  readonly source: "card" | "official" | "discount";
  /** The rule's code; null for a card that has none. */
  readonly rule: string | null;
  /** The price before the discount. */
  readonly listPrice: number | null;
  /** The day the table's price is of; null for the card's. */
  readonly pricedOn: string | null;
  readonly lotId: string | null;
};

type Quote = {
  readonly unitPrice: Price4;
  /** `Kurus` for the quantity asked. */
  readonly amount: number;
  readonly basis: PriceBasis | GoldBasis;
};

type RuleRow = {
  readonly id: string;
  readonly code: string;
  readonly kind: "fixed" | "official_price";
  readonly rounding: number;
  readonly manual_price: "free" | "within_limit" | "reason" | "never";
};

type QuoteInput = {
  readonly variantId: string;
  readonly quantity: number;
  readonly lotId?: string | null;
  /** The one piece asked about; a jewel has no price without it. */
  readonly unitId?: string | null;
  readonly day?: string;
};

type Prices = {
  /** A product's price now, without a discount; null when nobody has given it one. */
  readonly listPrice: (
    head: VariantHead,
    day?: string
  ) => { readonly price: number | null; readonly basis: PriceBasis };
  /** The lowest price of the last ten days without a batch's own: a discount label's old price. */
  readonly lowestLately: (head: VariantHead, now: number) => number;
  /** The price of a line and where it comes from; a product without one is refused. */
  readonly quote: (asked: QuoteInput) => Quote;
  /** What a reduced batch is sold for today; null when it goes for the product's own price. */
  readonly reducedPrice: (head: VariantHead, lotId: string) => number | null;
  readonly ruleOf: (head: VariantHead) => RuleRow | undefined;
};

/** The days a discount label looks back for its old price (`YASAL.md`, price labels). */
const LOOK_BACK_DAYS = 10;

/** A `Price4` in one kuruş. */
const PRICE_KURUS = 100;

/** Rounds a price to whole steps of so many kuruş, a half up. */
const roundedTo = (price: number, kurus: number): number => {
  const step = kurus * PRICE_KURUS;
  return Math.floor((price * 2 + step) / (step * 2)) * step;
};

/**
 * The one price of a product (engine document section 2, `pricing`): a reduced batch's price,
 * the day's price of the whole product, then its rule: the product's own, its deepest group's,
 * and the card's price when there is none.
 */
const createPrices = (
  { clock, headOf, read }: Pick<RetailWorld, "clock" | "headOf" | "read">,
  { gold }: { readonly gold: Gold }
): Prices => {
  const ruleOf = ({ groupId, variantId }: VariantHead): RuleRow | undefined =>
    read.one<RuleRow>(
      `WITH RECURSIVE up(id, depth) AS (
         SELECT ?1, 1 WHERE ?1 IS NOT NULL
         UNION ALL SELECT g.parent_id, up.depth + 1 FROM product_group g
           JOIN up ON up.id = g.id WHERE g.parent_id IS NOT NULL)
       SELECT r.id AS id, r.code AS code, r.kind AS kind, r.rounding_kurus AS rounding,
         r.manual_price AS manual_price
       FROM retail_price_rule_scope s JOIN retail_price_rule r ON r.id = s.rule_id
       LEFT JOIN up ON s.scope_type = 'group' AND up.id = s.scope_id
       WHERE s.deleted_at IS NULL AND r.deleted_at IS NULL AND r.active = 1
         AND ((s.scope_type = 'variant' AND s.scope_id = ?2) OR up.id IS NOT NULL)
       ORDER BY COALESCE(up.depth, 0) LIMIT 1`,
      groupId,
      variantId
    );
  type Table = { readonly price: number | null; readonly day: string };
  const official = (variantId: string, day: string): Table | undefined =>
    read.one<Table>(
      `SELECT sell_price AS price, priced_on AS day FROM retail_daily_price
        WHERE kind = 'official' AND price_key = ? AND priced_on <= ? AND deleted_at IS NULL
        ORDER BY priced_on DESC LIMIT 1`,
      variantId,
      day
    );
  const reduced = (
    variantId: string,
    lotId: string | null,
    day: string
  ): (Table & { readonly lot: string | null }) | undefined =>
    (lotId === null
      ? undefined
      : read.one<Table & { lot: string | null }>(
          `SELECT sell_price AS price, priced_on AS day, lot_id AS lot FROM retail_daily_price
            WHERE kind = 'intraday' AND price_key = ? AND lot_id = ? AND priced_on <= ?
              AND deleted_at IS NULL ORDER BY priced_on DESC LIMIT 1`,
          variantId,
          lotId,
          day
        )) ??
    read.one<Table & { lot: string | null }>(
      `SELECT sell_price AS price, priced_on AS day, lot_id AS lot FROM retail_daily_price
        WHERE kind = 'intraday' AND price_key = ? AND lot_id IS NULL AND priced_on = ?
          AND deleted_at IS NULL`,
      variantId,
      day
    );

  /** A product's price now, without a discount; null when nobody has given it one. */
  const listPrice = (
    head: VariantHead,
    day = clock.today()
  ): { readonly price: number | null; readonly basis: PriceBasis } => {
    const rule = ruleOf(head);
    const table =
      rule?.kind === "official_price"
        ? official(head.variantId, day)
        : undefined;
    const base = table === undefined ? head.salePrice : table.price;
    const price =
      base === null || rule === undefined
        ? base
        : roundedTo(base, rule.rounding);
    return {
      price,
      basis: {
        source: table === undefined ? "card" : "official",
        rule: rule?.code ?? null,
        listPrice: price,
        pricedOn: table?.day ?? null,
        lotId: null,
      },
    };
  };

  const lowestLately: Prices["lowestLately"] = (head, now) => {
    const today = Date.parse(clock.today());
    const days = Array.from({ length: LOOK_BACK_DAYS }, (_, index) =>
      new Date(today - (index + 1) * 86_400_000).toISOString().slice(0, 10)
    );
    const since = days.at(-1) as string;
    const { source } = listPrice(head).basis;
    // The card's: what it was before and after every change; the table's: each day's.
    const list =
      source === "official"
        ? days.flatMap((day) => {
            const { basis, price } = listPrice(head, day);
            return basis.source === "official" ? [price] : [];
          })
        : read
            .all<{ before: number | null; after: number | null }>(
              `SELECT json_extract(changes, '$.sale_price[0]') AS before,
                  json_extract(changes, '$.sale_price[1]') AS after
                FROM data_journal WHERE table_name = 'product_variant' AND row_id = ? AND at >= ?
                  AND json_type(changes, '$.sale_price') = 'array'`,
              head.variantId,
              since
            )
            .flatMap(({ after, before }) => [before, after]);
    const cut = read.all<{ price: number | null }>(
      `SELECT sell_price AS price FROM retail_daily_price
        WHERE kind = 'intraday' AND price_key = ? AND lot_id IS NULL AND priced_on >= ?
          AND priced_on < ? AND deleted_at IS NULL`,
      head.variantId,
      since,
      clock.today()
    );
    return Math.min(
      now,
      ...[...list, ...cut.map(({ price }) => price)].filter(
        (price) => price !== null
      )
    );
  };

  /** Whether a batch's own price counts: there is one, under the product's if that has one. */
  const isCheaper = (
    cut: Table | undefined,
    list: number | null
  ): cut is Table & { readonly price: number } =>
    cut !== undefined &&
    cut.price !== null &&
    (list === null || cut.price < list);
  const reducedPrice: Prices["reducedPrice"] = (head, lotId) => {
    const cut = reduced(head.variantId, lotId, clock.today());
    return isCheaper(cut, listPrice(head).price) ? cut.price : null;
  };

  const quote = ({
    day = clock.today(),
    lotId = null,
    quantity,
    unitId = null,
    variantId,
  }: QuoteInput): Quote => {
    const head = headOf(variantId);
    const card = gold.cardOf(head);
    if (card?.kind === "jewel" && unitId !== null) {
      const { amount, basis } = gold.jewel(head, unitId, day);
      return { unitPrice: (amount * PRICE_KURUS) as Price4, amount, basis };
    }
    if (card?.kind === "coin") {
      const { basis, price } = gold.coin(head, day);
      return {
        unitPrice: price as Price4,
        amount: lineAmount(quantity as Qty4, price as Price4),
        basis,
      };
    }
    const list = listPrice(head, day);
    const cut = reduced(variantId, lotId, day);
    const isCut = isCheaper(cut, list.price);
    const price = isCut ? cut.price : list.price;
    if (price === null)
      return refuse("INVALID", `${head.name} için satış fiyatı girilmemiş.`, {
        field: "unit_price",
        details: { reason: "priceMissing" },
      });
    return {
      unitPrice: price as Price4,
      amount: lineAmount(quantity as Qty4, price as Price4),
      basis: isCut
        ? {
            ...list.basis,
            source: "discount",
            pricedOn: cut.day,
            lotId: cut.lot,
          }
        : list.basis,
    };
  };
  return { listPrice, lowestLately, quote, reducedPrice, ruleOf };
};

/** What a piece costs after the free goods and the discount: 10 bought, 1 free, 5 % off. */
const netCost = ({
  bonus,
  bonusBase,
  discount,
  listPrice,
}: {
  readonly listPrice: number;
  readonly discount: number;
  readonly bonusBase: number | null;
  readonly bonus: number | null;
}): Price4 => {
  const after = mulDiv(listPrice, 10_000 - discount, 10_000);
  return (
    bonusBase === null || bonus === null
      ? after
      : mulDiv(after, bonusBase, bonusBase + bonus)
  ) as Price4;
};

export type { PriceBasis, Prices, Quote };
export { createPrices, netCost, roundedTo };
