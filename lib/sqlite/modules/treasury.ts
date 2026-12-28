import {
  CASH_ACCOUNT,
  CURRENCIES,
  paymentType,
} from "@handijitcom/engine-specialty-retail";
import type { Kurus, Qty4, Rate6 } from "@handijitcom/decimal";
import type {
  Account,
  CashSession,
  CloseSessionInput,
  MovementListRow,
} from "@handijitcom/domain-treasury";
import { TREASURY_TEXTS } from "@handijitcom/domain-treasury";
import { accountRecord } from "@handijitcom/domain-treasury/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  readPage,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { said } from "../goods";
import type { GoodsMoves } from "../goods";
import { throughDayLock } from "../day-lock";
import { askFirst, IN, page, refuse } from "../kit";
import type { Till } from "../till";
import { TILL_KINDS } from "../world";
import type { RetailWorld, StoredRow } from "../world";

/** Goods counted with the till: coins and scrap gold, by product. */
type ItemCount = {
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  readonly kind: "coin" | "scrap";
  /** `Qty4`. */
  readonly expected: number;
  readonly counted: number;
  readonly note: string;
};
type DayEndRow = StoredRow & {
  readonly day: string;
  readonly status: "open" | "closed";
  readonly session_ids_json: string;
  readonly item_counts_json: string;
  readonly z_total: number | null;
};

const kurus = z
  .number()
  .int()
  .positive("Tutar sıfırdan büyük olmalı.")
  .max(1e13);
const rate6 = z.number().int().positive("Kuru yazın.").max(1e13);
const signed = z.number().int().min(-1e13).max(1e13);
const reason = z.string().trim().min(1, "Nedenini yazın.").max(300);

/** What a till's step of the count says is counted. */
const COUNTED: Readonly<Record<string, string>> = {
  TRY: "Nakit (TL)",
  USD: "Nakit (dolar)",
  EUR: "Nakit (euro)",
  "HAS-G": "Has altın (gram)",
};

const Z_LABEL = "Yazarkasa Z raporu";

type Difference = { readonly currency: string; readonly amount: number };

/**
 * What the tills of a day lacked or had over, a currency at a time and lira first: units are never
 * added up. Two tills of one currency that even out are both named, for neither was right.
 */
const differencesOf = (tills: readonly Difference[]): readonly Difference[] => {
  // One the engine does not know comes first, never left out.
  const place = (currency: string): number =>
    (CURRENCIES as readonly string[]).indexOf(currency);
  const currencies = [...new Set(tills.map(({ currency }) => currency))].sort(
    (a, b) => place(a) - place(b)
  );
  return currencies.flatMap((currency) => {
    const own = tills.filter((till) => till.currency === currency);
    const amount = own.reduce((sum, till) => sum + till.amount, 0);
    return amount === 0 ? own : [{ currency, amount }];
  });
};

/** The name of every kind of movement: the package's own, and what a sale does to a till. */
const KIND_LABELS: Readonly<Record<string, string>> = {
  ...TREASURY_TEXTS.movementKinds,
  ...Object.fromEntries(TILL_KINDS.map(({ id, label }) => [id, label])),
};

/** What a page shows of a movement of money. */
type MovementView = Pick<
  MovementListRow,
  | "id"
  | "number"
  | "kind"
  | "method"
  | "amount"
  | "currency"
  | "date"
  | "accountName"
  | "description"
  | "undo"
> & {
  readonly kindLabel: string;
  readonly party: MovementListRow["partyName"];
  readonly isCollection: boolean;
  readonly isTakenBack: boolean;
};

const movementView = (row: MovementListRow): MovementView => ({
  id: row.id,
  number: row.number,
  kind: row.kind,
  kindLabel: KIND_LABELS[row.kind] as string,
  method: row.method,
  amount: row.amount,
  currency: row.currency,
  date: row.date,
  accountName: row.accountName,
  party: row.partyName,
  description: row.description,
  /** A sale's money goes back with the sale; what was collected, with its receipt. */
  undo: row.sourceType === null ? row.undo : null,
  isCollection: row.partyAccountId !== null,
  isTakenBack: row.reversedBy !== null || row.takenBackBy !== null,
});

