import { PRODUCT_FIELDS, SYSTEM_UNITS } from "@handijitcom/domain-product";
import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap, RecordDefinition } from "@handijitcom/engine-kit";

import { NO_VAT_REASONS } from "../exemptions";
import { EXPIRY_KIND_OPTIONS } from "../expiry";
import { CARATS, GOLD_KINDS } from "../gold";
import { omit } from "../omit";
import { DAILY_PRICES } from "./pricing";

/**
 * How a product is followed: by quantity, by lot and expiry day, box by box with the number its
 * data matrix has (a medicine), or one piece at a time with the shop's own code (a jewel).
 */
const TRACKING_OPTIONS = Object.freeze([
  { value: "none", label: "Adet" },
  { value: "lot", label: "Lot ve son tarih" },
  { value: "box", label: "Karekodlu kutu" },
  { value: "serial", label: "Tekil" },
] as const);

const UNIT_OPTIONS = Object.freeze(
  SYSTEM_UNITS.map(({ name, symbol }) => ({ value: symbol, label: name }))
);

/** The marks a sale restriction looks at (`product_flag`). */
const PRODUCT_FLAGS = Object.freeze([
  { value: "alcohol", label: "Alkol" },
  { value: "tobacco", label: "Tütün" },
  { value: "medicine", label: "İlaç" },
  { value: "controlled", label: "Kontrole tabi" },
  { value: "cold_chain", label: "Soğuk zincir" },
] as const);

/** The coins, whose price is the day's. */
const COIN_PRICES = DAILY_PRICES.filter(({ key }) =>
  key.startsWith("coin.")
).map(({ key, label }) => ({ value: key, label }));

/**
 * Ürün (`catalog.product`): a domain-product card with one variant. Prices are the consumer's,
 * VAT included. The critical level, the order multiple and the shelf are the variant's stock
 * policy in the shop's own warehouse.
 */
