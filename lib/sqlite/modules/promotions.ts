import {
  CAMPAIGN,
  NO_CAMPAIGN_FLAGS,
  RESTRICTION,
  RESTRICTION_PRESETS,
} from "@handijitcom/engine-specialty-retail";
import type { CampaignKind } from "@handijitcom/engine-specialty-retail";
import { uniqueKey } from "@handijitcom/data";
import type {
  EffectInput,
  PromotionService,
  RecordRef,
  Rule,
} from "@handijitcom/domain-promotion";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  allOf,
  fieldOf,
  operation,
  operationTable,
  readPage,
  searchClause,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { allPages, freeCode, IN, numberedCode, refuse } from "../kit";
import type { RestrictionRow, Restrictions } from "../restrictions";
import type { RetailWorld } from "../world";

const ONE = 10_000;
const VARIANT = "product.variant";
const EVERY_DAY = "1234567";

/** 12,5 as a user reads it. */
const plain = (value: number, scale: number): string =>
  (value / scale).toLocaleString("tr-TR", { maximumFractionDigits: 2 });
const lira = (value: number, scale: number): string =>
  `${(value / scale).toLocaleString("tr-TR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} TL`;

/** What a rule gives, in the words of its list row. */
const summaryOf = ({ condition, effect }: Rule): string => {
  if (effect.kind === "fixedPrice") return lira(effect.price, ONE);
  if (effect.kind === "buyXPayY")
    return `${plain(effect.buy, ONE)} al ${plain(effect.pay, ONE)} öde`;
  if (effect.kind === "nthUnit")
    return `İkinci üründe %${plain(effect.pct2, 100)}`;
  if (effect.kind === "bundle")
    return `Birlikte ${lira(effect.price as number, 100)}`;
  const percent = `%${plain((effect as { pct2: number }).pct2, 100)}`;
  return condition.minAmount === null
    ? percent
    : `${lira(condition.minAmount, 100)} ve üstüne ${percent}`;
};

const kindOf = ({ effect }: Rule): CampaignKind => {
  if (effect.kind === "fixedPrice") return "price";
  if (effect.kind === "buyXPayY") return "buy_pay";
  if (effect.kind === "nthUnit") return "nth";
  if (effect.kind === "bundle") return "bundle";
  return (effect as { target: string }).target === "basket"
    ? "basket"
    : "percent";
};

