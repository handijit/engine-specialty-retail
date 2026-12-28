import {
  fineMilligrams,
  ITEM_DEBT,
  LOT,
  MILLIGRAM,
  OUTPUT,
  UNIT,
  WAREHOUSE,
} from "@handijitcom/engine-specialty-retail";
import { uniqueKey } from "@handijitcom/data";
import { addDays } from "@handijitcom/date";
import type { ProductId } from "@handijitcom/domain-product";
import type { Price4, Qty4 } from "@handijitcom/decimal";
import type { SerialId, WarehouseId } from "@handijitcom/domain-stock";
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

import type { Boxes } from "../boxes";
import type { Gold } from "../gold";
import { said as quantityText } from "../goods";
import type { GoodsMoves } from "../goods";
import type { Labels } from "../labels";
import {
  askFirst,
  freeCode,
  IN,
  needWhole,
  numberedCode,
  refuse,
} from "../kit";
import { cardCost } from "../purchase";
import { HAND_SOURCE } from "../sources";
import { hit, lotQuantity } from "../world";
import type { RetailWorld, StoredRow, VariantHead } from "../world";

type UnitRow = StoredRow & {
  readonly code: string;
  readonly variant_id: string;
  readonly serial_id: SerialId;
  readonly hold: string;
  readonly custom_json: string;
};
type DebtRow = StoredRow & {
  readonly contact_id: string;
  readonly variant_id: string;
  readonly qty: number;
  readonly kind: "held_for_customer" | "short_given";
  readonly closed_on: string | null;
  readonly note: string;
};

const ONE = 10_000 as Qty4;
const DEBT_SOURCE = "retail.item_debt";
const UNIT_SOURCE = "retail.unit";

const moveInput = z.object({
  product: IN.id,
  quantity: IN.quantity,
  lot: IN.id.nullable().default(null),
  unit: IN.id.nullable().default(null),
  /** The box's data matrix or its serial number, for goods followed box by box. */
  code: z.string().trim().max(500).default(""),
  warehouse: IN.id.optional(),
  note: IN.note,
});

