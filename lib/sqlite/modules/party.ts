import {
  CONTACT_KINDS,
  SUPPLIER_KINDS,
} from "@handijitcom/engine-specialty-retail";
import type { Kurus } from "@handijitcom/decimal";
import type {
  AccountId,
  Contact,
  ContactId,
  MovementId,
} from "@handijitcom/domain-party";
import {
  operation,
  operationTable,
  readPage,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { PeopleAccounts } from "../account";
import { keptBy } from "../card-follow";
import { createHandDebts } from "../hand-debt";
import { IN, page, refuse } from "../kit";
import { withColumns } from "@handijitcom/engine-kit/sqlite";
import { contactColumns, OPEN_DEBT, saleColumns, toldPage } from "../sale-list";
import { askingOfTwins } from "../same-person";
import { CHARGE_SOURCE, SCRAP_SOURCE } from "../sources";
import { hit } from "../world";
import type { RetailWorld } from "../world";

/** What may be written on an account by hand, and the side it goes to. */
const HAND_MOVEMENTS = {
  /** We bought gold on account, or its labour: we owe more. */
  gold_debt: { kind: "gold_debt", side: "credit", label: "Has borç" },
  labour: { kind: "labour", side: "credit", label: "İşçilik borcu" },
  /** The workshop's agreed loss is taken off what it must give back. */
  wastage: { kind: "wastage", side: "credit", label: "Fire" },
} as const;

/** What a person writes of a debt of a customer's ("Borç yaz"). */
const DEBT = {
  amount: z.number().int().positive("Tutar sıfırdan büyük olmalı.").max(1e13),
  date: IN.day.optional(),
  description: z.string().trim().max(300).default(""),
};

const currency = z.string().min(3).max(8);

/** `party`: the people, their accounts, and two cards made one. */
const partyModule = (
  world: RetailWorld,
  { accounts }: { readonly accounts: PeopleAccounts }
): OperationTable => {
  const {
    cards: follow,
    clock,
    contacts,
    data,
    operations,
    party,
    program,
    read,
    record,
    registry,
    stock,
  } = world;
  const { accounts: accountStore, contacts: cards, ledger } = party;
  const suppliers = SUPPLIER_KINDS.filter((kind) =>
    program.contactKinds.includes(kind)
  );
  registry.sources.push({
    module: "party",
    find: (search, limit) =>
      contacts
        .list({
          search,
          filters: {},
          sort: { field: "name", direction: "asc" },
          offset: 0,
          limit,
        })
        .rows.map((row) => {
          const kind = CONTACT_KINDS.find(
            ({ value }) => value === row.kind
          ) as (typeof CONTACT_KINDS)[number];
          return hit(
            suppliers.includes(kind.value) ? "supplier" : "contact",
            row.id,
            row.name as string,
            kind.label
          );
        }),
  });

  /** The accounts a person has, each with its currency; none opened by asking. */
  const heldBy = (contact: string) =>
    accountStore
      .forContact(contact as ContactId)
      .filter(({ currency: code }) =>
        (program.currencies as readonly string[]).includes(code)
      );
  const handDebts = createHandDebts({
    data,
    ledger,
    source: CHARGE_SOURCE,
    today: clock.today,
  });
  const need = (contact: string) =>
    contacts.get(contact) ?? refuse("NOT_FOUND", "Kişi bulunamadı.");

  return {
    ...askingOfTwins(
      record(
        program.contact as never,
        withColumns(contacts, contactColumns(world))
      ),
      "party.contact:save",
      party
    ),
    ...operationTable(operations, "party", {
      "party.account.state": operation({
        input: z.object({ contact: IN.id }),
        run: ({ contact }) =>
          heldBy(contact).map(({ id }) => ({
            ...accounts.state(id),
            debts: accounts.openDebts(id).map((debt) => ({
              movement: debt.movement.id,
              label: debt.label,
              date: debt.movement.countsFrom ?? debt.movement.date,
              open: debt.movement.openAmount,
              dueOn: debt.dueOn,
              isOverdue: debt.overdue,
            })),
          })),
      }),
      "party.account.statement": operation({
        input: z.object({
          contact: IN.id,
          currency: currency.default("TRY"),
          from: IN.day.optional(),
          to: IN.day.optional(),
        }),
        run: ({ contact, currency: code, from, to }) => {
          need(contact);
          const account = heldBy(contact).find(
            (each) => each.currency === code
          );
          return account === undefined
            ? null
            : accounts.statement(account.id, { from, to });
        },
      }),
      "party.charge": operation({
        input: z.object({ contact: IN.id, ...DEBT }),
        write: true,
        run: ({ contact, ...input }) =>
          handDebts.write(world.accountOf(contact), input),
      }),
      "party.charge.change": operation({
        input: z.object({ debt: IN.id, ...DEBT, accept: IN.accept }),
        write: true,
        run: ({ accept: accepted, debt, ...input }) =>
          handDebts.change(debt, input, accepted),
      }),
      // What it was comes back with it: "Geri al" writes it again with `party.charge.change`.
      "party.charge.reverse": operation({
        input: z.object({ debt: IN.id, accept: IN.accept }),
        write: true,
        run: ({ accept: accepted, debt }) => handDebts.reverse(debt, accepted),
      }),
      "party.charge.get": operation({
        input: z.object({ debt: IN.id }),
        run: ({ debt }) => handDebts.get(debt),
      }),
      "party.account.due": operation({
        input: z.object({ movement: IN.id, dueOn: IN.day.nullable() }),
        undo: "Ödeme tarihi",
        run: ({ dueOn, movement }) => {
          if (dueOn !== null && dueOn < clock.today())
            refuse("INVALID", "Ödeme tarihi bugünden önce olamaz.", {
              field: "dueOn",
            });
          ledger.setDue({ movementId: movement as MovementId, dueOn });
          return {};
        },
      }),
      "party.debtors": operation({
        input: z.object({
          search: z.string().max(200).default(""),
          overdue: z.boolean().default(false),
          currency: currency.default("TRY"),
          ...page,
        }),
        run: ({ currency: code, limit, offset, overdue, search }) => {
          const found = ledger.debtors({
            today: clock.today(),
            search,
            currency: code,
            overdueOnly: overdue,
            offset,
            limit,
          });
          return {
            total: found.total,
            rows: found.rows.map((row) => ({
              ...row,
              id: row.contactId,
              phone: (cards.get(row.contactId) as Contact).phoneE164,
            })),
          };
        },
      }),
      "party.creditLimit.check": operation({
        input: z.object({
          contact: IN.id,
          amount: z.number().int().min(0).max(1e13),
        }),
        run: ({ amount, contact }) => {
          const { available, exceeded, limit } = ledger.checkRisk(
            world.accountOf(contact) as AccountId,
            { amount: amount as Kurus }
          );
          return {
            ok: !exceeded,
            limit,
            over: exceeded ? -(available as number) : 0,
          };
        },
      }),
      "party.movement.post": operation({
        input: z.object({
          contact: IN.id,
          currency: currency.default("HAS-G"),
          kind: z.enum(["gold_debt", "labour", "wastage"]),
          /** In the currency's minor unit: a kuruş, a milligram. */
          amount: z
            .number()
            .int()
            .positive("Miktar sıfırdan büyük olmalı.")
            .max(1e13),
          date: IN.day.optional(),
          note: IN.note,
        }),
        write: true,
        run: ({ amount, contact, currency: code, date, kind, note }) => {
          const movement = HAND_MOVEMENTS[kind];
          const day = date ?? clock.today();
          const rate = code === "TRY" ? undefined : world.rateOf(code);
          if (rate === null)
            return refuse("INVALID", "Önce günün fiyatını Fiyatlar'a yazın.", {
              details: { reason: "rateMissing" },
            });
          const { id } = ledger.post({
            accountId: world.accountOf(contact, code) as AccountId,
            date: day,
            kind: movement.kind,
            side: movement.side,
            amount: amount as Kurus,
            description: note === "" ? movement.label : note,
            ...(rate === undefined ? {} : { rate, rateDate: day }),
          });
          return { movement: id };
        },
      }),
      "party.movement.reverse": operation({
        input: z.object({
          movement: IN.id,
          reason: IN.why,
        }),
        write: true,
        run: ({ movement, reason }) => {
          const row =
            ledger.get(movement as MovementId) ??
            refuse("NOT_FOUND", "Hareket bulunamadı.");
          // Scrap given for a debt comes back to its warehouse with the debt.
          if (row.sourceType === SCRAP_SOURCE)
            stock.reverse({ type: SCRAP_SOURCE, id: row.sourceId as string });
          else if (row.sourceType !== null)
            refuse("WRONG_STATUS", "Bu hareket kendi belgesinden geri alınır.");
          return {
            movement: ledger.reverse(row.id, {
              reason,
              date: clock.today(),
            }).id,
          };
        },
      }),
      "party.duplicates.find": operation({
        input: z.object({
          name: z.string().optional(),
          phone: z.string().optional(),
          taxNumber: z.string().optional(),
          exclude: IN.id.optional(),
        }),
        run: ({ exclude, name, phone, taxNumber }) =>
          cards
            .suggestDuplicates({
              order: "priority",
              ...(name === undefined ? {} : { name }),
              ...(phone === undefined ? {} : { phone }),
              ...(taxNumber === undefined ? {} : { taxNumber }),
              ...(exclude === undefined
                ? {}
                : { excludeId: exclude as ContactId }),
            })
            .flatMap(({ contact, reasons }) => {
              const row = contacts.get(contact.id);
              return row === null ? [] : [{ ...row, reasons }];
            }),
      }),
      /** What a card would hand over if it were merged into another. */
      "party.duplicates.weigh": operation({
        input: z.object({ contact: IN.id }),
        run: ({ contact }) => ({
          id: contact,
          name: need(contact)["name"],
          ...(read.one<{ sales: number; movements: number; papers: number }>(
            `SELECT
               (SELECT COUNT(*) FROM pos_cart
                 WHERE customer_id = ?1 AND status IN ('completed', 'voided')) AS sales,
               (SELECT COUNT(*) FROM party_movement m JOIN party_account a ON a.id = m.account_id
                 WHERE a.contact_id = ?1 AND a.deleted_at IS NULL AND m.reversal_of IS NULL AND m.reversed_by IS NULL) AS movements,
               (SELECT COUNT(*) FROM commercialdocument_document d JOIN party_account a ON a.id = d.account_id
                 WHERE a.contact_id = ?1 AND a.deleted_at IS NULL AND d.deleted_at IS NULL) AS papers`,
            contact
          ) as { sales: number; movements: number; papers: number }),
          balances: heldBy(contact).flatMap(({ currency: code, id }) => {
            const { balance } = accounts.state(id);
            return balance === 0 ? [] : [{ currency: code, balance }];
          }),
        }),
      }),
      "party.duplicates.merge": operation({
        input: z.object({ keep: IN.id, merge: IN.id, version: IN.version }),
        write: true,
        run: ({ keep, merge, version }) => {
          if (keep === merge)
            refuse("INVALID", "İki ayrı kişi seçin.", { field: "merge" });
          need(keep);
          need(merge);
          follow.through([merge, keep], () =>
            cards.merge({
              keepId: keep as ContactId,
              mergeId: merge as ContactId,
              mergeVersion: version,
            })
          );
          return need(keep);
        },
      }),
      /** The last card merged into this one, which can still come back. */
      "party.duplicates.merged": operation({
        input: z.object({ contact: IN.id }),
        run: ({ contact }) => cards.lastMerged(contact as ContactId),
      }),
      "party.duplicates.unmerge": operation({
        input: z.object({ merge: IN.id }),
        write: true,
        run: ({ merge }) => {
          // Never merged: domain-party says so.
          const kept = keptBy(data, merge);
          follow.through(kept === null ? [] : [merge, kept], () =>
            cards.unmerge({ mergeId: merge as ContactId })
          );
          return need(merge);
        },
      }),
      "party.sales": operation({
        input: z.object({ contact: IN.id, ...page }),
        run: ({ contact, limit, offset }) =>
          toldPage(
            readPage(data.db, {
              select: `t.id, t.kind, t.receipt_no AS number, t.business_day AS date, t.total, t.status, ${OPEN_DEBT} AS open_debt`,
              from: "pos_cart t",
              where: {
                sql: "t.customer_id = ? AND t.status IN ('completed', 'voided')",
                params: [contact],
              },
              orderBy: "t.completed_at DESC, t.id",
              offset,
              limit,
            }),
            saleColumns(world)
          ),
      }),
    }),
  };
};

export { partyModule };
