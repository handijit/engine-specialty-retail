import { defineRecord } from "@handijitcom/engine-kit";

const ID_OPERATIONS = Object.freeze([
  { value: "any", label: "Her işlem" },
  { value: "sale", label: "Satış" },
  { value: "purchase", label: "Hurda alım" },
  { value: "exchange", label: "Altınla ödeme" },
] as const);

/** Kimlik kuralı (`idcheck.rule`): from which amount a person's identity is kept, by date. */
const ID_RULE = defineRecord({
  id: "id_rule",
  module: "idcheck",
  class: "main",
  channel: "idcheck.rule",
  terms: { one: "idRule", many: "idRule.plural" },
  fields: {
    valid_from: {
      kind: "date",
      label: "Geçerlilik başlangıcı",
      required: true,
    },
    operation: {
      kind: "choice",
      label: "İşlem",
      required: true,
      default: "any",
      options: ID_OPERATIONS,
    },
    threshold: {
      kind: "number",
      label: "Eşik tutar",
      scale: "kurus",
      required: true,
      min: 0,
    },
    national_id: { kind: "boolean", label: "T.C. kimlik no", default: true },
    address: { kind: "boolean", label: "Adres" },
    phone: { kind: "boolean", label: "Telefon" },
    image: { kind: "boolean", label: "Kimlik görüntüsü", default: true },
    source_note: {
      kind: "text",
      label: "Dayanak",
      required: true,
      maxLength: 200,
      help: "Eşiği belirleyen mevzuat.",
    },
  },
  title: "source_note",
  list: {
    columns: [
      { field: "valid_from" },
      { field: "operation", sortable: false },
      { field: "threshold", sortable: false },
      { field: "source_note", sortable: false },
    ],
    defaultSort: { field: "valid_from", direction: "desc" },
  },
});

/** The threshold in force (`YASAL.md`): a newer one is a new dated row. */
const ID_RULE_PRESET = Object.freeze({
  validFrom: "2026-10-07",
  threshold: 37_000_000,
  source: "11845 sayılı Cumhurbaşkanı Kararı, Tedbirler Yönetmeliği md. 5/1-b",
});

export { ID_OPERATIONS, ID_RULE, ID_RULE_PRESET };
