import { defineRecord } from "@handijitcom/engine-kit";

import { PRODUCT_FLAGS } from "./catalog";

/** The days a rule holds on: every day, the working week, its end, or one day of it. */
const RULE_DAYS = Object.freeze([
  { value: "1234567", label: "Her gün" },
  { value: "12345", label: "Hafta içi" },
  { value: "67", label: "Hafta sonu" },
  { value: "1", label: "Pazartesi" },
  { value: "2", label: "Salı" },
  { value: "3", label: "Çarşamba" },
  { value: "4", label: "Perşembe" },
  { value: "5", label: "Cuma" },
  { value: "6", label: "Cumartesi" },
  { value: "7", label: "Pazar" },
] as const);

/** The kinds of campaign, each an effect of domain-promotion. */
const CAMPAIGN_KINDS = Object.freeze([
  { value: "price", label: "İndirimli fiyat" },
  { value: "percent", label: "Yüzde indirim" },
  { value: "buy_pay", label: "X al Y öde" },
  { value: "nth", label: "İkinci üründe indirim" },
  { value: "bundle", label: "Birlikte al" },
  { value: "basket", label: "Sepet indirimi" },
] as const);

type CampaignKind = (typeof CAMPAIGN_KINDS)[number]["value"];

const CAMPAIGN_STATUSES = Object.freeze([
  { value: "active", label: "Etkin" },
  { value: "upcoming", label: "Gelecek" },
  { value: "ended", label: "Bitti" },
  { value: "off", label: "Kapalı" },
] as const);

/** What no campaign may touch: the law for alcohol and tobacco, the trade's rule for medicine. */
const NO_CAMPAIGN_FLAGS: readonly string[] = [
  "alcohol",
  "tobacco",
  "medicine",
  "controlled",
];

/** Kampanya (`promotions.campaign`): a rule of domain-promotion as the shop fills it in. */
const CAMPAIGN = defineRecord({
  id: "campaign",
  module: "promotions",
  class: "main",
  channel: "promotions.campaign",
  terms: { one: "campaign", many: "campaign.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Kampanya adı",
      required: true,
      search: true,
      maxLength: 80,
      help: "Satış fişinde bu ad yazar.",
    },
    kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "price",
      options: CAMPAIGN_KINDS,
    },
    price: {
      kind: "number",
      label: "İndirimli fiyat",
      scale: "price4",
      required: true,
      min: 0,
      visibleWhen: { field: "kind", is: "price" },
    },
    percent: {
      kind: "number",
      label: "İndirim (%)",
      scale: "pct2",
      required: true,
      min: 1,
      max: 10_000,
      visibleWhen: { field: "kind", is: ["percent", "nth", "basket"] },
    },
    buy: {
      kind: "integer",
      label: "Alınan adet",
      required: true,
      min: 2,
      max: 100,
      visibleWhen: { field: "kind", is: "buy_pay" },
    },
    pay: {
      kind: "integer",
      label: "Ödenen adet",
      required: true,
      min: 1,
      max: 99,
      visibleWhen: { field: "kind", is: "buy_pay" },
    },
    set_price: {
      kind: "number",
      label: "Birlikte fiyatı",
      scale: "kurus",
      required: true,
      min: 0,
      visibleWhen: { field: "kind", is: "bundle" },
    },
    min_amount: {
      kind: "number",
      label: "En az sepet tutarı",
      scale: "kurus",
      min: 1,
      visibleWhen: { field: "kind", is: "basket" },
    },
    products: {
      kind: "ref-list",
      label: "Ürünler",
      record: "product",
      display: "name",
      table: "product_product",
      help: "Ürün ve grup boşsa kampanya bütün ürünlerde geçerlidir.",
    },
    groups: {
      kind: "ref-list",
      label: "Ürün grupları",
      record: "product_group",
      display: "name",
      table: "product_group",
      visibleWhen: {
        field: "kind",
        is: ["price", "percent", "buy_pay", "nth", "basket"],
      },
    },
    valid_from: { kind: "date", label: "Başlangıç" },
    valid_to: { kind: "date", label: "Bitiş" },
    days: {
      kind: "choice",
      label: "Günler",
      required: true,
      default: "1234567",
      options: RULE_DAYS,
    },
    time_from: { kind: "time-of-day", label: "Saat başlangıcı" },
    time_to: { kind: "time-of-day", label: "Saat bitişi" },
    active: { kind: "boolean", label: "Açık", default: true },
    status: {
      kind: "choice",
      label: "Durum",
      options: CAMPAIGN_STATUSES,
      readOnly: true,
    },
    summary: { kind: "text", label: "İndirim", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "summary", sortable: false },
      { field: "valid_from", sortable: false },
      { field: "valid_to", sortable: false },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
    ],
  },
});

