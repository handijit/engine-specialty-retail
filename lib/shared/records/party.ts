import { contactFields, contactFilters } from "@handijitcom/domain-party";
import { defineRecord } from "@handijitcom/engine-kit";

/** What a person is to the shop. */
const CONTACT_KINDS = Object.freeze([
  { value: "customer", label: "Müşteri" },
  { value: "supplier", label: "Tedarikçi" },
] as const);

/** Kişi (`party.contact`): a customer or a supplier of `domain-party`, by the person's own id. */
const CONTACT = defineRecord({
  id: "contact",
  module: "party",
  class: "main",
  channel: "party.contact",
  terms: { one: "contact", many: "contact.plural" },
  fields: contactFields({
    kinds: CONTACT_KINDS,
    opening: "both",
    terms: "days",
  }),
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "kind", sortable: false },
      { field: "phone", sortable: false },
      { field: "balance", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: contactFilters(["kind", "debtor", "overdue"]),
  },
  import: { duplicates: ["phone", "tax_number"] },
  export: {
    columns: ["name", "kind", "tax_number", "tax_office", "phone", "balance"],
  },
});

export { CONTACT, CONTACT_KINDS };
