import { defineRecord } from "@handijitcom/engine-kit";

/** How a prescription stands. */
const CLAIM_STATUSES = Object.freeze([
  { value: "draft", label: "Taslak", tone: "neutral" },
  { value: "approved", label: "Onaylı", tone: "success" },
  { value: "rejected", label: "Reddedildi", tone: "danger" },
  { value: "cancelled", label: "İptal", tone: "neutral" },
] as const);
/** What the screens say: an approved prescription whose medicines were handed over is done. */
const CLAIM_STAGES = Object.freeze([
  ...CLAIM_STATUSES,
  { value: "completed", label: "Tamamlandı", tone: "success" },
] as const);
/** The stage of a prescription, of `CLAIM_STAGES`; one cancelled after it was given is cancelled. */
const claimStageOf = ({
  is_completed,
  status,
}: {
  readonly is_completed: boolean;
  readonly status: string;
}): string => (is_completed && status !== "cancelled" ? "completed" : status);

/** The colours a prescription comes in; a coloured one is kept apart. */
const CLAIM_KINDS = Object.freeze([
  { value: "normal", label: "Normal" },
  { value: "red", label: "Kırmızı" },
  { value: "green", label: "Yeşil" },
  { value: "orange", label: "Turuncu" },
  { value: "purple", label: "Mor" },
] as const);

const PERIOD_STATUSES = Object.freeze([
  { value: "open", label: "Açık", tone: "info" },
  { value: "checked", label: "Kontrol edildi", tone: "warning" },
  { value: "finalized", label: "Faturalandı", tone: "info" },
  { value: "paid", label: "Ödendi", tone: "success" },
] as const);

const NOTICE_KINDS = Object.freeze([
  { value: "purchase", label: "Alım" },
  { value: "sale", label: "Satış" },
  { value: "sale_cancel", label: "Satış iptali" },
  { value: "return", label: "İade" },
  { value: "destroy", label: "İmha" },
] as const);

const NOTICE_STATUSES = Object.freeze([
  { value: "pending", label: "Bekliyor", tone: "warning" },
  { value: "done_manual", label: "Yapıldı", tone: "success" },
] as const);

const untoned = <T extends { value: string; label: string }>(
  options: readonly T[]
) => options.map(({ label, value }) => ({ label, value }));
const contactRef = {
  kind: "ref",
  record: "contact",
  display: "name",
  table: "party_contact",
} as const;
const lira = (label: string) =>
  ({ kind: "number", label, scale: "kurus", readOnly: true }) as const;

/** Reçete (`claims.claim`): a sale an institution pays a share of. */
const CLAIM = defineRecord({
  id: "claim",
  module: "claims",
  class: "main",
  channel: "claims.claim",
  terms: { one: "claim", many: "claim.plural" },
  fields: {
    number: { kind: "text", label: "No", readOnly: true, search: true },
    claim_on: { kind: "date", label: "Reçete tarihi", required: true },
    patient: { ...contactRef, label: "Hasta", required: true },
    patient_name: { kind: "text", label: "Hasta", readOnly: true },
    institution: { ...contactRef, label: "Kurum", required: true },
    institution_name: { kind: "text", label: "Kurum", readOnly: true },
    kind: {
      kind: "choice",
      label: "Reçete türü",
      required: true,
      default: "normal",
      options: CLAIM_KINDS,
    },
    external_ref: {
      kind: "text",
      label: "E-reçete no",
      maxLength: 40,
      search: true,
    },
    prescriber: { kind: "text", label: "Hekim", maxLength: 120 },
    facility: { kind: "text", label: "Sağlık tesisi", maxLength: 160 },
    diagnosis: { kind: "text", label: "Tanı kodları", maxLength: 200 },
    auth_no: { kind: "text", label: "Takip no", readOnly: true, search: true },
    group: { kind: "text", label: "Grup", readOnly: true },
    seq_no: { kind: "integer", label: "Sıra no", readOnly: true },
    period: { kind: "text", label: "Dönem", readOnly: true },
    patient_share: lira("Hasta payı"),
    price_difference: lira("Fiyat farkı"),
    exam_fee: lira("Muayene payı"),
    institution_share: lira("Kurum payı"),
    status: {
      kind: "choice",
      label: "Durum",
      options: untoned(CLAIM_STATUSES),
      readOnly: true,
    },
    is_completed: { kind: "boolean", label: "Tamamlandı", readOnly: true },
    note: { kind: "text", label: "Ret ya da iptal nedeni", readOnly: true },
  },
  title: "number",
  list: {
    columns: [
      { field: "number" },
      { field: "claim_on" },
      { field: "patient_name", sortable: false },
      { field: "institution_name", sortable: false },
      { field: "auth_no", sortable: false },
      { field: "institution_share", sortable: false },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "number", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
      {
        id: "institution",
        label: "Kurum",
        field: "institution",
        kind: "ref",
      },
      { id: "patient", label: "Hasta", field: "patient", kind: "ref" },
    ],
  },
  export: {
    columns: [
      "number",
      "claim_on",
      "patient_name",
      "institution_name",
      "kind",
      "external_ref",
      "auth_no",
      "group",
      "seq_no",
      "period",
      "patient_share",
      "price_difference",
      "exam_fee",
      "institution_share",
      "status",
    ],
  },
});