const RESTRICTION_KINDS = Object.freeze([
  { value: "time_window", label: "Saat yasağı" },
  { value: "age_notice", label: "Yaş uyarısı" },
  { value: "required_fields", label: "Zorunlu bilgi" },
  { value: "no_promotion", label: "Kampanya yasağı" },
  { value: "blocked", label: "Satış yasağı" },
] as const);

/** What a restricted sale must say before it is paid. */
const RESTRICTION_FIELDS = Object.freeze([
  { value: "customer", label: "Müşteri" },
  { value: "note", label: "Not" },
  { value: "customer,note", label: "Müşteri ve not" },
] as const);

/** Satış kısıtı (`promotions.restriction`): when and how a product may be sold. */
const RESTRICTION = defineRecord({
  id: "restriction",
  module: "promotions",
  class: "main",
  channel: "promotions.restriction",
  terms: { one: "restriction", many: "restriction.plural" },
  fields: {
    code: { kind: "code", label: "Kod", required: true, search: true },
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
      default: "time_window",
      options: RESTRICTION_KINDS,
    },
    scope: {
      kind: "choice",
      label: "Kapsam",
      required: true,
      default: "flag",
      options: [
        { value: "flag", label: "Ürün türü" },
        { value: "group", label: "Ürün grubu" },
        { value: "variant", label: "Ürün" },
      ],
    },
    flag: {
      kind: "choice",
      label: "Ürün türü",
      required: true,
      options: PRODUCT_FLAGS,
      visibleWhen: { field: "scope", is: "flag" },
    },
    group: {
      kind: "ref",
      label: "Ürün grubu",
      record: "product_group",
      display: "name",
      table: "product_group",
      required: true,
      visibleWhen: { field: "scope", is: "group" },
    },
    product: {
      kind: "ref",
      label: "Ürün",
      record: "product",
      display: "name",
      table: "product_product",
      required: true,
      visibleWhen: { field: "scope", is: "variant" },
    },
    days: {
      kind: "choice",
      label: "Günler",
      required: true,
      default: "1234567",
      options: RULE_DAYS,
    },
    time_from: {
      kind: "time-of-day",
      label: "Yasağın başladığı saat",
      required: true,
      visibleWhen: { field: "kind", is: "time_window" },
    },
    time_to: {
      kind: "time-of-day",
      label: "Yasağın bittiği saat",
      required: true,
      visibleWhen: { field: "kind", is: "time_window" },
    },
    required_fields: {
      kind: "choice",
      label: "Zorunlu bilgi",
      required: true,
      options: RESTRICTION_FIELDS,
      visibleWhen: { field: "kind", is: "required_fields" },
    },
    message: {
      kind: "text",
      label: "Kasada görünen uyarı",
      required: true,
      maxLength: 200,
    },
    valid_from: { kind: "date", label: "Başlangıç" },
    valid_to: { kind: "date", label: "Bitiş" },
    active: { kind: "boolean", label: "Etkin", default: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "kind", sortable: false },
      { field: "message", sortable: false },
      { field: "active", sortable: false },
    ],
    defaultSort: { field: "code", direction: "asc" },
  },
});

/** The restrictions a new file starts with, for the flags its program uses (`YASAL.md`). */
const RESTRICTION_PRESETS = Object.freeze([
  {
    code: "ALKOL-SAAT",
    name: "Alkol satış saati",
    kind: "time_window",
    flag: "alcohol",
    from: "22:00",
    to: "06:00",
    fields: "",
    message: "Alkollü içki 22.00 ile 06.00 arasında satılamaz.",
  },
  {
    code: "ALKOL-YAS",
    name: "Alkolde yaş",
    kind: "age_notice",
    flag: "alcohol",
    from: null,
    to: null,
    fields: "",
    message: "Alkollü içki 18 yaşından küçüğe satılamaz. Kimlik sorun.",
  },
  {
    code: "TUTUN-YAS",
    name: "Tütünde yaş",
    kind: "age_notice",
    flag: "tobacco",
    from: null,
    to: null,
    fields: "",
    message: "Tütün ürünü 18 yaşından küçüğe satılamaz. Kimlik sorun.",
  },
  {
    code: "KONTROLE-TABI",
    name: "Kontrole tabi ilaç",
    kind: "required_fields",
    flag: "controlled",
    from: null,
    to: null,
    fields: "customer,note",
    message: "Kontrole tabi ilaç: hastayı seçin, reçete bilgisini nota yazın.",
  },
] as const);

export type { CampaignKind };
export {
  CAMPAIGN,
  CAMPAIGN_KINDS,
  CAMPAIGN_STATUSES,
  NO_CAMPAIGN_FLAGS,
  RESTRICTION,
  RESTRICTION_KINDS,
  RESTRICTION_PRESETS,
  RULE_DAYS,
};
