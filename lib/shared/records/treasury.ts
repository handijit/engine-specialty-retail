import { ACCOUNT_FIELDS } from "@handijitcom/domain-treasury";
import { defineRecord } from "@handijitcom/engine-kit";
import type { RecordDefinition } from "@handijitcom/engine-kit";

/** An account's amounts are in the currency chosen on it: a dollar till is never in lira. */
const OWN_CURRENCY = { field: "currency" } as const;

/** Kasa (`treasury.account`): a till, a bank account or what a card company owes. */
const CASH_ACCOUNT = defineRecord({
  id: "account",
  module: "treasury",
  class: "main",
  channel: "treasury.account",
  terms: { one: "cashAccount", many: "cashAccount.plural" },
  fields: {
    name: { ...ACCOUNT_FIELDS.name, label: "Ad" },
    kind: {
      ...ACCOUNT_FIELDS.kind,
      options: [
        { value: "cash", label: "Kasa" },
        { value: "bank", label: "Banka" },
        { value: "pos", label: "Alacak" },
      ],
    },
    currency: ACCOUNT_FIELDS.currency,
    bank_name: ACCOUNT_FIELDS.bank_name,
    iban: ACCOUNT_FIELDS.iban,
    commission_ppm: ACCOUNT_FIELDS.commission_ppm,
    settlement_days: {
      ...ACCOUNT_FIELDS.settlement_days,
      label: "Kaç günde yatar",
    },
    settlement_account_id: {
      ...ACCOUNT_FIELDS.settlement_account_id,
      label: "Yattığı banka",
    },
    opening_balance: {
      ...ACCOUNT_FIELDS.opening_balance,
      currency: OWN_CURRENCY,
    },
    opening_rate: ACCOUNT_FIELDS.opening_rate,
    is_active: ACCOUNT_FIELDS.is_active,
    balance: { ...ACCOUNT_FIELDS.balance, currency: OWN_CURRENCY },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "kind", sortable: false },
      { field: "currency", sortable: false },
      { field: "balance", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
      { id: "currency", label: "Birim", field: "currency", kind: "choice" },
    ],
  },
});

/** The account's record in the currencies one program keeps. */
const accountRecord = (currencies: readonly string[]): RecordDefinition =>
  ({
    ...CASH_ACCOUNT,
    fields: {
      ...CASH_ACCOUNT.fields,
      currency: {
        ...ACCOUNT_FIELDS.currency,
        options: ACCOUNT_FIELDS.currency.options.filter(({ value }) =>
          currencies.includes(value)
        ),
      },
    },
  }) as unknown as RecordDefinition;

export { accountRecord, CASH_ACCOUNT };
