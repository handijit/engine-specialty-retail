import {
  LOTS_IN_STOCK_SQL,
  OUTPUT,
  RETURN_LIST,
  SETTING,
  unpricedText,
} from "@handijitcom/engine-specialty-retail";
import { uniqueKey } from "@handijitcom/data";
import { changedPrice } from "@handijitcom/domain-pricing";
import { lineAmount } from "@handijitcom/decimal";
import type { Price4, Qty4 } from "@handijitcom/decimal";
import type { SerialId } from "@handijitcom/domain-stock";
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
import type { Expired } from "../expired";
import type { GoodsMoves, Leaving } from "../goods";
import { IN, inGroups, refuse } from "../kit";
import { money } from "../labels";
import type { Labels } from "../labels";
import type { Prices } from "../prices";
import type { Purchases, ReturnLine } from "../purchase";
import { hit, lotQuantity } from "../world";
import type { RetailWorld, StoredRow, VariantHead } from "../world";

const ONE = 10_000;
const SCRAP_REASON = "Son kullanma tarihi geçti";

type ListRow = StoredRow & {
  readonly no: string;
  readonly kind: string;
  readonly supplier_contact_id: string;
  readonly status: "draft" | "final" | "converted" | "cancelled";
  readonly document_id: string | null;
  readonly note: string;
};
type LineRow = StoredRow & {
  readonly list_id: string;
  readonly variant_id: string;
  readonly lot_id: string | null;
  readonly serial_id: string | null;
  readonly qty: number;
  readonly reason: string;
};
type LotRow = {
  readonly lot: string;
  readonly lotNo: string;
  readonly expiresOn: string;
  readonly variant: string;
  readonly quantity: number;
};

