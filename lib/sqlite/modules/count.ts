import {
  COUNT_SESSION,
  OUTPUT,
  SETTING,
} from "@handijitcom/engine-specialty-retail";
import type { MovementInput, WarehouseId } from "@handijitcom/domain-stock";
import type { Qty4 } from "@handijitcom/decimal";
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

import { createCounts } from "../count";
import { COUNT_SOURCE } from "../sources";
import type { CountLine, SessionRow } from "../count";
import { sheetOutput } from "../documents";
import { said as quantityText } from "../goods";
import type { GoodsMoves } from "../goods";
import { IN, marks, needWhole, refuse } from "../kit";
import type { Prices } from "../prices";
import type { Scan } from "../scan";
import { hit } from "../world";
import type { RetailWorld, StoredRow, VariantHead } from "../world";

const ONE = 10_000;

/** What a count's row in the file or at the scanner says. */
type Reading = {
  readonly head: VariantHead;
  readonly quantity: number;
  readonly unitId: string | null;
  readonly serialId: string | null;
  readonly lotId: string | null;
};

/** `count`: a session, what is read into it, the difference and its approval. */
const countModule = (
  world: RetailWorld,
  {
    goods,
    prices,
    scan,
  }: {
    readonly goods: GoodsMoves;
    readonly prices: Prices;
    readonly scan: Scan;
  }
): OperationTable => {
  const { data, operations, read, record, registry, settings, stock } = world;
  const counts = createCounts(world);
  const { sessions } = counts;
  const entries = world.store("count_entry");

  const SCOPE_NAME: Readonly<Record<string, string>> = {
    group: "product_group",
    list: "product_product",
  };
  const scopeNameOf = ({ scope_json, scope_kind }: SessionRow): string => {
    if (scope_kind === "all") return "Bütün ürünler";
    const ids = JSON.parse(scope_json) as string[];
    if (scope_kind === "list" && ids.length > 3)
      return `${String(ids.length)} ürün`;
    const names =
      scope_kind === "location"
        ? read.all<{ name: string }>(
            `SELECT code AS name FROM stock_location WHERE id IN (${marks(ids)})`,
            ...ids
          )
        : read.all<{ name: string }>(
            `SELECT name FROM ${SCOPE_NAME[scope_kind] as string} WHERE id IN (${marks(ids)}) ORDER BY name`,
            ...ids
          );
    const said = names.map(({ name }) => name).join(", ");
    return scope_kind === "location" ? `Raf ${said}` : said;
  };
  const rowOf = (
    row: SessionRow & { warehouse_name: string; counted: number }
  ) => ({
    id: row.id,
    version: row.version,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
    no: row.no,
    scope_kind: row.scope_kind,
    scope_name: scopeNameOf(row),
    warehouse_name: row.warehouse_name,
    mode: row.mode,
    status: row.status,
    counted: row.counted,
    opened_at: row.created_at,
    approved_at: row.approved_at,
    reason: row.reason === "" ? null : row.reason,
  });
  const FROM =
    "retail_count_session c LEFT JOIN stock_warehouse w ON w.id = c.warehouse_id";
  const SELECT = `c.*, w.name AS warehouse_name, (SELECT COUNT(*) FROM (SELECT 1 FROM retail_count_entry e
    WHERE e.session_id = c.id GROUP BY e.variant_id
      HAVING SUM(CASE WHEN e.reverses_id IS NULL THEN 1 ELSE -1 END) > 0)) AS counted`;
  type Joined = Parameters<typeof rowOf>[0];
  const service: RecordService = {
    list: ({ filters, limit, offset, search, sort }) => {
      const page = readPage<Joined>(data.db, {
        select: SELECT,
        from: FROM,
        where: allOf([
          { sql: "c.deleted_at IS NULL", params: [] },
          searchClause("LOWER(c.no)", search),
          inClause("c.status", filters.status),
        ]),
        orderBy: `c.created_at ${sort.direction === "asc" ? "ASC" : "DESC"}`,
        offset,
        limit,
      });
      return { rows: page.rows.map(rowOf), total: page.total };
    },
    get: (id) => {
      const row = read.one<Joined>(
        `SELECT ${SELECT} FROM ${FROM} WHERE c.id = ? AND c.deleted_at IS NULL`,
        id
      );
      return row === undefined ? null : rowOf(row);
    },
    save: () => refuse("INVALID", "Sayım, Sayım başlat ile açılır."),
    remove: () =>
      refuse(
        "WRONG_STATUS",
        "Sayım silinmez; onaylanmamış sayım iptal edilir."
      ),
  };

  // --- Okuma ------------------------------------------------------------------------------
  /** A code read into a count; a sentence when it cannot be counted. */
  const readingOf = (code: string, quantity: number): Reading | string => {
    const found = scan(code);
    if (found === null) return "Bu barkod kayıtlı değil.";
    const { lotId, serialNo, unitId, variant } = found;
    const reading = {
      head: variant,
      quantity: found.quantity * quantity,
      unitId,
      lotId,
      serialId: null,
    };
    if (variant.tracking !== "serial") return reading;
    if (serialNo === null)
      return `${variant.name} tek tek sayılır: parçanın kendi kodunu okutun.`;
    const serial = stock.serials.find(variant.variantId, serialNo);
    if (serial === null)
      return `${variant.name}: bu kutu kayıtlı değil. Mal kabulle girin.`;
    if (serial.status === "sold") return `${serialNo} satılmış görünüyor.`;
    return { ...reading, quantity: ONE, serialId: serial.id };
  };
  const countedSerial = (session: string, serial: string): boolean =>
    (read.one<{ total: number | null }>(
      "SELECT SUM(qty) AS total FROM retail_count_entry WHERE session_id = ? AND serial_id = ?",
      session,
      serial
    )?.total ?? 0) > 0;

  type Taken = { readonly row: StoredRow; readonly reading: Reading };
  const take = (
    session: SessionRow,
    reading: Reading,
    source: "scan" | "manual" | "file"
  ): Taken | string => {
    const { head, lotId, quantity, serialId, unitId } = reading;
    if (!counts.isInScope(session, head.variantId))
      return `${head.name} bu sayımın kapsamında değil.`;
    if (head.decimals === 0 && quantity % ONE !== 0)
      return `${head.name} adetle sayılır, tam sayı yazın.`;
    if (serialId !== null && countedSerial(session.id, serialId))
      return `${head.name}: bu parça sayıldı.`;
    const row = entries.insert({
      session_id: session.id,
      variant_id: head.variantId,
      unit_id: unitId,
      serial_id: serialId,
      lot_id: lotId,
      location_id: counts.shelfOf(session),
      qty: quantity,
      source,
      scanned_at: data.now(),
    });
    return { row, reading };
  };
  const totalOf = (session: string, variant: string): number =>
    (
      read.one<{ total: number }>(
        "SELECT SUM(qty) AS total FROM retail_count_entry WHERE session_id = ? AND variant_id = ?",
        session,
        variant
      ) as { total: number }
    ).total;
  const said = (session: string, { reading, row }: Taken) => ({
    entry: row.id,
    product: reading.head.productId,
    code: reading.head.code,
    name: reading.head.name,
    unit: reading.head.unit,
    quantity: reading.quantity,
    total: totalOf(session, reading.head.variantId),
  });

  // --- Onay -------------------------------------------------------------------------------
  /** Whether an approval of the count was once taken back. */
  const isTakenBack = (id: string): boolean =>
    read.one(
      `SELECT 1 FROM stock_movement
        WHERE source_type = '${COUNT_SOURCE}' AND source_id = ? AND reverses_id IS NOT NULL LIMIT 1`,
      id
    ) !== undefined;
  const post = (session: SessionRow, line: CountLine): void => {
    if (line.difference === 0) return;
    const head = world.headOf(line.variantId);
    const warehouse = session.warehouse_id as WarehouseId;
    const shelf = counts.shelfOf(session);
    const source = { type: COUNT_SOURCE, id: session.id };
    const isShort = line.difference < 0;
    const quantity = Math.abs(line.difference) as Qty4;
    if (isShort && shelf === null) {
      goods.leave(source, [
        {
          head,
          warehouse,
          quantity,
          lotId: line.lotId,
          serialId: line.serialId,
          kind: "count_shortage",
        },
      ]);
      return;
    }
    if (!isShort && head.tracking === "lot" && line.lotId === null)
      refuse(
        "INVALID",
        `${head.name}: fazla çıkan miktarın lotu belli değil. Lot no ile sayın ya da stok girişi yapın.`,
        { details: { product: head.productId } }
      );
    const input: MovementInput = {
      variantId: head.variantId,
      warehouseId: warehouse,
      locationId: shelf,
      lotId: line.lotId,
      serialId: line.serialId,
      direction: isShort ? -1 : 1,
      quantity,
      kind: isShort ? "count_shortage" : "count_surplus",
      ...(isShort ? {} : { unitCost: stock.averageCost(head.variantId) }),
    };
    stock.post(source, [input]);
  };

  world.outputs.register(
    sheetOutput(
      {
        key: "count.difference",
        output: OUTPUT.countDifference,
        heading: "FARKLAR",
        empty: "Fark yok.",
        boxes: [
          { label: "Kapsam", value: "facts.scope" },
          { label: "Başlangıç", value: "facts.openedAt | datetime" },
          { label: "Onay", value: "facts.approvedAt | datetime" },
        ],
        cells: [
          { label: "Kod", value: "line.code" },
          { label: "Ürün", value: "line.name" },
          { label: "Kayıtlı", value: "line.expected", isNumber: true },
          { label: "Sayılan", value: "line.counted", isNumber: true },
          { label: "Fark", value: "line.difference", isNumber: true },
          { label: "Değeri", value: "line.value | money", isNumber: true },
        ],
        totals: [
          { label: "Fazla", value: "facts.surplus | money" },
          { label: "Eksik", value: "facts.shortage | money" },
          { label: "NET FARK", value: "facts.net | money" },
        ],
        signatures: ["SAYAN", "ONAYLAYAN"],
      },
      {
        // A count approved again has a paper of its own; the first one stays as it was.
        frozen: (id) => {
          const { approved_at, status } = sessions.require(id);
          if (status !== "approved") return false;
          return isTakenBack(id) ? (approved_at as string) : true;
        },
        read: (id) => {
          const session = sessions.require(id);
          const { lines, totals } = counts.resultOf(session);
          return {
            no: session.no,
            facts: {
              scope: scopeNameOf(session),
              openedAt: session.created_at,
              approvedAt: session.approved_at,
              surplus: totals.surplus,
              shortage: totals.shortage,
              net: totals.surplus + totals.shortage,
              note: session.reason === "" ? null : `Gerekçe: ${session.reason}`,
            },
            lines: lines
              .filter(({ difference }) => difference !== 0)
              .map((line) => ({
                code: line.serialNo ?? line.code,
                name:
                  line.lotNo === null
                    ? line.name
                    : `${line.name} · ${line.lotNo}`,
                expected: quantityText(line.expected, line.unit),
                counted: quantityText(line.counted, line.unit),
                difference: quantityText(line.difference, line.unit),
                value: line.value,
              })),
          };
        },
      }
    )
  );

  registry.sources.push({
    module: "count",
    find: (search, limit) =>
      service
        .list({
          search,
          filters: {},
          sort: { field: "opened_at", direction: "desc" },
          offset: 0,
          limit,
        })
        .rows.map((row) =>
          hit("count_session", row.id, row.no as string, "Sayım")
        ),
  });

  return {
    ...record(COUNT_SESSION as never, service),
    ...operationTable(operations, "count", {
      "count.shelves": operation({
        input: IN.noInput,
        run: () =>
          read.all<{ id: string; name: string }>(
            "SELECT id, code AS name FROM stock_location WHERE deleted_at IS NULL ORDER BY code"
          ),
      }),
      "count.session.open": operation({
        input: z
          .object({
            warehouse: IN.id.optional(),
            scope: z.enum(["all", "location", "group", "list"]).default("all"),
            ids: z.array(IN.id).max(5_000).default([]),
            mode: z.enum(["quantity", "presence"]).default("quantity"),
          })
          .refine(({ ids, scope }) => scope === "all" || ids.length > 0, {
            message: "Sayılacak rafı, grubu ya da ürünleri seçin.",
            path: ["ids"],
          }),
        undo: "Sayım açıldı",
        run: ({ ids, mode, scope, warehouse }) => {
          const { id } = sessions.insert({
            no: world.sequences.next("retail.count", {
              prefix: "SY",
              width: 5,
            }).text,
            warehouse_id: warehouse ?? world.shop(),
            scope_kind: scope,
            scope_json: JSON.stringify(scope === "location" ? [ids[0]] : ids),
            mode,
            snapshot_ref: stock.count.mark() ?? "",
          });
          return service.get(id);
        },
      }),
      "count.session.status": operation({
        input: z.object({
          id: IN.id,
          version: IN.version,
          status: z.enum(["open", "reviewing", "cancelled"]),
        }),
        undo: "Sayım durumu",
        run: ({ id, status, version }) => {
          const { status: now } = sessions.require(id);
          if (now === "approved" || now === "cancelled")
            refuse("WRONG_STATUS", "Bu sayım kapanmış.");
          sessions.update(id, version, { status });
          return service.get(id);
        },
      }),
      "count.entry.add": operation({
        input: z.object({
          session: IN.id,
          code: z.string().trim().min(1).max(200),
          quantity: IN.quantity.default(ONE),
        }),
        write: true,
        run: ({ code, quantity, session: id }) => {
          const session = counts.openSession(id);
          const reading = readingOf(code, quantity / ONE);
          const taken =
            typeof reading === "string"
              ? reading
              : take(session, reading, "scan");
          return typeof taken === "string"
            ? refuse("INVALID", taken, { field: "code" })
            : said(id, taken);
        },
      }),
      "count.entry.set": operation({
        input: z.object({
          session: IN.id,
          product: IN.id,
          lot: IN.id.nullable().default(null),
          /** What the shelf holds in all, over what was read before. */
          total: z.number().int().min(0).max(1e13),
        }),
        write: true,
        run: ({ lot, product, session: id, total }) => {
          const session = counts.openSession(id);
          const head = world.variantOf(product);
          needWhole(head, total, "total");
          if (head.tracking === "serial")
            refuse(
              "INVALID",
              `${head.name} tek tek sayılır: parçanın kendi kodunu okutun.`,
              { field: "product" }
            );
          const before =
            read.one<{ total: number | null }>(
              `SELECT SUM(qty) AS total FROM retail_count_entry
                WHERE session_id = ? AND variant_id = ? AND lot_id IS ?`,
              id,
              head.variantId,
              lot
            )?.total ?? 0;
          const taken = take(
            session,
            {
              head,
              quantity: total - before,
              unitId: null,
              serialId: null,
              lotId: lot,
            },
            "manual"
          );
          return typeof taken === "string"
            ? refuse("INVALID", taken, { field: "product" })
            : said(id, taken);
        },
      }),
      "count.entry.remove": operation({
        input: z.object({ session: IN.id, entry: IN.id }),
        write: true,
        run: ({ entry, session: id }) => {
          counts.openSession(id);
          const row = read.one<StoredRow & { readonly qty: number }>(
            `SELECT * FROM retail_count_entry WHERE id = ? AND session_id = ? AND reverses_id IS NULL`,
            entry,
            id
          );
          if (row === undefined)
            return refuse("NOT_FOUND", "Okutma bulunamadı.");
          if (
            read.one(
              "SELECT 1 FROM retail_count_entry WHERE reverses_id = ?",
              entry
            ) !== undefined
          )
            refuse("WRONG_STATUS", "Bu okutma geri alınmış.");
          // A reading is never deleted: its opposite takes it back.
          entries.insert({
            session_id: id,
            variant_id: row.variant_id,
            unit_id: row.unit_id,
            serial_id: row.serial_id,
            lot_id: row.lot_id,
            location_id: row.location_id,
            qty: -row.qty,
            source: "manual",
            reverses_id: entry,
            scanned_at: data.now(),
          });
          return {};
        },
      }),
      "count.entry.import": operation({
        input: z.object({
          session: IN.id,
          rows: z
            .array(
              z.object({
                code: z.string().trim().min(1).max(200),
                quantity: IN.quantity.default(ONE),
              })
            )
            .min(1)
            .max(50_000),
        }),
        write: true,
        run: ({ rows, session: id }) => {
          const session = counts.openSession(id);
          const refused: { code: string; message: string }[] = [];
          for (const { code, quantity } of rows) {
            const reading = readingOf(code, quantity / ONE);
            const taken =
              typeof reading === "string"
                ? reading
                : take(session, reading, "file");
            if (typeof taken === "string")
              refused.push({ code, message: taken });
          }
          return {
            added: rows.length - refused.length,
            refusedCount: refused.length,
            refused: refused.slice(0, 200),
          };
        },
      }),
      "count.entry.last": operation({
        input: z.object({ session: IN.id }),
        run: ({ session }) =>
          read.all(
            `SELECT e.id AS entry, p.id AS product, p.code AS code, p.name AS name, u.symbol AS unit,
                e.qty AS quantity, e.source AS source, e.scanned_at AS at, s.serial_no AS serialNo,
                EXISTS (SELECT 1 FROM retail_count_entry r WHERE r.reverses_id = e.id) AS isUndone
              FROM retail_count_entry e JOIN product_variant v ON v.id = e.variant_id
              JOIN product_product p ON p.id = v.product_id JOIN product_unit u ON u.id = p.base_unit_id
              LEFT JOIN stock_serial s ON s.id = e.serial_id
              WHERE e.session_id = ? AND e.reverses_id IS NULL ORDER BY e.scanned_at DESC, e.id DESC LIMIT 100`,
            session
          ),
      }),
      "count.session.diff": operation({
        input: z.object({ session: IN.id }),
        run: ({ session: id }) => {
          const { lines, missing, totals } = counts.resultOf(
            sessions.require(id)
          );
          const limit = settings.read(SETTING.countLimit) as number;
          const largestMissing = Math.max(
            0,
            ...missing.map(({ value }) => Math.abs(value))
          );
          return {
            lines: lines.slice(0, 2_000),
            lineCount: lines.length,
            differing: lines.filter(({ difference }) => difference !== 0)
              .length,
            missing: missing.slice(0, 2_000),
            missingCount: missing.length,
            totals,
            limit,
            needsReason: totals.largest > limit,
            /** The same when what nobody counted is taken as gone. */
            needsReasonForMissing: largestMissing > limit,
          };
        },
      }),
      "count.session.approve": operation({
        input: z.object({
          id: IN.id,
          version: IN.version,
          /** Whether what nobody counted is taken as gone. */
          zeroMissing: z.boolean().default(false),
          reason: z.string().trim().max(300).default(""),
        }),
        write: true,
        run: ({ id, reason, version, zeroMissing }) => {
          const session = sessions.require(id);
          if (session.status !== "open" && session.status !== "reviewing")
            refuse("WRONG_STATUS", "Bu sayım kapanmış.");
          const { lines, missing, totals } = counts.resultOf(session);
          if (lines.length === 0 && !zeroMissing)
            refuse("INVALID", "Bu sayımda okutulan ürün yok.");
          const posted = zeroMissing ? [...lines, ...missing] : lines;
          const limit = settings.read(SETTING.countLimit) as number;
          const largest = zeroMissing
            ? Math.max(
                totals.largest,
                ...missing.map(({ value }) => Math.abs(value))
              )
            : totals.largest;
          if (largest > limit && reason === "")
            refuse("INVALID", "Sınırı aşan fark var. Farkın nedenini yazın.", {
              field: "reason",
              details: { limit, largest },
            });
          for (const line of posted) post(session, line);
          sessions.update(id, version, {
            status: "approved",
            reason,
            approved_at: data.now(),
          });
          world.outputs.render({ output: OUTPUT.countDifference, record: id });
          return service.get(id);
        },
      }),
      // A wrong approval: the stock goes back to what it was, the count is there to correct.
      "count.session.reopen": operation({
        input: z.object({ id: IN.id, version: IN.version }),
        write: true,
        run: ({ id, version }) => {
          const { approved_at, status, warehouse_id } = sessions.require(id);
          if (status !== "approved")
            refuse("WRONG_STATUS", "Bu sayım onaylı değil.");
          const [later] = sessions.list({
            where:
              "status = 'approved' AND warehouse_id = ? AND approved_at > ?",
            params: [warehouse_id, approved_at],
            orderBy: "approved_at DESC",
          });
          if (later !== undefined)
            refuse(
              "WRONG_STATUS",
              `Bundan sonra ${later.no} sayımı onaylandı. Önce onun onayını geri alın.`
            );
          stock.reverse({ type: COUNT_SOURCE, id });
          sessions.update(id, version, {
            status: "reviewing",
            approved_at: null,
          });
          return service.get(id);
        },
      }),
      "count.priceCheck": operation({
        input: z.object({ code: z.string().trim().min(1).max(200) }),
        run: ({ code }) => {
          const found = scan(code);
          if (found === null)
            return refuse("NOT_FOUND", "Bu barkod kayıtlı değil.", {
              field: "code",
            });
          const { variant } = found;
          return {
            product: variant.productId,
            code: variant.code,
            name: variant.name,
            unit: variant.unit,
            price: prices.listPrice(variant).price,
            onHand: stock.available(variant.variantId, world.shop()),
          };
        },
      }),
    }),
  };
};

export { countModule };
