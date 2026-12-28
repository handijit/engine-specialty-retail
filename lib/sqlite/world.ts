import {
  createSequences,
  createStore,
  readCompany,
} from "@handijitcom/data/sqlite";
import type { DataContext, Sequences, Store } from "@handijitcom/data/sqlite";
import type { Outputs } from "@handijitcom/doc-template/sqlite";
import {
  createDocTemplateStore,
  createOutputs,
} from "@handijitcom/doc-template/sqlite";
import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import {
  createCommercialDocumentService,
  createSalesInvoices,
} from "@handijitcom/domain-commercial-document/sqlite";
import type {
  CommercialDocumentService,
  SalesInvoiceContact,
  SalesInvoices,
} from "@handijitcom/domain-commercial-document/sqlite";
import { createEmployeeService } from "@handijitcom/domain-employee/sqlite";
import type { EmployeeService } from "@handijitcom/domain-employee/sqlite";
import type { ContactId } from "@handijitcom/domain-party";
import {
  contactRecordService,
  createPartyStore,
} from "@handijitcom/domain-party/sqlite";
import type {
  ContactRecordService,
  PartyStore,
} from "@handijitcom/domain-party/sqlite";
import type {
  GroupId,
  ProductEvent,
  ProductId,
  UnitId,
  VariantId,
} from "@handijitcom/domain-product";
import { companyVatRate, VAT_RATE_SETTING } from "@handijitcom/app-kit";
import { createPosService } from "@handijitcom/domain-pos/sqlite";
import { createProductService } from "@handijitcom/domain-product/sqlite";
import type { ProductService } from "@handijitcom/domain-product/sqlite";
import { instantToZonedTime } from "@handijitcom/date";
import { uniqueKey } from "@handijitcom/data";
import type { Kurus, Pct2, Rate6 } from "@handijitcom/decimal";
import type { MovementId, WarehouseId } from "@handijitcom/domain-stock";
import type { MovementKindDefinition } from "@handijitcom/domain-treasury";
import {
  createStockService,
  stockItem,
} from "@handijitcom/domain-stock/sqlite";
import type { StockItem, StockService } from "@handijitcom/domain-stock/sqlite";
import { createTreasuryService } from "@handijitcom/domain-treasury/sqlite";
import type { TreasuryService } from "@handijitcom/domain-treasury/sqlite";
import type {
  GoldKind,
  RetailProgramDefinition,
} from "@handijitcom/engine-specialty-retail";
import {
  CONTACT_KINDS,
  PRODUCT_FLAGS,
  SETTING_DEFAULTS,
} from "@handijitcom/engine-specialty-retail";
import {
  BANK_ACCOUNTS_SETTING,
  serviceRecordOps,
} from "@handijitcom/engine-kit";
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

import { createCardFollow } from "./card-follow";
import type { CardFollow } from "./card-follow";
import { RETAIL_MIGRATION_CHAIN } from "./chain";
import { createMerge } from "./contact-merge";
import { DOCUMENT_RULES } from "./document-rules";
import { createReader, refuse } from "./kit";
import type { Reader } from "./kit";
import { RETAIL_TABLE, SETTING_TABLE } from "./schema";
import type { RetailTableName } from "./schema";
import { movementDocuments } from "./sources";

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
  /** The decimals its quantity is written with: 0 for a piece, 3 for a kilogram. */
  readonly decimals: number;
  /** A service is sold and never in stock. */
  readonly kind: "stock" | "service";
  readonly tracking: "none" | "lot" | "serial";
  readonly expiryKind: string;
  readonly groupId: string | null;
  /** What a sale of it takes now: its card's rate, else its group's, else the company's. */
  readonly vatRate: number;
  /** The same for buying it. */
  readonly purchaseVatRate: number;
  /** Why it is sold without VAT (GİB's code); null with VAT, and where neither the card nor its group says. */
  readonly exemptionCode: string | null;
  readonly salePrice: number | null;
  readonly purchasePrice: number | null;
  /** What it is to a jeweller; null for what is not gold. */
  readonly gold: GoldKind | null;
  readonly barcode: string | null;
};

