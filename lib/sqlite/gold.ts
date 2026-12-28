import {
  afterLoss,
  COIN_GRAMS,
  coinCarat,
  fineMilligrams,
  finenessOf,
  goldWorth,
} from "@handijitcom/engine-specialty-retail";
import type { GoldKind } from "@handijitcom/engine-specialty-retail";
import { mulDiv } from "@handijitcom/decimal";

import { said } from "./goods";
import { refuse } from "./kit";
import type { RetailWorld, StoredRow, VariantHead } from "./world";

/** What a card says of its gold; null for a product that is not gold. */
type GoldCard = {
  readonly kind: GoldKind;
  readonly carat: string;
  readonly fineness: number;
  /** The day's price that is a coin's (`coin.quarter`); null for jewels and scrap. */
  readonly priceKey: string | null;
};

/** How the price of one piece of gold was made; it stays with the line, whatever the day's price becomes. */
type GoldBasis = {
  readonly source: "gold";
  readonly carat: string;
  readonly fineness: number;
  /** `Qty4` grams. */
  readonly net: number;
  /** Fine gold in milligrams. */
  readonly fine: number;
  /** `Price4` lira of a gram of fine gold. */
  readonly goldPrice: number;
  /** Workmanship in thousandths. */
  readonly labour: number;
  /** The bullion's value (kuruş), which VAT is not taken on. */
  readonly bullion: number;
  /** The lowest the labour table lets it go for (kuruş). */
  readonly least: number;
  readonly pricedOn: string;
  /** Of 22 carats, yet by the fine gold: the table's own line was empty or of an earlier day. */
  readonly isByFine?: true;
  /** The VAT base the user wrote, when it sells under the bullion's value. */
  readonly vatBase?: number;
};

type LabourRow = StoredRow & {
  readonly group_id: string | null;
  readonly carat: string;
  readonly sell: number;
  readonly least: number;
};

/** Goods of gold weighed at the counter. */
type Weighed = {
  readonly head: VariantHead;
  /** `Qty4`: grams, or pieces of a coin. */
  readonly gross: number;
  /** `Pct2` lost in melting. */
  readonly loss: number;
};

type Valued = {
  readonly net: number;
  /** `Qty4` of fine grams; null for coins. */
  readonly fine: number | null;
  readonly price: number;
  /** Kuruş. */
  readonly value: number;
  readonly pricedOn: string;
  /** As `GoldBasis.isByFine`. */
  readonly isByFine?: true;
};

type Gold = {
  readonly cardOf: (head: VariantHead) => GoldCard | null;
  /** A piece's price and what it came from. */
  readonly jewel: (
    head: VariantHead,
    unit: string,
    day: string
  ) => { readonly amount: number; readonly basis: GoldBasis };
  /** A coin's price, and what it came from. */
  readonly coin: (
    head: VariantHead,
    day: string
  ) => { readonly price: number; readonly basis: GoldBasis };
  /** What scrap or coins are worth when the shop takes them. */
  readonly value: (weighed: Weighed, day: string) => Valued;
};

