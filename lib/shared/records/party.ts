import { contactFields, contactFilters } from "@handijitcom/domain-party";
import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap, RecordDefinition } from "@handijitcom/engine-kit";

import { omit } from "../omit";

/**
 * What a person is to the shop, with what `domain-party` keeps of it: the side the money goes
 * (`customer` owes us, we owe a `supplier`) and the role that tells one kind from another.
 */
const CONTACT_KINDS = Object.freeze([
  { value: "customer", label: "Müşteri", side: "customer" },
  { value: "patient", label: "Hasta", side: "customer", role: "patient" },
  {
    value: "institution",
    label: "Kurum",
    side: "customer",
    role: "institution",
  },
  { value: "supplier", label: "Tedarikçi", side: "supplier" },
  {
    value: "wholesaler",
    label: "Toptancı",
    side: "supplier",
    role: "wholesaler",
  },
  { value: "workshop", label: "Atölye", side: "supplier", role: "workshop" },
] as const);

type ContactKindId = (typeof CONTACT_KINDS)[number]["value"];

const kindsOf = (side: "customer" | "supplier"): readonly ContactKindId[] =>
  CONTACT_KINDS.filter((kind) => kind.side === side).map(({ value }) => value);

/** Whom the shop buys from, and whom it sells to. */
const SUPPLIER_KINDS = kindsOf("supplier");
const CUSTOMER_KINDS = kindsOf("customer");

/** The currencies an account may be kept in; gold is counted in milligrams of fine gold. */
const CURRENCIES = Object.freeze(["TRY", "HAS-G", "USD", "EUR"] as const);

type CurrencyCode = (typeof CURRENCIES)[number];

/** Whom a program knows and in which currencies it keeps their accounts. */
type ContactProfile = {
  readonly contactKinds: readonly ContactKindId[];
  readonly currencies: readonly CurrencyCode[];
};

/** The card's fields: how a person is reached and where they heard of the shop are not kept. */
const fieldsOf = ({ contactKinds, currencies }: ContactProfile): FieldMap => ({
  ...omit(
    contactFields({
      kinds: CONTACT_KINDS.filter(({ value }) => contactKinds.includes(value)),
      currencies,
      byCurrency: currencies.length > 1,
      opening: "both",
      terms: "days",
    }),
    "preferred_channel",
    "source"
  ),
  last_work: { kind: "text", label: "Son işlem", readOnly: true },
  last_total: {
    kind: "number",
    label: "Son işlem tutarı",
    scale: "kurus",
    readOnly: true,
  },
  last_on: { kind: "date", label: "Son işlem tarihi", readOnly: true },
  notes: { kind: "text", label: "Not", multiline: true, maxLength: 1_000 },
});

/**
 * Kişi (`party.contact`): a person of `domain-party` by their own id, with the kinds and the
 * currencies of one program.
 */
const contactRecord = (profile: ContactProfile): RecordDefinition =>
  defineRecord({
    id: "contact",
    module: "party",
    class: "main",
    channel: "party.contact",
    terms: { one: "contact", many: "contact.plural" },
    fields: fieldsOf(profile),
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
      columns: [
        "name",
        "kind",
        "tax_number",
        "tax_office",
        "phone",
        "balance",
        "last_work",
        "last_total",
        "last_on",
      ],
    },
  }) as unknown as RecordDefinition;

/** The record with every kind and currency: what the channels and the lists are made from. */
const CONTACT = contactRecord({
  contactKinds: CONTACT_KINDS.map(({ value }) => value),
  currencies: CURRENCIES,
});

export type { ContactKindId, ContactProfile, CurrencyCode };
export {
  CONTACT,
  CONTACT_KINDS,
  contactRecord,
  CURRENCIES,
  CUSTOMER_KINDS,
  SUPPLIER_KINDS,
};
