import { defineRecord } from "@handijitcom/engine-kit";

/*
 * A status's colour is its meaning (TASARIM section 7) and is set here only: `info` in progress,
 * `warning` waiting for someone to act, `success` done, `danger` a problem, `neutral` passive.
 */
const RETURN_LIST_STATUSES = Object.freeze([
  { value: "draft", label: "Taslak", tone: "neutral" },
  { value: "final", label: "Kesinleşti", tone: "warning" },
  { value: "converted", label: "İade edildi", tone: "success" },
  { value: "cancelled", label: "İptal", tone: "neutral" },
] as const);

const COUNT_STATUSES = Object.freeze([
  { value: "open", label: "Sayılıyor", tone: "info" },
  { value: "reviewing", label: "Onay bekliyor", tone: "warning" },
  { value: "approved", label: "Onaylandı", tone: "success" },
  { value: "cancelled", label: "İptal", tone: "neutral" },
] as const);

const SHORTAGE_STATUSES = Object.freeze([
  { value: "open", label: "Açık", tone: "warning" },
  { value: "ordered", label: "Sipariş edildi", tone: "success" },
  { value: "closed", label: "Kapandı", tone: "neutral" },
] as const);

const RECEIVING_STATUSES = Object.freeze([
  { value: "scanning", label: "Okutuluyor", tone: "info" },
  { value: "checked", label: "Kontrol edildi", tone: "warning" },
  { value: "posted", label: "Kesinleşti", tone: "success" },
  { value: "cancelled", label: "İptal", tone: "neutral" },
] as const);

const ORDER_STATUSES = Object.freeze([
  { value: "draft", label: "Taslak", tone: "neutral" },
  { value: "final", label: "Verildi", tone: "info" },
  { value: "partial", label: "Bir kısmı geldi", tone: "warning" },
  { value: "completed", label: "Geldi", tone: "success" },
  { value: "cancelled", label: "İptal", tone: "neutral" },
] as const);

const RETURN_LIST_KINDS = Object.freeze([
  { value: "expiry_return", label: "Miat iadesi" },
  { value: "supplier_return", label: "Tedarikçi iadesi" },
] as const);

const COUNT_SCOPES = Object.freeze([
  { value: "all", label: "Bütün ürünler" },
  { value: "location", label: "Raf" },
  { value: "group", label: "Ürün grubu" },
  { value: "list", label: "Seçilen ürünler" },
] as const);

const COUNT_MODES = Object.freeze([
  { value: "quantity", label: "Adetle" },
  { value: "presence", label: "Var mı yok mu" },
] as const);

const LABEL_KINDS = Object.freeze([
  { value: "shelf", label: "Raf" },
  { value: "discount", label: "İndirim" },
  { value: "unit", label: "Takı" },
  { value: "usage", label: "Kullanım" },
] as const);

const LABEL_REASONS = Object.freeze([
  { value: "price_change", label: "Fiyat değişti" },
  { value: "new_product", label: "Yeni ürün" },
  { value: "expiry_discount", label: "Son tarih indirimi" },
  { value: "receiving", label: "Mal kabul" },
  { value: "manual", label: "Elle" },
] as const);

const withoutTones = (
  items: readonly { readonly value: string; readonly label: string }[]
) => items.map(({ label, value }) => ({ value, label }));

const supplier = {
  kind: "ref",
  label: "Tedarikçi",
  record: "contact",
  display: "name",
  table: "party_contact",
  required: true,
} as const;

const product = {
  kind: "ref",
  label: "Ürün",
  record: "product",
  display: "name",
  table: "product_product",
  required: true,
} as const;

/** İade listesi (`expiry.return-list`): what goes back to one supplier. */
const RETURN_LIST = defineRecord({
  id: "return_list",
  module: "expiry",
  class: "main",
  channel: "expiry.return-list",
  terms: { one: "returnList", many: "returnList.plural" },
  fields: {
    no: { kind: "text", label: "No", readOnly: true, search: true },
    kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "expiry_return",
      options: RETURN_LIST_KINDS,
    },
    supplier,
    note: { kind: "text", label: "Not", maxLength: 300 },
    supplier_name: { kind: "text", label: "Tedarikçi adı", readOnly: true },
    line_count: { kind: "integer", label: "Kalem", readOnly: true },
    status: {
      kind: "choice",
      label: "Durum",
      options: withoutTones(RETURN_LIST_STATUSES),
      readOnly: true,
    },
    document: { kind: "text", label: "İade belgesi", readOnly: true },
  },
  title: "no",
  list: {
    columns: [
      { field: "no" },
      { field: "supplier_name", sortable: false },
      { field: "line_count", sortable: false },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "no", direction: "desc" },
    filters: [
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
      { id: "status", label: "Durum", field: "status", kind: "choice" },
    ],
  },
});