/** `stock`: the warehouses, the pieces, the batches, what is kept or owed, and the movements. */
const stockModule = (
  world: RetailWorld,
  {
    boxes,
    gold,
    goods,
    labels,
  }: {
    readonly boxes: Boxes;
    readonly gold: Gold;
    readonly goods: GoodsMoves;
    readonly labels: Labels;
  }
): OperationTable => {
  const { clock, data, item, operations, read, record, registry, stock } =
    world;

  // --- Depo -------------------------------------------------------------------------------
  const warehouseRow = (
    row: NonNullable<ReturnType<typeof stock.warehouses.get>>
  ) => ({
    id: row.id as string,
    version: row.version,
    created_at: "",
    updated_at: "",
    deleted_at: null,
    code: row.code,
    name: row.name,
    kind: row.kind,
    value: row.value,
  });
  const warehouses: RecordService = {
    list: ({ limit, offset, search }) => {
      const wanted = search.toLocaleLowerCase("tr-TR");
      const rows = stock.warehouses
        .list()
        .filter(({ name }) => name.toLocaleLowerCase("tr-TR").includes(wanted))
        .map(warehouseRow);
      return { rows: rows.slice(offset, offset + limit), total: rows.length };
    },
    get: (id) => {
      const row = stock.warehouses.get(id as WarehouseId);
      return row === null || row.kind === "virtual" ? null : warehouseRow(row);
    },
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      return stock.warehouses.save({
        id: id as WarehouseId | null,
        ...(version === null ? {} : { version }),
        code: numberedCode(value("code"), (code) =>
          stock.warehouses.list().some((row) => row.code === code)
        ),
        name: value("name") as string,
        kind: value("kind") as "store" | "warehouse",
      });
    },
    remove: ({ id }) => {
      if (id === world.shop())
        refuse("WRONG_STATUS", "Mağazanın kendi deposu silinemez.");
      stock.warehouses.remove(id as WarehouseId);
    },
  };

  // --- Tekil kalem ------------------------------------------------------------------------
  const unitStore = world.store<UnitRow>("unit");
  const UNIT_STATUS = `CASE s.status WHEN 'in_stock' THEN 'in_stock' WHEN 'sold' THEN 'sold' ELSE 'out' END`;
  const UNIT_FROM = `retail_unit u LEFT JOIN product_variant v ON v.id = u.variant_id
    LEFT JOIN product_product p ON p.id = v.product_id LEFT JOIN stock_serial n ON n.id = u.serial_id
    LEFT JOIN stock_serial_state s ON s.serial_id = u.serial_id
    LEFT JOIN stock_location l ON l.id = s.location_id`;
  const UNIT_SELECT = `u.id, u.version, u.created_at, u.updated_at, u.deleted_at, u.code,
    p.id AS product, p.name AS product_name, json_extract(u.custom_json, '$.gross') AS gross,
    json_extract(u.custom_json, '$.net') AS net, json_extract(u.custom_json, '$.note') AS note,
    u.second_qty AS fine, json_extract(p.custom_json, '$.carat') AS carat,
    n.unit_cost AS unit_cost, l.code AS shelf, u.hold, ${UNIT_STATUS} AS status`;
  const nextUnitCode = (): string => {
    for (;;) {
      const { text } = world.sequences.next("retail.unit", {
        prefix: "T",
        width: 6,
      });
      if (unitStore.count({ where: "code_key = ?", params: [text] }) === 0)
        return text;
    }
  };
  const shelfOf = (code: string) => {
    if (code === "") return null;
    const warehouseId = world.shop();
    return (
      stock.locations
        .list(warehouseId)
        .find((each) => each.code.toLowerCase() === code.toLowerCase())?.id ??
      stock.locations.save({ id: null, warehouseId, code })
    );
  };
  const units: RecordService = {
    list: ({ filters, limit, offset, search, sort }) =>
      readPage(data.db, {
        select: UNIT_SELECT,
        from: UNIT_FROM,
        where: allOf([
          { sql: "u.deleted_at IS NULL", params: [] },
          ...(search === ""
            ? []
            : [
                {
                  sql: `(instr(u.code_key, ?) > 0 OR (${searchClause("p.search", search).sql}))`,
                  params: [
                    uniqueKey(search),
                    ...searchClause("p.search", search).params,
                  ],
                },
              ]),
          inClause(UNIT_STATUS, filters.status),
          inClause("u.hold", filters.hold),
          inClause("p.id", filters.product),
        ]),
        orderBy: `u.code_key ${sort.direction === "desc" ? "DESC" : "ASC"}`,
        offset,
        limit,
      }),
    get: (id) =>
      read.one(
        `SELECT ${UNIT_SELECT} FROM ${UNIT_FROM} WHERE u.id = ? AND u.deleted_at IS NULL`,
        id
      ) ?? null,
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const gross = value("gross") as number;
      const net = value("net") as number;
      if (net > gross)
        refuse("INVALID", "Net gram brüt gramı aşamaz.", { field: "net" });
      // Stones or a watch's body may weigh that much, but then the note says so.
      if (gross > 5 * net && textOf(value("note")).trim() === "")
        refuse(
          "INVALID",
          `Brüt ${quantityText(gross, "g")}, net ${quantityText(net, "g")}: arada çok fark var. Doğruysa nedenini Not'a yazın.`,
          { field: "gross" }
        );
      const custom_json = JSON.stringify({
        gross,
        net,
        note: textOf(value("note")).trim() || null,
      });
      const second = (head: VariantHead): number | null => {
        const card = gold.cardOf(head);
        return card === null
          ? null
          : fineMilligrams(net, card.fineness) * MILLIGRAM;
      };
      const hold = value("hold") as string;
      if (previous !== null) {
        for (const fixed of ["product", "code", "unit_cost"])
          if (value(fixed) !== previous[fixed])
            refuse(
              "WRONG_STATUS",
              "Stoğa giren parçanın bu bilgisi değişmez.",
              {
                field: fixed,
              }
            );
        const shelf = textOf(value("shelf")).trim();
        if (shelf !== textOf(previous.shelf)) moveShelf(previous.id, shelf);
        return unitStore.update(id as string, version as number, {
          custom_json,
          second_qty: second(world.variantOf(previous.product as string)),
          hold,
        }).id;
      }
      const head = world.variantOf(value("product") as string);
      if (head.tracking !== "serial" || head.expiryKind !== "none")
        refuse("INVALID", `${head.name} tek tek izlenen bir ürün değil.`, {
          field: "product",
        });
      const codes = freeCode(
        unitStore,
        textOf(value("code")).trim() || nextUnitCode()
      );
      const cost = (value("unit_cost") ?? cardCost(head) ?? 0) as Price4;
      const serialId = stock.serials.register({
        variantId: head.variantId,
        serialNo: codes.code,
        unitCost: cost,
      });
      const { id: saved } = unitStore.insert({
        ...codes,
        variant_id: head.variantId,
        serial_id: serialId,
        hold,
        second_qty: second(head),
        custom_json,
      });
      stock.post({ type: UNIT_SOURCE, id: saved }, [
        {
          variantId: head.variantId,
          warehouseId: world.shop(),
          locationId: shelfOf(textOf(value("shelf")).trim()),
          serialId,
          direction: 1,
          quantity: ONE,
          kind: "opening",
          unitCost: cost,
          isManual: true,
        },
      ]);
      return saved;
    },
    remove: ({ id, version }, previous) => {
      if (previous.status !== "in_stock")
        refuse("WRONG_STATUS", "Stokta olmayan parça silinemez.");
      stock.reverse({ type: UNIT_SOURCE, id });
      unitStore.remove(id, version);
      labels.forget("unit_id", id);
    },
  };
  const moveShelf = (unit: string, shelf: string): void => {
    const row = unitStore.require(unit);
    const serial = stock.serials.get(row.serial_id);
    if (serial === null || serial.warehouseId === null)
      refuse("WRONG_STATUS", "Stokta olmayan parçanın rafı değişmez.", {
        field: "shelf",
      });
    else
      stock.locations.move({
        variantId: serial.variantId,
        warehouseId: serial.warehouseId,
        fromLocationId: serial.locationId,
        toLocationId: shelfOf(shelf),
        quantity: ONE,
        serialNo: serial.serialNo,
      });
  };

  // --- Lot --------------------------------------------------------------------------------
  const provenance = world.store<
    StoredRow & { readonly ref_no: string; readonly origin: string }
  >("lot_provenance");
  const LOT_FROM = `stock_lot t LEFT JOIN product_product p ON p.id = t.product_id
    LEFT JOIN retail_lot_provenance r ON r.lot_id = t.id AND r.deleted_at IS NULL`;
  const LOT_QTY = lotQuantity("t.id");
  const LOT_SELECT = `t.id, t.version + COALESCE(r.version, 0) AS version, t.created_at, t.updated_at,
    NULL AS deleted_at, t.lot_no, p.id AS product, p.name AS product_name, t.expires_on,
    ${LOT_QTY} AS quantity, r.ref_no, NULLIF(r.origin, '') AS origin`;
  const lots: RecordService = {
    list: ({ filters, limit, offset, search, sort }) =>
      readPage(data.db, {
        select: LOT_SELECT,
        from: LOT_FROM,
        where: allOf([
          { sql: `t.deleted_at IS NULL AND ${LOT_QTY} <> 0`, params: [] },
          inClause("t.product_id", filters.product),
          ...(search === ""
            ? []
            : [
                {
                  sql: `(instr(t.lot_key, ?) > 0 OR (${searchClause("p.search", search).sql}))`,
                  params: [
                    uniqueKey(search),
                    ...searchClause("p.search", search).params,
                  ],
                },
              ]),
        ]),
        orderBy: `t.expires_on IS NULL, t.expires_on ${sort.direction === "desc" ? "DESC" : "ASC"}, t.id`,
        offset,
        limit,
      }),
    get: (id) =>
      read.one(
        `SELECT ${LOT_SELECT} FROM ${LOT_FROM} WHERE t.id = ? AND t.deleted_at IS NULL`,
        id
      ) ?? null,
    save: ({ values }, previous) => {
      if (previous === null)
        return refuse(
          "INVALID",
          "Lot, mal kabulle ya da stok girişiyle açılır."
        );
      const value = fieldOf(values, previous);
      const row = {
        ref_no: textOf(value("ref_no")).trim(),
        ref_key: uniqueKey(textOf(value("ref_no"))),
        origin: textOf(value("origin")).trim(),
      };
      const kept = provenance.list({
        where: "lot_id = ?",
        params: [previous.id],
      })[0];
      if (row.ref_no === "") {
        if (row.origin !== "")
          refuse("INVALID", "Künye no'yu yazın.", { field: "ref_no" });
        if (kept !== undefined) provenance.remove(kept.id, kept.version);
      } else if (kept === undefined)
        provenance.insert({
          lot_id: previous.id,
          ...row,
          received_on: clock.today(),
          qty: previous.quantity,
        });
      else provenance.update(kept.id, kept.version, row);
      return previous.id;
    },
    remove: () => refuse("WRONG_STATUS", "Stokta hareketi olan lot silinemez."),
  };

  // --- Emanet ve borç ---------------------------------------------------------------------
  const debts = world.store<DebtRow>("item_debt");
  const depositSlip = (id: string): void => {
    world.outputs.render({ output: OUTPUT.depositSlip, record: id });
  };
  const DEBT_FROM = `retail_item_debt d LEFT JOIN party_contact c ON c.id = d.contact_id
    LEFT JOIN product_variant v ON v.id = d.variant_id LEFT JOIN product_product p ON p.id = v.product_id`;
  const DEBT_SELECT = `d.id, d.version, d.created_at, d.updated_at, d.deleted_at, d.contact_id AS contact,
    c.name AS contact_name, p.id AS product, p.name AS product_name, d.qty AS quantity, d.kind,
    d.opened_on, d.closed_on, NULLIF(d.note, '') AS note, d.closed_on IS NULL AS is_open`;
  const debtRow = (row: StoredRow): StoredRow => ({
    ...row,
    is_open: row.is_open === 1,
  });
  type Loan = {
    readonly contact: string;
    readonly product: string;
    readonly quantity: number;
    readonly kind: DebtRow["kind"];
    readonly note: string;
    readonly code: string;
    readonly accept: readonly string[];
  };
  /** The goods a customer took before the sale leave the shelf: the box read, or so many of them. */
  const lend = (id: string, loan: Loan): void => {
    const head = world.variantOf(loan.product);
    goods.leave({ type: DEBT_SOURCE, id }, [
      {
        head,
        warehouse: world.shop(),
        quantity: loan.quantity,
        serialId:
          head.tracking === "serial" ? boxes.find(head, loan.code).id : null,
        kind: "custody_out",
      },
    ]);
  };
  const openDebt = (loan: Loan): string => {
    const head = world.variantOf(loan.product);
    const isBox = head.tracking === "serial" && loan.kind === "short_given";
    if (isBox && loan.quantity !== ONE)
      refuse("INVALID", `${head.name}: kutular tek tek okutulur.`, {
        field: "quantity",
      });
    needWhole(head, loan.quantity);
    // What is kept for somebody was sold: it is of what was on the shelf or sold lately.
    const { sold } = read.one<{ sold: number }>(
      `SELECT COALESCE(SUM(0 - direction * quantity), 0) AS sold FROM stock_movement
        WHERE variant_id = ? AND kind IN ('issue', 'sales_return') AND date >= ?`,
      head.variantId,
      addDays(clock.today(), -30)
    ) as { sold: number };
    const there = Math.max(0, stock.onHand(head.variantId)) + sold;
    askFirst(loan.accept, [
      loan.kind === "held_for_customer" && loan.quantity > there
        ? {
            word: "over_stock",
            text: `${head.name}: ${quantityText(loan.quantity, head.unit)} yazıldı, stokta ${quantityText(stock.onHand(head.variantId), head.unit)} var. Doğru mu?`,
          }
        : null,
    ]);
    const row = debts.insert({
      contact_id: loan.contact,
      variant_id: head.variantId,
      qty: loan.quantity,
      kind: loan.kind,
      opened_on: clock.today(),
      note: loan.note,
    });
    // What a customer took before it was sold left the shelf; what is kept for one was sold,
    // and the sale took it out of the stock already.
    if (row.kind === "short_given") lend(row.id, loan);
    else depositSlip(row.id);
    return row.id;
  };
  const itemDebts: RecordService = {
    list: ({ filters, limit, offset, search, sort }) => {
      const page = readPage<StoredRow>(data.db, {
        select: DEBT_SELECT,
        from: DEBT_FROM,
        where: allOf([
          { sql: "d.deleted_at IS NULL", params: [] },
          searchClause("(c.search || ' ' || p.search)", search),
          inClause("d.kind", filters.kind),
          inClause("d.contact_id", filters.contact),
          ...(typeof filters.open === "boolean"
            ? [
                {
                  sql: `d.closed_on IS ${filters.open ? "" : "NOT "}NULL`,
                  params: [],
                },
              ]
            : []),
        ]),
        orderBy: `d.opened_on ${sort.direction === "asc" ? "ASC" : "DESC"}, d.id`,
        offset,
        limit,
      });
      return { rows: page.rows.map(debtRow), total: page.total };
    },
    get: (id) => {
      const row = read.one<StoredRow>(
        `SELECT ${DEBT_SELECT} FROM ${DEBT_FROM} WHERE d.id = ? AND d.deleted_at IS NULL`,
        id
      );
      return row === undefined ? null : debtRow(row);
    },
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const note = textOf(value("note")).trim();
      if (previous !== null) {
        for (const fixed of ["contact", "product", "quantity", "kind"])
          if (value(fixed) !== previous[fixed])
            refuse("WRONG_STATUS", "Açılan kaydın yalnız notu değişir.", {
              field: fixed,
            });
        debts.update(id as string, version as number, { note });
        if (previous["kind"] === "held_for_customer") depositSlip(id as string);
        return id as string;
      }
      return openDebt({
        contact: value("contact") as string,
        product: value("product") as string,
        quantity: value("quantity") as number,
        kind: value("kind") as DebtRow["kind"],
        note,
        code: "",
        accept: ["over_stock"],
      });
    },
    remove: ({ id, version }) => {
      stock.reverse({ type: DEBT_SOURCE, id });
      debts.remove(id, version);
    },
  };

  // --- Hareketler -------------------------------------------------------------------------
  const serialOf = (unit: string | null): SerialId | null =>
    unit === null ? null : unitStore.require(unit).serial_id;
  const warehouseOf = (id: string | undefined): WarehouseId =>
    (id as WarehouseId | undefined) ?? world.shop();
  const reasons = (scope: string) =>
    stock.reasons
      .list(scope as "scrap")
      .filter(({ isActive }) => isActive)
      .map(({ id, name }) => ({ id: id as string, name }));

  registry.sources.push({
    module: "stock",
    find: (search, limit) =>
      units
        .list({
          search,
          filters: {},
          sort: { field: "code", direction: "asc" },
          offset: 0,
          limit,
        })
        .rows.map((row) =>
          hit("unit", row.id, row.code as string, row.product_name as string)
        ),
  });

  return {
    ...record(WAREHOUSE as never, warehouses),
    ...record(UNIT as never, units),
    ...record(LOT as never, lots),
    ...record(ITEM_DEBT as never, itemDebts),
    ...operationTable(operations, "stock", {
      "stock.item.view": operation({
        input: z.object({ product: IN.id }),
        run: ({ product }) => item.view({ product: product as ProductId }),
      }),
      "stock.item.movements": operation({
        input: z.object({
          product: IN.id,
          /** One piece of it: where that piece has been. */
          unit: IN.id.optional(),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(500).default(200),
        }),
        run: ({ product, unit, ...page }) =>
          item.movements({
            product: product as ProductId,
            ...(unit === undefined
              ? {}
              : { serial: unitStore.require(unit).serial_id }),
            ...page,
          }),
      }),
      "stock.enter": operation({
        input: z.object({
          product: IN.id,
          quantity: IN.quantity,
          lot: z.string().trim().max(64).default(""),
          expires_on: IN.day.nullable().default(null),
          shelf: z.string().trim().max(32).default(""),
          note: IN.note,
        }),
        write: true,
        run: ({ expires_on, lot, note, product, quantity, shelf }) => {
          const head = world.variantOf(product);
          const source = goods.handSource();
          if (head.tracking === "none") {
            item.enter({
              product: product as ProductId,
              quantity: quantity as Qty4,
              shelf,
              note,
              source,
            });
            return { source: source.id };
          }
          if (head.tracking === "serial")
            refuse(
              "INVALID",
              `${head.name} tek tek izleniyor: her parça okutularak girilir.`,
              { field: "product" }
            );
          const line = {
            variantId: head.variantId,
            warehouseId: world.shop(),
            quantity: quantity as Qty4,
          };
          stock.goods.check([{ ...line, lot, expiresOn: expires_on }]);
          const unitCost = cardCost(head) ?? (0 as Price4);
          stock.post(source, [
            {
              ...line,
              lotId: stock.lots.getOrCreate({
                productId: product as ProductId,
                lotNo: lot,
                expiresOn: expires_on,
                unitCost,
              }),
              locationId:
                shelfOf(shelf) ??
                stock.policies.defaultLocation(
                  head.variantId,
                  line.warehouseId
                ),
              direction: 1,
              kind: "opening",
              unitCost,
              isManual: true,
              date: clock.today(),
              note,
            },
          ]);
          return { source: source.id };
        },
      }),
      // What is really on the shelf: a wrong entry is put right, no loss is written for it.
      "stock.correct": operation({
        input: z.object({
          product: IN.id,
          lot: IN.id.nullable().default(null),
          total: z.number().int().min(0, "Stok eksi olamaz.").max(1e13),
          note: IN.note,
        }),
        write: true,
        run: ({ lot, note, product, total }) => {
          const head = world.variantOf(product);
          const warehouse = world.shop();
          if (head.tracking === "serial")
            refuse(
              "INVALID",
              `${head.name} tek tek izleniyor: stoğu parçalarından düzeltin.`,
              { field: "product" }
            );
          if (head.tracking === "lot" && lot === null)
            refuse("INVALID", "Lotu seçin.", { field: "lot" });
          const now = (
            read.one(
              `SELECT COALESCE(SUM(quantity), 0) AS quantity FROM stock_balance
                WHERE variant_id = ?1 AND warehouse_id = ?2 AND (?3 IS NULL OR lot_key = ?3)`,
              head.variantId,
              warehouse,
              lot
            ) as { quantity: number }
          ).quantity;
          if (total !== now) needWhole(head, total, "total");
          const source = goods.handSource();
          if (total < now)
            goods.leave(source, [
              {
                head,
                warehouse,
                quantity: now - total,
                lotId: lot,
                kind: "adjustment_out",
                note,
              },
            ]);
          else if (total > now)
            stock.post(source, [
              {
                variantId: head.variantId,
                warehouseId: warehouse,
                locationId: stock.policies.defaultLocation(
                  head.variantId,
                  warehouse
                ),
                lotId: lot as never,
                direction: 1,
                quantity: (total - now) as Qty4,
                kind: "adjustment_in",
                isManual: true,
                note,
              },
            ]);
          return { source: total === now ? null : source.id };
        },
      }),
      "stock.reasons": operation({
        input: z.object({ scope: z.enum(["scrap", "count", "return"]) }),
        run: ({ scope }) => reasons(scope),
      }),
      "stock.scrap": operation({
        input: moveInput.extend({ reason: IN.id }),
        write: true,
        run: ({
          code,
          lot,
          note,
          product,
          quantity,
          reason,
          unit,
          warehouse,
        }) => {
          const head = world.variantOf(product);
          const serialId =
            code === "" ? serialOf(unit) : boxes.find(head, code).id;
          const source = goods.handSource();
          goods.leave(source, [
            {
              head,
              warehouse: warehouseOf(warehouse),
              quantity,
              lotId: lot,
              serialId,
              kind: "scrap",
              reasonId: reason,
              note,
            },
          ]);
          return { source: source.id };
        },
      }),
      "stock.transfer": operation({
        input: moveInput.extend({ to: IN.id }),
        write: true,
        run: ({ lot, note, product, quantity, to, unit, warehouse }) => {
          const from = warehouseOf(warehouse);
          if (from === to)
            refuse("INVALID", "Çıkış ve giriş deposu aynı olamaz.", {
              field: "to",
            });
          const head = world.variantOf(product);
          const source = goods.handSource();
          const cost = stock.averageCost(head.variantId);
          const parts = goods.leave(source, [
            {
              head,
              warehouse: from,
              quantity,
              lotId: lot,
              serialId: serialOf(unit),
              kind: "transfer_out",
              note,
            },
          ]);
          stock.post(
            source,
            parts.map((part) => ({
              variantId: head.variantId,
              warehouseId: to as WarehouseId,
              direction: 1 as const,
              kind: "transfer_in",
              quantity: part.quantity,
              lotId: part.lotId,
              serialId: part.serialId,
              unitCost: cost,
              note,
            }))
          );
          return { source: source.id };
        },
      }),
      "stock.movement.reverse": operation({
        input: z.object({ source: z.string().regex(/^SH/) }),
        write: true,
        run: ({ source }) => {
          const undone = stock.reverse({ type: HAND_SOURCE, id: source });
          if (undone.length === 0)
            refuse("NOT_FOUND", "Geri alınacak hareket yok.");
          return { reversed: undone.length };
        },
      }),
      /** A box in the stock by its data matrix or its serial number, before it is written anywhere. */
      "stock.box": operation({
        input: z.object({ product: IN.id, code: z.string().trim().max(500) }),
        run: ({ code, product }) => ({
          serialNo: boxes.find(world.variantOf(product), code).serialNo,
        }),
      }),
      "stock.item-debt.open": operation({
        input: z.object({
          contact: IN.id,
          product: IN.id,
          quantity: IN.quantity.default(ONE),
          kind: z.enum(["held_for_customer", "short_given"]),
          note: IN.note,
          code: z.string().trim().max(500).default(""),
          accept: IN.accept,
        }),
        write: true,
        run: (loan) => itemDebts.get(openDebt(loan)),
      }),
      // Closed by mistake: it waits again, and goods said to have come back are out again.
      "stock.item-debt.reopen": operation({
        input: z.object({ id: IN.id, version: IN.version }),
        write: true,
        run: ({ id, version }) => {
          const row = debts.require(id);
          if (row.closed_on === null)
            refuse("WRONG_STATUS", "Bu kayıt zaten açık.");
          const source = { type: DEBT_SOURCE, id } as const;
          const moves = stock.movementsOf(source);
          const isBack =
            moves.reduce(
              (sum, { direction, quantity }) => sum + direction * quantity,
              0
            ) === 0 && moves.length > 0;
          if (isBack) {
            const head = world.headOf(row.variant_id);
            const last = moves.at(-1);
            goods.leave(source, [
              {
                head,
                warehouse: world.shop(),
                quantity: row.qty,
                serialId: last?.serialId ?? null,
                kind: "custody_out",
              },
            ]);
          }
          debts.update(id, version, { closed_on: null });
          return itemDebts.get(id);
        },
      }),
      "stock.item-debt.close": operation({
        input: z.object({
          id: IN.id,
          version: IN.version,
          /** Whether goods a customer owed came back; sold ones stay out. */
          returned: z.boolean().default(false),
        }),
        write: true,
        run: ({ id, returned, version }) => {
          const row = debts.require(id);
          if (row.closed_on !== null)
            refuse("WRONG_STATUS", "Bu kayıt zaten kapanmış.");
          if (returned && row.kind === "short_given")
            stock.reverse({ type: DEBT_SOURCE, id });
          debts.update(id, version, { closed_on: clock.today() });
          return itemDebts.get(id);
        },
      }),
    }),
  };
};

export { stockModule };