/** Kurum dönemi (`claims.period`): a month of an institution's prescriptions, billed together. */
const CLAIM_PERIOD = defineRecord({
  id: "claim_period",
  module: "claims",
  class: "main",
  channel: "claims.period",
  terms: { one: "claimPeriod", many: "claimPeriod.plural" },
  fields: {
    period: { kind: "text", label: "Dönem", readOnly: true },
    group: { kind: "text", label: "Grup", readOnly: true },
    institution: { ...contactRef, label: "Kurum", readOnly: true },
    institution_name: { kind: "text", label: "Kurum", readOnly: true },
    claim_count: { kind: "integer", label: "Reçete", readOnly: true },
    total: lira("Toplam"),
    institution_total: lira("Kurum alacağı"),
    open_debt: lira("Kalan"),
    finalize_ref: { kind: "text", label: "Sonlandırma no", readOnly: true },
    status: {
      kind: "choice",
      label: "Durum",
      options: untoned(PERIOD_STATUSES),
      readOnly: true,
    },
  },
  title: "period",
  list: {
    columns: [
      { field: "period" },
      { field: "institution_name", sortable: false },
      { field: "group", sortable: false },
      { field: "claim_count", sortable: false },
      { field: "institution_total", sortable: false },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "period", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      {
        id: "institution",
        label: "Kurum",
        field: "institution",
        kind: "ref",
      },
    ],
  },
});

/** Hasta raporu (`claims.report`): a medical report that lets the institution pay, until a day. */
const PATIENT_REPORT = defineRecord({
  id: "patient_report",
  module: "claims",
  class: "main",
  channel: "claims.report",
  terms: { one: "patientReport", many: "patientReport.plural" },
  fields: {
    patient: { ...contactRef, label: "Hasta", required: true },
    patient_name: { kind: "text", label: "Hasta", readOnly: true },
    report_no: {
      kind: "text",
      label: "Rapor no",
      required: true,
      maxLength: 60,
      search: true,
    },
    starts_on: { kind: "date", label: "Başlangıç" },
    ends_on: { kind: "date", label: "Bitiş", required: true },
    diagnosis: { kind: "text", label: "Tanı", maxLength: 200 },
    substances: {
      kind: "text",
      label: "Etken maddeler",
      maxLength: 300,
      search: true,
    },
    note: { kind: "text", label: "Not", maxLength: 300 },
    days_left: { kind: "integer", label: "Kalan gün", readOnly: true },
  },
  title: "report_no",
  list: {
    columns: [
      { field: "patient_name", sortable: false },
      { field: "report_no", sortable: false },
      { field: "ends_on" },
      { field: "days_left", sortable: false },
    ],
    defaultSort: { field: "ends_on", direction: "asc" },
    filters: [
      { id: "patient", label: "Hasta", field: "patient", kind: "ref" },
      { id: "ends", label: "Bitiş", field: "ends_on", kind: "date-range" },
    ],
  },
});

/** İTS bildirimi (`claims.notice`): boxes whose move the pharmacist reports to İTS by hand. */
const NOTICE = defineRecord({
  id: "notice",
  module: "claims",
  class: "main",
  channel: "claims.notice",
  terms: { one: "notice", many: "notice.plural" },
  fields: {
    noticed_at: { kind: "instant", label: "Tarih", readOnly: true },
    kind: {
      kind: "choice",
      label: "Bildirim",
      options: NOTICE_KINDS,
      readOnly: true,
    },
    source: { kind: "text", label: "Belge", readOnly: true },
    medicines: { kind: "text", label: "İlaç", readOnly: true },
    person: { kind: "text", label: "Kişi", readOnly: true },
    box_count: { kind: "integer", label: "Kutu", readOnly: true },
    status: {
      kind: "choice",
      label: "Durum",
      options: untoned(NOTICE_STATUSES),
      readOnly: true,
    },
    done_at: { kind: "instant", label: "Yapıldı", readOnly: true },
    note: { kind: "text", label: "Not", readOnly: true },
  },
  title: "source",
  list: {
    columns: [
      { field: "noticed_at" },
      { field: "kind", sortable: false },
      { field: "source", sortable: false },
      { field: "medicines", sortable: false },
      { field: "person", sortable: false },
      { field: "box_count", sortable: false },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "noticed_at", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "kind", label: "Bildirim", field: "kind", kind: "choice" },
    ],
  },
});

export {
  CLAIM,
  CLAIM_KINDS,
  CLAIM_PERIOD,
  CLAIM_STAGES,
  claimStageOf,
  CLAIM_STATUSES,
  NOTICE,
  NOTICE_KINDS,
  NOTICE_STATUSES,
  PATIENT_REPORT,
  PERIOD_STATUSES,
};