/** A product's price as it was and as it is now; null for none. */
type PriceChanged = {
  readonly variantId: string;
  readonly before: number | null;
  readonly after: number | null;
};

/** Why a finished sale may not be voided, given back or invoiced on its own page. */
type SaleRule = {
  readonly void?: string | null;
  readonly return?: string;
  readonly invoice?: string;
};

type ServiceCard = {
  readonly code: string;
  readonly name: string;
};

/** What keeps the day from being closed, and the page that has it. */
type DayBlocker = { readonly action: string; readonly text: string };

/** What the modules tell each other, by name; a module that is off is simply not there. */
type Registry = {
  /** Told of every write of a card (`domain-product`'s events), before and after it. */
  readonly productListeners: ((event: ProductEvent) => void)[];
  /** Told of a price the day's table changed for the whole product (an official list). */
  readonly priceListeners: ((change: PriceChanged) => void)[];
  /** Told after "Geri al" took a step back: later writes that cannot be undone may stand on it. */
  readonly undoListeners: (() => void)[];
  /** The scans that open reminders by themselves: run again once a merge of two cards is taken back. */
  readonly scans: (() => unknown)[];
  /** Told of the stock's movements when they are written, their undoing among them. */
  readonly movementListeners: ((movements: readonly MovementId[]) => void)[];
  /** What Ctrl+K finds. */
  readonly sources: SearchSource[];
  /** What another module keeps a finished sale from; null when it has no say. */
  readonly saleRules: ((cart: string) => SaleRule | null)[];
  /** What must be finished before the day is closed. */
  readonly dayBlockers: (() => readonly DayBlocker[])[];
  /** The record services other records name (a reference's text in an export). */
  readonly services: Map<string, RecordService>;
};

/** One open file's services (`createWorld`). */
/** A till this far off its count is asked about: 1.000 of its own currency. */
const LARGE_DIFFERENCE = 100_000 as Kurus;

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
  readonly treasury: TreasuryService;
  readonly employee: EmployeeService;
  readonly invoices: SalesInvoices;
  readonly contacts: ContactRecordService;
  /** What waits for a person follows their card. */
  readonly cards: CardFollow;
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
  /** Where bought scrap gold waits to be melted ("HURDA"), made when the first piece comes. */
  readonly scrapStore: () => WarehouseId;
  /** The card of a product's one variant; a missing product is refused. */
  readonly variantOf: (product: string) => VariantHead;
  readonly headOf: (variant: string) => VariantHead;
  /** The heads of the products a condition over `p` and `v` picks, by name. */
  readonly headsWhere: (
    where: string,
    params: readonly string[]
  ) => readonly (VariantHead & { readonly brand: string })[];
  /** The heads of products already picked, read at once. */
  readonly headsOf: (
    variants: readonly string[]
  ) => ReadonlyMap<string, VariantHead>;
  /** A person's account in a currency (default lira), opened when they have none yet. */
  readonly accountOf: (contact: string, currency?: string) => string;
  /** The person an account belongs to, as they are now. */
  readonly holderOf: (account: string) => Holder;
  /** What a currency is worth in lira now; null when nobody wrote the day's price. */
  readonly rateOf: (currency: string) => Rate6 | null;
  /** Runs a write whose money the user already said yes to; what it posts reads `answered`. */
  readonly answering: <Result>(
    accept: readonly string[],
    run: () => Result
  ) => Result;
  readonly answered: () => readonly string[];
  /** The company's wall time now, `YYYY-MM-DDTHH:MM`. */
  readonly wall: () => string;
  /** Refuses what another module keeps a finished sale from. */
  readonly checkSale: (cart: string, action: keyof SaleRule) => void;
  /** Why a module keeps a finished sale from it; null when none does. */
  readonly saleRule: (cart: string, action: keyof SaleRule) => string | null;
  /** The VAT rate of what has no card (`Pct2`): Ayarlar › Firma › "KDV oranı". */
  readonly companyRate: () => number;
  /** The card a service is sold with (a repair, a fee), made when it is first needed. */
  readonly serviceCard: (card: ServiceCard) => VariantHead;
  /** Who works here, by name; empty for nobody. */
  readonly staffName: (staff: string) => string;
};

