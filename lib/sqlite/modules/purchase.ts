import {
  omit,
  OUTPUT,
  RECEIVING,
  sheetLines,
} from "@handijitcom/engine-specialty-retail";
import {
  calculateCommercialDocument,
  otherTaxesOf,
  readReceivedInvoice,
} from "@handijitcom/domain-commercial-document";
import type {
  CommercialDocument,
  DocumentLine,
  DraftInput,
  LineInput,
} from "@handijitcom/domain-commercial-document";
import type {
  AccountId,
  ProductUnitId,
  VariantId,
} from "@handijitcom/domain-product";
import type { Kurus, Price4, Qty4 } from "@handijitcom/decimal";
import { mulDiv } from "@handijitcom/decimal";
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

import type { Boxes } from "../boxes";
import { sheetOutput } from "../documents";
import { said } from "../goods";
import { askFirst, dayText, IN, page, refuse } from "../kit";
import type { Labels } from "../labels";
import { netCost } from "../prices";
import {
  cardCost,
  isUnpriced,
  KNOWN_TOTAL,
  knownBreakdown,
  priced,
  purchaseVat,
  vatOf,
  withVat,
} from "../purchase";
import { DOCUMENT_SOURCE } from "../sources";
import type { AskedLine, Purchases } from "../purchase";
import type { Scan } from "../scan";
import { withColumns } from "@handijitcom/engine-kit/sqlite";
import { documentColumns, toldPage } from "../sale-list";
import { hit } from "../world";
import type { RetailWorld, StoredRow, VariantHead } from "../world";

const ONE = 10_000;
const KURUS = 100;
const percent = z.number().int().min(0).max(10_000);

type ReceivingRow = StoredRow & {
  readonly document_id: string;
  readonly source: "file" | "manual" | "order";
  readonly status: "scanning" | "checked" | "posted" | "cancelled";
  readonly posted_at: string | null;
};
type Read = {
  readonly variant: string;
  readonly lot: string;
  readonly expires: string | null;
  readonly serial: string;
  readonly gtin: string;
  readonly quantity: number;
};

/** How the sentence of what did not come starts in the document's note. */
const SHORT = "Eksik gelen: ";
const cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const invoiceNo = z.string().trim().max(40).default("");
const startInput = z.discriminatedUnion("source", [
  z.object({
    source: z.literal("xml"),
    xml: z.string().min(1).max(20_000_000),
    supplier: IN.id.optional(),
    /** Opens the supplier the invoice names when the file has none. */
    createSupplier: z.boolean().default(false),
  }),
  z.object({
    source: z.literal("sheet"),
    sheet: z.array(z.array(cell).max(200)).max(20_000),
    supplier: IN.id,
    number: invoiceNo,
    date: IN.day.optional(),
  }),
  z.object({
    source: z.literal("manual"),
    supplier: IN.id,
    number: invoiceNo,
    date: IN.day.optional(),
    /** The order the goods come for: its lines are the document's. */
    order: IN.id.optional(),
  }),
]);

