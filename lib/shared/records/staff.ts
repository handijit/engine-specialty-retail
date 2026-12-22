import { STAFF_FIELDS } from "@handijitcom/domain-employee";
import { defineRecord } from "@handijitcom/engine-kit";

/** Personel (`staff.employee`): who sells, and how much they may take off without a reason. */
const EMPLOYEE = defineRecord({
  id: "employee",
  module: "staff",
  class: "main",
  channel: "staff.employee",
  terms: { one: "employee", many: "employee.plural" },
  fields: {
    name: STAFF_FIELDS.name,
    title: STAFF_FIELDS.title,
    phone: STAFF_FIELDS.phone,
    discount_limit: {
      kind: "number",
      label: "İndirim sınırı (%)",
      scale: "pct2",
      min: 0,
      max: 10_000,
      help: "Üstüne çıkan indirimde neden sorulur. Boşsa genel sınır geçerlidir.",
    },
    active: STAFF_FIELDS.active,
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "title", sortable: false },
      { field: "discount_limit", sortable: false },
      { field: "active", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Çalışıyor", field: "active", kind: "boolean" },
    ],
  },
});

export { EMPLOYEE };
