import { createSequences, createStore } from "@handijitcom/data/sqlite";
import type { DataContext, Sequences, Store } from "@handijitcom/data/sqlite";
import type { Outputs } from "@handijitcom/doc-template/sqlite";
import {
  createDocTemplateStore,
  createOutputs,
} from "@handijitcom/doc-template/sqlite";
import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import { createCommercialDocumentService } from "@handijitcom/domain-commercial-document/sqlite";
import type { CommercialDocumentService } from "@handijitcom/domain-commercial-document/sqlite";
import {
  contactRecordService,
  createPartyStore,
} from "@handijitcom/domain-party/sqlite";
import type {
  ContactRecordService,
  PartyStore,
} from "@handijitcom/domain-party/sqlite";
import type { ProductEvent, VariantId } from "@handijitcom/domain-product";
import { createProductService } from "@handijitcom/domain-product/sqlite";
import type { ProductService } from "@handijitcom/domain-product/sqlite";
import type { WarehouseId } from "@handijitcom/domain-stock";
import {
  createStockService,
  stockItem,
} from "@handijitcom/domain-stock/sqlite";
import type { StockItem, StockService } from "@handijitcom/domain-stock/sqlite";
import type { RetailProgramDefinition } from "@handijitcom/engine-specialty-retail";
import {
  PRODUCT_FLAGS,
  SETTING_DEFAULTS,
} from "@handijitcom/engine-specialty-retail";
import { serviceRecordOps } from "@handijitcom/engine-kit";
import type {
  RecordDefinition,
  RecordService,
  SearchHit,
} from "@handijitcom/engine-kit";
import {
  companyLetterhead,
  createCompanyClock,
  createSettingStore,
} from "@handijitcom/engine-kit/sqlite";
import type {
  CompanyClock,
  EngineWorld,
  OperationTable,
  OperationWorld,
  SearchSource,
  SettingStore,
} from "@handijitcom/engine-kit/sqlite";

import { moveContact } from "./contact-merge";
import { createReader, refuse } from "./kit";
import type { Reader } from "./kit";
import { RETAIL_TABLE, SETTING_TABLE } from "./schema";
import type { RetailTableName } from "./schema";

/** A stored row as a module reads it. */
type StoredRow = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
};