/** `purchase`: goods received against an invoice or by hand, and sent back. */
const purchaseModule = (
  world: RetailWorld,
  {
    boxes,
    labels,
    purchases,
    scan,
  }: {
    readonly boxes: Boxes;
    readonly labels: Labels;
    readonly purchases: Purchases;
    readonly scan: Scan;
  }
): OperationTable => {
  const {
    cards,
    clock,
    contacts,
    data,
    documents,
    operations,
    product,
    read,
    record,
    registry,
    stock,
  } = world;
  const receivings = world.store<ReceivingRow>("receiving");
  const scans = world.store("receiving_scan");

  // --- Kayıt ------------------------------------------------------------------------------
  const FROM = `retail_receiving r JOIN commercialdocument_document d ON d.id = r.document_id
    JOIN party_account a ON a.id = d.account_id JOIN party_contact c ON c.id = a.contact_id`;
  const SELECT = `r.id, r.version, r.created_at, r.updated_at, r.deleted_at, r.source, r.status, r.posted_at,
    COALESCE(d.external_ref, d.number) AS number, d.date AS date, c.name AS supplier_name,
    c.id AS supplier, ${KNOWN_TOTAL}, d.id AS document`;
  const plain: RecordService = {
    list: ({ filters, limit, offset, search, sort }) =>
      readPage(data.db, {
        select: SELECT,
        from: FROM,
        where: allOf([
          { sql: "r.deleted_at IS NULL", params: [] },
          searchClause(
            "(c.search || ' ' || LOWER(COALESCE(d.external_ref, d.number, '')))",
            search
          ),
          inClause("r.status", filters.status),
        ]),
        orderBy: `d.date ${sort.direction === "asc" ? "ASC" : "DESC"}, r.id DESC`,
        offset,
        limit,
      }),
    get: (id) =>
      read.one(
        `SELECT ${SELECT} FROM ${FROM} WHERE r.id = ? AND r.deleted_at IS NULL`,
        id
      ) ?? null,
    save: () => refuse("INVALID", "Mal kabul, Mal kabul başlat ile açılır."),
    remove: () => refuse("WRONG_STATUS", "Mal kabul silinmez; iptal edilir."),
  };
  const contentsOf = documentColumns(world, "document");
  const service = withColumns(plain, contentsOf);

  // --- Ortak ------------------------------------------------------------------------------
  const documentOf = (row: ReceivingRow): CommercialDocument =>
    documents.get(row.document_id) as CommercialDocument;
  const numberOf = (row: ReceivingRow): string => {
    const { externalRef, number } = documentOf(row);
    return externalRef ?? number ?? "TASLAK";
  };
  const opened = (id: string): ReceivingRow => {
    const row = receivings.require(id);
    if (row.status !== "scanning" && row.status !== "checked")
      refuse("WRONG_STATUS", "Bu mal kabul kapanmış.");
    return row;
  };
  const headOfLine = (line: DocumentLine): VariantHead | null =>
    line.item === null ? null : world.headOf(line.item.id);
  const readsOf = (receiving: string): Read[] =>
    read.all<Read>(
      `SELECT variant_id AS variant, lot_no AS lot, expires_on AS expires, serial_no AS serial,
          MAX(gtin) AS gtin, SUM(qty) AS quantity FROM retail_receiving_scan WHERE receiving_id = ?
        GROUP BY variant_id, lot_no, expires_on, serial_no HAVING SUM(qty) > 0
        ORDER BY MIN(scanned_at)`,
      receiving
    );
  const receivedOf = (receiving: string): Map<string, number> => {
    const found = new Map<string, number>();
    for (const { quantity, variant } of readsOf(receiving))
      found.set(variant, (found.get(variant) ?? 0) + quantity);
    return found;
  };
  const expectedOf = (line: DocumentLine): number =>
    mulDiv(line.quantity, purchases.factorOf(line), ONE);
  /**
   * What each line of an open receipt still has to come. Another receipt of the same order may have
   * brought some of it since this one was opened: the order's line waits for what is left.
   */
  const awaitedOn = (
    row: ReceivingRow,
    lines: readonly DocumentLine[]
  ): readonly number[] => {
    const left = new Map<string, number>();
    if (
      row.source === "order" &&
      (row.status === "scanning" || row.status === "checked")
    )
      for (const { id } of read.all<{ id: string }>(
        `SELECT DISTINCT o.document_id AS id FROM commercialdocument_line l
          JOIN commercialdocument_line o ON o.id = l.source_line_id
          WHERE l.document_id = ? AND l.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM commercialdocument_event e
            WHERE e.document_id = o.document_id AND e.kind = 'cancelled')`,
        row.document_id
      ))
        for (const { lineId, remaining } of documents.remaining(
          id,
          "purchase_invoice"
        ))
          left.set(lineId, remaining as number);
    return lines.map((line) =>
      Math.min(
        expectedOf(line),
        left.get(line.sourceLineId as string) ?? Number.POSITIVE_INFINITY
      )
    );
  };
  /** The price a product was last bought for, without VAT, times what one line's unit holds; null when it is not known. */
  const lastPrice = (head: VariantHead, factor = ONE): number | null => {
    const cost = cardCost(head);
    return cost === null ? null : mulDiv(cost, factor, ONE);
  };

  /** Keeps the document's lines, with one changed, added or left out. */
  const writeLines = (
    row: ReceivingRow,
    change: (lines: readonly LineInput[]) => readonly LineInput[],
    more: Pick<DraftInput, "note" | "vatCorrections"> = {}
  ): void => {
    const document = documentOf(row);
    documents.updateDraft(document.id, document.version, {
      ...more,
      lines: change(document.lines as readonly LineInput[]),
    });
  };
  const variantOfLine = ({ item }: LineInput): string | null =>
    item?.id ?? null;
  /** What came of each line's product: several lines of one are filled in their order, the last with the rest. */
  const arrivedOn = (
    lines: readonly {
      readonly variant: string | null;
      readonly expected: number;
    }[],
    received: ReadonlyMap<string, number>
  ): readonly number[] => {
    const left = new Map(received);
    const last = new Map(lines.map(({ variant }, index) => [variant, index]));
    return lines.map(({ expected, variant }, index) => {
      if (variant === null) return 0;
      const there = left.get(variant) ?? 0;
      const got =
        last.get(variant) === index ? there : Math.min(there, expected);
      left.set(variant, there - got);
      return got;
    });
  };
  /** The lines of what was read and is on none of a receipt without the supplier's document, at its card's price. */
  const unwritten = (
    row: ReceivingRow,
    lines: readonly LineInput[]
  ): LineInput[] => {
    if (row.source === "file") return [];
    const written = new Set(lines.map(variantOfLine));
    return [...receivedOf(row.id)].flatMap(([variant, quantity]) => {
      if (written.has(variant)) return [];
      const head = world.headOf(variant);
      return [
        purchases.lineInput({
          head,
          quantity,
          unitPrice: lastPrice(head),
          vatRate: purchaseVat(head),
        }),
      ];
    });
  };
  /**
   * The document's lines as it is made final with. By hand or for an order it says what came, so
   * only that is owed and the rest of the order is still awaited; an invoice stays as the supplier
   * wrote it.
   */
  const linesToPost = (row: ReceivingRow): readonly LineInput[] => {
    const kept = documentOf(row).lines;
    const lines = kept as readonly LineInput[];
    if (row.source === "file") return lines;
    const received = receivedOf(row.id);
    if (row.source === "order") {
      const awaited = awaitedOn(row, kept);
      const arrived = arrivedOn(
        lines.map((line, index) => ({
          variant: variantOfLine(line),
          expected: awaited[index] as number,
        })),
        received
      );
      return [
        ...lines.flatMap((line, index) => {
          const got = arrived[index] as number;
          const ordered = Math.min(got, awaited[index] as number);
          // An order's line takes no more than it waits for: the rest is a line of its own.
          const apart = Object.fromEntries(
            Object.entries(line).filter(
              ([key]) => key !== "id" && key !== "sourceLineId"
            )
          ) as LineInput;
          return [
            ...(ordered > 0 ? [{ ...line, quantity: ordered as Qty4 }] : []),
            ...(got > ordered
              ? [{ ...apart, quantity: (got - ordered) as Qty4 }]
              : []),
          ];
        }),
        ...unwritten(row, lines),
      ];
    }
    return [
      ...lines.flatMap((line) => {
        const quantity = received.get(variantOfLine(line) as string);
        return quantity === undefined
          ? []
          : [{ ...line, quantity: quantity as Qty4 }];
      }),
      ...unwritten(row, lines),
    ];
  };

  /**
   * What was written and did not come in full, as one sentence; null when everything came. Asked
   * once every line has its product, so its unit too.
   */
  const missingText = (
    lines: readonly {
      readonly state: string;
      readonly name: string;
      readonly unit: string | null;
      readonly expected: number;
      readonly received: number;
    }[]
  ): string | null => {
    const missing = lines.filter(({ state }) => state === "missing");
    return missing.length === 0
      ? null
      : `${SHORT}${missing
          .map(
            ({ expected, name, received, unit }) =>
              `${name} (${said(expected, unit as string)} yazıldı, ${said(received, unit as string)} geldi)`
          )
          .join(", ")}`;
  };

  // --- Karşılaştırma ----------------------------------------------------------------------
  const compare = (row: ReceivingRow) => {
    const document = documentOf(row);
    const isOpen = row.status === "scanning" || row.status === "checked";
    const received = receivedOf(row.id);
    const heads = new Map<string, VariantHead | null>(
      document.lines.map((line) => [line.id, headOfLine(line)])
    );
    const awaited = awaitedOn(row, document.lines);
    const arrived = arrivedOn(
      document.lines.map((line, index) => ({
        variant: heads.get(line.id)?.variantId ?? null,
        expected: awaited[index] as number,
      })),
      received
    );
    const written = new Set(
      [...heads.values()].map((head) => head?.variantId ?? null)
    );
    const lines = document.lines.map((line, index) => {
      const head = heads.get(line.id) ?? null;
      const origin = purchases.originOf(line);
      const expected = awaited[index] as number;
      const got = arrived[index] as number;
      return {
        line: line.id,
        product: head?.productId ?? null,
        code: head?.code ?? null,
        name: head?.name ?? line.description,
        unit: head?.unit ?? null,
        tracking: head?.tracking ?? null,
        needsExpiry: head !== null && head.expiryKind !== "none",
        supplierName: origin?.name ?? null,
        supplierCode: origin?.sellerCode ?? origin?.gtin ?? null,
        factor: purchases.factorOf(line),
        quantity: line.quantity,
        unitPrice: isUnpriced(line) ? null : line.unitPrice,
        discountRate: line.discountRates[0] ?? 0,
        vatRate: line.vatRate,
        /** For an order, what is owed for the ones that came. */
        amount: isUnpriced(line)
          ? null
          : row.source === "order" && isOpen
            ? mulDiv(line.baseAmount, got, expectedOf(line))
            : line.baseAmount,
        expected,
        received: got,
        difference: got - expected,
        state:
          head === null
            ? "unmapped"
            : got === expected
              ? "ok"
              : got < expected
                ? "missing"
                : "surplus",
      };
    });
    const extras = [...received.entries()].flatMap(([variant, quantity]) => {
      if (written.has(variant)) return [];
      const head = world.headOf(variant);
      return [
        {
          product: head.productId,
          code: head.code,
          name: head.name,
          unit: head.unit,
          received: quantity,
          unitPrice: lastPrice(head),
          vatRate: purchaseVat(head),
        },
      ];
    });
    // An open receipt adds up to what it will be made final with, the prices still unsaid too.
    const { date, vatCorrections } = document;
    const draft = {
      date,
      vatCorrections,
      lines: isOpen
        ? linesToPost(row)
        : (document.lines as readonly LineInput[]),
    };
    const { result } = calculateCommercialDocument(draft);
    return {
      lines,
      extras,
      /** The document's VAT for the section at its end, and the rate of each card on it. */
      draft,
      cardRates: Object.fromEntries(
        draft.lines.flatMap((line) => {
          const variant = variantOfLine(line);
          return variant === null
            ? []
            : [[variant, purchaseVat(world.headOf(variant))]];
        })
      ),
      totals: isOpen
        ? {
            subtotal: result.base,
            vat: result.vatTotal,
            otherTaxes: otherTaxesOf(result.taxes),
            withholding: result.withholdingTotal,
            payable: result.payable,
          }
        : {
            subtotal: document.totals.subtotal,
            vat: document.totals.vatTotal,
            otherTaxes: document.otherTaxes,
            withholding: document.totals.withholdingTotal,
            payable: document.totals.payable,
          },
      /** What did not come when the receipt was made final. */
      shortNote:
        document.note
          ?.split("\n")
          .find((text) => text.startsWith(SHORT))
          ?.slice(SHORT.length) ?? null,
      /** How many of the lines the totals are of have no price. */
      unpriced: draft.lines.filter(isUnpriced).length,
      unmapped: lines.filter(({ state }) => state === "unmapped").length,
      differences:
        lines.filter(({ state }) => state === "missing" || state === "surplus")
          .length + extras.length,
    };
  };

  // --- Açma -------------------------------------------------------------------------------
  const matched = (
    supplier: string,
    codes: { readonly name: string; readonly sellerCode: string | null },
    gtins: readonly (string | null)[]
  ): { readonly head: VariantHead; readonly factor: number } | null => {
    for (const gtin of gtins) {
      if (gtin === null || gtin === "") continue;
      const found = product.barcodes.lookup(gtin);
      if (found.found)
        return { head: world.headOf(found.variantId), factor: found.factor };
    }
    const account = world.accountOf(supplier) as AccountId;
    for (const [kind, code] of [
      ["seller-code", codes.sellerCode],
      ["name", codes.name],
    ] as const) {
      if (code === null || code === "") continue;
      const kept = product.supplierItems.match(account, kind, code);
      if (kept !== null)
        return {
          head: world.headOf(kept.variantId),
          factor: factorOfUnit(kept.variantId, kept.productUnitId),
        };
    }
    return null;
  };
  const factorOfUnit = (variant: string, unit: string | null): number =>
    unit === null
      ? ONE
      : (read.one<{ factor: number }>(
          `SELECT u.factor AS factor FROM product_product_unit u JOIN product_variant v
            ON v.product_id = u.product_id WHERE u.id = ? AND v.id = ?`,
          unit,
          variant
        )?.factor ??
        refuse("INVALID", "Bu birim ürünün sayfasında yok.", {
          field: "productUnit",
        }));

  const refuseTwice = (account: string, number: string): void => {
    if (number === "") return;
    const twin = read.one<{ id: string }>(
      `SELECT r.id AS id FROM ${FROM} WHERE d.account_id = ? AND d.external_ref = ?
        AND d.deleted_at IS NULL AND r.status <> 'cancelled' AND r.deleted_at IS NULL`,
      account,
      number
    );
    if (twin !== undefined)
      refuse("CONFLICT", `${number} numaralı belge daha önce girilmiş.`, {
        field: "number",
        details: { receiving: twin.id },
      });
  };
  const openWith = (
    source: ReceivingRow["source"],
    documentId: string
  ): Record<string, unknown> => {
    const { id } = receivings.insert({ document_id: documentId, source });
    return service.get(id) as Record<string, unknown>;
  };
  const draftOf = (
    supplier: string,
    number: string,
    date: string,
    lines: readonly AskedLine[]
  ): string => {
    const account = world.accountOf(supplier);
    refuseTwice(account, number);
    return documents.createDraft({
      type: "purchase_invoice",
      date,
      accountId: account,
      externalRef: number === "" ? null : number,
      lines: lines.map(purchases.lineInput),
    }).id;
  };

  const startXml = ({
    createSupplier,
    supplier: chosen,
    xml,
  }: Extract<z.output<typeof startInput>, { source: "xml" }>) => {
    let invoice: ReturnType<typeof readReceivedInvoice>;
    try {
      invoice = readReceivedInvoice(xml);
    } catch (error) {
      return refuse("INVALID", (error as Error).message, { field: "file" });
    }
    if (invoice.currency !== "TRY")
      refuse(
        "INVALID",
        "Dövizli fatura dosyadan alınamaz. Tutarları lira karşılığıyla elle girin.",
        { field: "file" }
      );
    const { name, taxNumber, taxOffice } = invoice.supplier;
    let supplier = chosen ?? purchases.supplierOf(taxNumber, name);
    if (supplier === null) {
      if (!createSupplier)
        return refuse(
          "NOT_FOUND",
          `${name} kayıtlı değil. Tedarikçiyi seçin ya da yeni tedarikçi olarak ekleyin.`,
          {
            field: "supplier",
            details: { name, taxNumber, reason: "supplierMissing" },
          }
        );
      supplier = contacts.save(
        {
          id: null,
          version: null,
          values: {
            name,
            kind: "supplier",
            tax_number: taxNumber,
            tax_office: taxOffice,
          },
        },
        null
      ) as string;
    }
    const owner = supplier;
    return openWith(
      "file",
      draftOf(
        owner,
        invoice.number,
        invoice.date,
        invoice.lines.map((line) => {
          const found = matched(
            owner,
            { name: line.name, sellerCode: line.sellerCode },
            [line.gtin, line.buyerCode, line.sellerCode]
          );
          return {
            head: found?.head ?? null,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            discountAmount: line.discountAmount,
            vatRate: line.vatRate,
            specialVatBase: line.specialVatBase,
            taxes: {
              otv: line.otv,
              otherTaxes: line.otherTaxes,
              withholding: line.withholding,
            },
            origin: {
              name: line.name,
              sellerCode: line.sellerCode,
              gtin: line.gtin,
              factor: found?.factor ?? ONE,
            },
          };
        })
      )
    );
  };
  const startSheet = ({
    date,
    number,
    sheet,
    supplier,
  }: Extract<z.output<typeof startInput>, { source: "sheet" }>) => {
    const lines = sheetLines(sheet);
    if (lines === null)
      return refuse(
        "INVALID",
        "Dosyada Barkod ya da Ürün adı ile Miktar sütunu bulunamadı. İlk satıra sütun adlarını yazın.",
        { field: "file" }
      );
    if (lines.length === 0)
      refuse("INVALID", "Dosyada ürün satırı yok.", { field: "file" });
    return openWith(
      "file",
      draftOf(
        supplier,
        number,
        date ?? clock.today(),
        lines.map(
          ({ code, discountRate, name, quantity, unitPrice, vatRate }) => {
            const sellerCode = code === "" ? null : code;
            const found = matched(supplier, { name, sellerCode }, [sellerCode]);
            return {
              head: found?.head ?? null,
              quantity,
              unitPrice:
                unitPrice ??
                (found === null ? null : lastPrice(found.head, found.factor)),
              discountRate,
              vatRate:
                vatRate ??
                (found === null
                  ? world.companyRate()
                  : purchaseVat(found.head)),
              origin: {
                name: name === "" ? code : name,
                sellerCode,
                gtin: null,
                factor: found?.factor ?? ONE,
                ...(vatRate === null ? { takesCardVat: true } : {}),
                ...(unitPrice === null ? { takesCardPrice: true } : {}),
              },
            };
          }
        )
      )
    );
  };
  const startManual = ({
    date = clock.today(),
    number,
    order,
    supplier,
  }: Extract<z.output<typeof startInput>, { source: "manual" }>) => {
    if (order === undefined)
      return openWith("manual", draftOf(supplier, number, date, []));
    refuseTwice(world.accountOf(supplier), number);
    const draft = cards.renew(
      documents.convert([order], "purchase_invoice", { date })
    );
    if (number !== "")
      documents.updateDraft(draft.id, draft.version, { externalRef: number });
    return openWith("order", draft.id);
  };

  // --- Okutma -----------------------------------------------------------------------------
  const isRead = (receiving: string, variant: string, serial: string) =>
    (read.one<{ total: number | null }>(
      `SELECT SUM(qty) AS total FROM retail_receiving_scan
        WHERE receiving_id = ? AND variant_id = ? AND serial_no = ?`,
      receiving,
      variant,
      serial
    )?.total ?? 0) > 0;
  const addRead = (
    receiving: string,
    head: VariantHead,
    reading: {
      readonly quantity: number;
      readonly lot: string;
      readonly expires: string | null;
      readonly serial: string;
      readonly gtin: string;
      readonly raw: string;
      readonly accept: readonly string[];
    }
  ) => {
    const { accept, expires, gtin, lot, quantity, raw, serial } = reading;
    if (head.tracking === "serial") {
      if (head.expiryKind === "none")
        refuse(
          "INVALID",
          `${head.name} tek tek izleniyor: parçayı stoğa tek tek ekleyin.`,
          { field: "code" }
        );
      if (serial === "")
        refuse("INVALID", `${head.name}: kutunun karekodunu okutun.`, {
          field: "code",
        });
      if (isRead(receiving, head.variantId, serial))
        refuse("CONFLICT", "Bu kutu okutuldu.", { field: "code" });
      const problem = stock.serials.inboundProblem(
        head.variantId as VariantId,
        serial
      );
      if (problem !== null)
        refuse("CONFLICT", problem.message, { field: "code" });
    }
    if (head.tracking === "lot" && lot === "")
      refuse("INVALID", `${head.name} için lot no yazın.`, {
        field: "lot",
        details: { reason: "lotMissing", product: head.productId },
      });
    if (head.expiryKind !== "none" && expires === null)
      refuse("INVALID", `${head.name} için son tarihi yazın.`, {
        field: "expiresOn",
        details: { reason: "expiryMissing", product: head.productId },
      });
    askFirst(accept, [
      expires !== null && head.expiryKind !== "none" && expires < clock.today()
        ? {
            word: "expired",
            text: `${head.name}: son tarihi ${dayText(expires)} idi, geçmiş. Tedarikçiye geri verin. Yine de alınsın mı?`,
          }
        : null,
    ]);
    const row = scans.insert({
      receiving_id: receiving,
      variant_id: head.variantId,
      gtin,
      serial_no: serial,
      lot_no: lot,
      expires_on: expires,
      qty: quantity,
      raw,
      scanned_at: data.now(),
    });
    return {
      scan: row.id,
      product: head.productId,
      code: head.code,
      name: head.name,
      unit: head.unit,
      quantity,
      total: (
        read.one<{ total: number }>(
          `SELECT SUM(qty) AS total FROM retail_receiving_scan
            WHERE receiving_id = ? AND variant_id = ?`,
          receiving,
          head.variantId
        ) as { total: number }
      ).total,
    };
  };

  // --- Kesinleştirme ----------------------------------------------------------------------
  const post = (
    row: ReceivingRow,
    options: { readonly shelfLabels: boolean; readonly acceptExtras: boolean }
  ) => {
    const result = compare(row);
    if (result.unmapped > 0)
      refuse(
        "INVALID",
        `${String(result.unmapped)} satırın ürünü belli değil. Satırları ürünlerinizle eşleyin.`,
        { details: { reason: "unmapped" } }
      );
    const reads = readsOf(row.id);
    if (reads.length === 0)
      refuse("INVALID", "Okutulan ürün yok. Gelen ürünleri okutun.", {
        details: { reason: "nothingRead" },
      });
    if (
      result.extras.length > 0 &&
      row.source === "file" &&
      !options.acceptExtras
    )
      refuse(
        "INVALID",
        "Belgede olmayan ürün okutuldu. Satırı kontrol edin ya da belgesiz almayı onaylayın.",
        { details: { reason: "extras" } }
      );
    const received = receivedOf(row.id);
    // The document says what came; what did not is kept in words, for the supplier to be told.
    if (row.source !== "file")
      writeLines(row, () => linesToPost(row), {
        note:
          [documentOf(row).note, missingText(result.lines)]
            .filter(Boolean)
            .join("\n") || null,
      });
    const draft = documentOf(row);
    const document = documents.finalize(draft.id, draft.version);

    /** One of a product without VAT, its ÖTV and other taxes in it: what is paid over what came, or what should have come. */
    const costs = new Map<string, { amount: number; expected: number }>();
    for (const line of document.lines) {
      const variant = (line.item as { id: string }).id;
      const kept = costs.get(variant) ?? { amount: 0, expected: 0 };
      costs.set(variant, {
        amount: kept.amount + line.lineTotal - line.vatAmount,
        expected: kept.expected + expectedOf(line),
      });
    }
    const costOf = (variant: string): Price4 => {
      const paid = costs.get(variant);
      if (paid === undefined) return 0 as Price4;
      const pieces = Math.max(paid.expected, received.get(variant) as number);
      return mulDiv(paid.amount * KURUS, ONE, pieces) as Price4;
    };
    const before = new Map(
      [...received.keys()].map((variant) => [
        variant,
        stock.onHand(variant as VariantId),
      ])
    );
    stock.goods.receive({
      source: { type: DOCUMENT_SOURCE, id: document.id },
      date: document.date,
      lines: reads.map(({ expires, lot, quantity, serial, variant }) => ({
        variantId: variant as VariantId,
        warehouseId: world.shop(),
        quantity: quantity as Qty4,
        unitCost: costOf(variant),
        lot,
        expiresOn: expires,
        ...(serial === "" ? {} : { serials: [serial] }),
      })),
    });
    for (const variant of received.keys()) {
      const head = world.headOf(variant);
      const cost = withVat(costOf(variant), purchaseVat(head));
      if (cost > 0 && cost !== head.purchasePrice)
        product.variants.setPurchasePrice(variant as VariantId, cost);
      if (options.shelfLabels && (before.get(variant) as number) <= 0)
        labels.enqueue({
          variantId: variant,
          kind: "shelf",
          reason: "receiving",
          newPrice: head.salePrice,
        });
    }
    receivings.update(row.id, receivings.require(row.id).version, {
      status: "posted",
      posted_at: data.now(),
    });
    world.outputs.render({ output: OUTPUT.receivingSlip, record: row.id });
    return { ...service.get(row.id), number: document.number };
  };

  world.outputs.register(
    sheetOutput(
      {
        key: "purchase.receiving",
        output: OUTPUT.receivingSlip,
        heading: "GELEN ÜRÜNLER",
        boxes: [
          { label: "Tedarikçi", value: "facts.supplier" },
          { label: "Belge tarihi", value: "facts.date | day" },
          { label: "Mal kabul", value: "facts.postedAt | datetime" },
        ],
        cells: [
          { label: "Kod", value: "line.code" },
          { label: "Ürün", value: "line.name" },
          { label: "Belgede", value: "line.expected", isNumber: true },
          { label: "Gelen", value: "line.received", isNumber: true },
          { label: "Tutar", value: "line.amount | money", isNumber: true },
        ],
        totals: "breakdown",
        signatures: ["TESLİM EDEN", "TESLİM ALAN"],
      },
      {
        frozen: (id) => receivings.require(id).status === "posted",
        live: (id) => {
          const row = receivings.require(id);
          return row.status === "cancelled"
            ? { document: { subtitle: `${numberOf(row)} · İPTAL` } }
            : {};
        },
        read: (id) => {
          const row = receivings.require(id);
          const document = documentOf(row);
          const { extras, lines, shortNote } = compare(row);
          return {
            no: numberOf(row),
            facts: {
              supplier: (
                service.get(id) as unknown as { supplier_name: string }
              ).supplier_name,
              date: document.date,
              postedAt: row.posted_at,
              ...knownBreakdown(document),
              note: shortNote === null ? null : `${SHORT}${shortNote}`,
            },
            lines: [
              ...lines.map((line) => ({
                code: line.code ?? line.supplierCode ?? "",
                name: line.name,
                expected: said(line.expected, line.unit ?? ""),
                received: said(line.received, line.unit ?? ""),
                amount: line.amount,
              })),
              ...extras.map(({ code, name, received, unit }) => ({
                code,
                name: `${name} (belgede yok)`,
                expected: said(0, unit),
                received: said(received, unit),
                // Taken without a cost beside an invoice; by hand it is not on the document yet.
                amount: row.source === "file" ? 0 : null,
              })),
            ],
          };
        },
      }
    )
  );

  registry.sources.push({
    module: "purchase",
    find: (search, limit) =>
      service
        .list({
          search,
          filters: {},
          sort: { field: "date", direction: "desc" },
          offset: 0,
          limit,
        })
        .rows.map((row) =>
          hit(
            "receiving",
            row.id,
            (row.number as string | null) ?? "Taslak mal kabul",
            row.supplier_name as string
          )
        ),
  });

  const lineValues = {
    quantity: IN.quantity.optional(),
    unitPrice: IN.price.optional(),
    discountRate: z.number().int().min(0).max(10_000).optional(),
  };

  return {
    ...record(RECEIVING as never, service),
    ...operationTable(operations, "purchase", {
      "purchase.receiving.start": operation({
        input: startInput,
        undo: "Mal kabul açıldı",
        run: (input) =>
          input.source === "xml"
            ? startXml(input)
            : input.source === "sheet"
              ? startSheet(input)
              : startManual(input),
      }),
      "purchase.receiving.compare": operation({
        input: z.object({ id: IN.id }),
        run: ({ id }) => compare(receivings.require(id)),
      }),
      "purchase.receiving.scans": operation({
        input: z.object({ id: IN.id }),
        run: ({ id }) =>
          read.all(
            `SELECT s.id AS scan, p.id AS product, p.code AS code, p.name AS name, u.symbol AS unit,
                s.qty AS quantity, NULLIF(s.lot_no, '') AS lotNo, s.expires_on AS expiresOn,
                NULLIF(s.serial_no, '') AS serialNo, s.scanned_at AS at,
                EXISTS (SELECT 1 FROM retail_receiving_scan r WHERE r.reverses_id = s.id) AS isUndone
              FROM retail_receiving_scan s JOIN product_variant v ON v.id = s.variant_id
              JOIN product_product p ON p.id = v.product_id JOIN product_unit u ON u.id = p.base_unit_id
              WHERE s.receiving_id = ? AND s.reverses_id IS NULL ORDER BY s.scanned_at DESC, s.id DESC LIMIT 200`,
            id
          ),
      }),
      "purchase.receiving.scan": operation({
        input: z
          .object({
            id: IN.id,
            code: z.string().trim().max(500).default(""),
            product: IN.id.optional(),
            quantity: IN.quantity.default(ONE),
            lot: z.string().trim().max(64).optional(),
            expiresOn: IN.day.optional(),
            accept: IN.accept,
          })
          .refine(({ code, product: id }) => code !== "" || id !== undefined, {
            message: "Barkod okutun ya da ürün seçin.",
            path: ["code"],
          }),
        write: true,
        run: ({
          accept,
          code,
          expiresOn,
          id,
          lot,
          product: chosen,
          quantity,
        }) => {
          opened(id);
          if (chosen !== undefined)
            return addRead(id, world.variantOf(chosen), {
              quantity,
              lot: lot ?? "",
              expires: expiresOn ?? null,
              serial: "",
              gtin: "",
              raw: "",
              accept,
            });
          const found = scan(code);
          if (found === null)
            return refuse("NOT_FOUND", "Bu barkod kayıtlı değil.", {
              field: "code",
              details: { reason: "unknownCode", code },
            });
          return addRead(id, found.variant, {
            quantity:
              found.serialNo === null
                ? mulDiv(found.quantity, quantity, ONE)
                : ONE,
            lot: lot ?? found.lotNo ?? "",
            expires: expiresOn ?? found.expiresOn,
            serial: found.serialNo ?? "",
            gtin: found.gtin ?? "",
            raw: code,
            accept,
          });
        },
      }),
      "purchase.receiving.unscan": operation({
        input: z.object({ id: IN.id, scan: IN.id }),
        write: true,
        run: ({ id, scan: taken }) => {
          opened(id);
          const row = read.one<StoredRow & Record<string, unknown>>(
            "SELECT * FROM retail_receiving_scan WHERE id = ? AND receiving_id = ? AND qty > 0",
            taken,
            id
          );
          if (row === undefined)
            return refuse("NOT_FOUND", "Okutma bulunamadı.");
          const { expires_on, gtin, lot_no, serial_no, variant_id } = row;
          if (
            read.one(
              "SELECT 1 FROM retail_receiving_scan WHERE reverses_id = ?",
              taken
            ) !== undefined
          )
            refuse("WRONG_STATUS", "Bu okutma geri alınmış.");
          scans.insert({
            receiving_id: id,
            variant_id,
            gtin,
            serial_no,
            lot_no,
            expires_on,
            qty: -(row.qty as number),
            raw: "",
            reverses_id: taken,
            scanned_at: data.now(),
          });
          return {};
        },
      }),
      "purchase.receiving.fill": operation({
        input: z.object({ id: IN.id }),
        write: true,
        run: ({ id }) => {
          const { lines } = compare(opened(id));
          let filled = 0;
          let waiting = 0;
          for (const { difference, product: chosen, tracking } of lines) {
            if (chosen === null || difference >= 0) continue;
            if (tracking !== "none") {
              waiting += 1;
              continue;
            }
            addRead(id, world.variantOf(chosen), {
              quantity: -difference,
              lot: "",
              expires: null,
              serial: "",
              gtin: "",
              raw: "",
              accept: [],
            });
            filled += 1;
          }
          return { filled, waiting };
        },
      }),
      "purchase.receiving.mapItem": operation({
        input: z.object({
          id: IN.id,
          line: IN.id,
          product: IN.id,
          /** The product's unit the supplier sells it in: a carton. */
          productUnit: IN.id.nullable().default(null),
        }),
        undo: "Ürün eşlendi",
        run: ({ id, line: wanted, product: chosen, productUnit }) => {
          const row = opened(id);
          const line = documentOf(row).lines.find((each) => each.id === wanted);
          if (line === undefined)
            return refuse("NOT_FOUND", "Belge satırı bulunamadı.");
          const head = world.variantOf(chosen);
          const factor = factorOfUnit(head.variantId, productUnit);
          const origin = purchases.originOf(line);
          writeLines(row, (lines) =>
            lines.map((each) =>
              each.id === wanted
                ? {
                    ...each,
                    item: { type: "product.variant", id: head.variantId },
                    itemCode: head.code,
                    description: head.name,
                    tracksStock: true,
                    ...priced(
                      origin?.takesCardPrice === true
                        ? lastPrice(head, factor)
                        : isUnpriced(line)
                          ? null
                          : line.unitPrice,
                      { ...origin, factor }
                    ),
                    ...(origin?.takesCardVat === true
                      ? vatOf(head, purchaseVat(head))
                      : {}),
                  }
                : each
            )
          );
          const { accountId } = documentOf(row);
          for (const [kind, code] of [
            ["seller-code", origin?.sellerCode],
            ["name", origin?.name],
          ] as const)
            if (code)
              product.supplierItems.remember({
                supplierId: accountId as AccountId,
                kind,
                code,
                variantId: head.variantId,
                productUnitId: productUnit as ProductUnitId | null,
              });
          return compare(row);
        },
      }),
      "purchase.receiving.line": operation({
        input: z
          .object({
            id: IN.id,
            line: IN.id.optional(),
            product: IN.id.optional(),
            remove: z.boolean().default(false),
            ...lineValues,
          })
          .refine((input) => (input.line ?? input.product) !== undefined, {
            message: "Ürün seçin.",
            path: ["product"],
          }),
        undo: "Belge satırı",
        run: ({
          discountRate,
          id,
          line: wanted,
          product: chosen,
          quantity,
          remove,
          unitPrice,
        }) => {
          const row = opened(id);
          if (wanted === undefined) {
            const head = world.variantOf(chosen as string);
            writeLines(row, (lines) => [
              ...lines,
              purchases.lineInput({
                head,
                quantity: quantity ?? receivedOf(id).get(head.variantId) ?? ONE,
                unitPrice: unitPrice ?? lastPrice(head),
                discountRate: discountRate ?? 0,
                vatRate: purchaseVat(head),
              }),
            ]);
          } else
            writeLines(row, (lines) => {
              if (!lines.some((line) => line.id === wanted))
                refuse("NOT_FOUND", "Belge satırı bulunamadı.");
              return lines.flatMap((line) =>
                line.id !== wanted
                  ? [line]
                  : remove
                    ? []
                    : [
                        {
                          ...line,
                          ...(quantity === undefined
                            ? {}
                            : {
                                quantity: quantity as Qty4,
                                specialVatBase:
                                  line.specialVatBase === null ||
                                  line.specialVatBase === undefined
                                    ? null
                                    : (mulDiv(
                                        line.specialVatBase,
                                        quantity,
                                        line.quantity
                                      ) as Kurus),
                              }),
                          ...(unitPrice === undefined
                            ? {}
                            : priced(
                                unitPrice,
                                omit(
                                  (line.priceBasis ?? {}) as Record<
                                    string,
                                    unknown
                                  >,
                                  "takesCardPrice"
                                )
                              )),
                          ...(discountRate === undefined
                            ? {}
                            : {
                                discountRates: [discountRate] as never,
                                discountAmount: 0 as never,
                              }),
                        },
                      ]
              );
            });
          return compare(row);
        },
      }),
      // The VAT at the end of the document: no line is asked for its own.
      "purchase.receiving.vat": operation({
        input: z.object({
          id: IN.id,
          /** Each line by its id, one still unwritten by its product's. */
          lines: z
            .array(
              z.object({
                line: IN.id,
                vatRate: percent,
                exemptionCode: z.string().max(10).nullable().default(null),
                withholding: z
                  .object({
                    code: z.string().max(10),
                    numerator: z.number().int().optional(),
                    denominator: z.number().int().optional(),
                  })
                  .nullable()
                  .default(null),
              })
            )
            .max(20_000),
          /** Where the supplier's VAT is not the one worked out, a rate each. */
          vatCorrections: z
            .array(
              z.object({
                rate: percent,
                difference: z.number().int(),
                /** What the rate was worked out on: another base makes it out of date. */
                base: z.number().int(),
              })
            )
            .max(20)
            .default([]),
        }),
        undo: "Belgenin KDV'si",
        run: ({ id, lines: said, vatCorrections }) => {
          const row = opened(id);
          const bySaid = new Map(said.map((each) => [each.line, each]));
          writeLines(
            row,
            (lines) =>
              [...lines, ...unwritten(row, lines)].map((line) => {
                const variant = variantOfLine(line);
                const chosen = bySaid.get(line.id ?? (variant as string));
                // A special base is the supplier's own statement of the gold in the line.
                if (
                  chosen === undefined ||
                  (line.specialVatBase ?? null) !== null
                )
                  return line;
                return {
                  ...line,
                  ...vatOf(
                    variant === null ? null : world.headOf(variant),
                    chosen.vatRate,
                    chosen.exemptionCode
                  ),
                  withholding: chosen.withholding as LineInput["withholding"],
                };
              }),
            { vatCorrections: vatCorrections as never }
          );
          return compare(row);
        },
      }),
      "purchase.receiving.check": operation({
        input: z.object({ id: IN.id, version: IN.version }),
        undo: "Mal kabul kontrol edildi",
        run: ({ id, version }) => {
          opened(id);
          receivings.update(id, version, { status: "checked" });
          return service.get(id);
        },
      }),
      "purchase.receiving.post": operation({
        input: z.object({
          id: IN.id,
          version: IN.version,
          shelfLabels: z.boolean().default(false),
          acceptExtras: z.boolean().default(false),
        }),
        write: true,
        run: ({ id, version, ...options }) => {
          const row = opened(id);
          if (row.version !== version)
            refuse(
              "CONFLICT",
              "Bu mal kabul başka bir yerde değişti. Yeniden açın."
            );
          return post(row, options);
        },
      }),
      "purchase.receiving.cancel": operation({
        input: z.object({
          id: IN.id,
          version: IN.version,
          reason: IN.why,
        }),
        write: true,
        run: ({ id, reason, version }) => {
          const row = receivings.require(id);
          if (row.status === "cancelled")
            refuse("WRONG_STATUS", "Bu mal kabul iptal edilmiş.");
          const document = documentOf(row);
          if (row.status === "posted") {
            stock.reverse({ type: DOCUMENT_SOURCE, id: document.id });
            documents.cancel(document.id, { reason, date: clock.today() });
          }
          receivings.update(id, version, { status: "cancelled" });
          return service.get(id);
        },
      }),
      "purchase.documents": operation({
        input: z.object({ supplier: IN.id, ...page }),
        run: ({ limit, offset, supplier }) =>
          toldPage(
            readPage(data.db, {
              select: `d.id AS document, d.type AS type, COALESCE(NULLIF(d.external_ref, ''), d.number) AS number,
                d.date AS date, ${KNOWN_TOTAL}, r.id AS receiving, b.id AS returnList,
                CASE WHEN r.status IN ('scanning', 'checked') THEN 'draft'
                  WHEN r.status = 'cancelled' OR EXISTS (SELECT 1 FROM commercialdocument_event e
                    WHERE e.document_id = d.id AND e.kind IN ('cancelled', 'rejected')) THEN 'cancelled'
                  ELSE d.status END AS status`,
              from: `commercialdocument_document d JOIN party_account a ON a.id = d.account_id
              LEFT JOIN retail_receiving r ON r.document_id = d.id
              LEFT JOIN retail_return_list b ON b.document_id = d.id`,
              where: {
                sql: `a.contact_id = ? AND d.deleted_at IS NULL
                AND d.type IN ('purchase_order', 'purchase_invoice', 'purchase_return')`,
                params: [supplier],
              },
              orderBy: "d.date DESC, d.created_at DESC, d.id",
              offset,
              limit,
            }),
            contentsOf
          ),
      }),
      "purchase.netCost": operation({
        input: z.object({
          listPrice: IN.price,
          discount: z.number().int().min(0).max(10_000).default(0),
          bonusBase: IN.quantity.nullable().default(null),
          bonus: IN.quantity.nullable().default(null),
        }),
        run: (terms) => ({ netCost: netCost(terms) }),
      }),
      "purchase.return.create": operation({
        input: z.object({
          supplier: IN.id,
          date: IN.day.optional(),
          note: IN.note,
          lines: z
            .array(
              z.object({
                product: IN.id,
                quantity: IN.quantity,
                lot: IN.id.nullable().default(null),
                /** The box's or the piece's own code. */
                code: z.string().trim().max(500).default(""),
                unitPrice: IN.price.optional(),
              })
            )
            .min(1, "İade edilecek ürün ekleyin.")
            .max(2_000),
        }),
        write: true,
        run: ({ date, lines, note, supplier }) => {
          const document = purchases.sendBack({
            supplier,
            note,
            ...(date === undefined ? {} : { date }),
            lines: lines.map(
              ({ code, lot, product: id, quantity, unitPrice }) => {
                const head = world.variantOf(id);
                return {
                  head,
                  quantity: head.tracking === "serial" ? ONE : quantity,
                  lotId: lot,
                  serialId:
                    head.tracking === "serial"
                      ? boxes.find(head, code).id
                      : null,
                  unitPrice,
                };
              }
            ),
          });
          return {
            document: document.id,
            number: document.number,
            payable: document.totals.payable,
            unpriced: document.lines.filter(isUnpriced).length,
          };
        },
      }),
      "purchase.return.cancel": operation({
        input: z.object({
          document: IN.id,
          reason: IN.why,
        }),
        write: true,
        run: ({ document: id, reason }) => {
          if (documents.get(id)?.type !== "purchase_return")
            refuse("NOT_FOUND", "İade belgesi bulunamadı.");
          stock.reverse({ type: DOCUMENT_SOURCE, id });
          documents.cancel(id, { reason, date: clock.today() });
          return {};
        },
      }),
    }),
  };
};

export { purchaseModule };
