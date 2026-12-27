import {
  BARCODE_RULE,
  PRODUCT,
  PRODUCT_FLAGS,
  PRODUCT_GROUP,
  QUICK_KEY,
} from "@handijitcom/engine-specialty-retail";
import type {
  ExpiryKind,
  GroupId,
  ProductDetail,
  ProductId,
  ProductInput,
} from "@handijitcom/domain-product";
import {
  productRecord,
  systemUnitId,
} from "@handijitcom/domain-product/sqlite";
import type { ProductRecordChange } from "@handijitcom/domain-product/sqlite";
import type { Pct2, Qty4 } from "@handijitcom/decimal";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  allOf,
  fieldOf,
  operation,
  operationTable,
  readPage,
  searchClause,
  textOf,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { IN, refuse } from "../kit";
import type { Prices } from "../prices";
import type { Scan } from "../scan";
import { ALWAYS } from "../schema";
import { hit } from "../world";
import type { RetailWorld, StoredRow } from "../world";

/** The units a carton barcode may be of. */
const CARTON_UNITS = ["koli", "paket", "kutu", "palet", "düzine"] as const;

/** Where a quickly added product goes until someone gives it its group. */
const OTHER_GROUP = "Diğer";

const EQUIVALENT = "equivalent";

/** What a jeweller keeps of a card, in its custom values. */
const GOLD_FIELDS = ["gold", "carat", "fineness", "price_key"] as const;

const trackingOf = (card: ProductDetail): string =>
  card.tracking === "serial" && card.expiryKind !== "none"
    ? "box"
    : card.tracking;

/** The papers a product may stand on. */
const PAPERS = [
  {
    name: "sipariş ya da fatura",
    // A removed draft keeps its lines: only a document that is there names the product.
    sql: `SELECT 1 FROM commercialdocument_line l JOIN commercialdocument_document d ON d.id = l.document_id
      WHERE l.item_type = 'product.variant' AND l.item_id = ? AND l.deleted_at IS NULL AND d.deleted_at IS NULL`,
  },
  {
    name: "mal kabul",
    // The readings are indexed under their receipt, as the count's are under its session.
    sql: `SELECT 1 FROM retail_receiving r CROSS JOIN retail_receiving_scan s ON s.receiving_id = r.id
      WHERE s.variant_id = ? AND s.deleted_at IS NULL`,
  },
  {
    name: "sayım",
    sql: `SELECT 1 FROM retail_count_session c CROSS JOIN retail_count_entry e ON e.session_id = c.id
      WHERE e.variant_id = ? AND e.deleted_at IS NULL`,
  },
  {
    name: "iade listesi",
    sql: `SELECT 1 FROM retail_return_list t CROSS JOIN retail_return_list_line l ON l.list_id = t.id
      WHERE l.variant_id = ? AND l.deleted_at IS NULL`,
  },
] as const;

/** What is only noted about a product and goes with it. */
const NOTES = ["quick_key", "supplier_term", "shortage_note"] as const;

type QuickKeyRow = StoredRow & {
  readonly page: number;
  readonly position: number;
  readonly variant_id: string;
  readonly label: string;
};