/** `promotions`: the campaigns, what they gave, and the restrictions of a sale. */
const promotionsModule = (
  world: RetailWorld,
  {
    promotions,
    restrictions,
  }: {
    readonly promotions: PromotionService;
    readonly restrictions: Restrictions;
  }
): OperationTable => {
  const { clock, data, headOf, operations, read, record, variantOf, wall } =
    world;

  // --- Kampanya ---------------------------------------------------------------------------
  const variantRef = (product: string): RecordRef => ({
    type: VARIANT,
    id: variantOf(product).variantId,
  });
  const productIds = (refs: readonly RecordRef[]): string[] =>
    refs.map(({ id }) => headOf(id).productId);
  const statusOf = ({ active, condition }: Rule): string => {
    const today = clock.today();
    if (condition.validTo !== null && condition.validTo < today) return "ended";
    if (!active) return "off";
    return condition.validFrom !== null && condition.validFrom > today
      ? "upcoming"
      : "active";
  };
  const campaignRow = (rule: Rule) => {
    const { condition, effect } = rule;
    const has = <K extends string>(field: K): number | null =>
      (effect as Partial<Record<K, number | null>>)[field] ?? null;
    return {
      id: rule.id,
      version: rule.version,
      created_at: rule.createdAt,
      updated_at: rule.updatedAt,
      deleted_at: null,
      name: rule.name,
      kind: kindOf(rule),
      price: effect.kind === "fixedPrice" ? effect.price : null,
      percent: effect.kind === "bundle" ? null : has("pct2"),
      buy: effect.kind === "buyXPayY" ? effect.buy / ONE : null,
      pay: effect.kind === "buyXPayY" ? effect.pay / ONE : null,
      set_price: effect.kind === "bundle" ? effect.price : null,
      min_amount: condition.minAmount,
      products:
        effect.kind === "bundle"
          ? effect.parts.flatMap(({ items }) => productIds(items))
          : productIds(condition.items),
      groups: condition.groups,
      valid_from: condition.validFrom,
      valid_to: condition.validTo,
      days: condition.days.length === 0 ? EVERY_DAY : condition.days.join(""),
      time_from: condition.timeFrom,
      time_to: condition.timeTo,
      active: rule.active,
      status: statusOf(rule),
      summary: summaryOf(rule),
    };
  };
  const campaigns: RecordService = {
    list: ({ filters, limit, offset, search }) => {
      const wanted = (filters.status ?? []) as readonly string[];
      const rows = allPages((from) =>
        promotions.rules.list({ search, limit: 500, offset: from })
      )
        .map(campaignRow)
        .filter(({ status }) => wanted.length === 0 || wanted.includes(status))
        .sort((a, b) => a.name.localeCompare(b.name, "tr"));
      return { rows: rows.slice(offset, offset + limit), total: rows.length };
    },
    get: (id) => {
      const rule = promotions.rules.get(id);
      return rule === null ? null : campaignRow(rule);
    },
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const kind = value("kind") as CampaignKind;
      const number = (field: string): number => value(field) as number;
      const products = (value("products") ?? []) as readonly string[];
      if (kind === "bundle" && products.length < 2)
        refuse("INVALID", "Birlikte satılacak en az iki ürün seçin.", {
          field: "products",
        });
      if (kind === "buy_pay" && number("pay") >= number("buy"))
        refuse("INVALID", "Ödenen adet, alınan adetten az olmalı.", {
          field: "pay",
        });
      const effects: Readonly<Record<CampaignKind, () => EffectInput>> = {
        price: () => ({ kind: "fixedPrice", price: number("price") }),
        percent: () => ({
          kind: "percent",
          pct2: number("percent"),
          target: "lines",
        }),
        basket: () => ({
          kind: "percent",
          pct2: number("percent"),
          target: "basket",
        }),
        buy_pay: () => ({
          kind: "buyXPayY",
          buy: number("buy") * ONE,
          pay: number("pay") * ONE,
        }),
        nth: () => ({ kind: "nthUnit", nth: 2 * ONE, pct2: number("percent") }),
        bundle: () => ({
          kind: "bundle",
          price: number("set_price"),
          parts: products.map((product) => ({
            qty: ONE,
            items: [variantRef(product)],
          })),
        }),
      };
      const days = value("days") as string;
      return promotions.rules.save({
        ...(id === null ? {} : { id, version: version as number }),
        name: value("name") as string,
        active: value("active") !== false,
        effect: effects[kind](),
        condition: {
          items: kind === "bundle" ? [] : products.map(variantRef),
          groups: [...((value("groups") ?? []) as readonly string[])],
          minAmount: (value("min_amount") ?? null) as number | null,
          validFrom: (value("valid_from") ?? null) as string | null,
          validTo: (value("valid_to") ?? null) as string | null,
          days: days === EVERY_DAY ? [] : [...days].map(Number),
          timeFrom: (value("time_from") ?? null) as string | null,
          timeTo: (value("time_to") ?? null) as string | null,
          excludeFlags: [...NO_CAMPAIGN_FLAGS],
        },
      }).id;
    },
    remove: ({ id, version }) => {
      promotions.rules.remove(id, version);
    },
    restore: ({ id, version }) =>
      campaignRow(promotions.rules.restore(id, version)),
  };

  // --- Satış kısıtı -----------------------------------------------------------------------
  const store = world.store<RestrictionRow>("restriction");
  const restrictionRow = (row: RestrictionRow) => ({
    id: row.id,
    version: row.version,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
    code: row.code,
    name: row.name,
    kind: row.kind,
    scope: row.scope_type,
    flag: row.scope_type === "flag" ? row.scope_ref : null,
    group: row.scope_type === "group" ? row.scope_ref : null,
    product:
      row.scope_type === "variant" ? headOf(row.scope_ref).productId : null,
    days: row.weekdays,
    time_from: row.time_from,
    time_to: row.time_to,
    required_fields:
      (JSON.parse(row.required_fields_json) as string[]).join(",") || null,
    message: row.message,
    valid_from: row.valid_from,
    valid_to: row.valid_to,
    active: row.active === 1,
  });
  const restrictionRecord: RecordService = {
    list: ({ limit, offset, search }) => {
      const page = readPage<RestrictionRow>(data.db, {
        select: "r.*",
        from: "retail_restriction r",
        where: allOf([
          { sql: "r.deleted_at IS NULL", params: [] },
          searchClause("r.search", search),
        ]),
        orderBy: "r.code_key",
        offset,
        limit,
      });
      return { rows: page.rows.map(restrictionRow), total: page.total };
    },
    get: (id) => {
      const row = store.get(id);
      return row === undefined ? null : restrictionRow(row);
    },
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const scope = value("scope") as RestrictionRow["scope_type"];
      const fields = (value("required_fields") ?? "") as string;
      const row = {
        ...freeCode(
          store,
          numberedCode(
            value("code"),
            (code) =>
              store.list({ where: "code_key = ?", params: [code] }).length > 0
          ),
          id
        ),
        name: value("name"),
        kind: value("kind"),
        scope_type: scope,
        scope_ref:
          scope === "variant"
            ? variantOf(value("product") as string).variantId
            : value(scope),
        weekdays: value("days"),
        time_from: value("time_from") ?? null,
        time_to: value("time_to") ?? null,
        required_fields_json: fields === "" ? [] : fields.split(","),
        message: value("message"),
        valid_from: value("valid_from") ?? null,
        valid_to: value("valid_to") ?? null,
        active: value("active") === false ? 0 : 1,
      };
      return id === null
        ? store.insert(row).id
        : store.update(id, version as number, row).id;
    },
    remove: ({ id, version }) => {
      store.remove(id, version);
    },
  };

  return {
    ...record(CAMPAIGN as never, campaigns),
    ...record(RESTRICTION as never, restrictionRecord),
    ...operationTable(operations, "promotions", {
      "promotions.restriction.check": operation({
        input: z.object({ product: IN.id }),
        run: ({ product }) => restrictions.check(variantOf(product), wall()),
      }),
      // What a campaign sold: read from the sales themselves, so a voided sale is not in it.
      "promotions.result": operation({
        input: z.object({ campaign: IN.id }),
        run: ({ campaign }) =>
          read.one(
            `WITH given AS (
               SELECT c.id AS cart, json_extract(s.value, '$.lineId') AS line,
                 json_extract(s.value, '$.amount') AS amount
               FROM pos_cart c, json_each(c.offers) o, json_each(o.value, '$.shares') s
               WHERE c.kind = 'sale' AND c.status = 'completed' AND c.offers <> '[]'
                 AND json_extract(o.value, '$.ref.id') = ?)
             SELECT COUNT(DISTINCT g.cart) AS sales, COALESCE(SUM(l.quantity), 0) AS quantity,
               COALESCE(SUM(l.total), 0) AS turnover, COALESCE(SUM(g.amount), 0) AS discount
             FROM given g JOIN pos_cart_line l ON l.id = g.line`,
            campaign
          ),
      }),
    }),
  };
};

/** The restrictions a new file starts with; a file that ever had one is the user's own. */
const installRestrictions = ({
  context,
  program,
  read,
  store,
}: Pick<RetailWorld, "context" | "program" | "read" | "store">): void => {
  if (read.one("SELECT 1 FROM retail_restriction LIMIT 1") !== undefined)
    return;
  context.transaction(() => {
    for (const preset of RESTRICTION_PRESETS.filter(({ flag }) =>
      program.flags.includes(flag)
    ))
      store("restriction").insert({
        code: preset.code,
        code_key: uniqueKey(preset.code),
        name: preset.name,
        kind: preset.kind,
        scope_type: "flag",
        scope_ref: preset.flag,
        time_from: preset.from,
        time_to: preset.to,
        required_fields_json:
          preset.fields === "" ? [] : preset.fields.split(","),
        message: preset.message,
      });
  });
};

export { installRestrictions, promotionsModule };
