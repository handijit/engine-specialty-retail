import { defineRecord } from "@handijitcom/engine-kit";

/** How a finished sale stands, as its list and its page say it. */
const SALE_STATUSES = Object.freeze([
  { value: "paid", label: "Ödendi", tone: "success" },
  { value: "credit", label: "Veresiye", tone: "warning" },
  { value: "overdue", label: "Vadesi geçti", tone: "danger" },
  { value: "return", label: "İade", tone: "neutral" },
  { value: "purchase", label: "Alım", tone: "neutral" },
  { value: "voided", label: "İptal", tone: "neutral" },
] as const);

/** Satış (`pos.sale`): a finished sale, return or purchase of the counter. Never edited. */
const SALE = defineRecord({
  id: "sale",
  module: "pos",
  class: "main",
  channel: "pos.sale",
  terms: { one: "sale", many: "sale.plural" },
  fields: {
    number: { kind: "text", label: "No", readOnly: true, search: true },
    completed_at: { kind: "instant", label: "Tarih", readOnly: true },
    day: { kind: "date", label: "Gün", readOnly: true },
    contact: {
      kind: "ref",
      label: "Müşteri",
      record: "contact",
      display: "name",
      table: "party_contact",
      readOnly: true,
    },
    contact_name: { kind: "text", label: "Müşteri", readOnly: true },
    staff_name: { kind: "text", label: "Kasiyer", readOnly: true },
    kind: {
      kind: "choice",
      label: "Tür",
      options: [
        { value: "sale", label: "Satış" },
        { value: "return", label: "İade" },
        { value: "purchase", label: "Alım" },
      ],
      readOnly: true,
    },
    status: {
      kind: "choice",
      label: "Durum",
      options: SALE_STATUSES.map(({ label, value }) => ({ label, value })),
      readOnly: true,
    },
    total: {
      kind: "number",
      label: "Toplam",
      scale: "kurus",
      readOnly: true,
    },
    open_debt: {
      kind: "number",
      label: "Kalan borç",
      scale: "kurus",
      readOnly: true,
    },
    paid: {
      kind: "number",
      label: "Ödenen",
      scale: "kurus",
      readOnly: true,
    },
    contents: { kind: "text", label: "Ürünler", readOnly: true },
    methods: { kind: "text", label: "Ödeme şekli", readOnly: true },
    phone: { kind: "phone", label: "Telefon", readOnly: true },
  },
  title: "number",
  list: {
    columns: [
      { field: "number", sortable: false },
      { field: "completed_at" },
      { field: "contact_name", sortable: false },
      { field: "staff_name", sortable: false },
      { field: "total", sortable: false },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "completed_at", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "day", label: "Gün", field: "day", kind: "date-range" },
      { id: "contact", label: "Müşteri", field: "contact", kind: "ref" },
    ],
  },
  export: {
    columns: [
      "number",
      "day",
      "kind",
      "contact_name",
      "phone",
      "contents",
      "total",
      "paid",
      "open_debt",
      "methods",
      "status",
      "staff_name",
    ],
  },
});

export { SALE, SALE_STATUSES };