/** What a world is made with. */
type WorldOptions = {
  readonly program: RetailProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()`). */
  readonly stylesheet: string;
};

/** The one variant a retail card has, with what its rows on screen and on paper say. */
type VariantHead = {
  readonly variantId: VariantId;
  readonly productId: string;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly tracking: "none" | "lot" | "serial";
  readonly expiryKind: string;
  readonly groupId: string | null;
  readonly vatRate: number;
  readonly salePrice: number | null;
  readonly purchasePrice: number | null;
  readonly barcode: string | null;
};

/** A product's price as it was and as it is now; null for none. */
type PriceChanged = {
  readonly variantId: string;
  readonly before: number | null;
  readonly after: number | null;
};

/** A receipt of goods that was made final. */
type Received = {
  readonly receivingId: string;
  readonly documentId: string;
  readonly boxes: readonly {
    readonly variantId: string;
    readonly gtin: string;
    readonly serialNo: string;
    readonly lotNo: string;
    readonly expiresOn: string | null;
  }[];
};

/** What the modules tell each other, by name; a module that is off is simply not there. */
type Registry = {
  /** Told of every write of a card (`domain-product`'s events), before and after it. */
  readonly productListeners: ((event: ProductEvent) => void)[];
  /** Told of a price the day's table changed for the whole product (an official list). */
  readonly priceListeners: ((change: PriceChanged) => void)[];
  /** Told when goods came in for good, with the boxes read (a notice list of a sector). */
  readonly receivedListeners: ((received: Received) => void)[];
  /** What Ctrl+K finds. */
  readonly sources: SearchSource[];
  /** The record services other records name (a reference's text in an export). */
  readonly services: Map<string, RecordService>;
};

/** One open file's services (`createWorld`). */
type RetailWorld = EngineWorld & {
  readonly program: RetailProgramDefinition;
  readonly stylesheet: string;
  readonly data: DataContext;
  readonly operations: OperationWorld;
  readonly clock: CompanyClock;
  readonly settings: SettingStore;
  readonly outputs: Outputs;
  readonly read: Reader;
  readonly registry: Registry;
  readonly sequences: Sequences;
  readonly party: PartyStore;
  readonly contacts: ContactRecordService;
  readonly product: ProductService;
  readonly stock: StockService;
  readonly item: StockItem;
  readonly documents: CommercialDocumentService;
  /** The store of one of the engine's own tables. */
  readonly store: <R extends StoredRow = StoredRow>(
    table: RetailTableName
  ) => Store<R>;
  /** The nine operations of a record a service keeps. */
  readonly record: (
    definition: RecordDefinition<never>,
    service: RecordService
  ) => OperationTable;
  /** The shop's own warehouse ("MAĞAZA"), made at the first start. */
  readonly shop: () => WarehouseId;
  /** The card of a product's one variant; a missing product is refused. */
  readonly variantOf: (product: string) => VariantHead;
  readonly headOf: (variant: string) => VariantHead;
  /** A supplier's or a customer's lira account. */
  readonly accountOf: (contact: string) => string;
};

const HEAD_SQL = `SELECT v.id AS variantId, p.id AS productId, p.code AS code, p.name AS name,
    u.symbol AS unit, p.tracking AS tracking, p.expiry_kind AS expiryKind, p.group_id AS groupId,
    p.vat_rate AS vatRate, v.sale_price AS salePrice, v.purchase_price AS purchasePrice,
    (SELECT b.code FROM product_barcode b WHERE b.variant_id = v.id AND b.deleted_at IS NULL
      ORDER BY b.product_unit_id IS NOT NULL, b.created_at, b.id LIMIT 1) AS barcode
  FROM product_variant v JOIN product_product p ON p.id = v.product_id
  JOIN product_unit u ON u.id = p.base_unit_id
  WHERE p.deleted_at IS NULL AND v.deleted_at IS NULL`;

/** The papers a person may stand on. */
const CONTACT_PAPERS = [
  {
    name: "sipariş ya da fatura",
    sql: `SELECT 1 FROM commercialdocument_document d JOIN party_account a ON a.id = d.account_id
      WHERE a.contact_id = ? AND d.deleted_at IS NULL`,
  },
  {
    name: "iade listesi",
    sql: "SELECT 1 FROM retail_return_list WHERE supplier_contact_id = ? AND deleted_at IS NULL",
  },
  {
    name: "emanet ve borç",
    sql: "SELECT 1 FROM retail_item_debt WHERE contact_id = ? AND deleted_at IS NULL",
  },
] as const;

const SHOP_CODE = "MAĞAZA";

/**
 * One open file's services, made once and handed to every module: engine-kit's world, the
 * company's clock, the settings, the outputs and the domain services the modules share.
 */
const createWorld = (
  engine: EngineWorld,
  { program, stylesheet }: WorldOptions
): RetailWorld => {
  const { context, serviceImports, undo } = engine;
  const { data, transaction } = context;
  const operations: OperationWorld = {
    isModuleOn: program.isModuleOn,
    track: undo.track,
    transaction,
  };
  const clock = createCompanyClock(data);
  const read = createReader(context.db);
  const registry: Registry = {
    productListeners: [],
    priceListeners: [],
    receivedListeners: [],
    sources: [],
    services: new Map(),
  };

  // The services made below follow a merge through here: what names a card or its account moves.
  const movers: ((type: string, from: string, to: string) => void)[] = [];
  const moved = (type: string) => (from: string, to: string) => {
    for (const move of movers) move(type, from, to);
  };
  const party = createPartyStore(data, {
    onAccountMerge: moved("party.account"),
    onContactMerge: moved("party.contact"),
  });
  const cards = contactRecordService(party, {
    context: data,
    today: clock.today,
    keyedBy: "contact",
    kinds: {
      customer: { kind: "customer" },
      supplier: { kind: "supplier" },
    },
  });
  // A paper and a held product keep the person they name.
  const contacts: typeof cards = {
    ...cards,
    remove: (row, previous) => {
      const used = CONTACT_PAPERS.find(
        ({ sql }) => read.one(`${sql} LIMIT 1`, row.id) !== undefined
      );
      if (used !== undefined)
        refuse(
          "WRONG_STATUS",
          `Bu kişi silinemez: ${used.name} içinde geçiyor.`
        );
      cards.remove(row, previous);
    },
  };
  const stock = createStockService(data, { negativeStock: () => "allow" });
  const product = createProductService(data, {
    flags: PRODUCT_FLAGS.map(({ value }) => value),
    onEvent: (event) => {
      stock.onProductEvent(event);
      for (const listener of registry.productListeners) listener(event);
    },
  });
  const documents = createCommercialDocumentService(data, {
    ledger: party.ledger,
    partyOf: (account) => {
      const { contact } = read.one(
        "SELECT contact_id AS contact FROM party_account WHERE id = ?",
        account
      ) as { contact: string };
      // A card on a paper is never removed, so it is there.
      const card = contacts.get(contact) as Readonly<Record<string, unknown>>;
      return {
        name: card.name as string,
        taxNumber: (card.tax_number as string | null) ?? null,
        taxOffice: (card.tax_office as string | null) ?? null,
        address: (card.address as string | null) ?? null,
        phone: (card.phone as string | null) ?? null,
      };
    },
    // Selling it already made the debt: a sale's invoice posts none.
    unpostedTypes: [...SALES_INVOICE_TYPES, "proforma"],
  });
  movers.push(
    (type, from, to) => {
      if (type === "party.account")
        documents.movePartyAccount(from as never, to as never);
    },
    (type, from, to) => {
      stock.moveSubject(type, from, to);
      product.moveSubject(type, from, to);
    },
    (type, from, to) => {
      if (type === "party.contact") moveContact(data, from, to);
    }
  );

  const shop = (): WarehouseId => {
    const found = read.one<{ id: WarehouseId }>(
      `SELECT id FROM stock_warehouse WHERE kind = 'store' AND deleted_at IS NULL
        ORDER BY created_at, id LIMIT 1`
    );
    return (
      found?.id ??
      stock.warehouses.save({
        id: null,
        code: SHOP_CODE,
        name: "Mağaza",
        kind: "store",
      })
    );
  };
  const item = stockItem(data, product, stock, {
    warehouse: shop,
    supplierName: (account) =>
      (
        read.one(
          `SELECT c.name AS name FROM party_account a JOIN party_contact c ON c.id = a.contact_id
          WHERE a.id = ?`,
          account
        ) as { name: string }
      ).name,
  });

  const missing = (): never => refuse("NOT_FOUND", "Ürün bulunamadı.");
  return {
    ...engine,
    program,
    stylesheet,
    data,
    operations,
    clock,
    read,
    registry,
    sequences: createSequences(data),
    party,
    contacts,
    product,
    stock,
    item,
    documents,
    settings: createSettingStore(data, {
      table: SETTING_TABLE,
      defaults: SETTING_DEFAULTS,
    }),
    outputs: createOutputs({
      data,
      store: createDocTemplateStore(data),
      company: () => companyLetterhead(data),
      stylesheet,
    }),
    store: <R extends StoredRow = StoredRow>(table: RetailTableName) =>
      createStore<R>(data, RETAIL_TABLE[table]),
    record: (definition, service) => {
      registry.services.set(definition.id, service);
      return serviceRecordOps(definition, service, {
        track: undo.track,
        transaction,
        batches: serviceImports,
        isModuleOn: program.isModuleOn,
        text: program.text,
        refs: (name) => registry.services.get(name),
      });
    },
    shop,
    variantOf: (id) =>
      read.one<VariantHead>(
        `${HEAD_SQL} AND p.id = ? ORDER BY v.created_at, v.id LIMIT 1`,
        id
      ) ?? missing(),
    headOf: (id) =>
      read.one<VariantHead>(`${HEAD_SQL} AND v.id = ?`, id) ?? missing(),
    accountOf: (contact) => {
      const card = contacts.get(contact);
      return (
        (card?.account_id as string | null | undefined) ??
        refuse("NOT_FOUND", "Kişi bulunamadı.", { field: "supplier" })
      );
    },
  };
};

/**
 * How much of a batch is in stock (`Qty4`), as SQL: what the balance holds, and the boxes in
 * stock of a product followed box by box, whose movements are kept by their number.
 */
const lotQuantity = (lot: string): string =>
  `(COALESCE((SELECT SUM(b.quantity) FROM stock_balance b JOIN stock_warehouse w
      ON w.id = b.warehouse_id AND w.kind <> 'virtual' WHERE b.lot_key = ${lot}), 0)
    + (SELECT COUNT(*) FROM stock_serial n JOIN stock_serial_state s ON s.serial_id = n.id
      WHERE n.lot_id = ${lot} AND s.status = 'in_stock') * 10000)`;

/** A row's title and code for the search. */
const hit = (
  kind: string,
  id: string,
  title: string,
  subtitle: string
): SearchHit => ({
  kind,
  id,
  title,
  subtitle,
});

export type {
  PriceChanged,
  Registry,
  RetailWorld,
  StoredRow,
  VariantHead,
  WorldOptions,
};
export { createWorld, hit, lotQuantity };