/** Sayım (`count.session`), read only: `count.session.open` opens one. */
const COUNT_SESSION = defineRecord({
  id: "count_session",
  module: "count",
  class: "main",
  channel: "count.session",
  terms: { one: "countSession", many: "countSession.plural" },
  fields: {
    no: { kind: "text", label: "No", readOnly: true, search: true },
    scope_kind: {
      kind: "choice",
      label: "Kapsam",
      options: COUNT_SCOPES,
      readOnly: true,
    },
    scope_name: { kind: "text", label: "Kapsam adı", readOnly: true },
    warehouse_name: { kind: "text", label: "Depo", readOnly: true },
    mode: {
      kind: "choice",
      label: "Sayım biçimi",
      options: COUNT_MODES,
      readOnly: true,
    },
    status: {
      kind: "choice",
      label: "Durum",
      options: withoutTones(COUNT_STATUSES),
      readOnly: true,
    },
    counted: { kind: "integer", label: "Sayılan ürün", readOnly: true },
    opened_at: { kind: "instant", label: "Başlangıç", readOnly: true },
    approved_at: { kind: "instant", label: "Onay", readOnly: true },
    reason: { kind: "text", label: "Gerekçe", readOnly: true },
  },
  title: "no",
  list: {
    columns: [
      { field: "no" },
      { field: "scope_name", sortable: false },
      { field: "counted", sortable: false },
      { field: "status", sortable: false },
      { field: "opened_at" },
    ],
    defaultSort: { field: "opened_at", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
    ],
  },
});

/** Etiket kuyruğu (`labels.queue`): what waits to be printed. */
const LABEL = defineRecord({
  id: "label",
  module: "labels",
  class: "main",
  channel: "labels.queue",
  terms: { one: "label", many: "label.plural" },
  fields: {
    product_name: {
      kind: "text",
      label: "Ürün",
      readOnly: true,
      search: true,
    },
    product_code: { kind: "text", label: "Ürün kodu", readOnly: true },
    kind: {
      kind: "choice",
      label: "Tür",
      options: LABEL_KINDS,
      readOnly: true,
    },
    reason: {
      kind: "choice",
      label: "Neden",
      options: LABEL_REASONS,
      readOnly: true,
    },
    old_price: {
      kind: "number",
      label: "Eski fiyat",
      scale: "price4",
      readOnly: true,
    },
    new_price: {
      kind: "number",
      label: "Yeni fiyat",
      scale: "price4",
      readOnly: true,
    },
    changed_on: { kind: "date", label: "Tarih", readOnly: true },
    copies: {
      kind: "integer",
      label: "Adet",
      required: true,
      min: 1,
      max: 999,
    },
    is_printed: { kind: "boolean", label: "Basıldı", readOnly: true },
  },
  title: "product_name",
  list: {
    columns: [
      { field: "product_name", sortable: false },
      { field: "kind", sortable: false },
      { field: "reason", sortable: false },
      { field: "new_price", sortable: false },
      { field: "changed_on" },
    ],
    defaultSort: { field: "changed_on", direction: "desc" },
    filters: [
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
      { id: "printed", label: "Basıldı", field: "is_printed", kind: "boolean" },
    ],
  },
});

/** Alış koşulu (`replenish.supplier-term`): what a supplier sells a product for. */
const SUPPLIER_TERM = defineRecord({
  id: "supplier_term",
  module: "replenish",
  class: "main",
  channel: "replenish.supplier-term",
  terms: { one: "supplierTerm", many: "supplierTerm.plural" },
  fields: {
    supplier,
    product,
    list_price: {
      kind: "number",
      label: "Liste fiyatı (KDV hariç)",
      scale: "price4",
      required: true,
      min: 0,
    },
    discount: {
      kind: "number",
      label: "İskonto (%)",
      scale: "pct2",
      required: true,
      default: 0,
      min: 0,
      max: 10_000,
    },
    bonus_base: {
      kind: "number",
      label: "Mal fazlası: alınan",
      scale: "qty4",
      min: 1,
      help: "10 alana 1 bedava için 10 yazın.",
    },
    bonus: {
      kind: "number",
      label: "Mal fazlası: bedava",
      scale: "qty4",
      min: 1,
      help: "10 alana 1 bedava için 1 yazın.",
    },
    due_days: {
      kind: "integer",
      label: "Vade (gün)",
      required: true,
      default: 0,
      min: 0,
      max: 365,
    },
    valid_from: { kind: "date", label: "Başlangıç", required: true },
    valid_to: { kind: "date", label: "Bitiş" },
    supplier_name: { kind: "text", label: "Tedarikçi adı", readOnly: true },
    product_name: { kind: "text", label: "Ürün adı", readOnly: true },
    net_cost: {
      kind: "number",
      label: "Net maliyet",
      scale: "price4",
      readOnly: true,
    },
  },
  title: "product_name",
  rules: ({
    bonus = null,
    bonus_base: base = null,
    valid_from,
    valid_to = null,
  }) => [
    ...((base === null) === (bonus === null)
      ? []
      : [
          {
            field: bonus === null ? "bonus" : "bonus_base",
            message: "Mal fazlasında alınan ve bedava miktarı birlikte yazın.",
          },
        ]),
    ...(valid_to === null || valid_to >= valid_from
      ? []
      : [{ field: "valid_to", message: "Bitiş, başlangıçtan önce olamaz." }]),
  ],
  list: {
    columns: [
      { field: "product_name", sortable: false },
      { field: "supplier_name", sortable: false },
      { field: "list_price", sortable: false },
      { field: "net_cost", sortable: false },
      { field: "valid_from" },
    ],
    defaultSort: { field: "valid_from", direction: "desc" },
    filters: [
      { id: "supplier", label: "Tedarikçi", field: "supplier", kind: "ref" },
      { id: "product", label: "Ürün", field: "product", kind: "ref" },
    ],
  },
  import: {
    headers: {
      supplier: ["Depo", "Tedarikçi adı"],
      product: ["Ürün adı"],
      list_price: ["Liste fiyatı", "Fiyat"],
      discount: ["İskonto"],
    },
  },
});