const PRODUCT = defineRecord({
  id: "product",
  module: "catalog",
  class: "main",
  channel: "catalog.product",
  terms: { one: "product", many: "product.plural" },
  fields: {
    name: PRODUCT_FIELDS.name,
    code: { ...PRODUCT_FIELDS.code, label: "Ürün kodu" },
    barcode: PRODUCT_FIELDS.barcode,
    group: {
      ...PRODUCT_FIELDS.group,
      required: false,
      help: "Boş bırakılırsa Diğer grubuna yazılır.",
    },
    unit: { ...PRODUCT_FIELDS.unit, options: UNIT_OPTIONS },
    tracking: {
      kind: "choice",
      label: "İzleme",
      required: true,
      default: "none",
      options: TRACKING_OPTIONS,
    },
    expiry_kind: {
      kind: "choice",
      label: "Tarihin türü",
      required: true,
      options: EXPIRY_KIND_OPTIONS,
      visibleWhen: { field: "tracking", is: ["lot"] },
      help: "Ambalajda hangisi yazıyorsa onu seçin. Son tüketim tarihi geçen ürün satılamaz.",
    },
    vat_rate: {
      kind: "number",
      label: "KDV oranı",
      scale: "pct2",
      min: 0,
      max: 10_000,
      help: "Yalnız bu ürünün oranı grubundan farklıysa yazın.",
    },
    exemption: {
      kind: "choice",
      label: "KDV'siz satış nedeni",
      options: NO_VAT_REASONS,
      visibleWhen: { field: "vat_rate", is: [0] },
      help: "Fatura bu nedenle kesilir; emin değilseniz mali müşavirinize sorun.",
    },
    sale_price: {
      ...PRODUCT_FIELDS.sale_price,
      label: "Satış fiyatı (KDV dahil)",
    },
    purchase_price: {
      ...PRODUCT_FIELDS.purchase_price,
      label: "Alış fiyatı (KDV dahil)",
    },
    brand: PRODUCT_FIELDS.brand,
    origin: { kind: "text", label: "Menşe", maxLength: 60 },
    scale_plu: {
      kind: "integer",
      label: "Terazi kodu (PLU)",
      min: 1,
      max: 99_999,
      grouping: false,
    },
    net_weight: {
      kind: "integer",
      label: "Net ağırlık (gram)",
      min: 1,
      help: "Raf etiketindeki kilogram fiyatı bundan hesaplanır.",
    },
    gold: {
      kind: "choice",
      label: "Altın türü",
      options: GOLD_KINDS,
      help: "Altın olmayan üründe boş bırakılır.",
    },
    carat: {
      kind: "choice",
      label: "Ayar",
      options: CARATS.map(({ label, value }) => ({ label, value })),
      visibleWhen: { field: "gold", is: ["jewel", "scrap"] },
      required: true,
    },
    fineness: {
      kind: "integer",
      label: "Milyem",
      min: 1,
      max: 1_000,
      grouping: false,
      visibleWhen: { field: "gold", is: ["jewel", "scrap"] },
      help: "Binde kaçı saf altın: 22 ayar 916'dır. Boşsa ayarınki kullanılır.",
    },
    price_key: {
      kind: "choice",
      label: "Günün fiyatı",
      options: COIN_PRICES,
      visibleWhen: { field: "gold", is: ["coin"] },
      required: true,
    },
    alcohol: { kind: "boolean", label: "Alkol" },
    tobacco: { kind: "boolean", label: "Tütün" },
    medicine: { kind: "boolean", label: "İlaç" },
    controlled: { kind: "boolean", label: "Kontrole tabi" },
    // Asked with a change of the mark, and never kept on the card: the register reads its days.
    controlled_from: {
      kind: "date",
      label: "Kontrole tabi: şu günden geçerli",
      help: "Boş bırakılırsa bugünden geçerlidir. Yanlış işareti düzeltirken tarihi geriye alın; kontrole tabi ilaç defteri o günden sonra yeni işaretle okunur.",
    },
    cold_chain: { kind: "boolean", label: "Soğuk zincir" },
    critical: {
      kind: "number",
      label: "Kritik seviye",
      scale: "qty4",
      min: 0,
    },
    order_multiple: {
      kind: "number",
      label: "Sipariş katı",
      scale: "qty4",
      min: 1,
      help: "Sipariş önerisi bu miktarın katına yuvarlanır (koli içi adet).",
    },
    shelf: { kind: "text", label: "Raf yeri", maxLength: 32 },
    equivalent_group: {
      kind: "text",
      label: "Eşdeğer grubu",
      maxLength: 60,
      help: "Aynı grup kodunu taşıyan ürünler birbirinin yerine önerilir.",
    },
    opening_stock: {
      kind: "number",
      label: "Açılış stoğu",
      scale: "qty4",
      min: 1,
      help: "Yalnız yeni üründe; adetle izlenen ürünün eldeki miktarı.",
    },
    active: PRODUCT_FIELDS.active,
    on_hand: PRODUCT_FIELDS.on_hand,
    is_critical: { kind: "boolean", label: "Kritik", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "code" },
      { field: "name" },
      { field: "group", sortable: false },
      { field: "sale_price" },
      { field: "on_hand", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "group", label: "Grup", field: "group", kind: "ref" },
      { id: "tracking", label: "İzleme", field: "tracking", kind: "choice" },
      { id: "gold", label: "Altın", field: "gold", kind: "choice" },
      {
        id: "critical",
        label: "Kritik",
        field: "is_critical",
        kind: "boolean",
      },
      { id: "active", label: "Etkin", field: "active", kind: "boolean" },
    ],
  },
  import: {
    key: "code",
    headers: {
      name: ["Ürün adı", "Ürün", "Stok adı"],
      code: ["Kod", "Stok kodu"],
      group: ["Kategori", "Reyon"],
      vat_rate: ["KDV", "KDV %"],
      sale_price: ["Satış fiyatı", "Fiyat", "Perakende fiyat"],
      purchase_price: ["Alış fiyatı", "Maliyet"],
      scale_plu: ["PLU", "Terazi kodu"],
    },
    duplicates: ["barcode"],
  },
  export: {
    columns: [
      "code",
      "barcode",
      "name",
      "group",
      "brand",
      "unit",
      "tracking",
      "expiry_kind",
      "vat_rate",
      "sale_price",
      "purchase_price",
      "critical",
      "shelf",
      "on_hand",
    ],
  },
});

/** What of the three trades a product's fields follow. */
type ProductProfile = {
  readonly currencies: readonly string[];
  readonly flags: readonly string[];
  readonly isLoose: boolean;
};

/** The product's record with only the fields one program asks for. */
const productRecord = ({
  currencies,
  flags,
  isLoose,
}: ProductProfile): RecordDefinition => {
  const hasGold = currencies.includes("HAS-G");
  return {
    ...(PRODUCT as unknown as RecordDefinition),
    fields: omit(
      PRODUCT.fields as FieldMap,
      ...(hasGold
        ? ["equivalent_group"]
        : ["gold", "carat", "fineness", "price_key"]),
      ...(isLoose ? [] : ["origin", "net_weight", "scale_plu"]),
      ...PRODUCT_FLAGS.map(({ value }) => value).filter(
        (flag) => !flags.includes(flag)
      ),
      ...(flags.includes("controlled") ? [] : ["controlled_from"])
    ),
  };
};