/** Gold by its weight and fineness (engine document sections 3.4 and 3.5). */
const createGold = ({ read }: Pick<RetailWorld, "read">): Gold => {
  const cardOf = ({ productId }: VariantHead): GoldCard | null => {
    const row = read.one<{
      kind: GoldKind | null;
      carat: string | null;
      fineness: number | null;
      priceKey: string | null;
    }>(
      `SELECT json_extract(custom_json, '$.gold') AS kind, json_extract(custom_json, '$.carat') AS carat,
          json_extract(custom_json, '$.fineness') AS fineness,
          json_extract(custom_json, '$.price_key') AS priceKey FROM product_product WHERE id = ?`,
      productId
    );
    if (row === undefined || row.kind === null) return null;
    // The card of anything but a coin asks for its carat.
    const carat =
      row.kind === "coin" ? coinCarat(row.priceKey) : (row.carat as string);
    return {
      kind: row.kind,
      carat,
      fineness: row.fineness ?? finenessOf(carat),
      priceKey: row.priceKey,
    };
  };

  const priceOf = (
    key: string,
    side: "buy" | "sell",
    day: string
  ): { readonly price: number; readonly pricedOn: string } | undefined =>
    read.one(
      `SELECT ${side}_price AS price, priced_on AS pricedOn FROM retail_daily_price
        WHERE kind = 'daily' AND price_key = ? AND priced_on <= ? AND ${side}_price IS NOT NULL
          AND deleted_at IS NULL ORDER BY priced_on DESC LIMIT 1`,
      key,
      day
    );
  const need = (key: string, side: "buy" | "sell", day: string) =>
    priceOf(key, side, day) ??
    refuse(
      "INVALID",
      side === "sell"
        ? "Günün satış fiyatı girilmemiş. Fiyatlar'dan yazın."
        : "Günün alış fiyatı girilmemiş. Fiyatlar'dan yazın.",
      { field: "unit_price", details: { reason: "priceMissing", key } }
    );

  /**
   * A gram of fine gold as goods of a carat are priced by. Those of 22 carats go by the table's own
   * line for them: what it says of their gram is what they come to. A line left empty, or of a day
   * before the fine gold's, prices nothing: then it is the fine gold's own.
   */
  const fineOf = (
    carat: string,
    side: "buy" | "sell",
    day: string
  ): {
    readonly price: number;
    readonly pricedOn: string;
    readonly isByFine?: true;
  } => {
    const gold = need("gold.24", side, day);
    if (carat !== "22") return gold;
    const own = priceOf("gold.22", side, day);
    return own === undefined || own.pricedOn < gold.pricedOn
      ? { ...gold, isByFine: true }
      : { ...own, price: mulDiv(own.price, 1_000, finenessOf("22")) };
  };

  const labourOf = (
    { groupId }: VariantHead,
    carat: string
  ): Pick<LabourRow, "sell" | "least"> =>
    read.one<Pick<LabourRow, "sell" | "least">>(
      `WITH RECURSIVE up(id, depth) AS (
         SELECT ?1, 1 WHERE ?1 IS NOT NULL
         UNION ALL SELECT g.parent_id, up.depth + 1 FROM product_group g
           JOIN up ON up.id = g.id WHERE g.parent_id IS NOT NULL)
       SELECT r.sell AS sell, r.least AS least FROM retail_labour r LEFT JOIN up ON up.id = r.group_id
       WHERE r.deleted_at IS NULL AND r.carat = ?2 AND (r.group_id IS NULL OR up.id IS NOT NULL)
       ORDER BY r.group_id IS NULL, up.depth LIMIT 1`,
      groupId,
      carat
    ) ?? { sell: 0, least: 0 };

  /** The official closing price of the exchange, when the day's table has it; else our own. */
  const bullionOf = (fine: number, price: number, day: string): number =>
    goldWorth(fine, priceOf("gold.exchange", "sell", day)?.price ?? price);

  const jewel: Gold["jewel"] = (head, unit, day) => {
    const { carat, fineness } = cardOf(head) as GoldCard;
    const { net } = read.one(
      "SELECT json_extract(custom_json, '$.net') AS net FROM retail_unit WHERE id = ?",
      unit
    ) as { net: number };
    const gold = fineOf(carat, "sell", day);
    const labour = labourOf(head, carat);
    const fine = fineMilligrams(net, fineness);
    const at = (extra: number): number =>
      goldWorth(fineMilligrams(net, fineness + extra), gold.price);
    return {
      amount: at(labour.sell),
      basis: {
        source: "gold",
        carat,
        fineness,
        net,
        fine,
        goldPrice: gold.price,
        labour: labour.sell,
        bullion: bullionOf(fine, gold.price, day),
        least: at(labour.least),
        pricedOn: gold.pricedOn,
        ...(gold.isByFine === true ? { isByFine: true } : {}),
      },
    };
  };

  const coin: Gold["coin"] = (head, day) => {
    const { carat, fineness, priceKey } = cardOf(head) as GoldCard;
    const key = priceKey as string;
    const { price, pricedOn } = need(key, "sell", day);
    const gold = need("gold.24", "sell", day);
    const net = COIN_GRAMS[key] as number;
    const fine = fineMilligrams(net, fineness);
    return {
      price,
      basis: {
        source: "gold",
        carat,
        fineness,
        net,
        fine,
        goldPrice: gold.price,
        labour: 0,
        bullion: bullionOf(fine, gold.price, day),
        least: 0,
        pricedOn,
      },
    };
  };

  const value: Gold["value"] = ({ gross, head, loss }, day) => {
    const card =
      cardOf(head) ??
      refuse("INVALID", `${head.name} altın ürünü değil.`, {
        field: "product",
      });
    if (card.kind === "coin") {
      const { price, pricedOn } = need(card.priceKey as string, "buy", day);
      return {
        net: gross,
        fine: null,
        price,
        value: mulDiv(gross, price, 1_000_000),
        pricedOn,
      };
    }
    const net = afterLoss(gross, loss);
    const fine = fineMilligrams(net, card.fineness);
    const { price, ...of } = fineOf(card.carat, "buy", day);
    return {
      net,
      fine: fine * 10,
      price,
      value: goldWorth(fine, price),
      ...of,
    };
  };
  return { cardOf, coin, jewel, value };
};

/** Has gram, işçilik ve dayanak: what a line of gold says under or after its name, which may carry its karat. */
const goldText = (basis: GoldBasis, name = ""): string =>
  (name.includes(`${basis.carat} ayar`) ? "" : `${basis.carat} ayar · `) +
  `${said(basis.net, "g")} · has ${said(basis.fine * 10, "g")}` +
  (basis.labour === 0 ? "" : ` · işçilik ${String(basis.labour)} milyem`);

export type { Gold, GoldBasis, GoldCard, LabourRow, Valued, Weighed };
export { createGold, goldText };
