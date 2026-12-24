import { mulDiv } from "@handijitcom/decimal";

/** What a product of gold is to a jeweller. */
const GOLD_KINDS = Object.freeze([
  { value: "jewel", label: "Takı, külçe" },
  { value: "coin", label: "Sarrafiye" },
  { value: "scrap", label: "Hurda" },
] as const);

type GoldKind = (typeof GOLD_KINDS)[number]["value"];

/** The carats sold and bought, each with its fineness in thousandths (milyem). */
const CARATS = Object.freeze([
  { value: "24", label: "24 ayar", fineness: 995 },
  { value: "22", label: "22 ayar", fineness: 916 },
  { value: "21", label: "21 ayar", fineness: 875 },
  { value: "18", label: "18 ayar", fineness: 750 },
  { value: "14", label: "14 ayar", fineness: 585 },
  { value: "8", label: "8 ayar", fineness: 333 },
] as const);

const finenessOf = (carat: string): number =>
  CARATS.find(({ value }) => value === carat)?.fineness ?? 0;

/** What the minted coins weigh (`Qty4` grams), by the day's price they are sold at. */
const COIN_GRAMS: Readonly<Record<string, number>> = Object.freeze({
  "coin.gram": 10_000,
  "coin.quarter": 17_540,
  "coin.half": 35_080,
  "coin.full": 70_160,
  "coin.republic": 72_160,
});

/** A gram coin is minted of fine gold, the others of 22 carats. */
const coinCarat = (priceKey: string | null): string =>
  priceKey === "coin.gram" ? "24" : "22";

/** `Qty4` of a gram in a milligram: what a scale and the fine-gold account count in. */
const MILLIGRAM = 10;

/** The fine gold of a weight, in milligrams: net grams x fineness / 1000, a half up. */
const fineMilligrams = (netGrams: number, fineness: number): number =>
  mulDiv(netGrams, fineness, 1_000 * MILLIGRAM);

/** Milligrams of gold at a gram's `Price4`, in kuruş. */
const goldWorth = (milligrams: number, gramPrice: number): number =>
  mulDiv(milligrams, gramPrice, 1_000 * 100);

/** What is left of a weight after its loss in melting (`Pct2`), a whole number of milligrams. */
const afterLoss = (grams: number, loss: number): number =>
  mulDiv(grams, 10_000 - loss, 10_000 * MILLIGRAM) * MILLIGRAM;

export type { GoldKind };
export {
  afterLoss,
  COIN_GRAMS,
  coinCarat,
  CARATS,
  fineMilligrams,
  finenessOf,
  GOLD_KINDS,
  goldWorth,
  MILLIGRAM,
};
