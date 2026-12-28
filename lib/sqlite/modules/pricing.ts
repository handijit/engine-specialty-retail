import {
  DAILY_PRICES,
  LABOUR,
  MARGIN_TARGET,
  PRICE_RULE,
} from "@handijitcom/engine-specialty-retail";
import { changedPrice } from "@handijitcom/domain-pricing";
import type { PriceChange } from "@handijitcom/domain-pricing";
import { mulDiv } from "@handijitcom/decimal";
import type { Price4 } from "@handijitcom/decimal";
import { uniqueKey } from "@handijitcom/data";
import { foldTurkish } from "@handijitcom/tr";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  allOf,
  fieldOf,
  inClause,
  operation,
  operationTable,
  readPage,
  searchClause,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import {
  askFirst,
  freeCode,
  IN,
  inGroups,
  lira,
  marks,
  numberedCode,
  refuse,
} from "../kit";
import type { Question } from "../kit";
import type { Prices } from "../prices";
import type { RetailWorld, StoredRow, VariantHead } from "../world";

/** A product's price in a bulk change: its variant, the price before and the price after. */
/** Far above what one product is ever changed: its whole journal is read. */
const MOST_ENTRIES = 100_000;

type PlannedPrice = readonly [string, number, number];
type RunRow = StoredRow & {
  readonly plan_json: string;
  readonly done: number;
  readonly is_undo: number;
  readonly finished_at: string | null;
};

type Ending = "none" | "x0" | "x50" | "x90" | "x99";
type ScopeRow = StoredRow & {
  readonly rule_id: string;
  readonly scope_type: "variant" | "group";
  readonly scope_id: string;
};
type RuleRow = StoredRow & {
  readonly code: string;
  readonly name: string;
  readonly kind: string;
  readonly rounding_kurus: number;
  readonly manual_price: string;
  readonly active: number;
};
type DailyRow = StoredRow & {
  readonly kind: "daily" | "official" | "intraday";
  readonly price_key: string;
  readonly lot_id: string | null;
  readonly priced_on: string;
  readonly buy_price: number | null;
  readonly sell_price: number | null;
  readonly source: string;
  readonly pinned: number;
  readonly reason: string;
  readonly code: string;
};

/** A lira in `Price4`. */
const LIRA = 10_000;
/** The step of each ending and what it leaves off the step: 12,90 is 13 lira less 10 kuruş. */
const ENDINGS: Readonly<
  Record<Exclude<Ending, "none">, readonly [number, number]>
> = {
  x0: [LIRA, 0],
  x50: [LIRA / 2, 0],
  x90: [LIRA, 1_000],
  x99: [LIRA, 100],
};

/** The first price at or over the one worked out that ends the way the shop writes prices. */
const endingAt = (price: number, ending: Ending): number => {
  if (ending === "none") return Math.ceil(price / 100) * 100;
  const [step, off] = ENDINGS[ending];
  return Math.ceil((price + off) / step) * step - off;
};

const filterInput = z.object({
  groups: z.array(IN.id).max(500).default([]),
  brand: z.string().trim().max(120).default(""),
  products: z.array(IN.id).max(5_000).default([]),
});

const changeInput = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("percent"),
    percent: z.number().int().min(-9_999).max(100_000),
  }),
  z.object({
    kind: z.literal("amount"),
    amount: z.number().int().min(-1e11).max(1e11),
  }),
]);

/** How many changed rows an answer lists; the count is always whole. */
const SHOWN = 200;
/** How many prices of a bulk change one call writes: the program answers others in between. */
const SLICE = 250;

