import { documentFields } from "@handijitcom/domain-commercial-document";
import { defineRecord } from "@handijitcom/engine-kit";

const { account: _account, ...DOCUMENT_FIELDS } = documentFields();

/** Fatura (`billing.invoice`): a sale's invoice, or the invoice of what was given back. */
const INVOICE = defineRecord({
  id: "invoice",
  module: "billing",
  class: "main",
  channel: "billing.invoice",
  terms: { one: "invoice", many: "invoice.plural" },
  fields: {
    ...DOCUMENT_FIELDS,
    contact: {
      kind: "ref",
      label: { term: "customer" },
      record: "contact",
      display: "name",
      table: "party_contact",
      readOnly: true,
    },
    sale: { kind: "text", label: { term: "sale" }, readOnly: true },
    lacks_e_document: {
      kind: "boolean",
      label: "e-Belgesi girilmemiş",
      readOnly: true,
    },
  },
  title: "number",
  list: {
    columns: [
      { field: "number" },
      { field: "date" },
      { field: "party_name" },
      { field: "status", sortable: false, priority: 1 },
      { field: "payable" },
      { field: "e_document_number", sortable: false, priority: 2 },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "type", label: "Tür", field: "document_type", kind: "choice" },
      {
        id: "no-e-document",
        label: "e-Belgesi girilmemiş",
        field: "lacks_e_document",
        kind: "boolean",
      },
    ],
  },
  export: {
    columns: [
      "number",
      "date",
      "party_name",
      "status",
      "subtotal",
      "vat_total",
      "payable",
      "e_document_number",
    ],
  },
});

export { INVOICE };
