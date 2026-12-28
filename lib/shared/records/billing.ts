import {
  documentFields,
  seriesFields,
} from "@handijitcom/domain-commercial-document";
import { defineRecord } from "@handijitcom/engine-kit";

import { omit } from "../omit";

/** Fatura (`billing.invoice`): a sale's invoice, or the invoice of what was given back. */
const INVOICE = defineRecord({
  id: "invoice",
  module: "billing",
  class: "main",
  channel: "billing.invoice",
  terms: { one: "invoice", many: "invoice.plural" },
  fields: {
    // The shop's invoices are paid at the till or stand on the account: they have no due day.
    ...omit(documentFields(), "account", "due_date"),
    contact: {
      kind: "ref",
      label: { term: "customer" },
      record: "contact",
      display: "name",
      table: "party_contact",
      readOnly: true,
    },
    sale: { kind: "text", label: { term: "sale" }, readOnly: true },
    contents: { kind: "text", label: "Ürünler", readOnly: true },
    phone: { kind: "phone", label: "Telefon", readOnly: true },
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
      { id: "contact", label: "Kişi", field: "contact", kind: "ref" },
    ],
  },
  export: {
    columns: [
      "number",
      "date",
      "party_name",
      "phone",
      "contents",
      "status",
      "subtotal",
      "vat_total",
      "other_tax_text",
      "withholding_total",
      "payable",
      "e_document_number",
    ],
  },
});

/** The documents the program numbers itself; a supplier's invoice keeps the supplier's number. */
const NUMBERED_DOCUMENTS = Object.freeze([
  { value: "sales_invoice", label: "Satış faturası" },
  { value: "purchase_order", label: "Tedarikçi siparişi" },
  { value: "purchase_return", label: "Alış iadesi" },
] as const);

/** Belge serileri (`billing.series`): the letters each kind of document is numbered under. */
const NUMBER_SERIES = defineRecord({
  id: "series",
  module: "billing",
  class: "main",
  channel: "billing.series",
  terms: { one: "series", many: "series.plural" },
  fields: seriesFields({ types: NUMBERED_DOCUMENTS }),
  title: "name",
  list: {
    columns: [
      { field: "prefix" },
      { field: "name" },
      { field: "document_type", sortable: false },
      { field: "is_default", sortable: false },
    ],
    defaultSort: { field: "prefix", direction: "asc" },
  },
});

export { NUMBER_SERIES, NUMBERED_DOCUMENTS, INVOICE };
