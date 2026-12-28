import {
  OUTPUT,
  PURCHASE_ORDER,
  SHORTAGE,
  SUPPLIER_TERM,
} from "@handijitcom/engine-specialty-retail";
import type {
  CommercialDocument,
  DocumentProgress,
  DocumentSummary,
} from "@handijitcom/domain-commercial-document";
import { documentRecordService } from "@handijitcom/domain-commercial-document/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  allOf,
  fieldOf,
  inClause,
  operation,
  operationTable,
  readPage,
  searchClause,
  textOf,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { sheetOutput } from "../documents";
import { said } from "../goods";
import { IN, inGroups, marks, refuse } from "../kit";
import { netCost } from "../prices";
import {
  isUnpriced,
  KNOWN_TOTAL,
  knownBreakdown,
  purchaseVat,
} from "../purchase";
import type { Purchases } from "../purchase";
import { withColumns } from "@handijitcom/engine-kit/sqlite";
import { documentColumns } from "../sale-list";
import { hit } from "../world";
import type { RetailWorld, StoredRow, VariantHead } from "../world";
import { csvOf } from "./labels";

const ONE = 10_000;
const DAY = 86_400_000;

type TermRow = StoredRow & {
  readonly supplier_contact_id: string;
  readonly variant_id: string;
  readonly list_price: number;
  readonly discount_pct2: number;
  readonly bonus_base_qty: number | null;
  readonly bonus_qty: number | null;
};
type NoteRow = StoredRow & {
  readonly variant_id: string;
  readonly status: "open" | "ordered" | "closed";
};

const netOf = (
  row: Pick<
    TermRow,
    "list_price" | "discount_pct2" | "bonus_base_qty" | "bonus_qty"
  >
): number =>
  netCost({
    listPrice: row.list_price,
    discount: row.discount_pct2,
    bonusBase: row.bonus_base_qty,
    bonus: row.bonus_qty,
  });

