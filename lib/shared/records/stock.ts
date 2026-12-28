import { defineRecord } from "@handijitcom/engine-kit";

const WAREHOUSE_KINDS = Object.freeze([
  { value: "store", label: "Mağaza" },
  { value: "warehouse", label: "Depo" },
] as const);

/** What keeps a piece from being sold. */
const UNIT_HOLDS = Object.freeze([
  { value: "none", label: "Yok" },
  { value: "melt_reserved", label: "Eritmeye ayrıldı" },
  { value: "display_off", label: "Vitrinden kaldırıldı" },
] as const);

/** Where a piece is, read from its serial. */
const UNIT_STATUSES = Object.freeze([
  { value: "in_stock", label: "Vitrinde" },
  { value: "sold", label: "Satıldı" },
  { value: "out", label: "Çıktı" },
] as const);

const ITEM_DEBT_KINDS = Object.freeze([
  { value: "held_for_customer", label: "Emanet" },
  { value: "short_given", label: "Borç" },
] as const);

/** What moved the stock, in the shop's words. */
const MOVEMENT_KINDS = Object.freeze([
  { value: "opening", label: "Elle giriş" },
  { value: "receipt", label: "Mal kabul" },
  { value: "issue", label: "Satış" },
  { value: "purchase_return", label: "Tedarikçiye iade" },
  { value: "sales_return", label: "Müşteri iadesi" },
  { value: "transfer_out", label: "Depodan çıkış" },
  { value: "transfer_in", label: "Depoya giriş" },
  { value: "shelf_move", label: "Raf değişikliği" },
  { value: "adjustment_in", label: "Stok düzeltmesi" },
  { value: "adjustment_out", label: "Stok düzeltmesi" },
  { value: "count_surplus", label: "Sayım fazlası" },
  { value: "count_shortage", label: "Sayım eksiği" },
  { value: "scrap", label: "Fire" },
  { value: "custody_out", label: "Müşteriye borç" },
  { value: "custody_return", label: "Borç geri geldi" },
] as const);

/** A movement's name; goods that came in by a sale's page were bought from a customer. */
const movementLabel = (
  kind: string,
  document: { readonly view: string | null } | null
): string =>
  kind === "receipt" && document?.view === "sale"
    ? "Müşteriden alım"
    : (MOVEMENT_KINDS.find(({ value }) => value === kind)?.label ?? kind);

const productField = {
  kind: "ref",
  label: "Ürün",
  record: "product",
  display: "name",
  table: "product_product",
  required: true,
} as const;

/** Depo (`stock.warehouse`): a tab of Ürünler. */
const WAREHOUSE = defineRecord({
  id: "warehouse",
  module: "stock",
  class: "main",
  channel: "stock.warehouse",
  terms: { one: "warehouse", many: "warehouse.plural" },
  fields: {
    code: { kind: "code", label: "Kod", required: true, search: true },
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      search: true,
      maxLength: 60,
    },
    kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "warehouse",
      options: WAREHOUSE_KINDS,
    },
    value: {
      kind: "number",
      label: "Stok değeri",
      scale: "kurus",
      readOnly: true,
    },
  },
  title: "name",
  list: {
    columns: [
      { field: "code" },
      { field: "name" },
      { field: "kind", sortable: false },
      { field: "value", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
  },
});

/** Tekil kalem (`stock.unit`): one piece with its own code and weight. */
const UNIT = defineRecord({
  id: "unit",
  module: "stock",
  class: "main",
  channel: "stock.unit",
  terms: { one: "unit", many: "unit.plural" },
  fields: {
    code: {
      kind: "code",
      label: "Kod",
      search: true,
      help: "Boş bırakılırsa program verir.",
    },
    product: productField,
    gross: {
      kind: "number",
      label: "Brüt gram",
      scale: "qty4",
      required: true,
      min: 1,
    },
    net: {
      kind: "number",
      label: "Net gram",
      scale: "qty4",
      required: true,
      min: 1,
    },
    unit_cost: {
      kind: "number",
      label: "Birim maliyet",
      scale: "price4",
      min: 0,
    },
    shelf: { kind: "text", label: "Raf", maxLength: 32 },
    hold: {
      kind: "choice",
      label: "Satışa engel",
      required: true,
      default: "none",
      options: UNIT_HOLDS,
    },
    note: { kind: "text", label: "Not", maxLength: 300 },
    product_name: { kind: "text", label: "Ürün adı", readOnly: true },
    fine: {
      kind: "number",
      label: "Has gram",
      scale: "qty4",
      readOnly: true,
    },
    carat: { kind: "text", label: "Ayar", readOnly: true },
    status: {
      kind: "choice",
      label: "Durum",
      options: UNIT_STATUSES,
      readOnly: true,
    },
  },
  title: "code",
  list: {
    columns: [
      { field: "code" },
      { field: "product_name", sortable: false },
      { field: "gross", sortable: false },
      { field: "fine", sortable: false },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "code", direction: "asc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "hold", label: "Satışa engel", field: "hold", kind: "choice" },
      { id: "product", label: "Ürün", field: "product", kind: "ref" },
    ],
  },
  export: {
    columns: [
      "code",
      "product_name",
      "gross",
      "net",
      "carat",
      "fine",
      "status",
      "hold",
    ],
  },
});

