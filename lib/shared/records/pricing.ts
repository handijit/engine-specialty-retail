import { defineRecord } from "@handijitcom/engine-kit";

import { CARATS } from "../gold";

/** Where a price comes from. A sector gives its parameters, never a new kind. */
const PRICE_RULE_KINDS = Object.freeze([
  { value: "fixed", label: "Sabit fiyat" },
  { value: "official_price", label: "Resmî fiyat" },
] as const);

/** What a price typed by hand needs. */
const MANUAL_PRICE_OPTIONS = Object.freeze([
  { value: "free", label: "Serbest" },
  { value: "within_limit", label: "Sınır içinde" },
  { value: "reason", label: "Gerekçeyle" },
  { value: "never", label: "Değiştirilemez" },
] as const);

/** How a suggested price ends: 12,90 or 13,00. */
const MARGIN_ROUNDINGS = Object.freeze([
  { value: "none", label: "Kuruşuna" },
  { value: "x0", label: "Tam lira" },
  { value: "x50", label: "50 kuruş" },
  { value: "x90", label: "90 kuruş" },
  { value: "x99", label: "99 kuruş" },
] as const);

const SCOPE_TYPES = Object.freeze([
  { value: "variant", label: "Ürün" },
  { value: "group", label: "Ürün grubu" },
] as const);

/** Fiyat kuralı (`pricing.rule`): the kind of price of a product or of a whole group. */
const PRICE_RULE = defineRecord({
  id: "price_rule",
  module: "pricing",
  class: "main",
  channel: "pricing.rule",
  terms: { one: "priceRule", many: "priceRule.plural" },
  fields: {
    code: { kind: "code", label: "Kod", search: true },
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      search: true,
      maxLength: 80,
    },
    kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "fixed",
      options: PRICE_RULE_KINDS,
    },
    rounding: {
      kind: "number",
      label: "Yuvarlama",
      scale: "kurus",
      required: true,
      default: 1,
      min: 1,
    },
    manual_price: {
      kind: "choice",
      label: "Elle fiyat",
      required: true,
      default: "reason",
      options: MANUAL_PRICE_OPTIONS,
    },
    scopes: {
      kind: "rows",
      label: "Kapsam",
      maxRows: 200,
      columns: {
        type: {
          kind: "choice",
          label: "Kapsam",
          required: true,
          options: SCOPE_TYPES,
        },
        record: { kind: "text", label: "Kayıt", required: true },
      },
    },
    active: { kind: "boolean", label: "Etkin", default: true },
  },
  title: "name",
  list: {
    columns: [{ field: "code" }, { field: "name" }, { field: "kind" }],
    defaultSort: { field: "code", direction: "asc" },
    filters: [
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
      { id: "active", label: "Etkin", field: "active", kind: "boolean" },
    ],
  },
});

/** Hedef kâr (`pricing.margin`): the margin a group's suggested price is worked out with. */
const MARGIN_TARGET = defineRecord({
  id: "margin_target",
  module: "pricing",
  class: "main",
  channel: "pricing.margin",
  terms: { one: "marginTarget", many: "marginTarget.plural" },
  fields: {
    group: {
      kind: "ref",
      label: "Ürün grubu",
      record: "product_group",
      display: "name",
      table: "product_group",
      help: "Boş bırakılırsa hedefi olmayan bütün gruplar için geçerlidir.",
    },
    target: {
      kind: "number",
      label: "Hedef kâr (%)",
      scale: "pct2",
      required: true,
      min: 0,
      max: 100_000,
      help: "Alış fiyatının üstüne eklenir.",
    },
    rounding: {
      kind: "choice",
      label: "Yuvarlama",
      required: true,
      default: "none",
      options: MARGIN_ROUNDINGS,
    },
    group_name: { kind: "text", label: "Grup", readOnly: true },
  },
  title: "group_name",
  list: {
    columns: [
      { field: "group_name" },
      { field: "target", sortable: false },
      { field: "rounding", sortable: false },
    ],
    defaultSort: { field: "group_name", direction: "asc" },
  },
});

/** İşçilik (`pricing.labour`): what a jewel of a group and carat is sold with over its gold. */
const LABOUR = defineRecord({
  id: "labour",
  module: "pricing",
  class: "main",
  channel: "pricing.labour",
  terms: { one: "labour", many: "labour.plural" },
  fields: {
    group: {
      kind: "ref",
      label: "Ürün grubu",
      record: "product_group",
      display: "name",
      table: "product_group",
      help: "Boş bırakılırsa işçiliği olmayan bütün gruplar için geçerlidir.",
    },
    carat: {
      kind: "choice",
      label: "Ayar",
      required: true,
      default: "22",
      options: CARATS.map(({ label, value }) => ({ label, value })),
    },
    sell: {
      kind: "integer",
      label: "Satış milyemi",
      required: true,
      min: 0,
      max: 10_000,
      help: "İşçilik, binde has olarak. 20 yazarsanız 10 gram takıya 0,2 gram has eklenir.",
    },
    least: {
      kind: "integer",
      label: "En düşük milyem",
      min: 0,
      max: 10_000,
      default: 0,
      help: "Bunun altına satarken neden sorulur.",
    },
    group_name: { kind: "text", label: "Grup", readOnly: true },
  },
  title: "group_name",
  list: {
    columns: [
      { field: "group_name" },
      { field: "carat", sortable: false },
      { field: "sell", sortable: false },
      { field: "least", sortable: false },
    ],
    defaultSort: { field: "group_name", direction: "asc" },
  },
});

/** Goods of this carat are priced by their fine gold: it is written down, nothing is worked out of it. */
const NOTE_ONLY = "Yalnız bilgi; satış ve alış has altından hesaplanır";

/** What the shop writes a price for every day: gold by its gram, the coins and the currencies. */
const DAILY_PRICES = Object.freeze([
  {
    key: "gold.24",
    label: "Has altın (gram)",
    hint: "Takı satışı ve hurda alımı bundan hesaplanır",
  },
  { key: "gold.exchange", label: "Has altın, Borsa İstanbul kapanışı (gram)" },
  {
    key: "gold.22",
    label: "22 ayar (gram)",
    hint: "22 ayar takı ve hurda bundan hesaplanır; boşsa has altından",
  },
  { key: "gold.14", label: "14 ayar (gram)", hint: NOTE_ONLY },
  { key: "coin.gram", label: "Gram altın" },
  { key: "coin.quarter", label: "Çeyrek altın" },
  { key: "coin.half", label: "Yarım altın" },
  { key: "coin.full", label: "Tam altın" },
  { key: "coin.republic", label: "Cumhuriyet altını" },
  { key: "currency.usd", label: "Dolar" },
  { key: "currency.eur", label: "Euro" },
] as const);

export {
  DAILY_PRICES,
  LABOUR,
  MANUAL_PRICE_OPTIONS,
  MARGIN_ROUNDINGS,
  MARGIN_TARGET,
  PRICE_RULE,
  PRICE_RULE_KINDS,
};