/** Whole days from one calendar day to another. */
const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** `expiry`: what expires soon, its discount, its scrap and the list that goes back. */
const expiryModule = (
  world: RetailWorld,
  {
    expired,
    goods,
    labels,
    prices,
    purchases,
  }: {
    readonly expired: Expired;
    readonly goods: GoodsMoves;
    readonly labels: Labels;
    readonly prices: Prices;
    readonly purchases: Purchases;
  }
): OperationTable => {
  const { clock, data, operations, read, record, settings, stock } = world;
  const daily = world.store("daily_price");
  const lists = world.store<ListRow>("return_list");
  const lines = world.store<LineRow>("return_list_line");

  // --- Lotlar -----------------------------------------------------------------------------
  const LOT_COLUMNS = `t.id AS lot, t.lot_no AS lotNo, t.expires_on AS expiresOn, v.id AS variant`;
  const LOT_PRODUCT = `JOIN product_product p ON p.id = t.product_id
    JOIN product_variant v ON v.product_id = p.id AND v.deleted_at IS NULL`;
  const lotOf = (id: string): LotRow => {
    const row = read.one<LotRow>(
      `SELECT ${LOT_COLUMNS}, ${lotQuantity("t.id")} AS quantity
        FROM stock_lot t ${LOT_PRODUCT} WHERE t.id = ? AND t.deleted_at IS NULL`,
      id
    );
    return row === undefined || row.quantity <= 0
      ? refuse("NOT_FOUND", "Bu lottan stokta kalmamış.", { field: "lots" })
      : row;
  };
  const shown = (
    lot: LotRow,
    head: VariantHead = world.headOf(lot.variant),
    isReduced = true
  ) => {
    return {
      lot: lot.lot,
      lotNo: lot.lotNo,
      expiresOn: lot.expiresOn,
      daysLeft: daysBetween(clock.today(), lot.expiresOn),
      product: head.productId,
      code: head.code,
      name: head.name,
      unit: head.unit,
      quantity: lot.quantity,
      price: prices.listPrice(head).price,
      discounted: isReduced ? prices.reducedPrice(head, lot.lot) : null,
      cost: lineAmount(
        lot.quantity as Qty4,
        stock.averageCost(head.variantId)
      ) as number,
    };
  };

  // --- Parça ve lot çıkışı ----------------------------------------------------------------
  /** What leaves of a batch: a box product's own boxes, else a quantity. */
  const partsOf = (
    head: VariantHead,
    lot: LotRow,
    quantity: number
  ): { readonly serialId: string | null; readonly quantity: number }[] => {
    if (quantity > lot.quantity)
      refuse("INVALID", `${head.name}: bu lotta o kadar ürün yok.`, {
        field: "quantity",
        details: { onHand: lot.quantity },
      });
    if (head.tracking !== "serial") return [{ serialId: null, quantity }];
    const boxes = read.all<{ id: string }>(
      `SELECT n.id AS id FROM stock_serial n JOIN stock_serial_state s ON s.serial_id = n.id
        WHERE n.lot_id = ? AND s.status = 'in_stock' ORDER BY n.created_at, n.id`,
      lot.lot
    );
    // Which boxes stay cannot be guessed: a part of a batch is taken box by box.
    if (quantity !== boxes.length * ONE)
      refuse(
        "INVALID",
        `${head.name} kutu kutu izleniyor: lotun tamamını seçin ya da kutuları tek tek okutun.`,
        { field: "quantity" }
      );
    return boxes.map(({ id }) => ({ serialId: id, quantity: ONE }));
  };

  // --- İade listesi -----------------------------------------------------------------------
  const FROM = `retail_return_list r LEFT JOIN party_contact c ON c.id = r.supplier_contact_id
    LEFT JOIN commercialdocument_document d ON d.id = r.document_id`;
  const SELECT = `r.id, r.version, r.created_at, r.updated_at, r.deleted_at, r.no, r.kind,
    r.supplier_contact_id AS supplier, NULLIF(r.note, '') AS note, c.name AS supplier_name,
    (SELECT COUNT(*) FROM retail_return_list_line l WHERE l.list_id = r.id AND l.deleted_at IS NULL) AS line_count,
    r.status, d.number AS document`;
  const linesOf = (list: string): LineRow[] =>
    lines.list({ where: "list_id = ?", params: [list], orderBy: "created_at" });
  const service: RecordService = {
    list: ({ filters, limit, offset, search, sort }) =>
      readPage(data.db, {
        select: SELECT,
        from: FROM,
        where: allOf([
          { sql: "r.deleted_at IS NULL", params: [] },
          searchClause("(c.search || ' ' || LOWER(r.no))", search),
          inClause("r.kind", filters.kind),
          inClause("r.status", filters.status),
        ]),
        orderBy: `r.no ${sort.direction === "asc" ? "ASC" : "DESC"}`,
        offset,
        limit,
      }),
    get: (id) =>
      read.one(
        `SELECT ${SELECT} FROM ${FROM} WHERE r.id = ? AND r.deleted_at IS NULL`,
        id
      ) ?? null,
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const row = {
        kind: value("kind"),
        supplier_contact_id: value("supplier"),
        note: textOf(value("note")).trim(),
      };
      if (previous === null)
        return lists.insert({
          ...row,
          no: world.sequences.next("retail.return", { prefix: "IL", width: 5 })
            .text,
        }).id;
      openList(previous.id);
      return lists.update(id as string, version as number, row).id;
    },
    remove: ({ id, version }) => {
      openList(id);
      for (const line of linesOf(id)) lines.remove(line.id, line.version);
      lists.remove(id, version);
    },
  };
  world.registry.sources.push({
    module: "expiry",
    find: (search, limit) =>
      service
        .list({
          search,
          filters: {},
          sort: { field: "no", direction: "desc" },
          offset: 0,
          limit,
        })
        .rows.map((row) =>
          hit(
            "return_list",
            row.id,
            row.no as string,
            row.supplier_name as string
          )
        ),
  });
  const openList = (id: string): ListRow => {
    const list = lists.require(id);
    if (list.status !== "draft")
      refuse("WRONG_STATUS", "Kesinleşen iade listesi değişmez.");
    return list;
  };
  const shownLines = (list: string) =>
    linesOf(list).map((line) => {
      const head = world.headOf(line.variant_id);
      const lot = line.lot_id === null ? null : stock.lots.get(line.lot_id);
      const cost = purchases.costOf(head);
      return {
        line: line.id,
        version: line.version,
        product: head.productId,
        code: head.code,
        name: head.name,
        unit: head.unit,
        quantity: line.qty,
        lotNo: lot?.lotNo ?? null,
        expiresOn: lot?.expiresOn ?? null,
        serialNo:
          line.serial_id === null
            ? null
            : (
                stock.serials.get(line.serial_id as SerialId) as {
                  serialNo: string;
                }
              ).serialNo,
        reason: line.reason,
        unitPrice: cost,
        amount:
          cost === null ? null : (lineAmount(line.qty as Qty4, cost) as number),
      };
    });
  world.outputs.register(
    sheetOutput(
      {
        key: "expiry.return-list",
        output: OUTPUT.returnList,
        heading: "İADE EDİLECEK ÜRÜNLER",
        boxes: [
          { label: "Tedarikçi", value: "facts.supplier" },
          { label: "Liste tarihi", value: "facts.date | datetime" },
          { label: "Kalem", value: "facts.count" },
        ],
        cells: [
          { label: "Kod", value: "line.code" },
          { label: "Ürün", value: "line.name" },
          { label: "Lot", value: "line.lotNo" },
          { label: "Son tarih", value: "line.expiresOn | day" },
          { label: "Miktar", value: "line.quantity", isNumber: true },
          { label: "Tutar", value: "line.amount | money", isNumber: true },
        ],
        totals: [{ label: "TOPLAM (KDV HARİÇ)", value: "facts.total | money" }],
        signatures: ["TESLİM EDEN", "TESLİM ALAN"],
      },
      {
        // A list made final can be opened again; the one that went back cannot.
        frozen: (id) => lists.require(id).status === "converted",
        read: (id) => {
          const row = service.get(id) as unknown as {
            no: string;
            supplier_name: string;
            created_at: string;
            note: string | null;
          };
          const rows = shownLines(id);
          const unpriced = rows.filter(({ amount }) => amount === null).length;
          return {
            no: row.no,
            facts: {
              supplier: row.supplier_name,
              date: row.created_at,
              count: String(rows.length),
              total:
                unpriced === rows.length
                  ? null
                  : rows.reduce((sum, { amount }) => sum + (amount ?? 0), 0),
              unpriced: unpriced === 0 ? null : unpricedText(unpriced),
              note: row.note,
            },
            lines: rows.map((line) => ({
              code: line.serialNo ?? line.code,
              name: line.name,
              lotNo: line.lotNo ?? "",
              expiresOn: line.expiresOn,
              quantity: said(line.quantity, line.unit),
              amount: line.amount,
            })),
          };
        },
      }
    )
  );
  const setStatus = (
    id: string,
    version: number,
    patch: Readonly<Record<string, unknown>>
  ) => {
    lists.update(id, version, patch);
    return service.get(id);
  };

  /** The reason "Son kullanma tarihi geçti" ships with domain-stock; nobody removes it. */
  const scrapReason = (chosen: string | undefined): string =>
    chosen ??
    (
      stock.reasons
        .list("scrap")
        .find(({ name }) => uniqueKey(name) === uniqueKey(SCRAP_REASON)) as {
        id: string;
      }
    ).id;

  return {
    ...record(RETURN_LIST as never, service),
    ...operationTable(operations, "expiry", {
      "expiry.list": operation({
        input: z.object({
          /** How many days ahead; default the setting's. */
          days: z.number().int().min(0).max(3_650).optional(),
          groups: z.array(IN.id).max(500).default([]),
        }),
        run: ({ days, groups }) => {
          const ahead = days ?? (settings.read(SETTING.expiryDays) as number);
          const until = new Date(Date.parse(clock.today()) + ahead * 86_400_000)
            .toISOString()
            .slice(0, 10);
          const only = groups.length === 0 ? "" : ` AND ${inGroups(groups)}`;
          const rows = read.all<LotRow>(
            `SELECT ${LOT_COLUMNS}, q.quantity AS quantity
              FROM ${LOTS_IN_STOCK_SQL} q JOIN stock_lot t ON t.id = q.lot ${LOT_PRODUCT}
              WHERE t.deleted_at IS NULL AND t.expires_on <= ?${only}
              ORDER BY t.expires_on, t.id`,
            until,
            ...groups
          );
          const heads = world.headsOf(rows.map(({ variant }) => variant));
          const reduced = new Set(
            read
              .all<{ lot: string }>(
                `SELECT DISTINCT lot_id AS lot FROM retail_daily_price
                  WHERE lot_id IS NOT NULL AND deleted_at IS NULL`
              )
              .map(({ lot }) => lot)
          );
          return {
            days: ahead,
            rows: rows.map((row) =>
              shown(row, heads.get(row.variant), reduced.has(row.lot))
            ),
          };
        },
      }),
      "expiry.discount": operation({
        input: z
          .object({
            lots: z.array(IN.id).min(1, "Lot seçin.").max(2_000),
            percent: z.number().int().min(1).max(9_999).optional(),
            price: IN.price.optional(),
            /** `Kurus`: the price goes to whole steps of it. */
            step: z.number().int().min(1).max(10_000).default(5),
          })
          .refine(
            ({ percent, price }) =>
              (percent === undefined) !== (price === undefined),
            {
              message: "İndirim oranını ya da yeni fiyatı yazın.",
              path: ["percent"],
            }
          ),
        undo: "Son tarih indirimi",
        run: ({ lots: chosen, percent, price, step }) => {
          const asked: string[] = [];
          for (const id of chosen) {
            const lot = lotOf(id);
            const head = world.headOf(lot.variant);
            // Cheap or not, goods past this day are sold to nobody.
            expired.check({ head, quantity: lot.quantity, lotId: id });
            const now = prices.listPrice(head).price;
            if (now === null)
              return refuse(
                "INVALID",
                `${head.name} için satış fiyatı girilmemiş.`,
                { field: "lots" }
              );
            const after =
              price ??
              changedPrice(
                now as Price4,
                { kind: "percent", percent: -(percent as number) } as never,
                { scale: 4, minorDigits: 2 },
                { step }
              );
            const before = prices.lowestLately(head, now);
            if (after >= before)
              refuse(
                "INVALID",
                before === now
                  ? `${head.name}: indirimli fiyat bugünkü fiyattan düşük olmalı.`
                  : `${head.name}: indirimli fiyat son 10 günün en düşük fiyatından (${money(before)}) düşük olmalı.`,
                { field: "price" }
              );
            const today = clock.today();
            const last = read.one<
              StoredRow & { readonly code: string; readonly priced_on: string }
            >(
              `SELECT * FROM retail_daily_price WHERE kind = 'intraday' AND price_key = ?
                AND lot_id = ? AND deleted_at IS NULL ORDER BY priced_on DESC LIMIT 1`,
              head.variantId,
              id
            );
            const row = { sell_price: after, source: "son tarih" };
            if (last?.priced_on === today)
              daily.update(last.id, last.version, row);
            else {
              const code =
                last?.code ??
                world.sequences.next("retail.discount", {
                  prefix: "D",
                  width: 6,
                }).text;
              daily.insert({
                ...row,
                kind: "intraday",
                price_key: head.variantId,
                lot_id: id,
                priced_on: today,
                code,
                code_key: uniqueKey(code),
              });
            }
            asked.push(
              labels.enqueue({
                variantId: head.variantId,
                kind: "discount",
                reason: "expiry_discount",
                oldPrice: before,
                newPrice: after,
                lotId: id,
                copies: Math.ceil(lot.quantity / ONE),
              })
            );
          }
          return {
            rows: chosen.map((id) => shown(lotOf(id))),
            /** The labels that wait for the new prices, to print at once. */
            labels: asked,
          };
        },
      }),
      "expiry.discount.end": operation({
        input: z.object({ lots: z.array(IN.id).min(1).max(2_000) }),
        undo: "İndirim kaldırıldı",
        run: ({ lots: chosen }) => {
          let ended = 0;
          for (const id of chosen) {
            const lot = lotOf(id);
            if (prices.reducedPrice(world.headOf(lot.variant), id) === null)
              continue;
            const today = clock.today();
            const last = read.one<
              StoredRow & { readonly code: string; readonly priced_on: string }
            >(
              `SELECT * FROM retail_daily_price WHERE kind = 'intraday' AND price_key = ?
                AND lot_id = ? AND deleted_at IS NULL ORDER BY priced_on DESC LIMIT 1`,
              lot.variant,
              id
            ) as StoredRow & {
              readonly code: string;
              readonly priced_on: string;
            };
            // The days it was cheap stay in the history: the end is a day without a price.
            if (last.priced_on === today)
              daily.update(last.id, last.version, { sell_price: null });
            else
              daily.insert({
                kind: "intraday",
                price_key: lot.variant,
                lot_id: id,
                priced_on: today,
                sell_price: null,
                source: "son tarih",
                code: last.code,
                code_key: uniqueKey(last.code),
              });
            labels.forget("lot_id", id);
            ended += 1;
          }
          return { ended };
        },
      }),
      "expiry.scrap": operation({
        input: z.object({
          rows: z
            .array(z.object({ lot: IN.id, quantity: IN.quantity }))
            .min(1, "Lot seçin.")
            .max(2_000),
          reason: IN.id.optional(),
          note: IN.note,
        }),
        write: true,
        run: ({ note, reason, rows }) => {
          const source = goods.handSource();
          const leaving = rows.flatMap(({ lot: id, quantity }): Leaving[] => {
            const lot = lotOf(id);
            const head = world.headOf(lot.variant);
            return partsOf(head, lot, quantity).map((part) => ({
              ...part,
              head,
              warehouse: world.shop(),
              lotId: head.tracking === "serial" ? null : id,
              kind: "scrap",
              reasonId: scrapReason(reason),
              note,
            }));
          });
          goods.leave(source, leaving);
          return { source: source.id, scrapped: rows.length };
        },
      }),
      "expiry.returnList.lines": operation({
        input: z.object({ list: IN.id }),
        run: ({ list }) => shownLines(lists.require(list).id),
      }),
      "expiry.returnList.add": operation({
        input: z.object({
          list: IN.id,
          rows: z
            .array(
              z
                .object({
                  lot: IN.id.optional(),
                  product: IN.id.optional(),
                  quantity: IN.quantity,
                  reason: z.string().trim().max(200).default(""),
                })
                .refine(({ lot, product }) => (lot ?? product) !== undefined, {
                  message: "Ürün ya da lot seçin.",
                })
            )
            .min(1)
            .max(2_000),
        }),
        undo: "İade listesine eklendi",
        run: ({ list: id, rows }) => {
          openList(id);
          for (const { lot: lotId, product, quantity, reason } of rows) {
            const lot = lotId === undefined ? null : lotOf(lotId);
            const head =
              lot === null
                ? world.variantOf(product as string)
                : world.headOf(lot.variant);
            if (lot === null && head.tracking !== "none")
              refuse("INVALID", `${head.name} için lot seçin.`, {
                field: "lot",
              });
            const parts =
              lot === null
                ? [{ serialId: null, quantity }]
                : partsOf(head, lot, quantity);
            for (const part of parts) {
              const taken = read.one(
                `SELECT 1 FROM retail_return_list_line l JOIN retail_return_list r ON r.id = l.list_id
                  WHERE l.deleted_at IS NULL AND r.deleted_at IS NULL AND r.status IN ('draft', 'final')
                    AND ((? IS NOT NULL AND l.serial_id = ?) OR (? IS NULL AND l.lot_id = ?))`,
                part.serialId,
                part.serialId,
                part.serialId,
                lotId ?? null
              );
              if (taken !== undefined)
                refuse(
                  "CONFLICT",
                  `${head.name} bir iade listesinde zaten var.`,
                  {
                    field: "lot",
                  }
                );
              lines.insert({
                list_id: id,
                variant_id: head.variantId,
                lot_id: lotId ?? null,
                serial_id: part.serialId,
                qty: part.quantity,
                reason,
              });
            }
          }
          return shownLines(id);
        },
      }),
      "expiry.returnList.change": operation({
        input: z.object({
          list: IN.id,
          line: IN.id,
          version: IN.version,
          quantity: IN.quantity.optional(),
          reason: z.string().trim().max(200).optional(),
        }),
        undo: "İade listesi satırı",
        run: ({ line: id, list, quantity, reason, version }) => {
          openList(list);
          const line = lines.require(id);
          if (line.list_id !== list) refuse("NOT_FOUND", "Satır bulunamadı.");
          if (quantity !== undefined) {
            const { name } = world.headOf(line.variant_id);
            if (line.serial_id !== null)
              refuse("INVALID", `${name}: her kutu tek tek yazılır.`, {
                field: "quantity",
              });
            if (line.lot_id !== null && quantity > lotOf(line.lot_id).quantity)
              refuse("INVALID", `${name}: bu lotta o kadar ürün yok.`, {
                field: "quantity",
              });
          }
          lines.update(id, version, {
            ...(quantity === undefined ? {} : { qty: quantity }),
            ...(reason === undefined ? {} : { reason }),
          });
          return shownLines(list);
        },
      }),
      "expiry.returnList.remove": operation({
        input: z.object({ list: IN.id, line: IN.id }),
        undo: "İade listesinden çıkarıldı",
        run: ({ line: id, list }) => {
          openList(list);
          const line = lines.require(id);
          lines.remove(id, line.version);
          return shownLines(list);
        },
      }),
      "expiry.returnList.status": operation({
        input: z.object({
          id: IN.id,
          version: IN.version,
          status: z.enum(["draft", "final", "cancelled"]),
        }),
        undo: "İade listesi durumu",
        run: ({ id, status, version }) => {
          const list = lists.require(id);
          if (list.status === "converted" || list.status === "cancelled")
            refuse("WRONG_STATUS", "Bu iade listesi kapanmış.");
          if (status === "final" && linesOf(id).length === 0)
            refuse("INVALID", "Listeye ürün ekleyin.");
          return setStatus(id, version, { status });
        },
      }),
      "expiry.returnList.convert": operation({
        input: z.object({
          id: IN.id,
          version: IN.version,
          date: IN.day.optional(),
        }),
        write: true,
        run: ({ date, id, version }) => {
          const list = lists.require(id);
          if (list.status !== "final")
            refuse("WRONG_STATUS", "Önce iade listesini kesinleştirin.");
          const document = purchases.sendBack({
            supplier: list.supplier_contact_id,
            note: list.no,
            ...(date === undefined ? {} : { date }),
            lines: linesOf(id).map((line): ReturnLine => ({
              head: world.headOf(line.variant_id),
              quantity: line.qty,
              lotId: line.serial_id === null ? line.lot_id : null,
              serialId: line.serial_id,
            })),
          });
          const sent = setStatus(id, version, {
            status: "converted",
            document_id: document.id,
          });
          world.outputs.render({ output: OUTPUT.returnList, record: id });
          return sent;
        },
      }),
    }),
  };
};

export { expiryModule };