/** Lot (`stock.lot`): a batch in stock with its expiry day and, for market produce, its künye. */
const LOT = defineRecord({
  id: "lot",
  module: "stock",
  class: "main",
  channel: "stock.lot",
  terms: { one: "lot", many: "lot.plural" },
  fields: {
    lot_no: { kind: "text", label: "Lot no", readOnly: true, search: true },
    product: {
      kind: "ref",
      label: "Ürün",
      record: "product",
      display: "name",
      table: "product_product",
      readOnly: true,
    },
    product_name: { kind: "text", label: "Ürün", readOnly: true, search: true },
    expires_on: { kind: "date", label: "Son tarih", readOnly: true },
    quantity: {
      kind: "number",
      label: "Miktar",
      scale: "qty4",
      readOnly: true,
    },
    ref_no: { kind: "text", label: "Künye no", maxLength: 40 },
    origin: { kind: "text", label: "Menşe", maxLength: 60 },
  },
  title: "lot_no",
  list: {
    columns: [
      { field: "product_name", sortable: false },
      { field: "lot_no", sortable: false },
      { field: "expires_on" },
      { field: "quantity", sortable: false },
    ],
    defaultSort: { field: "expires_on", direction: "asc" },
    filters: [{ id: "product", label: "Ürün", field: "product", kind: "ref" }],
  },
  export: {
    columns: ["product_name", "lot_no", "expires_on", "quantity", "ref_no"],
  },
});

/** Emanet ve borç (`stock.item-debt`): goods kept for a customer, or owed to one. */
const ITEM_DEBT = defineRecord({
  id: "item_debt",
  module: "stock",
  class: "main",
  channel: "stock.item-debt",
  terms: { one: "itemDebt", many: "itemDebt.plural" },
  fields: {
    contact: {
      kind: "ref",
      label: "Kişi",
      record: "contact",
      display: "name",
      table: "party_contact",
      required: true,
    },
    product: productField,
    quantity: {
      kind: "number",
      label: "Miktar",
      scale: "qty4",
      required: true,
      min: 1,
    },
    kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "held_for_customer",
      options: ITEM_DEBT_KINDS,
    },
    opened_on: { kind: "date", label: "Açılış", readOnly: true },
    closed_on: { kind: "date", label: "Kapanış", readOnly: true },
    note: { kind: "text", label: "Not", maxLength: 300 },
    contact_name: { kind: "text", label: "Kişi adı", readOnly: true },
    product_name: { kind: "text", label: "Ürün adı", readOnly: true },
    is_open: { kind: "boolean", label: "Açık", readOnly: true },
  },
  title: "product_name",
  list: {
    columns: [
      { field: "contact_name", sortable: false },
      { field: "product_name", sortable: false },
      { field: "quantity", sortable: false },
      { field: "opened_on" },
    ],
    defaultSort: { field: "opened_on", direction: "desc" },
    filters: [
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
      { id: "open", label: "Açık", field: "is_open", kind: "boolean" },
      { id: "contact", label: "Kişi", field: "contact", kind: "ref" },
    ],
  },
});

export {
  MOVEMENT_KINDS,
  movementLabel,
  ITEM_DEBT,
  ITEM_DEBT_KINDS,
  LOT,
  UNIT,
  UNIT_HOLDS,
  UNIT_STATUSES,
  WAREHOUSE,
  WAREHOUSE_KINDS,
};