/** A head as it is read: its card's own VAT rate, null where its group or the company gives it. */
type HeadRow = Omit<VariantHead, "purchaseVatRate" | "vatRate"> & {
  readonly brand: string;
  readonly ownVat: number | null;
};
const HEAD_SQL = `SELECT v.id AS variantId, p.id AS productId, p.code AS code, p.name AS name,
    u.symbol AS unit, u.decimals AS decimals, p.tracking AS tracking, p.kind AS kind, p.expiry_kind AS expiryKind, p.group_id AS groupId,
    p.brand AS brand, p.vat_rate AS ownVat, p.exemption_code AS exemptionCode, v.sale_price AS salePrice, v.purchase_price AS purchasePrice,
    json_extract(p.custom_json, '$.gold') AS gold,
    (SELECT b.code FROM product_barcode b WHERE b.variant_id = v.id AND b.deleted_at IS NULL
      ORDER BY b.product_unit_id IS NOT NULL, b.created_at, b.id LIMIT 1) AS barcode
  FROM product_variant v JOIN product_product p ON p.id = v.product_id
  JOIN product_unit u ON u.id = p.base_unit_id
  WHERE p.deleted_at IS NULL AND v.deleted_at IS NULL`;

/** Whose account it is, as a paper names them. */
type Holder = SalesInvoiceContact & { readonly id: ContactId };
const HOLDER_SQL = `SELECT c.id AS id, c.name AS name, c.first_name AS firstName, c.last_name AS lastName,
    c.tax_number AS taxNumber, c.tax_office AS taxOffice, c.address AS address, c.district AS district,
    c.city AS city, c.country AS country, c.postal_code AS postalCode, c.email AS email,
    c.phone_e164 AS phone, c.einvoice_status AS eInvoiceStatus FROM party_contact c`;

/** The papers a person may stand on, each found by an index: an import taken back asks for every row. */
const CONTACT_PAPERS = [
  {
    name: "sipariş ya da fatura",
    sql: `SELECT 1 FROM party_account a JOIN commercialdocument_document d ON d.account_id = a.id
      WHERE a.contact_id = ? AND a.deleted_at IS NULL AND d.deleted_at IS NULL`,
  },
  {
    name: "iade listesi",
    sql: "SELECT 1 FROM retail_return_list WHERE supplier_contact_id = ? AND deleted_at IS NULL",
  },
  {
    name: "emanet ve borç",
    sql: "SELECT 1 FROM retail_item_debt WHERE contact_id = ? AND deleted_at IS NULL",
  },
  {
    name: "tamir kaydı",
    sql: `SELECT 1 FROM party_account a JOIN workorder_work_order o ON o.customer_account_id = a.id
      WHERE a.contact_id = ? AND a.deleted_at IS NULL AND o.deleted_at IS NULL`,
  },
  {
    name: "reçete",
    sql: "SELECT 1 FROM retail_claim WHERE (patient_contact_id = ?1 OR institution_contact_id = ?1) AND deleted_at IS NULL",
  },
] as const;

const SHOP_CODE = "MAĞAZA";
const SCRAP_CODE = "HURDA";

/** The day's price that is a currency's rate. */
const RATE_KEYS: Readonly<Record<string, string>> = {
  USD: "currency.usd",
  EUR: "currency.eur",
  "HAS-G": "gold.24",
};

/** What a sale does to a till: earned money, unlike a debt collected or paid. */
const TILL_KINDS: readonly (MovementKindDefinition & {
  readonly label: string;
})[] = (
  [
    ["sale", "Satış", "in"],
    ["sale_return", "Satış iadesi", "out"],
    ["purchase", "Alım", "out"],
    ["purchase_return", "Alım iadesi", "in"],
    ["change", "Para üstü", "any"],
    ["claim_period", "Kuruma faturalanan", "out"],
  ] as const
).map(([id, label, sign]) => ({
  id,
  label,
  sign,
  manual: true,
  internal: false,
  pnl: true,
}));