/** Eksik notu (`replenish.shortage`): what the shop ran out of, noted at the counter. */
const SHORTAGE = defineRecord({
  id: "shortage",
  module: "replenish",
  class: "main",
  channel: "replenish.shortage",
  terms: { one: "shortage", many: "shortage.plural" },
  fields: {
    product,
    quantity: {
      kind: "number",
      label: "Miktar",
      scale: "qty4",
      required: true,
      default: 10_000,
      min: 1,
    },
    note: { kind: "text", label: "Not", maxLength: 300 },
    product_name: { kind: "text", label: "Ürün adı", readOnly: true },
    status: {
      kind: "choice",
      label: "Durum",
      options: withoutTones(SHORTAGE_STATUSES),
      readOnly: true,
    },
  },
  title: "product_name",
  list: {
    columns: [
      { field: "product_name", sortable: false },
      { field: "quantity", sortable: false },
      { field: "status" },
    ],
    defaultSort: { field: "status", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
    ],
  },
});

const documentFields = {
  number: { kind: "text", label: "Belge no", readOnly: true, search: true },
  date: { kind: "date", label: "Tarih", readOnly: true },
  party_name: { kind: "text", label: "Tedarikçi", readOnly: true },
  payable: {
    kind: "number",
    label: "Tutar",
    scale: "kurus",
    readOnly: true,
  },
  note: { kind: "text", label: "Not", maxLength: 500 },
} as const;

/** Tedarikçi siparişi (`replenish.order`): `domain-commercial-document`'s purchase order. */
const PURCHASE_ORDER = defineRecord({
  id: "purchase_order",
  module: "replenish",
  class: "main",
  channel: "replenish.order",
  terms: { one: "purchaseOrder", many: "purchaseOrder.plural" },
  fields: {
    ...documentFields,
    delivery_date: { kind: "date", label: "Teslim tarihi" },
    status: {
      kind: "choice",
      label: "Durum",
      options: withoutTones(ORDER_STATUSES),
      readOnly: true,
    },
  },
  title: "number",
  list: {
    columns: [
      { field: "number" },
      { field: "date" },
      { field: "party_name", sortable: false },
      { field: "payable", sortable: false },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
    ],
  },
});

/** Mal kabul (`purchase.receiving`), read only: `purchase.receiving.start` opens one. */
const RECEIVING = defineRecord({
  id: "receiving",
  module: "purchase",
  class: "main",
  channel: "purchase.receiving",
  terms: { one: "receiving", many: "receiving.plural" },
  fields: {
    number: { kind: "text", label: "Belge no", readOnly: true, search: true },
    date: { kind: "date", label: "Tarih", readOnly: true },
    supplier_name: {
      kind: "text",
      label: "Tedarikçi",
      readOnly: true,
      search: true,
    },
    source: {
      kind: "choice",
      label: "Nasıl girildi",
      options: [
        { value: "file", label: "Dosyadan" },
        { value: "order", label: "Siparişten" },
        { value: "manual", label: "Elle" },
      ],
      readOnly: true,
    },
    payable: {
      kind: "number",
      label: "Tutar",
      scale: "kurus",
      readOnly: true,
    },
    status: {
      kind: "choice",
      label: "Durum",
      options: withoutTones(RECEIVING_STATUSES),
      readOnly: true,
    },
    posted_at: { kind: "instant", label: "Kesinleşme", readOnly: true },
  },
  title: "number",
  list: {
    columns: [
      { field: "number", sortable: false },
      { field: "date" },
      { field: "supplier_name", sortable: false },
      { field: "payable", sortable: false },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
    ],
  },
});

export {
  COUNT_MODES,
  COUNT_SCOPES,
  COUNT_SESSION,
  COUNT_STATUSES,
  LABEL,
  LABEL_KINDS,
  LABEL_REASONS,
  ORDER_STATUSES,
  PURCHASE_ORDER,
  RECEIVING,
  RECEIVING_STATUSES,
  RETURN_LIST,
  RETURN_LIST_KINDS,
  RETURN_LIST_STATUSES,
  SHORTAGE,
  SHORTAGE_STATUSES,
  SUPPLIER_TERM,
};
