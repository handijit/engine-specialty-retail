import {
  INVOICE,
  NUMBER_SERIES,
  NUMBERED_DOCUMENTS,
  OUTPUT,
  paymentType,
  TREASURY_METHODS,
  omit,
} from "@handijitcom/engine-specialty-retail";
import type { Kurus, Price4, Qty4 } from "@handijitcom/decimal";
import { newId } from "@handijitcom/data";
import { lineAmount, mulDiv } from "@handijitcom/decimal";
import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import type {
  CommercialDocument,
  DraftInput,
} from "@handijitcom/domain-commercial-document";
import {
  documentRecordService,
  seriesRecordService,
} from "@handijitcom/domain-commercial-document/sqlite";
import type { AccountId, ContactId } from "@handijitcom/domain-party";
import { saleDocument } from "@handijitcom/domain-pos";
import type {
  Cart,
  RecordRef,
  SaleDocumentLine,
} from "@handijitcom/domain-pos";
import { unitCodeOf } from "@handijitcom/domain-product";
import type { RecordService } from "@handijitcom/engine-kit";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { Gold } from "../gold";
import { goldText } from "../gold";
import type { GoodsMoves } from "../goods";
import { reasonOf } from "../exemption";
import { IN, refuse } from "../kit";
import { goldOf } from "../sales";
import type { Sales } from "../sales";
import { SALE_SOURCE, SCRAP_SOURCE } from "../sources";
import type { Till } from "../till";
import { withColumns } from "@handijitcom/engine-kit/sqlite";
import { documentColumns } from "../sale-list";
import type { RetailWorld } from "../world";

const [SALES_INVOICE, SALES_RETURN] = SALES_INVOICE_TYPES;
const ONE = 10_000;
const GOLD = "HAS-G";
const SCRAP_GIVEN = "Hurda teslimi";

/** A line as it was sold: it always says its goods, its name and its rate. */
type SoldLine = DraftInput["lines"][number] &
  Pick<SaleDocumentLine, "item" | "description" | "vatRate">;

