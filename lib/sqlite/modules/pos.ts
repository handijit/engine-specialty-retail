import {
  CART_DAYS_SQL,
  paymentType,
  SALE,
  TREASURY_METHODS,
} from "@handijitcom/engine-specialty-retail";
import { allocate, mulDiv } from "@handijitcom/decimal";
import type { Kurus, Pct2, Price4, Qty4 } from "@handijitcom/decimal";
import type { AccountId } from "@handijitcom/domain-party";
import type { Cart, CartLine, JsonObject } from "@handijitcom/domain-pos";
import { readScan } from "@handijitcom/domain-pos";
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

import type { PeopleAccounts } from "../account";
import { goodsInput, paymentInput } from "../checkout";
import type { Checkout } from "../checkout";
import { goldText } from "../gold";
import { said } from "../goods";
import { identityInput } from "../idcheck";
import type { Identities } from "../idcheck";
import { askFirst, IN, lira, needWhole, NO_REASON, refuse } from "../kit";
import { bullionIn, goldOf } from "../sales";
import type { Sales } from "../sales";
import type { Scan } from "../scan";
import { usageInput } from "../usages";
import type { Usages } from "../usages";
import { CONTACT } from "../sources";
import { withColumns } from "@handijitcom/engine-kit/sqlite";
import { debtSql, OPEN_DEBT, saleColumns } from "../sale-list";
import { hit } from "../world";
import type { RetailWorld, StoredRow } from "../world";

/** Money taken for a sale that may stay with the shop, by the till or bank it went to. */
type KeptMoney = {
  readonly account: string;
  readonly amount: Kurus;
  readonly method: string;
};

const ONE = 10_000;

/** `Qty4` grams: more than a person brings to a counter. */
const HEAVY = 1_000 * ONE;
/** `Pct2`: more than melting ever takes. */
const MOST_LOSS = 2_500;
/** How many decimals a `Qty4` needs to be written whole. */
const decimalsOf = (quantity: number): number =>
  [0, 1, 2, 3].find((digits) => quantity % 10 ** (4 - digits) === 0) ?? 4;

const kurus = z.number().int().min(0).max(1e13);
const returnInput = z.object({
  sale: IN.id,
  lines: z
    .array(z.object({ line: IN.id, quantity: IN.quantity }))
    .min(1, "İade edilecek ürünü seçin."),
});
const discountInput = z
  .object({
    rate: z.number().int().min(0).max(ONE).default(0),
    amount: kurus.default(0),
    reason: z.string().trim().max(300).nullable().default(null),
  })
  .nullable();