/** The catalogue's records and operations, and the product service the other modules read. */
const catalogModule = (
  world: RetailWorld,
  { prices, scan }: { readonly prices: Prices; readonly scan: Scan }
): OperationTable => {
  const {
    clock,
    data,
    item,
    operations,
    product,
    read,
    record,
    registry,
    shop,
    stock,
  } = world;

  const keyStore = world.store<QuickKeyRow>("quick_key");

  // --- Ürün -------------------------------------------------------------------------------
  const customOf = (card: ProductDetail | null): Record<string, unknown> =>
    card === null
      ? {}
      : (JSON.parse(card.customJson) as Record<string, unknown>);
  const equivalentOf = (card: ProductDetail): string | null =>
    card.codes.find(({ kind }) => kind === EQUIVALENT)?.code ?? null;

  /** What a card without a rate of its own is sold with. */
  const inherited = (groupId: GroupId) =>
    product.vat.resolve(
      { id: "" as ProductId, groupId, vatRate: null, exemptionCode: null },
      "sale"
    );

  const withFields = (
    draft: ProductInput,
    { card, value }: ProductRecordChange
  ): ProductInput => {
    const tracking = value("tracking") as string;
    const origin = textOf(value("origin")).trim();
    const equivalent = textOf(value("equivalent_group")).trim();
    const custom = customOf(card);
    delete custom.origin;
    if (origin !== "") custom.origin = origin;
    for (const field of GOLD_FIELDS) {
      delete custom[field];
      const said = value(field) ?? null;
      if (said !== null) custom[field] = said;
    }
    const [first, ...others] = draft.variants;
    const groupId = draft.groupId ?? inGroup(undefined);
    const said = (value("vat_rate") ?? null) as Pct2 | null;
    // A new card whose file writes the rate it takes anyway has none of its own: it follows its
    // group and the company from then on.
    const vatRate =
      card === null &&
      said === inherited(groupId).rate &&
      (value("exemption") ?? null) === null
        ? null
        : said;
    const codes = (card?.codes ?? []).filter(({ kind }) => kind !== EQUIVALENT);
    return {
      ...draft,
      groupId,
      vatRate,
      exemptionCode:
        vatRate === 0 ? ((value("exemption") ?? null) as string | null) : null,
      tracking: (tracking === "box" ? "serial" : tracking) as never,
      expiryKind:
        tracking === "lot"
          ? // An older card's stays open while something else of it changes.
            ((value("expiry_kind") ?? "none") as ExpiryKind)
          : tracking === "box"
            ? "use_by"
            : "none",
      issueRule: tracking === "lot" || tracking === "box" ? "fefo" : "fifo",
      weightGrams: (value("net_weight") ?? null) as number | null,
      flags: PRODUCT_FLAGS.filter((flag) => value(flag.value) === true).map(
        (flag) => flag.value
      ),
      custom: { custom_json: JSON.stringify(custom), custom_search: origin },
      codes:
        equivalent === ""
          ? codes
          : [...codes, { kind: EQUIVALENT, code: equivalent }],
      variants: [
        {
          ...(first as ProductInput["variants"][number]),
          scalePlu: (value("scale_plu") ?? null) as number | null,
        },
        ...others,
      ],
    };
  };

  const marks = world.store<
    StoredRow & { readonly valid_from: string; readonly is_controlled: number }
  >("controlled_mark");
  /** The days a card has been controlled since; null when it is not, or always was. */
  const controlledSince = (id: string): string | null => {
    const [last] = marks.list({
      where: "product_id = ?",
      params: [id],
      orderBy: "created_at DESC, id DESC",
      limit: 1,
    });
    return last?.is_controlled === 1 && last.valid_from !== ALWAYS
      ? last.valid_from
      : null;
  };
  /** From which day the register reads the card by its mark: a new card's holds from the beginning. */
  const keepMark = (
    id: string,
    { card, value, values }: ProductRecordChange
  ) => {
    const isControlled = value("controlled") === true;
    const from = (values.controlled_from ?? null) as string | null;
    if (from !== null && from > clock.today())
      refuse("INVALID", "Bu tarih ileride olamaz.", {
        field: "controlled_from",
      });
    const wasControlled = card?.flags.includes("controlled") ?? false;
    if (isControlled === wasControlled && from === null) return;
    marks.insert({
      product_id: id,
      valid_from: from ?? (card === null ? ALWAYS : clock.today()),
      is_controlled: isControlled ? 1 : 0,
    });
  };

  const openingSource = (id: string) => ({ type: "retail.opening", id });
  /** What the card keeps in the shop's stock policy, and the first count of a new card. */
  const saveCard = (id: string, change: ProductRecordChange) => {
    const { card, values } = change;
    keepMark(id, change);
    const has = (name: string): boolean => Object.hasOwn(values, name);
    if (has("critical") || has("shelf"))
      item.settings({
        product: id as ProductId,
        ...(has("critical")
          ? { critical: (values.critical ?? null) as Qty4 | null }
          : {}),
        ...(has("shelf") ? { shelf: textOf(values.shelf) } : {}),
      });
    if (has("order_multiple")) {
      const { variantId } = world.variantOf(id);
      const policy = stock.policies.get(variantId, shop());
      stock.policies.save({
        minQty: policy?.minQty ?? null,
        maxQty: policy?.maxQty ?? null,
        leadDays: policy?.leadDays ?? null,
        supplierId: policy?.supplierId ?? null,
        defaultLocationId: policy?.defaultLocationId ?? null,
        orderMultiple: (values.order_multiple ?? null) as Qty4 | null,
        variantId,
        warehouseId: shop(),
      });
    }
    const opening = values.opening_stock;
    if (opening === undefined || opening === null) return;
    if (card !== null)
      refuse(
        "WRONG_STATUS",
        "Açılış stoğu yalnız yeni üründe yazılır; var olan ürünü Sayım'la düzeltin.",
        { field: "opening_stock" }
      );
    item.enter({
      product: id as ProductId,
      quantity: opening as Qty4,
      source: openingSource(id),
    });
  };

  const policyOf = (variant: string) =>
    read.one<{
      critical: number | null;
      multiple: number | null;
      shelf: string | null;
    }>(
      `SELECT i.min_qty AS critical, i.order_multiple AS multiple, l.code AS shelf
        FROM stock_item_policy i LEFT JOIN stock_location l ON l.id = i.default_location_id
        WHERE i.variant_id = ? AND i.warehouse_id = ? AND i.deleted_at IS NULL`,
      variant,
      shop()
    );

  const idsWhere = (sql: string, ...params: string[]): readonly ProductId[] =>
    read.all<{ id: ProductId }>(sql, ...params).map(({ id }) => id);
  const TRACKED: Readonly<Record<string, string>> = {
    none: "p.tracking = 'none'",
    lot: "p.tracking = 'lot'",
    box: "(p.tracking = 'serial' AND p.expiry_kind <> 'none')",
    serial: "(p.tracking = 'serial' AND p.expiry_kind = 'none')",
  };
  /** The cards the engine's own filters leave; null when none of them is on. */
  const filtered = (
    filters: Readonly<Record<string, unknown>>
  ): readonly ProductId[] | null => {
    const parts: (readonly ProductId[])[] = [];
    if (filters.critical === true) parts.push(item.belowCritical());
    const tracking = (filters.tracking ?? []) as readonly string[];
    if (tracking.length > 0)
      parts.push(
        idsWhere(
          `SELECT p.id AS id FROM product_product p WHERE p.deleted_at IS NULL AND (${tracking
            .map((name) => TRACKED[name] as string)
            .join(" OR ")})`
        )
      );
    const gold = (filters.gold ?? []) as readonly string[];
    if (gold.length > 0)
      parts.push(
        idsWhere(
          `SELECT p.id AS id FROM product_product p WHERE p.deleted_at IS NULL
            AND json_extract(p.custom_json, '$.gold') IN (${gold.map(() => "?").join(", ")})`,
          ...gold
        )
      );
    return parts.length === 0
      ? null
      : parts.reduce((kept, next) => {
          const allowed = new Set(next);
          return kept.filter((id) => allowed.has(id));
        });
  };

  const products = productRecord(data, product, {
    kinds: ["stock"],
    codePrefix: "U",
    priceIncludesVat: true,
    onHand: item.onHand,
    extra: {
      read: (card) => {
        const variant = card.variants[0] as ProductDetail["variants"][number];
        const policy = policyOf(variant.id);
        const critical = policy?.critical ?? null;
        return {
          tracking: trackingOf(card),
          exemption: card.exemptionCode,
          // A card that does not say yet has the question open: it is asked when it is saved.
          expiry_kind:
            card.tracking === "lot" && card.expiryKind !== "none"
              ? card.expiryKind
              : null,
          origin: customOf(card).origin ?? null,
          scale_plu: variant.scalePlu,
          net_weight: card.weightGrams,
          ...Object.fromEntries(
            GOLD_FIELDS.map((field) => [field, customOf(card)[field] ?? null])
          ),
          ...Object.fromEntries(
            PRODUCT_FLAGS.map((flag) => [
              flag.value,
              card.flags.includes(flag.value),
            ])
          ),
          critical,
          order_multiple: policy?.multiple ?? null,
          shelf: policy?.shelf ?? null,
          controlled_from: null,
          controlled_since: controlledSince(card.id),
          equivalent_group: equivalentOf(card),
          opening_stock: null,
          is_critical: critical !== null && stock.onHand(variant.id) < critical,
        };
      },
      input: withFields,
      save: saveCard,
      undoInsert: (id) => {
        stock.reverse(openingSource(id));
      },
      filter: filtered,
    },
  }) as unknown as RecordService;

  // A paper keeps the name of what it lists: such a product is closed to sale, not removed.
  registry.productListeners.push((event) => {
    if (event.type !== "product.product.removing") return;
    for (const id of event.variantIds) {
      const used = PAPERS.find(
        ({ sql }) => read.one(`${sql} LIMIT 1`, id) !== undefined
      );
      if (used !== undefined)
        event.refuse(
          `Ürün silinemez: ${used.name} içinde geçiyor. Satışa kapatın.`
        );
      for (const name of NOTES) {
        const notes = world.store(name);
        for (const note of notes.list({
          where: "variant_id = ?",
          params: [id],
        }))
          notes.remove(note.id, note.version);
      }
    }
  });

  // --- Grup -------------------------------------------------------------------------------
  const groupRow = (group: ReturnType<typeof product.groups.list>[number]) => ({
    id: group.id as string,
    version: group.version,
    created_at: "",
    updated_at: "",
    deleted_at: null,
    name: group.name,
    parent: group.parentId,
    vat_rate: group.vatRate,
    exemption: group.exemptionCode,
    vat: inherited(group.id),
    product_count: group.productCount,
  });
  const groups: RecordService = {
    list: ({ limit, offset, search }) => {
      const wanted = search.toLocaleLowerCase("tr-TR");
      const rows = product.groups
        .list()
        .filter(({ name }) => name.toLocaleLowerCase("tr-TR").includes(wanted))
        .map(groupRow);
      return { rows: rows.slice(offset, offset + limit), total: rows.length };
    },
    get: (id) => {
      const group = product.groups.list().find((each) => each.id === id);
      return group === undefined ? null : groupRow(group);
    },
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const vatRate = (value("vat_rate") ?? null) as Pct2 | null;
      return product.groups.save({
        id: id as GroupId | null,
        ...(version === null ? {} : { version }),
        name: value("name") as string,
        parentId: (value("parent") ?? null) as GroupId | null,
        vatRate,
        exemptionCode:
          vatRate === 0
            ? ((value("exemption") ?? null) as string | null)
            : null,
      });
    },
    remove: ({ id }, previous) => {
      if ((previous.product_count as number) > 0)
        refuse(
          "WRONG_STATUS",
          "Bu grupta ürün var. Önce ürünleri başka bir gruba taşıyın."
        );
      product.groups.remove(id as GroupId);
    },
  };

  // --- Tartı etiketi ----------------------------------------------------------------------
  const ruleRow = (
    rule: ReturnType<typeof product.barcodes.rules.list>[number]
  ) => ({
    id: rule.id as string,
    version: rule.version,
    created_at: "",
    updated_at: "",
    deleted_at: null,
    name: rule.name,
    prefix: rule.prefix,
    measure: rule.measure,
    item_digits: rule.itemDigits,
    value_digits: rule.valueDigits,
    decimals: rule.decimals,
  });
  const rules: RecordService = {
    list: ({ limit, offset }) => {
      const rows = product.barcodes.rules.list().map(ruleRow);
      return { rows: rows.slice(offset, offset + limit), total: rows.length };
    },
    get: (id) => {
      const rule = product.barcodes.rules.list().find((each) => each.id === id);
      return rule === undefined ? null : ruleRow(rule);
    },
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      return product.barcodes.rules.save({
        id: id as never,
        ...(version === null ? {} : { version }),
        name: value("name") as string,
        prefix: value("prefix") as string,
        measure: value("measure") as "weight" | "price",
        itemDigits: value("item_digits") as number,
        valueDigits: value("value_digits") as number,
        decimals: value("decimals") as number,
      });
    },
    remove: ({ id, version }) => {
      product.barcodes.rules.remove(id as never, version);
    },
  };

  // --- Hızlı tuş --------------------------------------------------------------------------
  const KEY_FROM = `retail_quick_key k LEFT JOIN product_variant v ON v.id = k.variant_id
    LEFT JOIN product_product p ON p.id = v.product_id`;
  const KEY_SELECT = `k.id, k.version, k.created_at, k.updated_at, k.deleted_at, k.page, k.position,
    p.id AS product, NULLIF(k.label, '') AS label, p.name AS product_name`;
  const quickKeys: RecordService = {
    list: ({ limit, offset, search }) =>
      readPage(data.db, {
        select: KEY_SELECT,
        from: KEY_FROM,
        where: allOf([
          { sql: "k.deleted_at IS NULL", params: [] },
          searchClause("p.search", search),
        ]),
        orderBy: "k.page, k.position",
        offset,
        limit,
      }),
    get: (id) =>
      read.one(
        `SELECT ${KEY_SELECT} FROM ${KEY_FROM} WHERE k.id = ? AND k.deleted_at IS NULL`,
        id
      ) ?? null,
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const page = value("page") as number;
      const position = value("position") as number;
      const taken = keyStore.list({
        where: "page = ? AND position = ?",
        params: [page, position],
      })[0];
      if (taken !== undefined && taken.id !== id)
        refuse("CONFLICT", "Bu sırada başka bir tuş var.", {
          field: "position",
        });
      const row = {
        page,
        position,
        variant_id: world.variantOf(value("product") as string).variantId,
        label: textOf(value("label")).trim(),
      };
      return id === null
        ? keyStore.insert(row).id
        : keyStore.update(id, version as number, row).id;
    },
    remove: ({ id, version }) => {
      keyStore.remove(id, version);
    },
  };

  // --- İşlemler ---------------------------------------------------------------------------
  const cardOf = (id: string): ProductDetail =>
    product.products.get(id as ProductId) ??
    refuse("NOT_FOUND", "Ürün bulunamadı.");
  const barcodesOf = (id: string) => {
    const card = cardOf(id);
    return card.barcodes.map((barcode) => {
      const unit = card.units.find(({ unitId }) => unitId === barcode.unitId);
      return {
        code: barcode.code,
        unit:
          unit === undefined
            ? null
            : (
                read.one(
                  "SELECT name FROM product_unit WHERE id = ?",
                  unit.unitId
                ) as { name: string }
              ).name,
        factor: unit?.factor ?? 10_000,
        /** The carton on the card, for a supplier's line sold by it. */
        productUnit: unit?.id ?? null,
      };
    });
  };
  /** The carton's unit on the card: one unit has one multiplier. */
  const withCarton = (
    card: ProductDetail,
    unitId: ReturnType<typeof systemUnitId>,
    factor: Qty4
  ): NonNullable<ProductInput["units"]> => {
    const kept = card.units.find((unit) => unit.unitId === unitId);
    if (kept !== undefined && kept.factor !== factor)
      refuse(
        "CONFLICT",
        `Bu ürünün o biriminde ${String(kept.factor / 10_000)} ${world.variantOf(card.id).unit} yazılı. Başka bir birim seçin.`,
        { field: "factor" }
      );
    return kept === undefined
      ? [...card.units, { unitId, factor }]
      : card.units;
  };
  const inGroup = (group: string | undefined): GroupId =>
    (group as GroupId | undefined) ??
    product.groups.list().find(({ name }) => name === OTHER_GROUP)?.id ??
    product.groups.save({ id: null, parentId: null, name: OTHER_GROUP });

  registry.sources.push({
    module: "catalog",
    find: (text, limit) =>
      product.variants
        .pick(text, limit)
        .map((row) => hit("product", row.productId, row.name, row.code)),
  });

  return {
    ...record(PRODUCT as never, products),
    ...record(PRODUCT_GROUP as never, groups),
    ...record(BARCODE_RULE as never, rules),
    ...record(QUICK_KEY as never, quickKeys),
    ...operationTable(operations, "catalog", {
      "catalog.scan.resolve": operation({
        input: z.object({ code: z.string().max(400) }),
        run: ({ code }) => {
          const found = scan(code);
          if (found === null) return null;
          const list = prices.listPrice(found.variant);
          return {
            ...found,
            salePrice: list.price,
            onHand: stock.onHand(found.variant.variantId),
          };
        },
      }),
      "catalog.product.quickCreate": operation({
        input: z.object({
          barcode: z.string().trim().min(1, "Barkodu okutun.").max(64),
          name: z.string().trim().min(1, "Ürünün adını yazın.").max(200),
          sale_price: IN.price,
          group: IN.id.optional(),
        }),
        undo: "Yeni ürün",
        run: ({ group, ...values }) => {
          const id = products.save(
            {
              id: null,
              version: null,
              values: {
                ...values,
                group: inGroup(group),
                unit: "adet",
                tracking: "none",
              },
            },
            null
          );
          return world.variantOf(id);
        },
      }),
      "catalog.product.barcodes": operation({
        input: z.object({ product: IN.id }),
        run: ({ product: id }) => barcodesOf(id),
      }),
      "catalog.product.addBarcode": operation({
        input: z.object({
          product: IN.id,
          code: z.string().trim().min(1, "Barkodu okutun ya da yazın.").max(64),
          unit: z.enum(CARTON_UNITS).nullable().default(null),
          factor: IN.quantity.default(10_000),
        }),
        undo: "Barkod eklendi",
        run: ({ code, factor, product: id, unit }) => {
          const card = cardOf(id);
          if (unit !== null && factor <= 10_000)
            refuse("INVALID", "Kolinin içindeki adet birden çok olmalı.", {
              field: "factor",
            });
          const unitId = unit === null ? null : systemUnitId(unit);
          product.products.save({
            ...card,
            units:
              unitId === null
                ? card.units
                : withCarton(card, unitId, factor as Qty4),
            barcodes: [
              ...card.barcodes,
              {
                code,
                unitId,
                variantKey: (card.variants[0] as { key: string }).key,
              },
            ],
          });
          return barcodesOf(id);
        },
      }),
      "catalog.product.removeBarcode": operation({
        input: z.object({ product: IN.id, code: z.string().min(1) }),
        undo: "Barkod silindi",
        run: ({ code, product: id }) => {
          const card = cardOf(id);
          product.products.save({
            ...card,
            barcodes: card.barcodes.filter((each) => each.code !== code),
          });
          return barcodesOf(id);
        },
      }),
      "catalog.equivalents": operation({
        input: z.object({ product: IN.id }),
        run: ({ product: id }) => {
          const code = equivalentOf(cardOf(id));
          if (code === null) return [];
          return product.codes
            .find(code, { kind: EQUIVALENT })
            .filter(({ productId }) => productId !== id)
            .map(({ productId }) => {
              const head = world.variantOf(productId);
              return {
                ...head,
                salePrice: prices.listPrice(head).price,
                onHand: stock.onHand(head.variantId),
              };
            });
        },
      }),
    }),
  };
};

export { catalogModule };