/** `billing`: the debts collected, and the invoices of the sales and of what came back. */
const billingModule = (
  world: RetailWorld,
  {
    gold,
    goods,
    sales,
    till,
  }: {
    readonly gold: Gold;
    readonly goods: GoodsMoves;
    readonly sales: Sales;
    readonly till: Till;
  }
): OperationTable => {
  const {
    clock,
    documents,
    holderOf,
    invoices,
    operations,
    outputs,
    party: { ledger },
    program,
    read,
    registry,
    treasury,
  } = world;
  const { carts, returns } = sales.pos;

  const needCart = (id: string, kind: Cart["kind"], missing: string): Cart => {
    const cart = carts.get(id);
    return cart === null || cart.kind !== kind || cart.status !== "completed"
      ? refuse("NOT_FOUND", missing)
      : cart;
  };
  const invoiceOf = (cart: string, type: string): CommercialDocument | null => {
    const found = documents
      .list({
        types: [type],
        origin: { type: SALE_SOURCE, id: cart },
        limit: 50,
      })
      .rows.find(({ cancelledAt }) => cancelledAt === null);
    return found === undefined ? null : documents.get(found.id);
  };
  const needInvoice = (id: string): CommercialDocument => {
    const document = documents.get(id);
    return document === null ||
      !(SALES_INVOICE_TYPES as readonly string[]).includes(document.type)
      ? refuse("NOT_FOUND", "Fatura bulunamadı.")
      : document;
  };

  // --- Faturalar --------------------------------------------------------------------------
  /**
   * What is still owed of a sale's invoice: the debt is the sale's own, so the document has none.
   * Nothing is said of an invoice made out to somebody else than who owes it.
   */
  const leftOfSale = ({
    accountId,
    cancelledAt,
    finalizedAt,
    origin,
    type,
  }: Pick<
    CommercialDocument,
    "accountId" | "cancelledAt" | "finalizedAt" | "origin" | "type"
  >): { readonly open_amount?: number } => {
    if (
      type !== SALES_INVOICE ||
      origin?.type !== SALE_SOURCE ||
      finalizedAt === null ||
      cancelledAt !== null
    )
      return {};
    const debts = ledger.sourceDebts({
      sourceType: SALE_SOURCE,
      sourceId: origin.id,
    });
    return debts.every(({ movement }) => movement.accountId === accountId)
      ? {
          open_amount: debts.reduce(
            (sum, { movement }) => sum + movement.openAmount,
            0
          ),
        }
      : {};
  };
  const allInvoices = omit(
    documentRecordService(documents, {
      types: [...SALES_INVOICE_TYPES],
      row: (document) => ({
        contact: holderOf(document.accountId as string).id,
        sale: document.origin?.type === SALE_SOURCE ? document.origin.id : null,
        ...leftOfSale(document),
        lacks_e_document:
          document.finalizedAt !== null &&
          document.cancelledAt === null &&
          document.eDocumentNumber === null,
      }),
      filters: {
        "no-e-document": {
          query: (value) => ({ lacksEDocument: value === true }),
        },
      },
    }),
    "restore"
  );
  /** A person's invoices are asked for by their accounts, which the documents are kept on. */
  const invoiceRecord: typeof allInvoices = {
    ...allInvoices,
    list: ({ filters: { contact, ...filters }, ...query }) => {
      if (contact === undefined) return allInvoices.list({ ...query, filters });
      const account = (contact as readonly ContactId[]).flatMap((id) =>
        world.party.accounts.forContact(id).map((each) => each.id)
      );
      return account.length === 0
        ? { rows: [], total: 0 }
        : allInvoices.list({ ...query, filters: { ...filters, account } });
    },
  };
  registry.saleRules.push((id) => {
    if (invoiceOf(id, SALES_INVOICE) !== null)
      return {
        void: "Bu satışın faturası var. İade alın ya da önce faturayı iptal edin.",
      };
    if (invoiceOf(id, SALES_RETURN) !== null)
      return {
        void: "Bu iadenin faturası var. Önce iade faturasını iptal edin.",
      };
    const { completedAt, returnOfId } = carts.get(id) as Cart;
    const invoice =
      returnOfId === null ? null : invoiceOf(returnOfId, SALES_INVOICE);
    // An invoice made after the goods came back is made without them.
    return invoice !== null && invoice.createdAt > (completedAt as string)
      ? {
          void: "Satışın faturası bu iadeden sonra kesildi; iade iptal edilmez.",
        }
      : null;
  });

  const codeOf = (variant: string): string | null =>
    (
      read.one<{ code: string | null }>(
        `SELECT p.exemption_code AS code FROM product_variant v
        JOIN product_product p ON p.id = v.product_id WHERE v.id = ?`,
        variant
      ) as { code: string | null }
    ).code;
  /**
   * What an invoice's draft takes of a cart whose lines are said as they were sold, made out to
   * `contact`: the sale's own customer unless another one is chosen. What is owed for the sale stays
   * with who bought.
   */
  const draftOf = (
    cart: Cart,
    type: string,
    contact: string | undefined,
    {
      lines,
      ...terms
    }: { readonly lines: readonly SoldLine[] } & Partial<
      Omit<DraftInput, "lines" | "type">
    >
  ): { id: string; version: number } => {
    if (contact === undefined)
      return refuse(
        "WRONG_STATUS",
        `Fatura ${program.term("customer").toLocaleLowerCase("tr")} kaydına kesilir; bu satışta kimse seçilmemiş.`
      );
    if (invoiceOf(cart.id, type) !== null)
      refuse("CONFLICT", "Bu satışın faturası zaten var.");
    const { id, version } = documents.createDraft({
      type,
      date: clock.today(),
      accountId: world.accountOf(contact),
      origin: { type: SALE_SOURCE, id: cart.id },
      pricesIncludeVat: true,
      ...terms,
      lines: lines.map((line) => ({
        ...line,
        // A card that got its reason after the sale answers for what was sold before.
        exemptionCode:
          line.exemptionCode ??
          reasonOf({
            code: codeOf((line.item as RecordRef).id),
            name: line.description,
            rate: line.vatRate,
          }),
      })),
    });
    return { id, version };
  };
  /** The lines of a sale or a return with their units' codes. */
  const linesOf = (cart: Cart) => {
    const { lines, ...terms } = saleDocument(cart);
    return {
      ...terms,
      lines: lines.map((line, n) => {
        const { quantity, unit } = cart.lines[n] as Cart["lines"][number];
        // An amount a scale fixed is written as one of itself when no unit price gives it.
        return {
          ...line,
          description: nameOf(cart.lines[n] as Cart["lines"][number]),
          unitCode: line.quantity === quantity ? unitCodeOf(unit) : "C62",
        };
      }),
    };
  };
  /** A line as its slip names it: gold says its grams and its labour on the invoice too. */
  const nameOf = (line: Cart["lines"][number]): string => {
    const basis = goldOf(line);
    return basis === null
      ? line.name
      : `${line.name} · ${goldText(basis, line.name)}`;
  };
  /** What is left of a sale some of which came back before it was invoiced. */
  const remainingOf = (cart: Cart) => ({
    lines: returns
      .returnable(cart.id)
      .flatMap(({ amount, line, returnable }) => {
        if (returnable === 0) return [];
        const whole = lineAmount(returnable, line.unitPrice);
        const isMeasured = whole >= amount;
        return [
          {
            item: line.item,
            description: nameOf(line),
            vatRate: line.vatRate,
            exemptionCode: line.exemptionCode,
            specialVatBase:
              line.specialVatBase === null
                ? null
                : (mulDiv(line.vatBase, returnable, line.quantity) as Kurus),
            ...(isMeasured
              ? {
                  quantity: returnable,
                  unitPrice: line.unitPrice,
                  unitCode: unitCodeOf(line.unit),
                  discountAmount: (whole - amount) as Kurus,
                }
              : {
                  quantity: ONE as Qty4,
                  unitPrice: (amount * 100) as Price4,
                  unitCode: "C62",
                }),
          },
        ];
      }),
  });
  const returnsOf = (sale: string): readonly Cart[] =>
    carts
      .list({ returnOfId: sale, statuses: ["completed"], limit: 500 })
      .rows.map(({ id }) => carts.get(id) as Cart);

  /** The money's own account and rate of a way to pay, on the person's account in that currency. */
  const cashOf = (contact: string, method: string) => {
    const { currency = "TRY", kind } = paymentType(method) as NonNullable<
      ReturnType<typeof paymentType>
    >;
    return {
      accountId: world.accountOf(contact, currency) as AccountId,
      date: clock.today(),
      cashAccountId: till.accountOf(method, currency).id,
      method: TREASURY_METHODS[kind] as "cash",
      allocate: "oldest" as const,
      ...rateTerms(currency),
    };
  };
  /** The day's rate of a currency, as a movement takes it; lira has none. */
  const rateTerms = (currency: string) => {
    if (currency === "TRY") return {};
    const rate = world.rateOf(currency);
    return rate === null
      ? refuse("INVALID", "Önce günün fiyatını Fiyatlar'a yazın.", {
          details: { reason: "rateMissing" },
        })
      : { rate, rateDate: clock.today() };
  };
  const collected = (movement: string) => {
    const { id, number } = treasury.getMovement(movement as never);
    outputs.render({ output: OUTPUT.receipt, record: id });
    return { id, number };
  };

  return {
    ...world.record(
      INVOICE as never,
      withColumns(
        invoiceRecord as unknown as RecordService,
        documentColumns(world)
      )
    ),
    ...world.record(
      NUMBER_SERIES as never,
      seriesRecordService(documents, {
        types: NUMBERED_DOCUMENTS.map(({ value }) => value),
      }) as unknown as RecordService
    ),
    ...operationTable(operations, "billing", {
      "billing.collect": operation({
        input: z.object({
          contact: IN.id,
          amount: z
            .number()
            .int()
            .positive("Tutar sıfırdan büyük olmalı.")
            .max(1e13),
          method: z.enum(["cash", "card", "transfer", "usd", "eur", "gold"]),
          accept: IN.accept,
        }),
        write: true,
        run: ({ accept, amount, contact, method }) =>
          collected(
            ledger.collect({
              accept,
              ...cashOf(contact, method),
              amount: amount as Kurus,
            }).cash.sourceId
          ),
      }),
      // What the shop owes a supplier, paid with money or with scrap by its fine gold.
      "billing.pay": operation({
        input: z.object({
          contact: IN.id,
          amount: z
            .number()
            .int()
            .positive("Tutar sıfırdan büyük olmalı.")
            .max(1e13),
          method: z.enum(["cash", "transfer", "usd", "eur", "gold"]),
          note: IN.note,
          accept: IN.accept,
        }),
        write: true,
        run: ({ accept, amount, contact, method, note }) =>
          collected(
            ledger.pay({
              accept,
              ...cashOf(contact, method),
              amount: amount as Kurus,
              ...(note === "" ? {} : { description: note }),
            }).cash.sourceId
          ),
      }),
      "billing.pay.scrap": operation({
        input: z.object({
          contact: IN.id,
          product: IN.id,
          gross: IN.quantity,
          loss: z.number().int().min(0).max(ONE).default(0),
        }),
        write: true,
        run: ({ contact, ...given }) => {
          const { fine, head } = sales.goodsValue({
            ...given,
            source: "manual",
          });
          if (gold.cardOf(head)?.kind !== "scrap")
            refuse("INVALID", "Hurda ürününü seçin.", { field: "product" });
          const source = { type: SCRAP_SOURCE, id: newId() };
          goods.leave(source, [
            {
              head,
              warehouse: world.scrapStore(),
              quantity: given.gross,
              kind: "issue",
              note: SCRAP_GIVEN,
              lineId: head.variantId,
            },
          ]);
          const accountId = world.accountOf(contact, GOLD) as AccountId;
          const { id } = ledger.post({
            accountId,
            date: clock.today(),
            kind: "payment",
            side: "debit",
            amount: Math.round((fine as number) / 10) as Kurus,
            description: SCRAP_GIVEN,
            sourceType: source.type,
            sourceId: source.id,
            ...rateTerms(GOLD),
          });
          ledger.settle(accountId);
          return { movement: id, fine };
        },
      }),
      "billing.collect.reverse": operation({
        input: z.object({
          movement: IN.id,
          reason: IN.why,
        }),
        write: true,
        run: ({ movement, reason: why }) => {
          const row = treasury.getMovement(movement as never);
          if (row.partyAccountId === null)
            refuse("WRONG_STATUS", "Bu hareket bir tahsilat değil.");
          const back = treasury.takeBack(row.id, { reason: why });
          // A payment of a closed day goes back with a receipt of its own.
          for (const { id, number } of back)
            if (number !== null)
              outputs.render({ output: OUTPUT.receipt, record: id });
          return { movements: back.map(({ id }) => id) };
        },
      }),

      "billing.invoice.draft": operation({
        input: z.object({ sale: IN.id, contact: IN.id.optional() }),
        undo: "Fatura taslağı hazırlandı",
        run: ({ contact, sale }) => {
          const cart = needCart(sale, "sale", "Satış bulunamadı.");
          world.checkSale(sale, "invoice");
          const isWhole = returnsOf(sale).length === 0;
          const terms = isWhole ? linesOf(cart) : remainingOf(cart);
          if (terms.lines.length === 0)
            refuse("WRONG_STATUS", "Bu satışın tamamı iade edilmiş.");
          return draftOf(
            cart,
            SALES_INVOICE,
            contact ?? cart.customer?.id,
            terms
          );
        },
      }),
      "billing.invoice.return": operation({
        input: z.object({ sale: IN.id }),
        undo: "İade faturası taslağı hazırlandı",
        run: ({ sale }) => {
          const back = needCart(
            sale,
            "return",
            "Önce iade alın; iade faturası iadeden kesilir."
          );
          const invoice = invoiceOf(back.returnOfId as string, SALES_INVOICE);
          if (invoice === null || invoice.finalizedAt === null)
            return refuse(
              "WRONG_STATUS",
              "İade edilen satışın kesilmiş faturası yok."
            );
          if ((back.completedAt as string) < invoice.createdAt)
            refuse(
              "WRONG_STATUS",
              "Bu iade faturadan önce yapılmış; fatura zaten iadesiz kesildi."
            );
          return draftOf(
            back,
            SALES_RETURN,
            holderOf(invoice.accountId as string).id,
            linesOf(back)
          );
        },
      }),
      "billing.invoice.issue": operation({
        input: z.object({ invoice: IN.id, version: IN.version }),
        write: true,
        run: ({ invoice, version }) => {
          const draft = needInvoice(invoice);
          const cart = carts.get(draft.origin?.id as string) as Cart;
          if (
            draft.type === SALES_INVOICE &&
            returnsOf(cart.id).some(
              ({ completedAt }) => (completedAt as string) > draft.createdAt
            )
          )
            refuse(
              "WRONG_STATUS",
              "Taslaktan sonra iade alınmış; taslağı silip yeniden hazırlayın."
            );
          const issued = invoices.issue(invoice, version);
          if (issued.type === SALES_RETURN)
            documents.addReference(
              (
                invoiceOf(
                  cart.returnOfId as string,
                  SALES_INVOICE
                ) as CommercialDocument
              ).id,
              issued.id
            );
          outputs.render({ output: OUTPUT.invoice, record: issued.id });
          return { id: issued.id, number: issued.number };
        },
      }),
      // The paper alone is taken back, its number is never given again: the sale, its payment and its
      // goods stay as they are, and it can be invoiced anew.
      "billing.invoice.cancel": operation({
        input: z.object({ invoice: IN.id }),
        write: true,
        run: ({ invoice }) => {
          const { cancelledAt, finalizedAt, id, origin, type } =
            needInvoice(invoice);
          if (cancelledAt !== null)
            refuse("WRONG_STATUS", "Bu fatura zaten iptal edilmiş.");
          if (finalizedAt === null)
            refuse("WRONG_STATUS", "Bu fatura henüz taslak; taslağı silin.");
          if (
            type === SALES_INVOICE &&
            returnsOf(origin?.id as string).some(
              (back) => invoiceOf(back.id, SALES_RETURN) !== null
            )
          )
            refuse(
              "WRONG_STATUS",
              "Bu satışın iade faturası var. Önce onu iptal edin, taslaksa silin."
            );
          const { number } = documents.cancel(id, {
            reason: "Yanlış kesildi",
            date: clock.today(),
          });
          return { id, number };
        },
      }),
      "billing.invoice.of": operation({
        input: z.object({ sale: IN.id }),
        run: ({ sale }) => {
          const cart = carts.get(sale);
          const invoice =
            cart === null
              ? null
              : invoiceOf(
                  sale,
                  cart.kind === "return" ? SALES_RETURN : SALES_INVOICE
                );
          return invoice === null
            ? null
            : {
                id: invoice.id,
                number: invoice.number,
                isDraft: invoice.finalizedAt === null,
              };
        },
      }),
      "billing.invoice.detail": operation({
        input: z.object({ invoice: IN.id }),
        run: ({ invoice }) => {
          const document = needInvoice(invoice);
          // An institution's month is invoiced from its prescriptions, not from one sale.
          const cart = carts.get(document.origin?.id as string);
          return {
            document,
            sale:
              cart === null ? null : { id: cart.id, number: cart.receiptNo },
            contact: holderOf(document.accountId as string).id,
            related: invoices.related(invoice),
          };
        },
      }),
      "billing.invoice.eInvoice.check": operation({
        input: z.object({ invoice: IN.id }),
        run: ({ invoice }) => invoices.check(invoice),
      }),
      "billing.invoice.eInvoice": operation({
        input: z.object({ invoice: IN.id }),
        run: ({ invoice }) => invoices.file(invoice),
      }),
      "billing.invoice.eArchive.portal": operation({
        input: z.object({ invoice: IN.id }),
        run: ({ invoice }) => invoices.portal(invoice),
      }),
      "billing.invoice.eDocument": operation({
        input: z.object({
          invoice: IN.id,
          number: z.string().trim().max(40),
          uuid: z.string().trim().max(40),
        }),
        write: true,
        run: ({ invoice, number, uuid }) => {
          invoices.recordEDocument(invoice, {
            number: number === "" ? null : number,
            uuid: uuid === "" ? null : uuid,
          } as never);
          return {};
        },
      }),
    }),
  };
};

export { billingModule };