/** `pos`: the register, the finished sales, the returns and gold bought over the counter. */
const posModule = (
  world: RetailWorld,
  {
    accounts,
    checkout,
    identities,
    sales,
    scan,
    usages,
  }: {
    readonly accounts: PeopleAccounts;
    readonly checkout: Checkout;
    readonly identities: Identities;
    readonly sales: Sales;
    readonly scan: Scan;
    readonly usages: Usages;
  }
): OperationTable => {
  const { clock, data, operations, read, record, registry, variantOf } = world;
  const { payments, printed } = checkout;
  const { pos } = sales;

  // --- What a page shows ------------------------------------------------------------------
  const lineView = (line: CartLine) => {
    const basis = goldOf(line);
    return {
      ...line,
      product: world.headOf((line.item as { id: string }).id).productId,
      detail:
        basis === null
          ? null
          : // The papers do not say it: it is the shop's to know which price it sold by.
            `${goldText(basis)}${basis.isByFine === true ? " · has altından hesaplandı" : ""}`,
      isMedicine:
        read.one(
          `SELECT 1 FROM product_flag f JOIN product_variant v ON v.product_id = f.product_id
            WHERE v.id = ? AND f.flag = 'medicine' AND f.deleted_at IS NULL`,
          (line.item as { id: string }).id
        ) !== undefined,
      gold:
        basis === null
          ? null
          : {
              ...basis,
              bullionTotal: bullionIn(basis, line),
              fineTotal: mulDiv(basis.fine, line.quantity, ONE),
            },
    };
  };
  const cartView = (cart: Cart) => ({
    ...cart,
    lines: cart.lines.map(lineView),
    ...sales.demands(cart),
    account: accountOf(cart),
  });
  const accountOf = (cart: Pick<Cart, "customer">) => {
    if (cart.customer === null) return null;
    // Everybody has a lira account from the day their card was opened.
    const { id } = world.party.accounts
      .forContact(cart.customer.id as never)
      .find(({ currency }) => currency === "TRY") as { id: string };
    return accounts.state(id);
  };
  const needCart = (id: string): Cart =>
    pos.carts.get(id) ?? refuse("NOT_FOUND", "Satış bulunamadı.");
  const needDone = (id: string): Cart => {
    const cart = needCart(id);
    return cart.completedAt === null
      ? refuse("NOT_FOUND", "Satış bulunamadı.")
      : cart;
  };
  const staffOf = (id: string | null) =>
    id === null ? null : { id, name: world.staffName(id) };

  // --- Satışlar ---------------------------------------------------------------------------
  const status = (): string => `CASE
    WHEN t.status = 'voided' THEN 'voided'
    WHEN t.kind <> 'sale' THEN t.kind
    WHEN ${OPEN_DEBT} = 0 THEN 'paid'
    WHEN ${debtSql("u.due_on")} < '${clock.today()}' THEN 'overdue'
    ELSE 'credit' END`;
  const saleSelect = (
    total = "t.total"
  ) => `t.id, t.version, t.created_at, t.updated_at, t.deleted_at,
    t.receipt_no AS number, t.completed_at, t.business_day AS day, t.customer_id AS contact,
    t.customer_name AS contact_name, t.staff_name, t.kind, ${status()} AS status, ${total} AS total,
    ${OPEN_DEBT} AS open_debt`;
  const DONE = "t.completed_at IS NOT NULL AND t.deleted_at IS NULL";
  const notEdited = (): never =>
    refuse(
      "WRONG_STATUS",
      "Tamamlanan satış değişmez; iptal edin ya da iade alın."
    );
  const plainSales: RecordService = {
    list: ({ filters, limit, offset, search, sort }) => {
      const { from = null, to = null } = (filters.day ?? {}) as {
        from?: string | null;
        to?: string | null;
      };
      return readPage<StoredRow>(data.db, {
        select: saleSelect(),
        from: "pos_cart t",
        where: allOf([
          { sql: DONE, params: [] },
          searchClause("t.search", search),
          inClause(status(), filters.status),
          ...(filters.contact === undefined
            ? []
            : [inClause("t.customer_id", filters.contact)]),
          ...(from === null
            ? []
            : [{ sql: "t.business_day >= ?", params: [from] }]),
          ...(to === null
            ? []
            : [{ sql: "t.business_day <= ?", params: [to] }]),
        ]),
        orderBy: `t.completed_at ${sort.direction === "asc" ? "ASC" : "DESC"}, t.id`,
        offset,
        limit,
      });
    },
    get: (id) =>
      read.one<StoredRow>(
        `SELECT ${saleSelect()} FROM pos_cart t WHERE t.id = ? AND ${DONE}`,
        id
      ) ?? null,
    save: notEdited,
    remove: notEdited,
  };
  const saleRecord = withColumns(plainSales, saleColumns(world));
  registry.sources.push({
    module: "pos",
    find: (search, limit) =>
      saleRecord
        .list({
          search,
          filters: {},
          sort: { field: "completed_at", direction: "desc" },
          offset: 0,
          limit,
        })
        .rows.map((row) =>
          hit(
            "sale",
            row.id,
            `Satış ${String(row.number)}`,
            String(row.contact_name)
          )
        ),
  });
  registry.dayBlockers.push(() => {
    const { n } = read.one(
      "SELECT COUNT(*) AS n FROM pos_cart WHERE status = 'held' AND deleted_at IS NULL"
    ) as { n: number };
    return n === 0
      ? []
      : [
          {
            action: "held",
            text: `${String(n)} satış beklemede; tamamlayın ya da silin.`,
          },
        ];
  });

  /** Why a finished sale is not cancelled any more, with what is done instead; null when it is. */
  const voidProblem = (
    cart: Cart,
    { canReturn, hasReturns }: { canReturn: boolean; hasReturns: boolean }
  ): string | null => {
    const instead =
      cart.kind === "sale" && canReturn ? " Bunun yerine iade alın." : "";
    if (cart.exchangeSaleId !== null)
      return "Bu iade bir değişimle yapıldı. Önce yeni satışı iptal edin.";
    if (hasReturns)
      return `Bu satıştan iade alındı, bütünü iptal edilemez.${instead}`;
    if (!checkout.isOfToday(cart))
      return `Bu kaydın kasası kapandı, iptal edilemez.${instead}`;
    return world.saleRule(cart.id, "void");
  };
  /** What a cancelled sale's customer paid in lira and may leave with the shop; goods go back. */
  const keepable = (cart: Cart): readonly KeptMoney[] =>
    cart.kind !== "sale" || cart.customer === null
      ? []
      : pos.payments
          .list({ cartId: cart.id })
          .flatMap(
            ({
              account,
              amountBase,
              currency,
              direction,
              method,
              reversesId,
            }) =>
              reversesId === null &&
              direction === 1 &&
              currency === "TRY" &&
              account !== null
                ? [{ account: account.id, amount: amountBase, method }]
                : []
          );
  const detail = (id: string) => {
    const cart = needDone(id);
    const returns =
      cart.kind === "sale"
        ? read.all<{ id: string; number: string; total: number; day: string }>(
            `SELECT id, receipt_no AS number, total, business_day AS day FROM pos_cart
              WHERE return_of_id = ? AND status = 'completed' ORDER BY completed_at, id`,
            id
          )
        : [];
    const labels = new Map(
      pos.methods.map(({ id: method, label }) => [method, label])
    );
    const canReturn =
      cart.kind === "sale" &&
      cart.status === "completed" &&
      pos.returns.returnable(id).some(({ returnable }) => returnable > 0);
    return {
      sale: saleRecord.get(id),
      cart: {
        ...cart,
        voidReason: cart.voidReason === NO_REASON ? "" : cart.voidReason,
        lines: cart.lines.map(lineView),
      },
      payments: pos.payments
        .list({ cartId: id })
        .filter(({ reversesId }) => reversesId === null)
        .map((payment) => ({
          ...payment,
          label: labels.get(payment.method) ?? "Değişim",
        })),
      returns,
      returnOf:
        cart.returnOfId === null
          ? null
          : {
              id: cart.returnOfId,
              number: needCart(cart.returnOfId).receiptNo,
            },
      voidProblem:
        cart.status === "completed"
          ? voidProblem(cart, { canReturn, hasReturns: returns.length > 0 })
          : null,
      canReturn,
      /** What may stay on the customer's account when the sale is cancelled, in kuruş. */
      keepable:
        cart.status === "completed"
          ? keepable(cart).reduce((sum, { amount }) => sum + amount, 0)
          : 0,
      identity: identities.of(id),
    };
  };

  // --- Paying -----------------------------------------------------------------------------
  const returnTerms = (
    { lines, sale }: z.output<typeof returnInput>,
    why: string
  ) => {
    const sold = pos.returns.returnable(sale);
    return {
      saleId: sale,
      reason: why,
      lines: lines.map(({ line: id, quantity }) => {
        const found = sold.find(({ line }) => line.id === id);
        // What was once sold in part comes back whole.
        if (found !== undefined && found.returnable !== quantity)
          needWhole(
            { name: found.line.name, decimals: found.line.unitDecimals },
            quantity,
            `quantity.${id}`
          );
        return { lineId: id, quantity: quantity as Qty4 };
      }),
    };
  };
  /**
   * A whole sale's discount spread over its lines, or taken off them all: the VAT base of gold is
   * each line's own.
   */
  const discountLines = (
    cart: Cart,
    discount: z.output<typeof discountInput>
  ): Cart => {
    const amounts = cart.lines.map((line) => line.gross);
    const gross = amounts.reduce((sum, each) => sum + each, 0);
    const taken =
      discount === null
        ? 0
        : Math.min(gross, mulDiv(gross, discount.rate, ONE) + discount.amount);
    const shares = allocate(taken, amounts, "largestShare");
    return cart.lines.reduce<Cart>((current, { id }, n) => {
      const line = current.lines.find((each) => each.id === id) as CartLine;
      return pos.carts.updateLine(id, line.version, {
        discount:
          discount === null
            ? null
            : { amount: shares[n] as Kurus, reason: discount.reason },
      }).cart;
    }, cart);
  };

  const cartVersion = { cart: IN.id, version: IN.version };
  /** Keeps the VAT bases written at the payment; the version the sale is then at. */
  const withVatBases = (
    { cart: id, version }: { cart: string; version: number },
    bases: readonly { readonly line: string; readonly base: number }[]
  ): number => {
    let cart = needCart(id);
    // A payment sent again, or a sale changed meanwhile, is answered by the completion itself.
    if (cart.completedAt !== null || cart.version !== version) return version;
    for (const { base, line: wanted } of bases) {
      const line = cart.lines.find((each) => each.id === wanted);
      if (line === undefined || goldOf(line) === null)
        return refuse("INVALID", "KDV matrahı yalnız altın satırına yazılır.", {
          field: "vatBase",
        });
      ({ cart } = pos.carts.updateLine(line.id, line.version, {
        priceBasis: { ...(line.priceBasis as JsonObject), vatBase: base },
      }));
    }
    return cart.version;
  };
  const complete = (
    { cart: id, version }: { cart: string; version: number },
    input: {
      readonly requestId: string;
      readonly payments: readonly z.output<typeof paymentInput>[];
      readonly exchange?: z.output<typeof returnInput> | null;
      readonly identity?: z.output<typeof identityInput> | null;
      readonly accept: readonly string[];
    }
  ) => {
    if (input.identity) identities.add(id, input.identity);
    const result = world.answering(input.accept, () =>
      pos.carts.complete(id, version, {
        requestId: input.requestId,
        payments: payments(input.payments),
        exchange: input.exchange
          ? returnTerms(input.exchange, "Değişim")
          : null,
      })
    );
    if (!result.isReplay) {
      if (result.exchange !== null) printed(result.exchange.cart);
      printed(result.cart);
    }
    return {
      id: result.cart.id,
      number: result.cart.receiptNo,
      total: result.cart.total,
      change: result.payments.reduce((sum, { change }) => sum + change, 0),
    };
  };

  /** What is unusual in gold brought to the counter: too much of it, or more money than it is worth. */
  const buybackDoubts = ({
    amount,
    ...goods
  }: z.output<typeof goodsInput> & { readonly amount: number | null }) => {
    const { fine, head, value } = sales.goodsValue(goods);
    return [
      fine !== null && goods.gross > HEAVY
        ? {
            word: "heavy",
            text: `${head.name} ${said(goods.gross, head.unit)} yazıldı. Gram doğru mu?`,
          }
        : null,
      goods.loss > MOST_LOSS
        ? {
            word: "loss",
            text: `${head.name} için fire %${String(goods.loss / 100).replace(".", ",")} yazıldı. Doğru mu?`,
          }
        : null,
      amount !== null && amount * 10 > value * 11
        ? {
            word: "overpaid",
            text: `${head.name} değeri ${lira(value)}, ödenecek ${lira(amount)}. Doğru mu?`,
          }
        : null,
    ];
  };

  return {
    ...record(SALE as never, saleRecord),
    ...operationTable(operations, "pos", {
      "pos.types": operation({
        input: IN.noInput,
        run: () =>
          pos.methods
            .filter(({ id }) => paymentType(id) !== undefined)
            .map(({ givesChange, id, label, refundAs }) => {
              const { currency = "TRY", kind } = paymentType(id) as NonNullable<
                ReturnType<typeof paymentType>
              >;
              return {
                id,
                label,
                kind,
                currency,
                rate: currency === "TRY" ? null : world.rateOf(currency),
                givesChange,
                refundAs,
              };
            }),
      }),
      // The open sale, as it was left (a power cut, too), or a new one.
      "pos.cart.current": operation({
        input: IN.noInput,
        write: true,
        run: () => {
          const { cart, isRestored } = pos.carts.current();
          return { ...cartView(cart), isRestored };
        },
      }),
      "pos.cart.get": operation({
        input: z.object({ cart: IN.id }),
        run: ({ cart }) => cartView(needCart(cart)),
      }),
      "pos.cart.held": operation({
        input: IN.noInput,
        run: () => pos.carts.list({ statuses: ["held"], limit: 100 }).rows,
      }),
      "pos.cart.open": operation({
        input: z.object({ customer: IN.id.optional() }).optional(),
        write: true,
        run: (input) => {
          const customer = input?.customer;
          if (customer === undefined) return cartView(pos.carts.open());
          const { cart: current } = pos.carts.current();
          if (current.customer?.id === customer) return cartView(current);
          // Another's sale on the register is put aside; one with nothing in it is used.
          const isTaken = current.lines.length > 0;
          if (isTaken) pos.carts.hold(current.id, current.version);
          const cart = isTaken ? pos.carts.open() : current;
          const person =
            world.contacts.get(customer) ??
            refuse("NOT_FOUND", "Kişi bulunamadı.");
          return cartView(
            pos.carts.update(cart.id, cart.version, {
              customer: { type: CONTACT, id: customer },
              customerName: person.name as string,
            })
          );
        },
      }),
      "pos.cart.scan": operation({
        input: z.object({ cart: IN.id, text: z.string().min(1).max(500) }),
        write: true,
        run: ({ cart, text }) => {
          const { code, quantity } = readScan(text);
          const scanned = scan(code);
          if (scanned === null) return null;
          const added = sales.addScanned(cart, scanned, quantity ?? ONE);
          return { ...cartView(added.cart), line: added.line.id };
        },
      }),
      "pos.cart.add": operation({
        input: z.object({
          cart: IN.id,
          product: IN.id,
          quantity: IN.quantity.default(ONE),
          unit: IN.id.nullable().default(null),
          lot: IN.id.nullable().default(null),
        }),
        write: true,
        run: ({ cart, lot, product, quantity, unit }) => {
          const added = sales.add(cart, {
            head: variantOf(product),
            quantity,
            unitId: unit,
            lotId: lot,
          });
          return { ...cartView(added.cart), line: added.line.id };
        },
      }),
      "pos.cart.updateLine": operation({
        input: z.object({
          line: IN.id,
          version: IN.version,
          quantity: IN.quantity.optional(),
          unitPrice: IN.price.optional(),
          discount: discountInput.optional(),
          reason: z.string().trim().max(300).nullable().optional(),
        }),
        write: true,
        run: ({
          discount,
          line,
          quantity,
          reason: why,
          unitPrice,
          version,
        }) => {
          const changed = pos.carts.updateLine(line, version, {
            ...(quantity === undefined ? {} : { quantity: quantity as Qty4 }),
            ...(unitPrice === undefined
              ? {}
              : { unitPrice: unitPrice as Price4 }),
            ...(why === undefined ? {} : { reason: why }),
            ...(discount === undefined
              ? {}
              : {
                  discount:
                    discount === null
                      ? null
                      : {
                          rate: discount.rate as Pct2,
                          amount: discount.amount as Kurus,
                          reason: discount.reason,
                        },
                }),
          });
          if (quantity !== undefined)
            needWhole(
              { name: changed.line.name, decimals: changed.line.unitDecimals },
              quantity
            );
          return cartView(changed.cart);
        },
      }),
      "pos.cart.cancelLine": operation({
        input: z.object({ line: IN.id, version: IN.version }),
        undo: "Satır silindi",
        run: ({ line, version }) =>
          cartView(pos.carts.removeLine(line, version)),
      }),
      "pos.cart.discount": operation({
        input: z.object({ ...cartVersion, discount: discountInput }),
        write: true,
        run: ({ cart: id, discount, version }) => {
          const cart = needCart(id);
          const isGold = cart.lines.some((line) => goldOf(line) !== null);
          const { cartDiscount, gross, total } = cart.totals;
          // Nothing is given away beyond what the sale comes to without it.
          if (
            discount !== null &&
            discount.amount > (isGold ? gross : total + cartDiscount)
          )
            refuse("INVALID", "İskonto satışın tutarını aşamaz.", {
              field: "discount",
            });
          return cartView(
            isGold
              ? discountLines(cart, discount)
              : pos.carts.setDiscount(
                  id,
                  version,
                  discount === null
                    ? null
                    : {
                        rate: discount.rate as Pct2,
                        amount: discount.amount as Kurus,
                        reason: discount.reason,
                      }
                )
          );
        },
      }),
      "pos.cart.head": operation({
        input: z.object({
          ...cartVersion,
          customer: IN.id.nullable().optional(),
          staff: IN.id.nullable().optional(),
          note: z.string().trim().max(500).optional(),
        }),
        write: true,
        run: ({ cart, customer, note, staff, version }) => {
          const person =
            customer === undefined || customer === null
              ? null
              : (world.contacts.get(customer) ??
                refuse("NOT_FOUND", "Kişi bulunamadı."));
          return cartView(
            pos.carts.update(cart, version, {
              ...(customer === undefined
                ? {}
                : {
                    customer:
                      customer === null
                        ? null
                        : { type: CONTACT, id: customer },
                    customerName: (person?.name ?? null) as string | null,
                  }),
              ...(staff === undefined ? {} : { staff: staffOf(staff) }),
              ...(note === undefined ? {} : { note }),
            })
          );
        },
      }),
      "pos.cart.hold": operation({
        input: z.object(cartVersion),
        write: true,
        run: ({ cart, version }) => {
          pos.carts.hold(cart, version);
          return cartView(pos.carts.open());
        },
      }),
      "pos.cart.resume": operation({
        input: z.object(cartVersion),
        write: true,
        run: ({ cart, version }) => {
          // The sale on the register is put aside in its turn; an empty one is given up.
          const { cart: current } = pos.carts.current();
          if (current.lines.length > 0)
            pos.carts.hold(current.id, current.version);
          else pos.carts.cancel(current.id, current.version);
          return cartView(pos.carts.resume(cart, version));
        },
      }),
      "pos.cart.cancel": operation({
        input: z.object(cartVersion),
        write: true,
        run: ({ cart, version }) => {
          pos.carts.cancel(cart, version);
          return {};
        },
      }),
      "pos.cart.complete": operation({
        input: z.object({
          ...cartVersion,
          requestId: IN.id,
          payments: z.array(paymentInput).max(20),
          exchange: returnInput.nullable().default(null),
          identity: identityInput.nullable().default(null),
          /** What VAT is taken on, for each line of gold sold under its bullion's worth. */
          vatBases: z
            .array(z.object({ line: IN.id, base: kurus }))
            .max(500)
            .default([]),
          accept: IN.accept,
        }),
        write: true,
        run: ({ vatBases, ...input }) =>
          complete(
            { cart: input.cart, version: withVatBases(input, vatBases) },
            input
          ),
      }),
      "pos.cart.void": operation({
        input: z.object({
          ...cartVersion,
          reason: IN.why,
          /** The customer leaves what they paid: it is not given back, it stands on their account. */
          keepMoney: z.boolean().default(false),
          accept: IN.accept,
        }),
        write: true,
        run: ({ accept, cart, keepMoney, reason: why, version }) => {
          world.checkSale(cart, "void");
          const sold = needDone(cart);
          const kept = keepMoney ? keepable(sold) : [];
          const voided = world.answering(
            // What the customer leaves does not go out of the till.
            keepMoney ? ["insufficient_balance", ...accept] : accept,
            () => pos.carts.void(cart, version, why)
          );
          for (const { account, amount, method } of kept)
            world.party.ledger.collect({
              // The money never left: what it is counted in is not asked about.
              accept: ["insufficient_balance", "over_debt"],
              accountId: world.accountOf(
                (sold.customer as { id: string }).id
              ) as AccountId,
              date: clock.today(),
              amount,
              cashAccountId: account as never,
              method: TREASURY_METHODS[
                (paymentType(method) as { kind: "cash" }).kind
              ] as "cash",
              description: `Satış ${sold.receiptNo ?? ""} iptal edildi, para hesabında kaldı`,
              allocate: "oldest",
            });
          return { id: voided.id };
        },
      }),
      // How a medicine sold over the counter is taken: its label, and the day it runs out.
      "pos.lineUsage.save": operation({
        input: z.object({ line: IN.id, usage: usageInput }),
        write: true,
        run: ({ line, usage }) => {
          const kept =
            read.one<{ contact: string | null }>(
              `SELECT t.customer_id AS contact FROM pos_cart_line l JOIN pos_cart t ON t.id = l.cart_id
                WHERE l.id = ? AND l.deleted_at IS NULL`,
              line
            ) ?? refuse("NOT_FOUND", "Satır bulunamadı.");
          return {
            id: usages.save("pos.cart_line", line, usage, kept.contact),
          };
        },
      }),
      "pos.lineUsage.of": operation({
        input: z.object({ line: IN.id }),
        run: ({ line }) => usages.of("pos.cart_line", line),
      }),
      "pos.sale.detail": operation({
        input: z.object({ sale: IN.id }),
        run: ({ sale }) => detail(sale),
      }),
      // What the day's sales figure adds up: a return, and a cancelled sale of an earlier day, less.
      "pos.sales.today": operation({
        input: z.object({
          search: z.string().max(200).default(""),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(200).default(50),
        }),
        run: ({ limit, offset, search }) =>
          readPage<StoredRow>(data.db, {
            select: saleSelect(
              "t.turn * CASE t.kind WHEN 'return' THEN -t.total ELSE t.total END"
            ),
            from: `${CART_DAYS_SQL} t`,
            where: allOf([
              {
                sql: "t.kind IN ('sale', 'return') AND t.day = ?",
                params: [clock.today()],
              },
              searchClause("t.search", search),
            ]),
            orderBy: "t.at DESC, t.id",
            offset,
            limit,
          }),
      }),
      // A sale to give back from, by its number or by the product read.
      "pos.return.find": operation({
        input: z.object({ text: z.string().trim().min(1).max(500) }),
        run: ({ text }) => {
          const [byNumber] = pos.carts.list({
            kind: "sale",
            statuses: ["completed"],
            receiptNo: text,
          }).rows;
          if (byNumber !== undefined) return [byNumber];
          const scanned = scan(text);
          return pos.carts.list({
            kind: "sale",
            statuses: ["completed"],
            limit: 50,
            ...(scanned === null
              ? { search: text }
              : {
                  item: {
                    type: "product.variant",
                    id: scanned.variant.variantId,
                  },
                }),
          }).rows;
        },
      }),
      "pos.return.lines": operation({
        input: z.object({ sale: IN.id }),
        run: ({ sale }) =>
          pos.returns
            .returnable(sale)
            .filter(({ returnable }) => returnable > 0),
      }),
      "pos.return.preview": operation({
        input: returnInput.extend({ towards: kurus.default(0) }),
        run: ({ towards, ...asked }) => {
          const { lines, saleId } = returnTerms(asked, "");
          return pos.returns.preview({
            saleId,
            lines,
            towards: towards as Kurus,
          });
        },
      }),
      "pos.return.create": operation({
        input: returnInput.extend({
          requestId: IN.id,
          reason: z.string().trim().max(300).default(""),
          staff: IN.id.nullable().default(null),
          payments: z.array(paymentInput).max(20).optional(),
          accept: IN.accept,
        }),
        write: true,
        run: ({
          accept,
          payments: back,
          reason: why,
          requestId,
          staff,
          ...asked
        }) => {
          world.checkSale(asked.sale, "return");
          const result = world.answering(accept, () =>
            pos.returns.create({
              ...returnTerms(asked, why),
              requestId,
              staff: staffOf(staff),
              ...(back === undefined ? {} : { payments: payments(back) }),
            })
          );
          if (!result.isReplay) printed(result.cart);
          return {
            id: result.cart.id,
            number: result.cart.receiptNo,
            total: result.cart.total,
          };
        },
      }),
      // What a name typed into the scan bar finds, once it is no code.
      "pos.goods.find": operation({
        input: z.object({ text: z.string().max(500) }),
        run: ({ text }) => {
          const { code, quantity } = readScan(text);
          return { quantity: quantity ?? ONE, rows: sales.find(code) };
        },
      }),
      "pos.goods.value": operation({
        input: goodsInput,
        run: (goods) => {
          const { head, ...valued } = sales.goodsValue(goods);
          return { ...valued, name: head.name, unit: head.unit };
        },
      }),
      // Gold bought over the counter: weighed, valued, paid for and in stock in one step.
      "pos.buyback": operation({
        input: z.object({
          requestId: IN.id,
          contact: IN.id.nullable().default(null),
          staff: IN.id.nullable().default(null),
          items: z
            .array(
              goodsInput.extend({ amount: kurus.nullable().default(null) })
            )
            .min(1, "Alınan altını tartın.")
            .max(50),
          payments: z.array(paymentInput).min(1).max(20),
          identity: identityInput.nullable().default(null),
          note: IN.note,
          accept: IN.accept,
        }),
        write: true,
        run: ({
          accept,
          contact,
          identity,
          items,
          note,
          requestId,
          staff,
          ...paid
        }) => {
          const replayed = read.one<{ id: string }>(
            "SELECT id FROM pos_cart WHERE request_id = ? AND deleted_at IS NULL",
            requestId
          );
          if (replayed !== undefined) return { id: replayed.id };
          const person =
            contact === null
              ? null
              : (world.contacts.get(contact) ??
                refuse("NOT_FOUND", "Kişi bulunamadı.", { field: "contact" }));
          askFirst(accept, items.flatMap(buybackDoubts));
          const cart = pos.carts.open({
            kind: "purchase",
            staff: staffOf(staff),
            note,
            ...(person === null
              ? { customerName: identity?.fullName ?? null }
              : {
                  customer: { type: CONTACT, id: person.id },
                  customerName: person.name as string,
                }),
          });
          let last = cart;
          for (const { amount, ...goods } of items) {
            const { fine, head, net, price, pricedOn, value } =
              sales.goodsValue(goods);
            last = pos.carts.addLine(cart.id, {
              item: { type: "product.variant", id: head.variantId },
              name: head.name,
              quantity: goods.gross as Qty4,
              unit: head.unit,
              // The person signs for what the scale said, also when the unit is counted whole.
              unitDecimals: Math.max(head.decimals, decimalsOf(goods.gross)),
              unitPrice: mulDiv(
                amount ?? value,
                100 * ONE,
                goods.gross
              ) as Price4,
              fixedAmount: (amount ?? value) as Kurus,
              vatRate: 0 as Pct2,
              priceBasis: { ...goods, net, fine, price, pricedOn, value },
              isSeparate: true,
            }).cart;
          }
          return complete(
            { cart: cart.id, version: last.version },
            { requestId, payments: paid.payments, identity, accept }
          );
        },
      }),
    }),
  };
};

export { posModule };
