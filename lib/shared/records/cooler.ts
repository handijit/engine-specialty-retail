import { defineRecord } from "@handijitcom/engine-kit";

/** Sıcaklık kaydı (`cooler.reading`): a cooler's temperature as it was read. Never edited. */
const COOLER_READING = defineRecord({
  id: "cooler_reading",
  module: "cooler",
  class: "main",
  channel: "cooler.reading",
  terms: { one: "coolerReading", many: "coolerReading.plural" },
  fields: {
    cooler: { kind: "text", label: "Dolap", readOnly: true, search: true },
    /** Tenths of a degree. */
    value: {
      kind: "text",
      label: "Sıcaklık",
      readOnly: true,
    },
    measured_at: { kind: "instant", label: "Ölçüm", readOnly: true },
    staff_name: { kind: "text", label: "Ölçen", readOnly: true },
    note: { kind: "text", label: "Not", readOnly: true },
    is_out: { kind: "boolean", label: "Sınır dışı", readOnly: true },
  },
  title: "cooler",
  list: {
    columns: [
      { field: "measured_at" },
      { field: "cooler", sortable: false },
      { field: "value", sortable: false },
      { field: "staff_name", sortable: false },
      { field: "note", sortable: false },
    ],
    defaultSort: { field: "measured_at", direction: "desc" },
    filters: [
      { id: "out", label: "Sınır dışı", field: "is_out", kind: "boolean" },
    ],
  },
});

export { COOLER_READING };