/** `replenish`: the suppliers' terms, the notes at the counter, the suggestion and the orders. */
const replenishModule = (
  world: RetailWorld,
  { purchases }: { readonly purchases: Purchases }
): OperationTable => {
  const { clock, data, documents, operations, read, record, registry } = world;
  const terms = world.store<TermRow>("supplier_term");
  const notes = world.store<NoteRow>("shortage_note");

  // --- Alış koşulu ------------------------------------------------------------------------
  const TERM_FROM = `retail_supplier_term t LEFT JOIN party_contact c ON c.id = t.supplier_contact_id
    LEFT JOIN product_variant v ON v.id = t.variant_id LEFT JOIN product_product p ON p.id = v.product_id`;
  const TERM_SELECT = `t.*, c.name AS supplier_name, p.name AS product_name, p.id AS product`;
  type TermJoined = TermRow & {
    readonly supplier_name: string;
    readonly product_name: string;
    readonly product: string;
  };
  const termRow = (row: TermJoined) => ({
    id: row.id,
    version: row.version,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
    supplier: row.supplier_contact_id,
    product: row.product,
    list_price: row.list_price,
    discount: row.discount_pct2,
    bonus_base: row.bonus_base_qty,
    bonus: row.bonus_qty,
    due_days: row.due_days,
    valid_from: row.valid_from,
    valid_to: row.valid_to,
    supplier_name: row.supplier_name,
    product_name: row.product_name,
    net_cost: netOf(row),
  });
  const termService: RecordService = {
    list: ({ filters, limit, offset, search, sort }) => {
      const page = readPage<TermJoined>(data.db, {
        select: TERM_SELECT,
        from: TERM_FROM,
        where: allOf([
          { sql: "t.deleted_at IS NULL", params: [] },
          searchClause("(c.search || ' ' || p.search)", search),
          inClause("t.supplier_contact_id", filters.supplier),
          inClause("p.id", filters.product),
        ]),
        orderBy: `t.valid_from ${sort.direction === "asc" ? "ASC" : "DESC"}, p.name_sort, t.id`,
        offset,
        limit,
      });
      return { rows: page.rows.map(termRow), total: page.total };
    },
    get: (id) => {
      const row = read.one<TermJoined>(
        `SELECT ${TERM_SELECT} FROM ${TERM_FROM} WHERE t.id = ? AND t.deleted_at IS NULL`,
        id
      );
      return row === undefined ? null : termRow(row);
    },
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const row = {
        supplier_contact_id: value("supplier"),
        variant_id: world.variantOf(value("product") as string).variantId,
        list_price: value("list_price"),
        discount_pct2: value("discount"),
        bonus_base_qty: value("bonus_base") ?? null,
        bonus_qty: value("bonus") ?? null,
        due_days: value("due_days"),
        valid_from: value("valid_from"),
        valid_to: value("valid_to") ?? null,
      };
      const twin = terms.list({
        where: "supplier_contact_id = ? AND variant_id = ? AND valid_from = ?",
        params: [
          row.supplier_contact_id as string,
          row.variant_id,
          row.valid_from as string,
        ],
      })[0];
      if (twin !== undefined && twin.id !== id)
        refuse(
          "CONFLICT",
          "Bu tedarikçinin bu ürün için aynı gün başlayan koşulu var.",
          { field: "valid_from" }
        );
      return id === null
        ? terms.insert(row).id
        : terms.update(id, version as number, row).id;
    },
    remove: ({ id, version }) => {
      terms.remove(id, version);
    },
  };

  // --- Eksik notu -------------------------------------------------------------------------
  const NOTE_FROM = `retail_shortage_note n LEFT JOIN product_variant v ON v.id = n.variant_id
    LEFT JOIN product_product p ON p.id = v.product_id`;
  const NOTE_SELECT = `n.id, n.version, n.created_at, n.updated_at, n.deleted_at, p.id AS product,
    p.name AS product_name, n.qty AS quantity, NULLIF(n.note, '') AS note, n.status`;
  const noteService: RecordService = {
    list: ({ filters, limit, offset, search, sort }) =>
      readPage(data.db, {
        select: NOTE_SELECT,
        from: NOTE_FROM,
        where: allOf([
          { sql: "n.deleted_at IS NULL", params: [] },
          searchClause("p.search", search),
          inClause("n.status", filters.status),
        ]),
        orderBy: `n.status ${sort.direction === "asc" ? "ASC" : "DESC"}, n.created_at DESC`,
        offset,
        limit,
      }),
    get: (id) =>
      read.one(
        `SELECT ${NOTE_SELECT} FROM ${NOTE_FROM} WHERE n.id = ? AND n.deleted_at IS NULL`,
        id
      ) ?? null,
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const row = {
        variant_id: world.variantOf(value("product") as string).variantId,
        qty: value("quantity"),
        note: textOf(value("note")).trim(),
      };
      return id === null
        ? notes.insert(row).id
        : notes.update(id, version as number, row).id;
    },
    remove: ({ id, version }) => {
      notes.remove(id, version);
    },
  };

  // --- Sipariş ----------------------------------------------------------------------------
  /** A final order always says how far its lines were carried on. */
  const orderStatus = ({ progress, status }: DocumentSummary): string =>
    status === "closed"
      ? "completed"
      : status === "final" && (progress as DocumentProgress).delivered > 0
        ? "partial"
        : status;
  const plainOrders = documentRecordService(documents, {
    types: ["purchase_order"],
    row: (document) => ({
      status: orderStatus(document),
      supplier: (
        read.one(
          "SELECT contact_id AS id FROM party_account WHERE id = ?",
          document.accountId as string
        ) as { id: string }
      ).id,
      delivery_date: document.deliveryDate,
      ...(read.one(
        `SELECT ${KNOWN_TOTAL} FROM commercialdocument_document d WHERE d.id = ?`,
        document.id
      ) as { payable: number | null; unpriced: number }),
    }),
    filters: {
      stands: (row, wanted) =>
        (wanted as readonly unknown[]).includes(row.status),
    },
    header: { date: "date", note: "note", delivery_date: "deliveryDate" },
  }) as unknown as RecordService;
  const allOrders = withColumns(plainOrders, documentColumns(world));
  /** What the documents call where an order stands; what came in part is a final one to them. */
  const STATES: Readonly<Record<string, string>> = {
    completed: "closed",
    partial: "final",
  };
  /** Only given orders and those come in part are told apart by their rows; the documents find the rest. */
  const orderService: RecordService = {
    ...allOrders,
    list: ({ filters: { status, ...filters }, ...query }) => {
      const wanted = Array.isArray(status) ? (status as string[]) : [];
      return allOrders.list({
        ...query,
        filters: {
          ...filters,
          ...(wanted.length === 0
            ? {}
            : {
                status: [
                  ...new Set(wanted.map((each) => STATES[each] ?? each)),
                ],
              }),
          ...(wanted.includes("final") === wanted.includes("partial")
            ? {}
            : { stands: wanted }),
        },
      });
    },
  };
  const partyName = (document: CommercialDocument): string =>
    (document.party as { name: string }).name;
  const orderOf = (id: string): CommercialDocument => {
    const document = documents.get(id);
    return document?.type === "purchase_order"
      ? document
      : refuse("NOT_FOUND", "Sipariş bulunamadı.");
  };
  const orderLines = (id: string) => {
    const document = orderOf(id);
    const isCancelled = document.cancelledAt !== null;
    const left = new Map(
      document.status === "draft" || isCancelled
        ? []
        : documents
            .remaining(id, "purchase_invoice")
            .map((line) => [line.lineId, line.remaining as number])
    );
    return document.lines.map((line) => ({
      line: line.id,
      product: world.headOf((line.item as { id: string }).id).productId,
      code: line.itemCode,
      name: line.description,
      unit: world.headOf((line.item as { id: string }).id).unit,
      quantity: line.quantity,
      // Nothing is on its way of an order that was called off.
      waiting: isCancelled ? 0 : (left.get(line.id) ?? line.quantity),
      unitPrice: isUnpriced(line) ? null : line.unitPrice,
      amount: isUnpriced(line) ? null : line.baseAmount,
    }));
  };

  world.outputs.register(
    sheetOutput(
      {
        key: "replenish.order",
        output: OUTPUT.purchaseOrder,
        heading: "SİPARİŞ EDİLEN ÜRÜNLER",
        boxes: [
          { label: "Tedarikçi", value: "facts.supplier" },
          { label: "Sipariş tarihi", value: "facts.date | day" },
          { label: "Teslim tarihi", value: "facts.delivery | day" },
        ],
        cells: [
          { label: "Kod", value: "line.code" },
          { label: "Ürün", value: "line.name" },
          { label: "Miktar", value: "line.quantity", isNumber: true },
          {
            label: "Birim fiyat",
            value: 'line.unitPrice | price:"TRY"',
            isNumber: true,
          },
          { label: "Tutar", value: "line.amount | money", isNumber: true },
        ],
        totals: "breakdown",
      },
      {
        frozen: (id) => orderOf(id).status !== "draft",
        live: (id) => {
          const { number, status } = orderOf(id);
          return status === "cancelled"
            ? { document: { subtitle: `${number as string} · İPTAL` } }
            : {};
        },
        read: (id) => {
          const document = orderOf(id);
          return {
            no: document.number ?? "TASLAK",
            facts: {
              supplier: partyName(document),
              date: document.date,
              delivery: document.deliveryDate,
              ...knownBreakdown(document),
              note: document.note,
            },
            lines: orderLines(id).map((line) => ({
              code: line.code,
              name: line.name,
              quantity: said(line.quantity, line.unit),
              unitPrice: line.unitPrice,
              amount: line.amount,
            })),
          };
        },
      }
    )
  );

  // --- Öneri ------------------------------------------------------------------------------
  /** What is on the way, by product: what the orders still wait for, read at once and not order by order. */
  const onOrder = (): Map<string, number> =>
    new Map(
      read
        .all<{ variant: string; waiting: number }>(
          `SELECT l.item_id AS variant, SUM(CASE d.status WHEN 'draft' THEN l.quantity
            ELSE MAX(l.quantity - COALESCE(g.delivered_quantity, 0), 0) END) AS waiting
            FROM commercialdocument_document d
            JOIN commercialdocument_line l ON l.document_id = d.id AND l.deleted_at IS NULL
            LEFT JOIN commercialdocument_line_progress g ON g.line_id = l.id
            WHERE d.type = 'purchase_order' AND d.status IN ('draft', 'final') AND d.deleted_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM commercialdocument_event e
                WHERE e.document_id = d.id AND e.kind IN ('cancelled', 'rejected'))
              AND COALESCE((SELECT e.kind FROM commercialdocument_event e
                WHERE e.document_id = d.id AND e.kind IN ('closed', 'reopened')
                ORDER BY e.created_at DESC, e.id DESC LIMIT 1), '') <> 'closed'
            GROUP BY l.item_id`
        )
        .map(({ variant, waiting }) => [variant, waiting])
    );
  type Candidate = {
    readonly variant: string;
    readonly product: string;
    readonly code: string;
    readonly name: string;
    readonly unit: string;
    readonly purchase: number | null;
    readonly onHand: number;
    readonly critical: number | null;
    readonly most: number | null;
    readonly multiple: number | null;
    readonly sold: number;
    readonly noted: number | null;
    readonly supplier: string | null;
  };
  const candidates = (since: string, groups: readonly string[]): Candidate[] =>
    read.all<Candidate>(
      `SELECT v.id AS variant, p.id AS product, p.code AS code, p.name AS name, u.symbol AS unit,
          v.purchase_price AS purchase,  
          COALESCE((SELECT s.quantity FROM stock_summary s WHERE s.variant_id = v.id AND s.warehouse_id = ?), 0) AS onHand,
          y.min_qty AS critical, y.max_qty AS most, y.order_multiple AS multiple,
          COALESCE(d.issued, 0) AS sold,
          (SELECT SUM(n.qty) FROM retail_shortage_note n WHERE n.variant_id = v.id
            AND n.status = 'open' AND n.deleted_at IS NULL) AS noted,
          (SELECT a.contact_id FROM party_account a WHERE a.id = y.supplier_id) AS supplier
        FROM product_variant v JOIN product_product p ON p.id = v.product_id
        JOIN product_unit u ON u.id = p.base_unit_id
        LEFT JOIN (SELECT variant_id, SUM(issued) AS issued FROM stock_daily
          WHERE date > ? AND warehouse_id = ? GROUP BY variant_id) d ON d.variant_id = v.id
        LEFT JOIN stock_item_policy y ON y.variant_id = v.id AND y.warehouse_id = ? AND y.deleted_at IS NULL
        WHERE p.deleted_at IS NULL AND v.deleted_at IS NULL AND p.status = 'active'
          ${groups.length === 0 ? "" : `AND ${inGroups(groups)}`}
        ORDER BY p.name_sort, p.id`,
      world.shop(),
      since,
      world.shop(),
      world.shop(),
      ...groups
    );
  type Offer = {
    readonly supplier: string;
    readonly name: string;
    readonly price: number;
    readonly dueDays: number;
  };
  /** The cheapest supplier of each product by its term's net cost today. */
  const offersOf = (variants: readonly string[]): Map<string, Offer> => {
    const today = clock.today();
    const best = new Map<string, Offer>();
    if (variants.length === 0) return best;
    const wanted = new Set(variants);
    for (const row of read.all<
      TermRow & { readonly name: string; readonly due_days: number }
    >(
      `SELECT t.*, c.name AS name FROM retail_supplier_term t JOIN party_contact c ON c.id = t.supplier_contact_id
        WHERE t.deleted_at IS NULL AND c.deleted_at IS NULL AND t.valid_from <= ?
          AND (t.valid_to IS NULL OR t.valid_to >= ?)
          AND NOT EXISTS (SELECT 1 FROM retail_supplier_term n WHERE n.deleted_at IS NULL
            AND n.supplier_contact_id = t.supplier_contact_id AND n.variant_id = t.variant_id
            AND n.valid_from > t.valid_from AND n.valid_from <= ?)
        ORDER BY t.due_days DESC, t.id`,
      today,
      today,
      today
    )) {
      if (!wanted.has(row.variant_id)) continue;
      const price = netOf(row);
      const kept = best.get(row.variant_id);
      if (kept === undefined || price < kept.price)
        best.set(row.variant_id, {
          supplier: row.supplier_contact_id,
          name: row.name,
          price,
          dueDays: row.due_days,
        });
    }
    return best;
  };
  /** The supplier the product last came from. */
  const lastSuppliers = (variants: readonly string[]): Map<string, string> =>
    variants.length === 0
      ? new Map()
      : new Map(
          read
            .all<{ variant: string; supplier: string }>(
              `SELECT l.item_id AS variant, a.contact_id AS supplier, MAX(d.date) FROM commercialdocument_line l
                JOIN commercialdocument_document d ON d.id = l.document_id
                JOIN party_account a ON a.id = d.account_id
                WHERE d.type = 'purchase_invoice' AND d.status = 'final' AND d.deleted_at IS NULL
                  AND NOT EXISTS (SELECT 1 FROM commercialdocument_event e
                    WHERE e.document_id = d.id AND e.kind IN ('cancelled', 'rejected'))
                  AND l.deleted_at IS NULL AND l.item_id IN (${marks(variants)}) GROUP BY l.item_id`,
              ...variants
            )
            .map(({ supplier, variant }) => [variant, supplier])
        );
  const suggest = ({
    cover,
    groups,
    method,
    window,
  }: {
    readonly method: "critical" | "speed";
    readonly window: number;
    readonly cover: number;
    readonly groups: readonly string[];
  }) => {
    const since = new Date(Date.parse(clock.today()) - window * DAY)
      .toISOString()
      .slice(0, 10);
    const coming = onOrder();
    const needed = candidates(since, groups).flatMap((row) => {
      const waiting = coming.get(row.variant) ?? 0;
      const there = row.onHand + waiting;
      const critical = row.critical ?? 0;
      const target =
        method === "speed"
          ? Math.ceil((row.sold * cover) / window) + critical
          : row.critical !== null && there <= critical
            ? Math.max(row.most ?? critical, critical + ONE)
            : 0;
      // A note at the counter asks for its quantity whatever the numbers say.
      const need = Math.max(target - there, row.noted ?? 0);
      if (need <= 0) return [];
      const step = row.multiple ?? ONE;
      return [{ ...row, waiting, quantity: Math.ceil(need / step) * step }];
    });
    const variants = needed.map(({ variant }) => variant);
    const heads = world.headsOf(variants);
    const offers = offersOf(variants);
    const lasts = lastSuppliers(variants.slice(0, 5_000));
    const names = new Map(
      read
        .all<{ id: string; name: string }>("SELECT id, name FROM party_contact")
        .map(({ id, name }) => [id, name])
    );
    return needed.map((row) => {
      const offer = offers.get(row.variant);
      const supplier =
        offer?.supplier ?? row.supplier ?? lasts.get(row.variant) ?? null;
      return {
        product: row.product,
        code: row.code,
        name: row.name,
        unit: row.unit,
        onHand: row.onHand,
        onOrder: row.waiting,
        critical: row.critical,
        sold: row.sold,
        noted: row.noted ?? 0,
        quantity: row.quantity,
        supplier,
        supplierName:
          supplier === null ? null : (names.get(supplier) as string),
        dueDays: offer?.dueDays ?? null,
        unitPrice:
          offer?.price ??
          purchases.costOf(heads.get(row.variant) as VariantHead),
      };
    });
  };

  registry.sources.push({
    module: "replenish",
    find: (search, limit) =>
      orderService
        .list({
          search,
          filters: {},
          sort: { field: "date", direction: "desc" },
          offset: 0,
          limit,
        })
        .rows.map((row) =>
          hit(
            "purchase_order",
            row.id,
            (row.number as string | null) ?? "Taslak sipariş",
            row.party_name as string
          )
        ),
  });

  return {
    ...record(SUPPLIER_TERM as never, termService),
    ...record(SHORTAGE as never, noteService),
    ...record(PURCHASE_ORDER as never, orderService),
    ...operationTable(operations, "replenish", {
      "replenish.suggest": operation({
        input: z.object({
          method: z.enum(["critical", "speed"]).default("critical"),
          /** The days the speed is read from, and the days the order is to last. */
          window: z.number().int().min(1).max(365).default(30),
          cover: z.number().int().min(1).max(365).default(14),
          groups: z.array(IN.id).max(500).default([]),
        }),
        run: (input) => {
          const rows = suggest(input);
          return { total: rows.length, rows: rows.slice(0, 5_000) };
        },
      }),
      "replenish.createOrders": operation({
        input: z.object({
          date: IN.day.optional(),
          deliveryDate: IN.day.optional(),
          rows: z
            .array(
              z.object({
                product: IN.id,
                supplier: IN.id,
                quantity: IN.quantity,
                /** Null for goods without a price; left out, what they cost us. */
                unitPrice: IN.price.nullable().optional(),
              })
            )
            .min(1, "Sipariş edilecek ürün seçin.")
            .max(5_000),
        }),
        undo: "Sipariş oluşturuldu",
        run: ({ date, deliveryDate, rows }) => {
          const bySupplier = new Map<string, typeof rows>();
          for (const row of rows)
            bySupplier.set(row.supplier, [
              ...(bySupplier.get(row.supplier) ?? []),
              row,
            ]);
          const made = [...bySupplier.entries()].map(([supplier, own]) => {
            const document = documents.createDraft({
              type: "purchase_order",
              date: date ?? clock.today(),
              deliveryDate: deliveryDate ?? null,
              accountId: world.accountOf(supplier),
              lines: own.map(({ product, quantity, unitPrice }) => {
                const head = world.variantOf(product);
                return purchases.lineInput({
                  head,
                  quantity,
                  unitPrice:
                    unitPrice === undefined
                      ? purchases.costOf(head)
                      : unitPrice,
                  vatRate: purchaseVat(head),
                });
              }),
            });
            for (const { product } of own)
              for (const note of notes.list({
                where: "variant_id = ? AND status = 'open'",
                params: [world.variantOf(product).variantId],
              }))
                notes.update(note.id, note.version, {
                  status: "ordered",
                  document_id: document.id,
                });
            return document.id;
          });
          return { orders: made };
        },
      }),
      "replenish.order.lines": operation({
        input: z.object({ id: IN.id }),
        run: ({ id }) => orderLines(id),
      }),
      "replenish.order.saveLines": operation({
        input: z.object({
          id: IN.id,
          version: IN.version,
          rows: z
            .array(
              z.object({
                product: IN.id,
                quantity: IN.quantity,
                /** Null for goods without a price; left out, what they cost us. */
                unitPrice: IN.price.nullable().optional(),
              })
            )
            .min(1, "Siparişte en az bir ürün kalmalı.")
            .max(5_000),
        }),
        undo: "Sipariş satırları",
        run: ({ id, rows, version }) => {
          orderOf(id);
          documents.updateDraft(id, version, {
            lines: rows.map(({ product, quantity, unitPrice }) => {
              const head = world.variantOf(product);
              return purchases.lineInput({
                head,
                quantity,
                unitPrice:
                  unitPrice === undefined ? purchases.costOf(head) : unitPrice,
                vatRate: purchaseVat(head),
              });
            }),
          });
          return orderLines(id);
        },
      }),
      "replenish.order.finalize": operation({
        input: z.object({ id: IN.id, version: IN.version }),
        write: true,
        run: ({ id, version }) => {
          orderOf(id);
          documents.finalize(id, version);
          world.outputs.render({ output: OUTPUT.purchaseOrder, record: id });
          return orderService.get(id);
        },
      }),
      "replenish.order.cancel": operation({
        input: z.object({
          id: IN.id,
          reason: IN.why,
        }),
        write: true,
        run: ({ id, reason }) => {
          orderOf(id);
          documents.cancel(id, { reason, date: clock.today() });
          return orderService.get(id);
        },
      }),
      "replenish.shortage.close": operation({
        input: z.object({ id: IN.id, version: IN.version }),
        undo: "Eksik notu kapandı",
        run: ({ id, version }) => {
          notes.update(id, version, { status: "closed" });
          return noteService.get(id);
        },
      }),
      "replenish.export": operation({
        input: z.object({ id: IN.id }),
        run: ({ id }) => {
          const document = orderOf(id);
          const name = partyName(document);
          return {
            fileName: `siparis-${document.number ?? document.date}.csv`,
            text: csvOf([
              ["Barkod", "Kod", "Ürün", "Miktar", "Birim"],
              ...document.lines.map((line) => {
                const head = world.headOf((line.item as { id: string }).id);
                return [
                  head.barcode ?? "",
                  head.code,
                  head.name,
                  String(line.quantity / ONE).replace(".", ","),
                  head.unit,
                ];
              }),
            ]),
            supplier: name,
          };
        },
      }),
    }),
  };
};

export { replenishModule };
