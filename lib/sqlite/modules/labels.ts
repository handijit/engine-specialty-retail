import { LABEL } from "@handijitcom/engine-specialty-retail";
import type { ProductDetail } from "@handijitcom/domain-product";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  allOf,
  inClause,
  operation,
  operationTable,
  readPage,
  searchClause,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { IN, refuse } from "../kit";
import type { Labels } from "../labels";
import { USAGE_LINES } from "../usages";
import type { RetailWorld, StoredRow } from "../world";

/** The most labels printed in one go. */
const MAX_ROWS = 2_000;

/** A semicolon file as Turkish Excel and the scales' own programs read it. */
const csvOf = (rows: readonly (readonly string[])[]): string =>
  `\uFEFF${rows
    .map((row) =>
      row
        .map((cell) =>
          /[";\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell
        )
        .join(";")
    )
    .join("\r\n")}\r\n`;

/** `labels`: the queue, the printed labels and the scale's product list. */
const labelsModule = (
  world: RetailWorld,
  { labels }: { readonly labels: Labels }
): OperationTable => {
  const { data, operations, read, record, registry } = world;
  const { queue } = labels;

  const priceOf = (
    card: { readonly variants: readonly { salePrice?: number | null }[] } | null
  ): number | null => card?.variants[0]?.salePrice ?? null;
  registry.productListeners.push((event) => {
    if (event.type === "product.product.saving" && event.before !== null) {
      const [variant] = (event.before as ProductDetail).variants;
      labels.priceChanged({
        variantId: (variant as { id: string }).id,
        before: priceOf(event.before),
        after: priceOf(event.input as never),
      });
    }
    if (event.type === "product.variant.priced") labels.priceChanged(event);
    if (event.type === "product.product.removed")
      for (const id of event.variantIds) labels.forget("variant_id", id);
    if (event.type === "product.variant.saved" && event.isNew) {
      const { salePrice } = world.headOf(event.variantId);
      if (salePrice !== null)
        labels.enqueue({
          variantId: event.variantId,
          kind: "shelf",
          reason: "new_product",
          newPrice: salePrice,
        });
    }
  });
  registry.priceListeners.push(labels.priceChanged);
  registry.undoListeners.push(labels.mergeWaiting);

  const FROM = `retail_label_queue q LEFT JOIN product_variant v ON v.id = q.variant_id
    LEFT JOIN product_product p ON p.id = v.product_id LEFT JOIN retail_unit u ON u.id = q.unit_id`;
  const SELECT = `q.id, q.version, q.created_at, q.updated_at, q.deleted_at,
    p.id AS product, p.name AS product_name, COALESCE(u.code, p.code) AS product_code, q.kind, q.reason,
    q.old_price, q.new_price, q.changed_on, q.copies, q.printed_at IS NOT NULL AS is_printed`;
  const rowOf = (row: StoredRow): StoredRow => ({
    ...row,
    is_printed: row.is_printed === 1,
  });
  const waiting: RecordService = {
    list: ({ filters, limit, offset, search, sort }) => {
      const page = readPage<StoredRow>(data.db, {
        select: SELECT,
        from: FROM,
        where: allOf([
          { sql: "q.deleted_at IS NULL", params: [] },
          searchClause("p.search", search),
          inClause("q.kind", filters.kind),
          ...(typeof filters.printed === "boolean"
            ? [
                {
                  sql: `q.printed_at IS ${filters.printed ? "NOT " : ""}NULL`,
                  params: [],
                },
              ]
            : []),
        ]),
        orderBy: `q.changed_on ${sort.direction === "asc" ? "ASC" : "DESC"}, q.id DESC`,
        offset,
        limit,
      });
      return { rows: page.rows.map(rowOf), total: page.total };
    },
    get: (id) => {
      const row = read.one<StoredRow>(
        `SELECT ${SELECT} FROM ${FROM} WHERE q.id = ? AND q.deleted_at IS NULL`,
        id
      );
      return row === undefined ? null : rowOf(row);
    },
    save: ({ id, values, version }, previous) =>
      previous === null
        ? refuse("INVALID", "Etiketi ürünün üstünden sıraya ekleyin.")
        : queue.update(id as string, version as number, {
            copies: values.copies ?? previous.copies,
          }).id,
    remove: ({ id, version }) => {
      queue.remove(id, version);
    },
  };

  return {
    ...record(LABEL as never, waiting),
    ...operationTable(operations, "labels", {
      "labels.enqueue": operation({
        input: z
          .object({
            products: z.array(IN.id).max(MAX_ROWS).default([]),
            units: z.array(IN.id).max(MAX_ROWS).default([]),
            copies: z.number().int().min(1).max(999).default(1),
          })
          .refine(({ products, units }) => products.length + units.length > 0, {
            message: "Etiketi basılacak ürünü seçin.",
          }),
        undo: "Etiket sırası",
        run: ({ copies, products, units }) => {
          const asked = products.map((id) => {
            const { salePrice, variantId } = world.variantOf(id);
            return labels.enqueue({
              variantId,
              kind: "shelf",
              reason: "manual",
              newPrice: salePrice,
              copies,
            });
          });
          for (const id of units) {
            const { variant_id } = world
              .store<StoredRow & { readonly variant_id: string }>("unit")
              .require(id);
            asked.push(
              labels.enqueue({
                variantId: variant_id,
                kind: "unit",
                reason: "manual",
                newPrice: null,
                unitId: id,
                copies,
              })
            );
          }
          return { added: asked.length, labels: asked };
        },
      }),
      "labels.print": operation({
        input: z.object({
          /** Default: every label that waits. */
          ids: z.array(IN.id).max(MAX_ROWS).default([]),
        }),
        undo: "Etiketler basıldı",
        run: ({ ids }) => {
          const rows =
            ids.length > 0
              ? ids.map((id) => queue.require(id))
              : queue.list({ where: "printed_at IS NULL", limit: MAX_ROWS });
          if (rows.length === 0) refuse("NOT_FOUND", "Basılacak etiket yok.");
          const sheets = labels.draw(rows);
          labels.markPrinted(rows);
          return {
            printed: rows.reduce((sum, { copies }) => sum + copies, 0),
            sheets,
          };
        },
      }),
      "labels.usage": operation({
        input: z.object({
          usages: z
            .array(z.object({ type: z.enum(USAGE_LINES), line: IN.id }))
            .min(1, "Etiketi basılacak ilacı seçin.")
            .max(50),
        }),
        run: ({ usages }) => ({ sheets: labels.drawUsage(usages) }),
      }),
      "labels.discard": operation({
        input: z.object({ ids: z.array(IN.id).min(1).max(MAX_ROWS) }),
        undo: "Etiketler sıradan çıkarıldı",
        run: ({ ids }) => {
          for (const id of ids) queue.remove(id, queue.require(id).version);
          return { removed: ids.length };
        },
      }),
      "labels.clear": operation({
        input: IN.noInput,
        undo: "Etiket sırası boşaltıldı",
        run: () => {
          const rows = queue.list({ where: "printed_at IS NULL" });
          for (const { id, version } of rows) queue.remove(id, version);
          return { removed: rows.length };
        },
      }),
      "labels.scale.export": operation({
        input: IN.noInput,
        run: () => {
          const rows = read.all<{
            plu: number;
            name: string;
            price: number | null;
            unit: string;
            code: string;
          }>(
            `SELECT v.scale_plu AS plu, p.name AS name, v.sale_price AS price, u.symbol AS unit,
                p.code AS code FROM product_variant v JOIN product_product p ON p.id = v.product_id
              JOIN product_unit u ON u.id = p.base_unit_id
              WHERE v.scale_plu IS NOT NULL AND v.deleted_at IS NULL AND p.deleted_at IS NULL
                AND p.status = 'active' ORDER BY v.scale_plu`
          );
          if (rows.length === 0)
            refuse(
              "NOT_FOUND",
              "Tartı ürünü yok. Ürünün sayfasında tartı numarası verin."
            );
          return {
            fileName: `terazi-urunleri-${world.clock.today()}.csv`,
            text: csvOf([
              ["PLU", "Ürün", "Fiyat", "Birim", "Kod"],
              ...rows.map(({ code, name, plu, price, unit }) => [
                String(plu),
                name,
                price === null
                  ? ""
                  : (price / 10_000).toFixed(2).replace(".", ","),
                unit,
                code,
              ]),
            ]),
          };
        },
      }),
    }),
  };
};

export { csvOf, labelsModule };
