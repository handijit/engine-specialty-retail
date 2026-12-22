import { defineRecord } from "@handijitcom/engine-kit";

/** Where a piece left with the shop stands. */
const JOB_STATUSES = Object.freeze([
  { value: "open", label: "Kabul edildi", tone: "info" },
  { value: "in_progress", label: "Atölyede", tone: "info" },
  { value: "completed", label: "Hazır", tone: "success" },
  { value: "delivered", label: "Teslim edildi", tone: "success" },
  { value: "cancelled", label: "İptal", tone: "neutral" },
] as const);

/** What a piece is left for: work on it, or keeping. */
const JOB_KINDS = Object.freeze([
  { value: "repair", label: "Tamir", code: "TAMIR" },
  { value: "safekeeping", label: "Emanet", code: "EMANET" },
] as const);

const contactRef = {
  kind: "ref",
  record: "contact",
  display: "name",
  table: "party_contact",
} as const;

/**
 * Tamir ve emanet (`repairs.job`): a customer's piece at the shop, `domain-work-order`'s order
 * with the grams it was weighed at. `repairs.intake` opens one.
 */
const JOB = defineRecord({
  id: "job",
  module: "repairs",
  class: "main",
  channel: "repairs.job",
  terms: { one: "job", many: "job.plural" },
  fields: {
    number: { kind: "text", label: "Fiş no", readOnly: true, search: true },
    contact: { ...contactRef, label: "Müşteri", required: true },
    contact_name: { kind: "text", label: "Müşteri", readOnly: true },
    kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "repair",
      options: JOB_KINDS.map(({ label, value }) => ({ label, value })),
    },
    piece: {
      kind: "text",
      label: "Ürün",
      required: true,
      search: true,
      maxLength: 200,
      help: "Bırakılan takı: 22 ayar bilezik gibi.",
    },
    condition: {
      kind: "text",
      label: "Taş ve durumu",
      maxLength: 300,
    },
    wanted: { kind: "text", label: "İstenen işlem", maxLength: 300 },
    quantity: {
      kind: "number",
      label: "Kabul gramı",
      scale: "qty4",
      readOnly: true,
    },
    workshop: { ...contactRef, label: "Atölye" },
    workshop_name: { kind: "text", label: "Atölye", readOnly: true },
    received_on: { kind: "date", label: "Geliş günü", readOnly: true },
    due_on: { kind: "date", label: "Teslim günü" },
    fee: {
      kind: "number",
      label: "Tahmini ücret (KDV dahil)",
      scale: "kurus",
      min: 0,
    },
    status: {
      kind: "choice",
      label: "Durum",
      options: JOB_STATUSES.map(({ label, value }) => ({ label, value })),
      readOnly: true,
    },
    is_late: { kind: "boolean", label: "Teslim günü geçti", readOnly: true },
  },
  title: "number",
  list: {
    columns: [
      { field: "number" },
      { field: "contact_name", sortable: false },
      { field: "piece", sortable: false },
      { field: "due_on" },
      { field: "workshop_name", sortable: false },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "number", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
      { id: "late", label: "Geciken", field: "is_late", kind: "boolean" },
      { id: "contact", label: "Müşteri", field: "contact", kind: "ref" },
    ],
  },
  export: {
    columns: [
      "number",
      "contact_name",
      "kind",
      "piece",
      "quantity",
      "workshop_name",
      "received_on",
      "due_on",
      "fee",
      "status",
    ],
  },
});

export { JOB, JOB_KINDS, JOB_STATUSES };