/** `pricing`: the rules, the day's prices, the suggestion, the bulk change and the history. */
const pricingModule = (
  world: RetailWorld,
  { prices }: { readonly prices: Prices }
): OperationTable => {
  const { clock, data, operations, product, read, record } = world;
  const daily = world.store<DailyRow>("daily_price");
  const ruleStore = world.store<RuleRow>("price_rule");
  const scopeStore = world.store<ScopeRow>("price_rule_scope");

  // --- Fiyat kuralı -----------------------------------------------------------------------
  const scopesOf = (rule: string): ScopeRow[] =>
    scopeStore.list({ where: "rule_id = ?", params: [rule] });
  const ruleRow = (row: RuleRow) => ({
    id: row.id,
    version: row.version,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
    code: row.code,
    name: row.name,
    kind: row.kind,
    rounding: row.rounding_kurus,
    manual_price: row.manual_price,
    active: row.active === 1,
    scopes: scopesOf(row.id).map(({ scope_id, scope_type }) => ({
      type: scope_type,
      record: scope_id,
    })),
  });
  const writeScopes = (
    rule: string,
    scopes: readonly {
      readonly type: "variant" | "group";
      readonly record: string;
    }[]
  ): void => {
    const keyOf = (type: string, id: string): string => `${type}|${id}`;
    const wanted = new Map(
      scopes.map((scope) => [keyOf(scope.type, scope.record), scope])
    );
    for (const row of scopesOf(rule))
      if (!wanted.delete(keyOf(row.scope_type, row.scope_id)))
        scopeStore.remove(row.id, row.version);
    for (const { record: scoped, type } of wanted.values()) {
      const taken = scopeStore.list({
        where: "scope_type = ? AND scope_id = ?",
        params: [type, scoped],
      })[0];
      if (taken !== undefined)
        refuse("CONFLICT", "Bu ürün ya da grup başka bir kuralda.", {
          field: "scopes",
        });
      scopeStore.insert({ rule_id: rule, scope_type: type, scope_id: scoped });
    }
  };
  const rules: RecordService = {
    list: ({ filters, limit, offset, search }) => {
      const page = readPage<RuleRow>(data.db, {
        select: "r.*",
        from: "retail_price_rule r",
        where: allOf([
          { sql: "r.deleted_at IS NULL", params: [] },
          searchClause("r.search", search),
          inClause("r.kind", filters.kind),
          ...(typeof filters.active === "boolean"
            ? [{ sql: "r.active = ?", params: [filters.active ? 1 : 0] }]
            : []),
        ]),
        orderBy: "r.code_key",
        offset,
        limit,
      });
      return { rows: page.rows.map(ruleRow), total: page.total };
    },
    get: (id) => {
      const row = ruleStore.get(id);
      return row === undefined ? null : ruleRow(row);
    },
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const row = {
        ...freeCode(
          ruleStore,
          numberedCode(
            value("code"),
            (code) =>
              ruleStore.list({ where: "code_key = ?", params: [code] }).length >
              0
          ),
          id
        ),
        name: value("name"),
        kind: value("kind"),
        rounding_kurus: value("rounding"),
        manual_price: value("manual_price"),
        active: value("active") === false ? 0 : 1,
      };
      const saved =
        id === null
          ? ruleStore.insert(row).id
          : ruleStore.update(id, version as number, row).id;
      if (Object.hasOwn(values, "scopes"))
        writeScopes(saved, value("scopes") as never);
      return saved;
    },
    remove: ({ id, version }) => {
      writeScopes(id, []);
      ruleStore.remove(id, version);
    },
  };

  // --- Hedef kâr ve işçilik ---------------------------------------------------------------
  /** One row a group (and what else its key says), the row without a group for all the others. */
  const byGroup = (
    table: "margin_target" | "labour",
    {
      columns,
      conflict,
      key,
      row,
    }: {
      readonly columns: string;
      readonly conflict: string;
      readonly key: readonly string[];
      readonly row: (
        value: ReturnType<typeof fieldOf>
      ) => Readonly<Record<string, unknown>>;
    }
  ): RecordService => {
    const store = world.store(table);
    const sql = `SELECT m.id, m.version, m.created_at, m.updated_at, m.deleted_at,
        m.group_id AS "group", ${columns}, COALESCE(g.name, 'Bütün gruplar') AS group_name
      FROM retail_${table} m LEFT JOIN product_group g ON g.id = m.group_id
      WHERE m.deleted_at IS NULL`;
    return {
      list: ({ limit, offset, search }) => {
        const wanted = foldTurkish(search);
        const rows = read
          .all<StoredRow>(
            `${sql} ORDER BY m.group_id IS NOT NULL, g.name_sort, m.id`
          )
          .filter(({ group_name: name }) =>
            foldTurkish(name as string).includes(wanted)
          );
        return { rows: rows.slice(offset, offset + limit), total: rows.length };
      },
      get: (id) => read.one<StoredRow>(`${sql} AND m.id = ?`, id) ?? null,
      save: ({ id, values, version }, previous) => {
        const value = fieldOf(values, previous);
        const group = (value("group") ?? null) as string | null;
        const saved = {
          group_id: group,
          group_key: group ?? "*",
          ...row(value),
        };
        const taken = store.list({
          where: key.map((column) => `${column} = ?`).join(" AND "),
          params: key.map(
            (column) => (saved as Record<string, unknown>)[column] as string
          ),
        })[0];
        if (taken !== undefined && taken.id !== id)
          refuse("CONFLICT", conflict, { field: "group" });
        return id === null
          ? store.insert(saved).id
          : store.update(id, version as number, saved).id;
      },
      remove: ({ id, version }) => {
        store.remove(id, version);
      },
    };
  };
  const margins = byGroup("margin_target", {
    columns: "m.target_pct2 AS target, m.rounding AS rounding",
    conflict: "Bu grubun hedef kârı zaten var.",
    key: ["group_key"],
    row: (value) => ({
      target_pct2: value("target"),
      rounding: value("rounding"),
    }),
  });
  const labours = byGroup("labour", {
    columns: "m.carat AS carat, m.sell AS sell, m.least AS least",
    conflict: "Bu grubun bu ayarda işçiliği zaten var.",
    key: ["group_key", "carat"],
    row: (value) => {
      const [sell, least] = [value("sell"), value("least") ?? 0] as number[];
      if ((least as number) > (sell as number))
        refuse("INVALID", "En düşük milyem, satış milyemini aşamaz.", {
          field: "least",
        });
      return { carat: value("carat"), sell, least };
    },
  });

  // --- Günlük fiyat -----------------------------------------------------------------------
  const rowAt = (
    kind: DailyRow["kind"],
    key: string,
    day: string
  ): DailyRow | undefined =>
    daily.list({
      where: "kind = ? AND price_key = ? AND priced_on = ? AND lot_id IS NULL",
      params: [kind, key, day],
    })[0];
  const putRow = (
    kind: DailyRow["kind"],
    key: string,
    day: string,
    patch: Readonly<Record<string, unknown>>
  ): DailyRow => {
    const stored = rowAt(kind, key, day);
    return stored === undefined
      ? daily.insert({ kind, price_key: key, priced_on: day, ...patch })
      : daily.update(stored.id, stored.version, patch);
  };
  const latest = (key: string, day: string): DailyRow | undefined =>
    read.one<DailyRow>(
      `SELECT * FROM retail_daily_price WHERE kind = 'daily' AND price_key = ? AND priced_on <= ?
        AND deleted_at IS NULL ORDER BY priced_on DESC LIMIT 1`,
      key,
      day
    );
  type Typed = {
    readonly key: string;
    readonly buy?: number | null;
    readonly sell?: number | null;
  };
  /** What was written before of this key: on the day itself, else on the last day that has it. */
  const before = (
    key: string,
    side: "buy" | "sell",
    day: string
  ): number | null =>
    read.one<{ price: number }>(
      `SELECT ${side}_price AS price FROM retail_daily_price
        WHERE kind = 'daily' AND price_key = ? AND priced_on <= ? AND ${side}_price > 0
          AND deleted_at IS NULL ORDER BY priced_on DESC LIMIT 1`,
      key,
      day
    )?.price ?? null;
  /** A day's price moves by hundredths: a tenth and more is a slip of the finger until said otherwise. */
  const doubtsOf = (
    day: string,
    typed: readonly Typed[]
  ): readonly (Question | null)[] =>
    typed.flatMap(({ key, ...sides }) => {
      const label = DAILY_PRICES.find((each) => each.key === key)?.label ?? key;
      const stored = rowAt("daily", key, day);
      const { buy = null, sell = null } = sides;
      return [
        ...(["buy", "sell"] as const).map((side): Question | null => {
          const price = sides[side] ?? null;
          const last = before(key, side, day);
          return price === null ||
            last === null ||
            Math.abs(price - last) * 10 <= last
            ? null
            : {
                word: "price_jump",
                text: `${label} ${side === "buy" ? "alış" : "satış"} fiyatı ${lira(Math.round(price / 100))} yazıldı, önceki ${lira(Math.round(last / 100))}. Doğru mu?`,
              };
        }),
        sell !== null &&
        buy !== null &&
        sell < buy &&
        sell !== stored?.sell_price
          ? {
              word: "sell_below_buy",
              text: `${label} satış fiyatı alış fiyatından düşük. Doğru mu?`,
            }
          : null,
      ];
    });
  const dayRows = (day: string) =>
    read.all(
      `SELECT d.id, d.version, d.price_key AS key, d.buy_price AS buy, d.sell_price AS sell,
          d.source, d.pinned = 1 AS pinned, d.updated_at AS updatedAt, d.reason
        FROM retail_daily_price d WHERE d.kind = 'daily' AND d.priced_on = ?
          AND d.deleted_at IS NULL ORDER BY d.price_key`,
      day
    );

  // --- Toplu değişiklik -------------------------------------------------------------------
  const picked = (
    filter: z.output<typeof filterInput>
  ): readonly VariantHead[] => {
    const { brand, groups, products } = filter;
    const where = ["p.status = 'active'"];
    const params: string[] = [];
    if (groups.length > 0) {
      where.push(inGroups(groups));
      params.push(...groups);
    }
    if (products.length > 0) {
      where.push(`p.id IN (${marks(products)})`);
      params.push(...products);
    }
    const key = uniqueKey(brand);
    return world
      .headsWhere(where.join(" AND "), params)
      .filter((head) => key === "" || uniqueKey(head.brand) === key);
  };
  const runs = world.store<RunRow>("price_run");
  const openRun = (): RunRow | undefined =>
    runs.list({ where: "finished_at IS NULL", params: [] })[0];
  const runOf = ({ done, finished_at, id, is_undo, plan_json }: RunRow) => ({
    id,
    done,
    total: (JSON.parse(plan_json) as PlannedPrice[]).length,
    isUndo: is_undo === 1,
    isFinished: finished_at !== null,
  });
  /** Writes the run's next prices. A price changed by hand meanwhile is the user's: it stays. */
  const nextSlice = (run: RunRow) => {
    const plan = JSON.parse(run.plan_json) as PlannedPrice[];
    const slice = plan.slice(run.done, run.done + SLICE);
    const heads = world.headsOf(slice.map(([variant]) => variant));
    for (const [variant, before, after] of slice) {
      const [from, to] = run.is_undo === 1 ? [after, before] : [before, after];
      const head = heads.get(variant);
      if (head?.salePrice === from) setPrice(head, to);
    }
    const done = run.done + slice.length;
    return runOf(
      runs.update(run.id, run.version, {
        done,
        finished_at: done === plan.length ? clock.now() : null,
      })
    );
  };
  const setPrice = ({ variantId }: VariantHead, price: number): void => {
    product.variants.setSalePrice(variantId, price as Price4);
  };
  const priceRow = (
    head: VariantHead,
    before: number | null,
    after: number
  ) => ({
    product: head.productId,
    code: head.code,
    name: head.name,
    before,
    after,
  });

  // --- Öneri ------------------------------------------------------------------------------
  const targetOf = (
    group: string | null
  ): { readonly target: number; readonly rounding: Ending } | undefined =>
    read.one(
      `WITH RECURSIVE up(id, depth) AS (
         SELECT ?1, 1 WHERE ?1 IS NOT NULL
         UNION ALL SELECT g.parent_id, up.depth + 1 FROM product_group g
           JOIN up ON up.id = g.id WHERE g.parent_id IS NOT NULL)
       SELECT m.target_pct2 AS target, m.rounding AS rounding FROM retail_margin_target m
       LEFT JOIN up ON up.id = m.group_id
       WHERE m.deleted_at IS NULL AND (m.group_key = '*' OR up.id IS NOT NULL)
       ORDER BY m.group_key = '*', up.depth LIMIT 1`,
      group
    );

  return {
    ...record(PRICE_RULE as never, rules),
    ...record(MARGIN_TARGET as never, margins),
    ...record(LABOUR as never, labours),
    ...operationTable(operations, "pricing", {
      "pricing.quote": operation({
        input: z.object({
          product: IN.id,
          quantity: IN.quantity.default(10_000),
          lot: IN.id.nullable().default(null),
          unit: IN.id.nullable().default(null),
          day: IN.day.optional(),
        }),
        run: ({ day, lot, product: id, quantity, unit }) =>
          prices.quote({
            variantId: world.variantOf(id).variantId,
            quantity,
            lotId: lot,
            unitId: unit,
            ...(day === undefined ? {} : { day }),
          }),
      }),
      "pricing.daily.list": operation({
        input: z.object({ day: IN.day }),
        run: ({ day }) => dayRows(day),
      }),
      "pricing.daily.save": operation({
        input: z.object({
          day: IN.day,
          rows: z
            .array(
              z.object({
                key: z.string().trim().min(1).max(64),
                buy: IN.price.nullable().default(null),
                sell: IN.price.nullable().default(null),
              })
            )
            .min(1)
            .max(200),
          accept: IN.accept,
        }),
        undo: "Günün fiyatı",
        run: ({ accept, day, rows }) => {
          askFirst(accept, doubtsOf(day, rows));
          for (const { buy, key, sell } of rows)
            putRow("daily", key, day, {
              buy_price: buy,
              sell_price: sell,
              source: "elle",
            });
          return dayRows(day);
        },
      }),
      "pricing.daily.copyPrevious": operation({
        input: z.object({ day: IN.day }),
        undo: "Önceki günün fiyatları",
        run: ({ day }) => {
          const last = read.one<{ day: string | null }>(
            `SELECT MAX(priced_on) AS day FROM retail_daily_price
              WHERE kind = 'daily' AND priced_on < ? AND deleted_at IS NULL`,
            day
          )?.day;
          if (last === null || last === undefined)
            return refuse("NOT_FOUND", "Daha önce girilmiş fiyat yok.");
          const rows = daily.list({
            where: "kind = 'daily' AND priced_on = ?",
            params: [last],
          });
          // What was typed for the day already stays: only what is empty is filled.
          let filled = 0;
          for (const row of rows) {
            const typed = rowAt("daily", row.price_key, day);
            const buy = typed?.buy_price ?? row.buy_price;
            const sell = typed?.sell_price ?? row.sell_price;
            if (
              buy === (typed?.buy_price ?? null) &&
              sell === (typed?.sell_price ?? null)
            )
              continue;
            filled += 1;
            putRow("daily", row.price_key, day, {
              buy_price: buy,
              sell_price: sell,
              source: `kopya ${last}`,
            });
          }
          if (filled === 0)
            refuse(
              "WRONG_STATUS",
              "Boş fiyat yok; yazılmış fiyatlar değişmedi. Birini değiştirmek için üstüne tıklayıp yazın."
            );
          return dayRows(day);
        },
      }),
      "pricing.rate.current": operation({
        input: z.object({ key: z.string().trim().min(1).max(64) }),
        run: ({ key }) => {
          const row = latest(key, clock.today());
          return row === undefined
            ? null
            : {
                key,
                day: row.priced_on,
                buy: row.buy_price,
                sell: row.sell_price,
                source: row.source,
                at: row.updated_at,
                pinned: row.pinned === 1,
                reason: row.reason,
              };
        },
      }),
      "pricing.rate.pin": operation({
        input: z.object({
          key: z.string().trim().min(1).max(64),
          pinned: z.boolean().default(true),
          sell: IN.price.optional(),
          reason: z.string().trim().max(300).default(""),
          accept: IN.accept,
        }),
        undo: "Fiyat sabitlendi",
        run: ({ accept, key, pinned, reason, sell }) => {
          if (pinned && reason === "")
            refuse("INVALID", "Neden sabitlediğinizi yazın.", {
              field: "reason",
            });
          const today = clock.today();
          const last = latest(key, today);
          if (last === undefined && sell === undefined)
            refuse("NOT_FOUND", "Bu fiyat henüz girilmemiş.", {
              field: "sell",
            });
          if (sell !== undefined)
            askFirst(
              accept,
              doubtsOf(today, [{ key, sell, buy: last?.buy_price ?? null }])
            );
          putRow("daily", key, today, {
            buy_price: last?.buy_price ?? null,
            sell_price: sell ?? (last as DailyRow).sell_price,
            pinned: pinned ? 1 : 0,
            source: "elle",
            reason,
          });
          return {};
        },
      }),
      "pricing.suggest": operation({
        input: filterInput,
        run: (filter) => {
          const rows = picked(filter).flatMap((head) => {
            const target = targetOf(head.groupId);
            if (target === undefined || head.purchasePrice === null) return [];
            const after = endingAt(
              mulDiv(head.purchasePrice, LIRA + target.target, LIRA),
              target.rounding
            );
            return after === head.salePrice
              ? []
              : [
                  {
                    ...priceRow(head, head.salePrice, after),
                    cost: head.purchasePrice,
                    target: target.target,
                  },
                ];
          });
          return { total: rows.length, rows: rows.slice(0, SHOWN) };
        },
      }),
      "pricing.setPrices": operation({
        input: z.object({
          rows: z
            .array(z.object({ product: IN.id, price: IN.price }))
            .min(1)
            .max(5_000),
        }),
        undo: "Fiyatlar değişti",
        run: ({ rows }) => {
          for (const { price, product: id } of rows)
            setPrice(world.variantOf(id), price);
          return { changed: rows.length };
        },
      }),
      "pricing.bulkChange.preview": operation({
        input: filterInput.extend({
          change: changeInput,
          step: z.number().int().min(1).max(100_000).default(1),
        }),
        run: ({ change, step, ...filter }) => {
          const { changed, ...answer } = bulk(filter, change, step);
          return { ...answer, isEmpty: changed.length === 0 };
        },
      }),
      "pricing.bulkChange": operation({
        input: filterInput.extend({
          change: changeInput,
          step: z.number().int().min(1).max(100_000).default(1),
        }),
        write: true,
        run: ({ change, step, ...filter }) => {
          if (openRun() !== undefined)
            refuse(
              "CONFLICT",
              "Süren fiyat değişikliği bitmeden yenisi başlatılamaz."
            );
          const { changed } = bulk(filter, change, step);
          if (changed.length === 0)
            refuse("INVALID", "Seçime uyan, fiyatı olan ürün yok.");
          return nextSlice(
            runs.insert({
              // In the order the products were written: neighbours lie on the same pages.
              plan_json: changed
                .map(({ after, head }) => [
                  head.variantId,
                  head.salePrice,
                  after,
                ])
                .sort(([a], [b]) => (a as string).localeCompare(b as string)),
              done: 0,
            })
          );
        },
      }),
      "pricing.bulkChange.current": operation({
        input: IN.noInput,
        run: () => {
          const run = openRun();
          return run === undefined ? null : runOf(run);
        },
      }),
      "pricing.bulkChange.continue": operation({
        input: IN.noInput,
        write: true,
        run: () => {
          const run = openRun();
          return run === undefined
            ? refuse("NOT_FOUND", "Süren bir fiyat değişikliği yok.")
            : nextSlice(run);
        },
      }),
      "pricing.bulkChange.undo": operation({
        input: z.object({ id: IN.id }),
        write: true,
        run: ({ id }) => {
          const run = runs.get(id);
          if (run === undefined || run.is_undo === 1)
            return refuse("NOT_FOUND", "Geri alınacak bir işlem yok.");
          if (openRun() !== undefined)
            refuse(
              "CONFLICT",
              "Süren fiyat değişikliği bitmeden geri alınamaz."
            );
          return nextSlice(
            runs.update(run.id, run.version, {
              done: 0,
              is_undo: 1,
              finished_at: null,
            })
          );
        },
      }),
      "pricing.officialList.import": operation({
        input: z.object({
          day: IN.day,
          dryRun: z.boolean().default(true),
          rows: z
            .array(
              z.object({
                code: z.string().trim().min(1).max(64),
                price: IN.price,
              })
            )
            .min(1)
            .max(50_000),
        }),
        undo: "Resmî fiyat listesi",
        run: ({ day, dryRun, rows }) => {
          const missing: string[] = [];
          let changed = 0;
          for (const { code, price } of rows) {
            const found = product.barcodes.lookup(code);
            if (!found.found) {
              missing.push(code);
              continue;
            }
            const last = read.one<{ price: number | null }>(
              `SELECT sell_price AS price FROM retail_daily_price
                WHERE kind = 'official' AND price_key = ? AND priced_on <= ?
                  AND deleted_at IS NULL ORDER BY priced_on DESC LIMIT 1`,
              found.variantId,
              day
            );
            if (last?.price === price) continue;
            changed += 1;
            if (dryRun) continue;
            putRow("official", found.variantId, day, {
              sell_price: price,
              source: "dosya",
            });
            for (const listen of world.registry.priceListeners)
              listen({
                variantId: found.variantId,
                before: last?.price ?? null,
                after: price,
              });
          }
          return {
            changed,
            same: rows.length - changed - missing.length,
            missingCount: missing.length,
            missing: missing.slice(0, SHOWN),
          };
        },
      }),
      "pricing.history": operation({
        input: z.object({ product: IN.id }),
        run: ({ product: id }) => {
          const { variantId } = world.variantOf(id);
          // Read by the package: it packs an encrypted file's older entries.
          const card = data.journal
            .read({
              table: "product_variant",
              rowId: variantId,
              limit: MOST_ENTRIES,
            })
            .flatMap(({ at, changes }) => {
              const { sale_price: change } = changes;
              return Array.isArray(change)
                ? [{ at, before: change[0], after: change[1] }]
                : [];
            })
            .reverse()
            .slice(0, 200);
          const table = read.all<{
            at: string;
            day: string;
            kind: string;
            after: number | null;
            lot: string | null;
          }>(
            `SELECT d.updated_at AS at, d.priced_on AS day, d.kind AS kind, d.sell_price AS after,
                l.lot_no AS lot FROM retail_daily_price d LEFT JOIN stock_lot l ON l.id = d.lot_id
              WHERE d.price_key = ? AND d.deleted_at IS NULL ORDER BY d.priced_on DESC LIMIT 200`,
            variantId
          );
          return [
            ...card.map((row) => ({ ...row, source: "card", lot: null })),
            ...table.map(({ after, at, kind, lot }) => ({
              at,
              before: null,
              after,
              source: kind === "official" ? "official" : "discount",
              lot,
            })),
          ].sort((a, b) => b.at.localeCompare(a.at));
        },
      }),
    }),
  };

  function bulk(
    filter: z.output<typeof filterInput>,
    change: z.output<typeof changeInput>,
    step: number
  ) {
    if (
      filter.groups.length === 0 &&
      filter.products.length === 0 &&
      filter.brand === ""
    )
      refuse("INVALID", "Grup, marka ya da ürün seçin.", { field: "groups" });
    const heads = picked(filter);
    const changed = heads.flatMap((head) => {
      if (head.salePrice === null) return [];
      const after = changedPrice(
        head.salePrice,
        change as PriceChange,
        { scale: 4, minorDigits: 2 },
        { step }
      );
      if (after < 0)
        refuse("INVALID", `${head.name} için fiyat sıfırın altına iniyor.`, {
          field: "change",
        });
      return after === head.salePrice ? [] : [{ head, after }];
    });
    return {
      changed,
      total: changed.length,
      unpriced: heads.filter(({ salePrice }) => salePrice === null).length,
      rows: changed
        .slice(0, SHOWN)
        .map(({ after, head }) => priceRow(head, head.salePrice, after)),
    };
  }
};

export { endingAt, pricingModule };