/** Ürün grubu (`catalog.group`): a tab of Ürünler. */
const PRODUCT_GROUP = defineRecord({
  id: "product_group",
  module: "catalog",
  class: "main",
  channel: "catalog.group",
  terms: { one: "group", many: "group.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Grup adı",
      required: true,
      search: true,
      maxLength: 60,
    },
    parent: {
      kind: "ref",
      label: "Üst grup",
      record: "product_group",
      display: "name",
      table: "product_group",
    },
    vat_rate: {
      kind: "number",
      label: "KDV oranı (%)",
      scale: "pct2",
      min: 0,
      max: 10_000,
      help: "Gruptaki ürünler bu oranla satılır. Boşsa üst grubunun, o da boşsa Firma ayarındaki oran geçerlidir.",
    },
    exemption: {
      kind: "choice",
      label: "KDV'siz satış nedeni",
      options: NO_VAT_REASONS,
      visibleWhen: { field: "vat_rate", is: [0] },
      help: "Gruptaki ürünlerin faturası bu nedenle kesilir.",
    },
    product_count: { kind: "integer", label: "Ürün", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "parent", sortable: false },
      { field: "vat_rate", sortable: false },
      { field: "product_count", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
  },
});

/** Tartı etiketi (`catalog.barcode-rule`): how a scale's own label is read. */
const BARCODE_RULE = defineRecord({
  id: "barcode_rule",
  module: "catalog",
  class: "main",
  channel: "catalog.barcode-rule",
  terms: { one: "barcodeRule", many: "barcodeRule.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true, maxLength: 60 },
    prefix: {
      kind: "text",
      label: "Önek",
      required: true,
      maxLength: 4,
      help: "Etiketin ilk hanesi 2'dir: 27, 28 gibi.",
    },
    measure: {
      kind: "choice",
      label: "Etikette yazan",
      required: true,
      default: "weight",
      options: [
        { value: "weight", label: "Gram" },
        { value: "price", label: "Tutar" },
      ],
    },
    item_digits: {
      kind: "integer",
      label: "PLU hanesi",
      required: true,
      default: 5,
      min: 1,
      max: 10,
    },
    value_digits: {
      kind: "integer",
      label: "Değer hanesi",
      required: true,
      default: 5,
      min: 1,
      max: 10,
    },
    decimals: {
      kind: "integer",
      label: "Ondalık hane",
      required: true,
      default: 3,
      min: 0,
      max: 4,
      help: "Gramda 3 (kilogramın binde biri), tutarda 2 (kuruş).",
    },
  },
  title: "name",
  list: {
    columns: [{ field: "prefix" }, { field: "name" }, { field: "measure" }],
    defaultSort: { field: "prefix", direction: "asc" },
  },
});

/** Hızlı tuş (`catalog.quick-key`): a product on a button of the sale screen. */
const QUICK_KEY = defineRecord({
  id: "quick_key",
  module: "catalog",
  class: "main",
  channel: "catalog.quick-key",
  terms: { one: "quickKey", many: "quickKey.plural" },
  fields: {
    page: {
      kind: "integer",
      label: "Sayfa",
      required: true,
      default: 1,
      min: 1,
      max: 20,
    },
    position: {
      kind: "integer",
      label: "Sıra",
      required: true,
      min: 1,
      max: 64,
    },
    product: {
      kind: "ref",
      label: "Ürün",
      record: "product",
      display: "name",
      table: "product_product",
      required: true,
    },
    label: { kind: "text", label: "Tuştaki yazı", maxLength: 30 },
    product_name: { kind: "text", label: "Ürün adı", readOnly: true },
  },
  title: "product_name",
  list: {
    columns: [
      { field: "page" },
      { field: "position" },
      { field: "product_name", sortable: false },
      { field: "label", sortable: false },
    ],
    defaultSort: { field: "page", direction: "asc" },
  },
});

export {
  BARCODE_RULE,
  COIN_PRICES,
  PRODUCT,
  PRODUCT_FLAGS,
  PRODUCT_GROUP,
  productRecord,
  QUICK_KEY,
  TRACKING_OPTIONS,
};