/** What an account is written with beside the package's kinds. */
const PARTY_KINDS = [
  "gold_debt",
  "labour",
  "wastage",
  "claim_deduction",
  "exam_fee",
] as const;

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
    undoListeners: [],
    scans: [],
    movementListeners: [],
    dayBlockers: [],
    saleRules: [],
    sources: [],
    services: new Map(),
  };

  // The services made below follow a merge through here: what names a card or its account moves.
  const moved = (type: string) => (from: string, to: string) => {
    merge(type, from, to);
  };
  // A movement's moment is a business fact: it is the company's day, a sample's past one too.
  const facts = { ...data, now: clock.now };
  const treasury = createTreasuryService(facts, {
    ledger: () => party.ledger,
    requireReversalReason: true,
    extraMovementKinds: TILL_KINDS,
    ask: {
      overDebt: true,
      largeDifference: LARGE_DIFFERENCE,
      futureDate: true,
    },
  });
  const party = createPartyStore(data, {
    cash: treasury.cashBridge,
    kinds: PARTY_KINDS,
    // A paper and a held product keep the person they name, also when an import is taken back.
    isContactInUse: (id) => {
      const used = CONTACT_PAPERS.find(
        ({ sql }) => read.one(`${sql} LIMIT 1`, id) !== undefined
      );
      return used === undefined
        ? null
        : `Bu kişi silinemez: ${used.name} içinde geçiyor.`;
    },
    onAccountMerge: moved("party.account"),
    onContactMerge: moved("party.contact"),
    tables: RETAIL_MIGRATION_CHAIN.flatMap(({ tables }) => tables),
    onContactUnmerge: () => {
      for (const scan of registry.scans) scan();
    },
  });
  const people = contactRecordService(party, {
    context: data,
    today: clock.today,
    keyedBy: "contact",
    currencies: program.currencies,
    kinds: Object.fromEntries(
      CONTACT_KINDS.filter(({ value }) =>
        program.contactKinds.includes(value)
      ).map((kind) => [
        kind.value,
        {
          kind: kind.side,
          ...("role" in kind ? { roles: [kind.role] } : {}),
        },
      ])
    ),
    // Who works here has a card too, and is nobody's customer.
    extension: {
      from: "JOIN party_contact w ON w.id = c.id AND w.kind <> 'employee'",
    },
    rateOf: (currency) => rateOf(currency),
  });
  const contacts: ContactRecordService = {
    ...people,
    save: (save, previous) => {
      const write = () => people.save(save, previous);
      return save.id === null ? write() : cards.through([save.id], write);
    },
  };
  /** A currency's lira rate now, as the day's table has it; null when nobody wrote one. */
  const rateOf = (currency: string): Rate6 | null => {
    const row = read.one<{ buy: number | null; sell: number | null }>(
      `SELECT buy_price AS buy, sell_price AS sell FROM retail_daily_price
        WHERE kind = 'daily' AND price_key = ? AND priced_on <= ? AND deleted_at IS NULL
        ORDER BY priced_on DESC LIMIT 1`,
      RATE_KEYS[currency] as string,
      clock.today()
    );
    const price = row?.buy ?? row?.sell ?? null;
    return price === null ? null : ((price * 100) as Rate6);
  };
  const stock = createStockService(facts, {
    negativeStock: () => "allow",
    onEvent: (event) => {
      if (event.type === "stock.movement.posted")
        for (const listener of registry.movementListeners)
          listener(event.movementIds);
    },
  });
  const settings = createSettingStore(data, {
    table: SETTING_TABLE,
    defaults: {
      ...SETTING_DEFAULTS,
      [BANK_ACCOUNTS_SETTING]: [],
      [VAT_RATE_SETTING]: program.vatRate,
    },
  });
  // The program's own rate is its default, so there is always one.
  const companyRate = (): Pct2 => companyVatRate(settings) as Pct2;
  const product = createProductService(data, {
    companyRate,
    flags: PRODUCT_FLAGS.map(({ value }) => value),
    onEvent: (event) => {
      stock.onProductEvent(event);
      for (const listener of registry.productListeners) listener(event);
    },
  });
  // A card an older version removed under its papers is still whose papers they are.
  const holderOf = (account: string): Holder =>
    read.one<Holder>(
      `${HOLDER_SQL} WHERE c.id = (SELECT contact_id FROM party_account WHERE id = ?)`,
      account
    ) as Holder;
  const employee = createEmployeeService(data, { contacts: party.contacts });
  const documents = createCommercialDocumentService(data, {
    ledger: party.ledger,
    partyOf: holderOf,
    // Selling it already made the debt: a sale's invoice posts none.
    unpostedTypes: [...SALES_INVOICE_TYPES, "proforma"],
  });
  const merge = createMerge(data, {
    party,
    stock,
    product,
    documents,
    treasury,
    employee,
  });

  const carts = createPosService(data).carts;
  const waitingCarts = `FROM pos_cart WHERE customer_type = 'party.contact'
    AND status IN ('open', 'held') AND deleted_at IS NULL`;
  const cards = createCardFollow(data, documents, {
    follow: (contact, renewed) => {
      for (const cart of read.all<{
        id: string;
        version: number;
        customer_name: string;
      }>(
        `SELECT id, version, customer_name ${waitingCarts} AND customer_id = ?`,
        contact
      )) {
        const customerName = renewed("name", cart.customer_name);
        if (customerName !== cart.customer_name)
          carts.update(cart.id, cart.version, { customerName });
      }
    },
    waiting: `SELECT customer_id AS id ${waitingCarts}`,
  });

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
  const scrapStore = (): WarehouseId =>
    read.one<{ id: WarehouseId }>(
      `SELECT id FROM stock_warehouse WHERE code = ? AND deleted_at IS NULL LIMIT 1`,
      SCRAP_CODE
    )?.id ??
    stock.warehouses.save({
      id: null,
      code: SCRAP_CODE,
      name: "Hurda",
      kind: "warehouse",
    });
  const item = stockItem(facts, product, stock, {
    warehouse: shop,
    documentOf: movementDocuments(read),
    supplierName: (account) => holderOf(account).name,
  });

  const missing = (): never => refuse("NOT_FOUND", "Ürün bulunamadı.");
  /** The VAT of the goods of one list: a rate hangs on the card's own and its group, so each is asked for once. */
  const vatOnce = (): typeof product.vat.resolve => {
    const kept = new Map<string, ReturnType<typeof product.vat.resolve>>();
    return (card, purpose) => {
      const key = JSON.stringify([
        purpose,
        card.groupId,
        card.vatRate,
        card.exemptionCode,
      ]);
      const vat = kept.get(key) ?? product.vat.resolve(card, purpose);
      kept.set(key, vat);
      return vat;
    };
  };
  const headOf = (
    { ownVat, ...row }: HeadRow,
    vatOf = product.vat.resolve
  ): VariantHead & {
    readonly brand: string;
  } => {
    const card = {
      id: row.productId as ProductId,
      groupId: row.groupId as GroupId | null,
      vatRate: ownVat as Pct2 | null,
      exemptionCode: row.exemptionCode,
    };
    const sale = vatOf(card, "sale");
    return {
      ...row,
      vatRate: sale.rate,
      exemptionCode: sale.exemptionCode,
      purchaseVatRate: vatOf(card, "purchase").rate,
    };
  };
  const headWhere = (where: string, id: string): VariantHead => {
    const row = read.one<HeadRow>(`${HEAD_SQL} AND ${where}`, id);
    return row === undefined ? missing() : headOf(row);
  };
  const variantOf = (id: string): VariantHead =>
    headWhere("p.id = ? ORDER BY v.created_at, v.id LIMIT 1", id);
  const headsWhere: RetailWorld["headsWhere"] = (where, params) => {
    const vatOf = vatOnce();
    return read
      .all<HeadRow>(
        `${HEAD_SQL} AND ${where} ORDER BY p.name_sort, p.id`,
        ...params
      )
      .map((row) => headOf(row, vatOf));
  };
  const outputs = createOutputs({
    data,
    store: createDocTemplateStore(data),
    company: () => companyLetterhead(data, settings),
    stylesheet,
  });
  const saleRule: RetailWorld["saleRule"] = (cart, action) =>
    registry.saleRules
      .map((rule) => rule(cart)?.[action])
      .find((text): text is string => Boolean(text)) ?? null;
  let answers: readonly string[] = [];
  return {
    ...engine,
    answered: () => answers,
    answering: (accept, run) => {
      const before = answers;
      answers = accept;
      try {
        return run();
      } finally {
        answers = before;
      }
    },
    program,
    stylesheet,
    data,
    operations,
    clock,
    read,
    registry,
    sequences: createSequences(data),
    party,
    treasury,
    employee,
    invoices: createSalesInvoices(documents, {
      contactOf: holderOf,
      company: () => readCompany(data),
      eInvoice: true,
      customer: {
        name: program.term("customer"),
        of: program.term("customer.gen"),
      },
    }),
    contacts,
    cards,
    product,
    stock,
    item,
    documents,
    settings,
    companyRate,
    outputs: {
      ...outputs,
      register: (provider) =>
        outputs.register({
          ...provider,
          choices: DOCUMENT_RULES[provider.code] ?? {},
        }),
    },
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
    scrapStore,
    variantOf,
    serviceCard: ({ code, name }) =>
      variantOf(
        read.one<{ id: string }>(
          `SELECT id FROM product_product
            WHERE code_key = ? AND kind = 'service' AND deleted_at IS NULL`,
          uniqueKey(code)
        )?.id ??
          product.products.save({
            id: null,
            code,
            name,
            kind: "service",
            baseUnitId: product.units
              .list()
              .find(({ symbol }) => symbol === "adet")?.id as UnitId,
            priceIncludesVat: true,
            variants: [{ id: null, key: "new", sku: code }],
          })
      ),
    saleRule,
    checkSale: (cart, action) => {
      const text = saleRule(cart, action);
      if (text !== null) refuse("WRONG_STATUS", text);
    },
    headOf: (id) => headWhere("v.id = ?", id),
    headsWhere,
    headsOf: (variants) =>
      new Map(
        headsWhere("v.id IN (SELECT value FROM json_each(?))", [
          JSON.stringify(variants),
        ]).map((head) => [head.variantId, head])
      ),
    accountOf: (contact, currency = "TRY") =>
      contacts.get(contact) === null
        ? refuse("NOT_FOUND", "Kişi bulunamadı.", { field: "contact" })
        : party.accounts.ensure(contact as ContactId, currency).id,
    holderOf,
    rateOf,
    wall: () => {
      const { date, time } = instantToZonedTime(Date.parse(clock.now()));
      return `${date}T${time.slice(0, 5)}`;
    },
    staffName: (staff) =>
      (employee.staff.get(staff as never) as { name: string }).name,
  };
};

/**
 * How much of a batch is in stock (`Qty4`), as SQL: what the balance holds, and the boxes in
 * stock of a product followed box by box, whose movements are kept by their number. The index of
 * the balances by batch holds only rows with one, and is used only when the query says so.
 */
const lotQuantity = (lot: string): string =>
  `(COALESCE((SELECT SUM(b.quantity) FROM stock_balance b JOIN stock_warehouse w
      ON w.id = b.warehouse_id AND w.kind <> 'virtual' WHERE b.lot_key = ${lot} AND b.lot_key <> ''), 0)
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
  SaleRule,
  ServiceCard,
  StoredRow,
  VariantHead,
  WorldOptions,
};
export { createWorld, hit, lotQuantity, TILL_KINDS };