/** `treasury`: the tills and accounts, money in and out by hand, and the day's end. */
const treasuryModule = (
  world: RetailWorld,
  { goods, till }: { readonly goods: GoodsMoves; readonly till: Till }
): OperationTable => {
  const {
    clock,
    data,
    operations,
    outputs,
    read,
    record,
    registry,
    stock,
    treasury,
  } = world;
  const dayEnds = world.store<DayEndRow>("day_end");

  /** The coins and the scrap the shop holds: their count belongs to the gold till. */
  const goldGoods = (): Omit<ItemCount, "counted" | "note">[] =>
    read.all(
      `SELECT p.id AS product, p.name AS name, json_extract(p.custom_json, '$.gold') AS kind, u.symbol AS unit, COALESCE(t.quantity, 0) AS expected
        FROM product_product p JOIN product_variant v ON v.product_id = p.id AND v.deleted_at IS NULL
        JOIN product_unit u ON u.id = p.base_unit_id
        LEFT JOIN stock_item_total t ON t.variant_id = v.id
        WHERE p.deleted_at IS NULL AND p.tracking = 'none'
          AND json_extract(p.custom_json, '$.gold') IN ('coin', 'scrap')
        ORDER BY json_extract(p.custom_json, '$.gold'), p.name_sort`
    );

  /**
   * What a till's day took one way, in lira: one left open overnight is counted with the evening
   * before, one opened again the same day without what was counted already. A day's slips are
   * found by their day, no earlier than the one it was opened on.
   */
  const takenBy = ({ id, openedAt }: CashSession, method: string): number =>
    (
      read.one<{ total: number }>(
        `SELECT COALESCE(SUM(p.direction * p.amount_base), 0) AS total
          FROM pos_cart c JOIN pos_payment p ON p.cart_id = c.id
          WHERE c.deleted_at IS NULL AND c.business_day >= ? AND c.session_ref IN (SELECT value FROM json_each(?)) AND p.method = ?`,
        openedAt.slice(0, 10),
        JSON.stringify(till.sessionIds(id)),
        method
      ) as { total: number }
    ).total;
  /** What the cash register rang up; goods that come back have a paper of their own, not a slip. */
  const soldIn = ({ id, openedAt }: CashSession): number =>
    (
      read.one<{ total: number }>(
        `SELECT COALESCE(SUM(total), 0) AS total FROM pos_cart
          WHERE deleted_at IS NULL AND business_day >= ? AND session_ref IN (SELECT value FROM json_each(?))
            AND status = 'completed' AND kind = 'sale'`,
        openedAt.slice(0, 10),
        JSON.stringify(till.sessionIds(id))
      ) as { total: number }
    ).total;

  /**
   * How the sales the register rang up were paid, by every way there is: together they are what was
   * sold, also what never reaches a till (an institution's share, a sale on account).
   */
  const paidBy = ({
    id,
    openedAt,
  }: CashSession): { label: string; amount: number }[] =>
    read
      .all<{ method: string; amount: number }>(
        `SELECT p.method AS method, SUM(p.direction * p.amount_base) AS amount
          FROM pos_cart c JOIN pos_payment p ON p.cart_id = c.id
          WHERE c.deleted_at IS NULL AND c.business_day >= ? AND c.session_ref IN (SELECT value FROM json_each(?))
            AND c.status = 'completed' AND c.kind = 'sale'
          GROUP BY p.method`,
        openedAt.slice(0, 10),
        JSON.stringify(till.sessionIds(id))
      )
      .map(({ amount, method }) => ({
        label: paymentType(method)?.label ?? "Değişim",
        amount,
      }));

  const blockers = () => registry.dayBlockers.flatMap((source) => source());

  /** The day as the count sees it; asking for the tills opens their day. */
  const readDay = () => {
    const today = clock.today();
    const tills = till.tills();
    /** What the step counts; two tills of one currency are told apart by their own names. */
    const labelOf = ({ currency }: Account): string | undefined =>
      tills.filter(({ account }) => account.currency === currency).length === 1
        ? COUNTED[currency]
        : undefined;
    return {
      day: today,
      blockers: blockers(),
      items: goldGoods(),
      tills: tills.map(({ account, session }) => {
        const label = labelOf(account);
        const isLira = account.currency === "TRY";
        return {
          accountId: account.id,
          ...(label === undefined ? {} : { label }),
          summary: treasury.sessionSummary(session.id),
          count: account.currency === "HAS-G" ? "total" : "denominations",
          comparisons: isLira
            ? [
                { label: "Kart", expected: takenBy(session, "card") },
                {
                  label: "Yemek kartı",
                  expected: takenBy(session, "meal_card"),
                },
                { label: Z_LABEL, expected: soldIn(session) },
              ].filter(({ expected }) => expected !== 0)
            : [],
          sales: isLira ? paidBy(session) : [],
        };
      }),
    };
  };

  /** A count a tenth off what is held, and by more than a gram or a piece, is asked about. */
  const goldDoubt = ({ counted, expected, name, unit }: ItemCount) => {
    const off = Math.abs(counted - expected);
    return off > 10_000 && off * 10 > expected
      ? {
          word: "gold_difference",
          text: `${name} kayıtta ${said(expected, unit)}, sayılan ${said(counted, unit)}. Doğru mu?`,
        }
      : null;
  };

  const rateFor = (currency: string) =>
    currency === "TRY" ? undefined : world.rateOf(currency);

  return {
    ...record(
      CASH_ACCOUNT as never,
      accountRecord(treasury, {
        kinds: ["cash", "bank", "pos"],
        today: clock.today,
      }) as unknown as RecordService
    ),
    ...operationTable(operations, "treasury", {
      "treasury.session.read": operation({
        input: IN.noInput,
        write: true,
        run: readDay,
      }),
      "treasury.session.close": operation({
        input: z.object({
          counts: z
            .array(
              z.object({
                sessionId: IN.id,
                counted: z.number().int().min(0).max(1e13),
                breakdown: z
                  .array(
                    z.object({
                      value: z.number().int().min(1),
                      count: z.number().int().min(0),
                    })
                  )
                  .optional(),
                comparisons: z
                  .array(
                    z.object({
                      label: z.string().max(80),
                      expected: signed,
                      reported: signed,
                    })
                  )
                  .default([]),
                note: z.string().trim().max(300).nullable().default(null),
              })
            )
            .min(1),
          items: z
            .array(
              z.object({
                product: IN.id,
                counted: z.number().int().min(0).max(1e13),
                note: IN.note,
              })
            )
            .default([]),
          accept: IN.accept,
        }),
        write: true,
        run: ({ accept, counts, items }) => {
          const [blocker] = blockers();
          if (blocker !== undefined) refuse("WRONG_STATUS", blocker.text);
          const day = clock.today();
          const held = new Map(
            goldGoods().map((row) => [row.product, row] as const)
          );
          const itemCounts = items.map(({ counted, note, product }) => {
            const row =
              held.get(product) ?? refuse("NOT_FOUND", "Ürün bulunamadı.");
            if (row.expected !== counted && note === "")
              refuse("INVALID", `${row.name}: sayım farkının nedenini yazın.`, {
                field: "note",
              });
            return { ...row, counted, note };
          });
          askFirst(accept, itemCounts.map(goldDoubt));
          const closed = treasury.closeSessions(
            counts.map(({ breakdown, sessionId, ...count }) => {
              const { account } = treasury.sessionSummary(sessionId as never);
              const rate = rateFor(account.currency);
              if (rate === null)
                refuse(
                  "INVALID",
                  `${account.name}: önce günün kurunu Fiyatlar'a yazın.`
                );
              return {
                ...count,
                accept,
                sessionId,
                ...(breakdown === undefined ? {} : { breakdown }),
                ...(rate === undefined ? {} : { rate, rateDate: day }),
                date: day,
              } as unknown as CloseSessionInput;
            })
          );
          const kept = dayEnds.insert({
            day,
            status: "closed",
            session_ids_json: closed.map(({ id }) => id),
            item_counts_json: itemCounts,
            z_total:
              counts
                .flatMap(({ comparisons }) => comparisons)
                .find(({ label }) => label === Z_LABEL)?.reported ?? null,
            closed_at: clock.now(),
          });
          for (const row of itemCounts) {
            const difference = row.counted - row.expected;
            if (difference === 0) continue;
            const head = world.variantOf(row.product);
            const source = { type: "retail.day_end", id: kept.id };
            const warehouse =
              row.kind === "scrap" ? world.scrapStore() : world.shop();
            if (difference < 0)
              goods.leave(source, [
                {
                  head,
                  warehouse,
                  quantity: -difference,
                  kind: "count_shortage",
                  note: row.note,
                  lineId: head.variantId,
                },
              ]);
            else
              stock.post(source, [
                {
                  variantId: head.variantId,
                  warehouseId: warehouse,
                  direction: 1,
                  quantity: difference as Qty4,
                  kind: "count_surplus",
                  note: row.note,
                  sourceLineId: head.variantId,
                },
              ]);
          }
          outputs.render({ output: "cash-close", record: kept.id });
          return {
            id: kept.id,
            sessions: closed.map(({ difference, id }) => ({ id, difference })),
          };
        },
      }),
      "treasury.day.list": operation({
        input: z.object({
          /** Part of the day as it is written ("12.2026"). */
          search: z.string().trim().max(10).default(""),
          ...page,
        }),
        run: ({ limit, offset, search }) => {
          const found = readPage<{ id: string; tills: string; items: string }>(
            data.db,
            {
              select: `e.id, e.version, e.day, e.z_total AS zTotal, e.closed_at AS closedAt,
                e.item_counts_json AS items,
                (SELECT SUM(s.counted) FROM treasury_session s JOIN treasury_account a ON a.id = s.account_id
                  WHERE a.currency = 'TRY' AND s.id IN (SELECT value FROM json_each(e.session_ids_json))) AS counted,
                (SELECT json_group_array(json_object('currency', a.currency, 'amount', s.difference))
                  FROM treasury_session s JOIN treasury_account a ON a.id = s.account_id
                  WHERE s.difference <> 0 AND s.id IN (SELECT value FROM json_each(e.session_ids_json))) AS tills`,
              from: "retail_day_end e",
              where: {
                sql: "e.deleted_at IS NULL AND e.status = 'closed' AND instr(strftime('%d.%m.%Y', e.day), ?) > 0",
                params: [search],
              },
              orderBy: "e.closed_at DESC, e.id",
              offset,
              limit,
            }
          );
          return {
            ...found,
            rows: found.rows.map(({ items, tills, ...row }) => ({
              ...row,
              goods: (JSON.parse(items) as ItemCount[])
                .filter(({ counted, expected }) => counted !== expected)
                .map(({ counted, expected, name, unit }) => ({
                  name,
                  unit,
                  amount: counted - expected,
                })),
              differences: differencesOf(JSON.parse(tills) as Difference[]),
            })),
          };
        },
      }),
      // The day was counted wrong, or closed too early: it goes on from where it was.
      "treasury.day.reopen": operation({
        input: z.object({ id: IN.id, version: IN.version }),
        write: true,
        run: ({ id, version }) => {
          const row =
            dayEnds.get(id) ?? refuse("NOT_FOUND", "Gün sonu bulunamadı.");
          if (row.status !== "closed")
            refuse("WRONG_STATUS", "Bu gün zaten yeniden açılmış.");
          const last = read.one<{ id: string }>(
            `SELECT id FROM retail_day_end WHERE status = 'closed' AND deleted_at IS NULL
              ORDER BY closed_at DESC, id DESC LIMIT 1`
          );
          if (last?.id !== id)
            refuse(
              "WRONG_STATUS",
              "Yalnız son yapılan gün sonu geri alınabilir."
            );
          throughDayLock(data.db, () => {
            for (const session of JSON.parse(row.session_ids_json) as string[])
              treasury.reopenSession(session as never);
            dayEnds.update(id, version, { status: "open" });
          });
          const source = { type: "retail.day_end", id };
          if (stock.movementsOf(source).length > 0) stock.reverse(source);
          return { id };
        },
      }),
      "treasury.movements": operation({
        input: z.object({
          account: IN.id.optional(),
          from: IN.day.optional(),
          to: IN.day.optional(),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(500).default(100),
        }),
        run: ({ account, from, limit, offset, to }) => {
          const page = treasury.movements({
            ...(account === undefined ? {} : { accountId: account as never }),
            ...(from === undefined ? {} : { from }),
            ...(to === undefined ? {} : { to }),
            offset,
            limit,
          });
          return { ...page, rows: page.rows.map(movementView) };
        },
      }),
      "treasury.expense": operation({
        input: z.object({
          account: IN.id,
          amount: kurus,
          date: IN.day.optional(),
          kind: z.enum(["expense", "income"]).default("expense"),
          description: reason,
          rate: rate6.optional(),
          accept: IN.accept,
        }),
        write: true,
        run: ({ accept, account, amount, date, description, kind, rate }) =>
          treasury.recordMovement({
            accept,
            ...(rate === undefined ? {} : { rate: rate as Rate6 }),
            accountId: account as never,
            kind,
            amount: amount as Kurus,
            date: date ?? clock.today(),
            description,
          }).id,
      }),
      "treasury.transfer": operation({
        input: z.object({
          from: IN.id,
          to: IN.id,
          amount: kurus,
          /** What arrives, when the two accounts differ in currency: dollars changed into lira. */
          toAmount: kurus.optional(),
          fromRate: rate6.optional(),
          toRate: rate6.optional(),
          date: IN.day.optional(),
          description: IN.note,
          accept: IN.accept,
        }),
        write: true,
        run: ({
          accept,
          amount,
          date,
          description,
          from,
          fromRate,
          to,
          toAmount,
          toRate,
        }) =>
          treasury
            .transfer({
              accept,
              ...(toAmount === undefined
                ? {}
                : { toAmount: toAmount as Kurus }),
              ...(fromRate === undefined
                ? {}
                : { fromRate: fromRate as Rate6 }),
              ...(toRate === undefined ? {} : { toRate: toRate as Rate6 }),
              fromAccountId: from as never,
              toAccountId: to as never,
              amount: amount as Kurus,
              date: date ?? clock.today(),
              description,
            })
            .map(({ id }) => id),
      }),
      "treasury.movement.reverse": operation({
        input: z.object({ movement: IN.id, reason: IN.why }),
        write: true,
        run: ({ movement, reason: why }) => {
          const row = treasury.getMovement(movement as never);
          // A sale's money goes back with the sale, a debt's with its collection.
          if (row.sourceType !== null || row.partyAccountId !== null)
            refuse(
              "WRONG_STATUS",
              "Bu hareket kendi satışından ya da tahsilatından geri alınır."
            );
          return treasury.takeBack(row.id, { reason: why }).map(({ id }) => id);
        },
      }),
      "treasury.intermediary.statement": operation({
        input: IN.noInput,
        run: () =>
          till.claims().map((account) => ({
            account: account.id,
            name: account.name,
            balance: account.balance,
            commission: account.commissionPpm,
            rows: treasury.posPending(account.id),
          })),
      }),
      "treasury.intermediary.settle": operation({
        input: z.object({
          account: IN.id,
          movements: z.array(IN.id).min(1, "Yatan ödemeleri seçin."),
          commission: z
            .number()
            .int()
            .min(0)
            .max(1e13)
            .nullable()
            .default(null),
          date: IN.day.optional(),
        }),
        write: true,
        run: ({ account, commission, date, movements }) => {
          const bank = till.accountOf("transfer");
          return treasury.settlePos({
            posAccountId: account as never,
            movementIds: movements as never,
            bankAccountId: bank.id,
            commission: commission as Kurus | null,
            date: date ?? clock.today(),
          });
        },
      }),
    }),
  };
};

export type { DayEndRow, ItemCount };
export { movementView, treasuryModule };
