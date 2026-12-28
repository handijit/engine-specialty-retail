import {
  PAYMENT_METHODS,
  paymentType,
  SETTING,
  TREASURY_METHODS,
} from "@handijitcom/engine-specialty-retail";
import type { PaymentType } from "@handijitcom/engine-specialty-retail";
import type { Kurus, Price4, Qty4 } from "@handijitcom/decimal";
import { lineAmount, mulDiv } from "@handijitcom/decimal";
import type { AccountId, Movement } from "@handijitcom/domain-party";
import type {
  Cart,
  CartLine,
  JsonObject,
  LineResult,
  Payment,
  PosService,
  RecordRef,
} from "@handijitcom/domain-pos";
import { createPosService } from "@handijitcom/domain-pos/sqlite";
import type {
  LimitSubject,
  NetLine,
  PosServiceOptions,
} from "@handijitcom/domain-pos/sqlite";
import type { PromotionService } from "@handijitcom/domain-promotion";
import { createDailyCounter } from "@handijitcom/engine-kit/sqlite";

import { askOfHandedBack } from "./handed-back";
import type { Expired } from "./expired";
import type { Gold, GoldBasis } from "./gold";
import type { GoodsMoves } from "./goods";
import type { IdCheck, IdOperation } from "./idcheck";
import { needWhole, refuse } from "./kit";
import type { PriceBasis, Prices } from "./prices";
import type { Restrictions } from "./restrictions";
import type { Scanned } from "./scan";
import { SALE_SOURCE, TENDER_SOURCE } from "./sources";
import type { Till } from "./till";
import type { RetailWorld, StoredRow, VariantHead } from "./world";

const ONE = 10_000;
const VARIANT = "product.variant";
/** A piece of the shop's own numbering, and a box known by its data matrix. */
const UNIT = "retail.unit";
const SERIAL = "stock.serial";
const PAYMENT_SOURCE = "pos.payment";
/** GİB's code of the special VAT base of gold jewellery (KDV Kanunu md. 23/e). */
const GOLD_BASE_CODE = "805";

/** Goods taken as money: what was weighed, as the payment keeps it. */
type GoodsDetail = {
  readonly product: string;
  /** `Qty4`: grams, or pieces of a coin. */
  readonly gross: number;
  /** `Pct2` lost in melting. */
  readonly loss: number;
  readonly source: "scale" | "manual";
};

/** What a typed name may mean on the register: a product, or one piece of it with its tag. */
type Offer = {
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  /** The piece's own code and grams; null for goods sold by the count. */
  readonly piece: {
    readonly id: string;
    readonly code: string;
    readonly gross: number | null;
  } | null;
  /** `Price4`; null while the product has none. */
  readonly price: number | null;
  readonly onHand: number;
};
/** The most rows a typed name is answered with. */
const MAX_OFFERS = 30;

type LineBasis = (PriceBasis | GoldBasis) & {
  /** The batch the line was read from. */
  readonly lotId?: string | null;
};

type TenderRow = StoredRow & {
  readonly payment_id: string;
  readonly variant_id: string;
};

/** How much of a product goes on a sale, and which one of it. */
type Picked = {
  readonly head: VariantHead;
  readonly quantity: number;
  readonly code?: string | null;
  readonly amount?: number | null;
  readonly unitId?: string | null;
  readonly serialNo?: string | null;
  readonly lotId?: string | null;
};

type Sales = {
  readonly pos: PosService;
  readonly add: (cart: string, picked: Picked) => LineResult;
  readonly addScanned: (
    cart: string,
    scanned: Scanned,
    times: number
  ) => LineResult;
  /** The products a typed name finds, a jewel by each of its pieces in the shop. */
  readonly find: (text: string) => readonly Offer[];
  /** What the cart still needs before it is paid, and what the cashier is told. */
  readonly demands: (cart: Cart) => {
    readonly notices: readonly string[];
    readonly requiredFields: readonly string[];
    /** The lines sold under their gold's value, whose VAT base the user writes. */
    readonly vatBaseLines: readonly string[];
  };
  readonly goodsValue: (
    detail: GoodsDetail
  ) => ReturnType<Gold["value"]> & { readonly head: VariantHead };
};

const goldOf = (line: Pick<CartLine, "priceBasis">): GoldBasis | null =>
  (line.priceBasis as LineBasis | null)?.source === "gold"
    ? (line.priceBasis as unknown as GoldBasis)
    : null;
/** The bullion inside a line of gold, for all its pieces. */
const bullionIn = (
  { bullion }: GoldBasis,
  { quantity }: Pick<CartLine, "quantity">
): number => mulDiv(bullion, quantity, ONE);
/** 12,5 as a user reads it. */
const percent = (pct2: number): string =>
  `%${(pct2 / 100).toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`;

/**
 * The register: domain-pos's carts over the engine's prices, goods, tills and accounts. Every
 * port runs in the sale's own transaction.
 */
const createSales = (
  world: RetailWorld,
  {
    expired,
    gold,
    goods,
    idCheck,
    prices,
    promotions,
    restrictions,
    till,
  }: {
    readonly expired: Expired;
    readonly gold: Gold;
    readonly goods: GoodsMoves;
    readonly idCheck: IdCheck;
    readonly prices: Prices;
    readonly promotions: PromotionService;
    readonly restrictions: Restrictions;
    readonly till: Till;
  }
): Sales => {
  const {
    clock,
    data,
    headOf,
    party: { ledger },
    program,
    read,
    settings,
    stock,
    treasury,
  } = world;
  const tenders = world.store<TenderRow>("goods_tender");
  const daily = createDailyCounter(data, {
    key: "retail.sale",
    today: clock.today,
    width: 3,
  });
  const headOfLine = (line: { readonly item: RecordRef | null }): VariantHead =>
    // Only products are sold: every line names one.
    headOf((line.item as RecordRef).id);

  // --- Limits -----------------------------------------------------------------------------
  const allowedDiscount = (staff: string | null): number =>
    (settings.read(SETTING.staffLimits) as Record<string, number>)[
      staff ?? ""
    ] ?? (settings.read(SETTING.discountLimit) as number);
  const overDiscount = (
    staff: string | null,
    before: number,
    after: number
  ): string | null => {
    const limit = allowedDiscount(staff);
    return before > 0 && (before - after) * ONE > before * limit
      ? `İskonto sınırı ${percent(limit)}; bu iskonto onu aşıyor.`
      : null;
  };
  const lineLimit = (cart: Cart, line: CartLine): string | null => {
    const basis = goldOf(line);
    const paid = line.gross - line.lineDiscount;
    if (basis !== null && paid < mulDiv(basis.least, line.quantity, ONE))
      return "Fiyat, işçilik tablosundaki en düşük milyemin altında.";
    if (line.unitPrice === line.listPrice && line.lineDiscount === 0)
      return null;
    const manual =
      line.unitPrice === line.listPrice
        ? "within_limit"
        : (prices.ruleOf(headOfLine(line))?.manual_price ?? "within_limit");
    if (manual === "never")
      return refuse("INVALID", "Bu ürünün fiyatı elle değiştirilemez.", {
        field: "unitPrice",
      });
    if (manual === "free") return null;
    if (manual === "reason") return "Bu ürünün fiyatı elle değiştirildi.";
    return overDiscount(
      cart.staffId,
      line.fixedAmount ?? lineAmount(line.quantity, line.listPrice),
      paid
    );
  };
  const weighed = ({ detail }: { readonly detail: unknown }): GoodsDetail =>
    (detail as GoodsDetail | null) ??
    refuse("INVALID", "Altını tartıp ayarını seçin.", { field: "payments" });
  const paymentLimit = ({
    amountBase,
    cart,
    payment,
  }: Extract<LimitSubject, { subject: "payment" }>): string | null => {
    if (paymentType(payment.method)?.kind === "goods") {
      const { value } = goodsValue(weighed(payment));
      return amountBase > value
        ? "Altına, tartılan değerinden fazlası veriliyor."
        : null;
    }
    if (payment.method !== "account" || cart.kind !== "sale") return null;
    return ledger.checkRisk(
      world.accountOf((cart.customer as RecordRef).id) as AccountId,
      { amount: amountBase }
    ).exceeded
      ? "Veresiye limiti aşılıyor."
      : null;
  };
  const limits = (subject: LimitSubject): string | null => {
    if (subject.subject === "payment") return paymentLimit(subject);
    const { cart } = subject;
    if (cart.kind !== "sale") return null;
    if (subject.subject === "line") return lineLimit(cart, subject.line);
    const { cartDiscount, total } = cart.totals;
    return overDiscount(cart.staffId, total + cartDiscount, total);
  };

  // --- Gold taken as money ----------------------------------------------------------------
  const goodsValue: Sales["goodsValue"] = ({ gross, loss, product }) => {
    const head = world.variantOf(product);
    return {
      head,
      ...gold.value({ head, gross, loss }, clock.today()),
    };
  };
  const takeGoods = (payment: Payment, direction: 1 | -1): void => {
    const detail = weighed(payment);
    const { fine, head, net, price, pricedOn } = goodsValue(detail);
    const isScrap = gold.cardOf(head)?.kind === "scrap";
    const warehouse = isScrap ? world.scrapStore() : world.shop();
    const row = tenders.insert({
      payment_id: payment.id,
      variant_id: head.variantId,
      gross_qty: detail.gross,
      net_qty: net,
      fine_qty: fine,
      loss_pct2: detail.loss,
      custom_json: { ...gold.cardOf(head) },
      basis_json: { price, pricedOn },
      value: payment.amountBase,
      target_warehouse_id: warehouse,
      scale_source: detail.source,
    });
    const source = { type: TENDER_SOURCE, id: row.id };
    if (direction === 1)
      stock.post(source, [
        {
          variantId: head.variantId,
          warehouseId: warehouse,
          direction: 1,
          quantity: detail.gross as Qty4,
          unitCost: mulDiv(
            payment.amountBase,
            100 * ONE,
            detail.gross
          ) as Price4,
          kind: "receipt",
        },
      ]);
    else
      goods.leave(source, [
        { head, warehouse, quantity: detail.gross, kind: "issue" },
      ]);
  };

  // --- Ports ------------------------------------------------------------------------------
  const flagsOf = (product: string): readonly string[] =>
    read
      .all<{ flag: string }>(
        "SELECT flag FROM product_flag WHERE product_id = ? AND deleted_at IS NULL",
        product
      )
      .map(({ flag }) => flag);
  const offers = ({ lines }: { readonly lines: readonly NetLine[] }) => {
    if (
      !program.isModuleOn("promotions") ||
      lines.length === 0 ||
      read.one(
        "SELECT 1 FROM promotion_rule WHERE is_active = 1 AND deleted_at IS NULL LIMIT 1"
      ) === undefined
    )
      return [];
    const at = world.wall();
    return promotions
      .evaluate({
        basket: {
          at,
          lines: lines.map((line) => {
            const head = headOfLine(line);
            return {
              key: line.id,
              item: line.item as RecordRef,
              qty: line.quantity,
              amount: line.net,
              flags: flagsOf(head.productId),
              // A batch already reduced, and what a restriction keeps out.
              excluded:
                (line.priceBasis as LineBasis | null)?.source === "discount" ||
                restrictions.check(head, at).noPromotion,
            };
          }),
        },
      })
      .applied.map(({ lines: shares, name, ruleId }) => ({
        ref: { type: "promotion.rule", id: ruleId },
        label: name,
        shares: shares.map(({ amount, key }) => ({ lineId: key, amount })),
      }));
  };

  const specialBase: PosServiceOptions["specialBase"] = (line) => {
    const basis = goldOf(line);
    if (basis === null || line.vatRate === 0) return null;
    const over = line.net - bullionIn(basis, line);
    return {
      code: GOLD_BASE_CODE,
      base: (over < 0
        ? (basis.vatBase ?? 0)
        : mulDiv(over, ONE, ONE + line.vatRate)) as Kurus,
    };
  };

  const demands: Sales["demands"] = ({ kind, lines }) => {
    if (kind !== "sale")
      return { notices: [], requiredFields: [], vatBaseLines: [] };
    const at = world.wall();
    const answers = lines.map((line) =>
      restrictions.check(headOfLine(line), at)
    );
    return {
      notices: [
        ...new Set([
          ...answers.flatMap(({ notices }) => notices),
          ...lines.flatMap(
            (line) =>
              expired.notice({
                head: headOfLine(line),
                quantity: line.quantity,
                lotId: (line.priceBasis as LineBasis | null)?.lotId ?? null,
              }) ?? []
          ),
        ]),
      ],
      requiredFields: [
        ...new Set(answers.flatMap(({ requiredFields }) => requiredFields)),
      ],
      vatBaseLines: lines
        .filter((line) => {
          const basis = goldOf(line);
          return (
            basis !== null &&
            line.vatRate > 0 &&
            basis.vatBase === undefined &&
            line.total < bullionIn(basis, line)
          );
        })
        .map(({ id }) => id),
    };
  };

  /** Who must be known before gold or money of this worth changes hands. */
  const checkIdentity = (cart: Cart, payments: readonly Payment[]): void => {
    const tendered = payments
      .filter(({ method }) => paymentType(method)?.kind === "goods")
      .reduce((sum, { amountBase }) => sum + amountBase, 0);
    const asked: [IdOperation, number][] =
      cart.kind === "purchase"
        ? [["purchase", cart.total]]
        : [
            ["sale", cart.total],
            ...(tendered > 0
              ? [["exchange", tendered] as [IdOperation, number]]
              : []),
          ];
    if (
      asked.some(
        ([operation, amount]) => idCheck.required(operation, amount).required
      ) &&
      !idCheck.isRecorded(cart.id)
    )
      refuse("INVALID", "Bu tutarda işlemi yapanın kimliği kaydedilmeli.", {
        field: "identity",
        details: { reason: "identityMissing" },
      });
  };
  const check: PosServiceOptions["check"] = ({ action, cart, payments }) => {
    if (action !== "complete") return;
    if (cart.kind === "sale") {
      const at = world.wall();
      for (const line of cart.lines) {
        const { reason } = restrictions.check(headOfLine(line), at);
        if (reason !== null)
          refuse("RESTRICTED", `${line.name}: ${reason}`, {
            details: { line: line.id },
          });
      }
      const { requiredFields, vatBaseLines } = demands(cart);
      if (requiredFields.includes("customer") && cart.customer === null)
        refuse("RESTRICTED", "Ürünün kime satıldığını seçin.", {
          field: "customer",
        });
      if (requiredFields.includes("note") && cart.note === "")
        refuse("RESTRICTED", "Bu satış için not yazılmalı.", {
          field: "note",
        });
      const [line] = vatBaseLines;
      if (line !== undefined)
        refuse(
          "INVALID",
          "Satış bedeli külçe altın değerinin altında; KDV matrahını ödemede yazın.",
          { field: "vatBase", details: { reason: "vatBaseMissing", line } }
        );
    }
    checkIdentity(cart, payments);
  };

  const serialOf = (line: CartLine): string | null => {
    if (line.unitRef === null) return null;
    if (line.unitRef.type === SERIAL) return line.unitRef.id;
    return (
      read.one(
        "SELECT serial_id AS id FROM retail_unit WHERE id = ?",
        line.unitRef.id
      ) as {
        id: string;
      }
    ).id;
  };
  /** The movements a sale's line made, with what its returns brought back of each batch. */
  const leftOf = (line: string) =>
    read.all<{
      lot: string | null;
      serial: string | null;
      warehouse: string;
      shelf: string | null;
      quantity: number;
    }>(
      `SELECT q.lot, q.serial, q.warehouse, q.quantity,
          -- The shelf it left from, while the shop still has it.
          (SELECT l.id FROM stock_location l WHERE l.id = q.shelf AND l.deleted_at IS NULL) AS shelf
        FROM (SELECT lot_id AS lot, serial_id AS serial, warehouse_id AS warehouse,
            MAX(CASE WHEN direction = -1 THEN location_id END) AS shelf,
            SUM(-direction * quantity) AS quantity, MIN(created_at) AS at
          FROM stock_movement WHERE source_type = '${SALE_SOURCE}' AND source_line_id = ?1
            -- Its own cart's and its returns': the movements are found by their cart.
            AND source_id IN (SELECT cart_id FROM pos_cart_line WHERE id = ?1
              UNION SELECT cart_id FROM pos_cart_line WHERE return_of_line_id = ?1)
          GROUP BY lot_id, serial_id, warehouse_id HAVING SUM(-direction * quantity) > 0) q
        ORDER BY q.at`,
      line
    );
  const goodsPort: NonNullable<PosServiceOptions["goods"]> = {
    post: ({ cart, lines: all }) => {
      const source = { type: SALE_SOURCE, id: cart.id };
      const lines = all.filter((line) => headOfLine(line).kind !== "service");
      if (lines.length === 0) return;
      if (cart.kind === "sale") {
        goods.leave(
          source,
          lines.map((line) => ({
            head: headOfLine(line),
            warehouse: world.shop(),
            quantity: line.quantity,
            lotId: (line.priceBasis as LineBasis | null)?.lotId ?? null,
            serialId: serialOf(line),
            kind: "issue",
            lineId: line.id,
            isSale: true,
          }))
        );
        return;
      }
      if (cart.kind === "purchase") {
        stock.post(
          source,
          lines.map((line) => {
            const head = headOfLine(line);
            return {
              variantId: head.variantId,
              warehouseId:
                gold.cardOf(head)?.kind === "scrap"
                  ? world.scrapStore()
                  : world.shop(),
              direction: 1,
              quantity: line.quantity,
              unitCost: mulDiv(line.total, 100 * ONE, line.quantity) as Price4,
              kind: "receipt",
              sourceLineId: line.id,
            };
          })
        );
        return;
      }
      stock.post(
        source,
        lines.flatMap((line) => {
          // The goods go back where they left from; the sale's own line names them.
          const sold = line.returnOfLineId as string;
          let wanted: number = line.quantity;
          return leftOf(sold).flatMap(
            ({ lot, quantity, serial, shelf, warehouse }) => {
              const back = Math.min(wanted, quantity);
              wanted -= back;
              return back === 0
                ? []
                : [
                    {
                      variantId: headOfLine(line).variantId,
                      warehouseId: warehouse as never,
                      direction: 1 as const,
                      quantity: back as Qty4,
                      lotId: lot as never,
                      serialId: serial as never,
                      locationId: shelf as never,
                      kind: "sales_return" as const,
                      sourceLineId: sold,
                    },
                  ];
            }
          );
        })
      );
    },
    reverse: ({ cart }) => {
      // A service left nothing to bring back.
      const source = { type: SALE_SOURCE, id: cart.id };
      if (stock.movementsOf(source).length > 0) stock.reverse(source);
    },
  };

  const money: NonNullable<PosServiceOptions["money"]> = {
    account: ({ currency, method }) =>
      paymentType(method)?.kind === "goods"
        ? null
        : { type: "treasury.account", id: till.accountOf(method, currency).id },
    post: ({ cart, moves, payment }) => {
      if (paymentType(payment.method)?.kind === "goods") {
        takeGoods(payment, payment.direction);
        return;
      }
      const kinds = {
        sale: "sale",
        return: "sale_return",
        purchase: "purchase",
      } as const;
      for (const move of moves)
        treasury.recordMovement({
          accept: world.answered(),
          accountId: (move.account as RecordRef).id as never,
          kind: move.isChange ? "change" : kinds[cart.kind],
          amount: ((move.isChange ? move.direction : 1) * move.amount) as Kurus,
          date: cart.businessDay as string,
          method: TREASURY_METHODS[
            (paymentType(payment.method) as PaymentType).kind
          ] as "cash",
          ...(move.rate === null
            ? {}
            : { rate: move.rate, rateDate: cart.businessDay }),
          partyName: cart.customerName === "" ? null : cart.customerName,
          documentRef: cart.receiptNo,
          sourceType: PAYMENT_SOURCE,
          sourceId: payment.id,
        });
    },
    reverse: ({ cart, payment }) => {
      const tender = tenders.list({
        where: "payment_id = ?",
        params: [payment.id],
      })[0];
      if (tender !== undefined) {
        stock.reverse({ type: TENDER_SOURCE, id: tender.id });
        return;
      }
      askOfHandedBack(
        treasury,
        treasury
          .movements({ sourceType: PAYMENT_SOURCE, sourceId: payment.id })
          .rows.flatMap(({ id }) =>
            treasury.reverseMovement(id, { reason: cart.voidReason })
          ),
        world.answered()
      );
    },
  };

  const debtKey = (cart: Cart, payment: Payment) => ({
    accountId: world.accountOf((payment.customer as RecordRef).id) as AccountId,
    sourceType: SALE_SOURCE,
    sourceId: cart.id,
  });
  /**
   * What came back is taken off on its own day: the sale's debt keeps its amount and its day, so
   * a past day reads as it was and the rest is as old as the sale.
   */
  const takeOffReturns = (sale: string, debt: Movement): void => {
    for (const back of read.all<{
      id: string;
      number: string;
      day: string;
      isVoided: number;
      amount: Kurus;
    }>(
      `SELECT c.id, c.receipt_no AS number, c.business_day AS day, c.status = 'voided' AS isVoided, p.amount
        FROM pos_cart c JOIN pos_payment p ON p.cart_id = c.id AND p.method = 'account' AND p.reverses_id IS NULL
        WHERE c.return_of_id = ? AND c.completed_at IS NOT NULL ORDER BY c.id`,
      sale
    )) {
      const posted = ledger.findBySource(SALE_SOURCE, back.id);
      if (back.isVoided === 1) {
        if (posted !== null) ledger.reverse(posted.id, { date: clock.today() });
      } else if (posted === null) {
        const { id } = ledger.post({
          accountId: debt.accountId,
          sourceType: SALE_SOURCE,
          sourceId: back.id,
          side: "credit",
          kind: "return",
          amount: back.amount,
          date: back.day,
          reference: back.number,
        });
        // No more is taken off than is still owed: the rest is paid back (domain-pos).
        ledger.allocate(debt.id, id, back.amount);
      }
    }
  };
  const credit: NonNullable<PosServiceOptions["credit"]> = {
    set: ({ amount, cart, date, payment }) => {
      // Goods bought on account: what is owed to the person closes their oldest debts.
      if (cart.kind === "purchase") {
        const { accountId, sourceId, sourceType } = debtKey(cart, payment);
        if (amount > 0)
          ledger.post({
            accountId,
            sourceType,
            sourceId,
            side: "credit",
            kind: "adjustment",
            amount,
            date,
            reference: cart.receiptNo as string,
          });
        else
          ledger.reverse(
            (ledger.findBySource(sourceType, sourceId) as Movement).id,
            { reason: cart.voidReason, date }
          );
        ledger.settle(accountId);
        return;
      }
      const key = debtKey(cart, payment);
      const debt = ledger.findSourceDebt(key);
      if (debt !== null && cart.status === "completed") {
        takeOffReturns(cart.id, debt);
        return;
      }
      ledger.setSourceDebt({
        ...key,
        amount,
        date,
        // A sale voided on a later day was owed until then.
        reversedOn: date,
        dueOn: payment.dueOn,
        reference: cart.receiptNo as string,
      });
    },
    open: (payment) =>
      (
        ledger.sourceDebts({
          sourceType: SALE_SOURCE,
          sourceId: payment.cartId,
        })[0] as { readonly movement: Movement }
      ).movement.openAmount,
  };

  const pos = createPosService(
    { ...data, now: clock.now },
    {
      methods: PAYMENT_METHODS.filter(({ id }) =>
        (program.payments as readonly string[]).includes(id)
      ),
      // 261222-014: the day's own row, unique for ever, short enough to type.
      number: ({ day }) =>
        `${day.slice(2).replaceAll("-", "")}-${daily.next().text}`,
      // Opened by the first sale however it is paid: the day's count begins with it.
      session: () => {
        till.accountOf("cash");
        return till.session();
      },
      offers,
      specialBase,
      limits,
      check,
      money,
      goods: goodsPort,
      credit,
    }
  );

  // --- Lines ------------------------------------------------------------------------------
  const pieceOf = (
    head: VariantHead,
    { serialNo = null, unitId = null }: Picked
  ): RecordRef | null => {
    if (head.tracking !== "serial") return null;
    const found = read.one<{ id: string; status: string | null }>(
      `SELECT s.id AS id, t.status AS status FROM stock_serial s
        LEFT JOIN stock_serial_state t ON t.serial_id = s.id
        WHERE s.deleted_at IS NULL AND s.variant_id = ?1
          AND (s.id = (SELECT serial_id FROM retail_unit WHERE id = ?2) OR s.serial_no = ?3)`,
      head.variantId,
      unitId,
      serialNo
    );
    if (found === undefined)
      return refuse(
        "INVALID",
        serialNo === null
          ? `${head.name} tek tek izleniyor: satılan parçayı okutun.`
          : `${head.name}: bu kutu stokta yok. Önce mal kabulünü yapın.`,
        { field: "code" }
      );
    if (found.status !== "in_stock")
      refuse("ALREADY_SOLD", `${head.name}: bu parça satılmış ya da çıkmış.`, {
        field: "code",
      });
    return unitId === null
      ? { type: SERIAL, id: found.id }
      : { type: UNIT, id: unitId };
  };

  const add: Sales["add"] = (cart, picked) => {
    const { amount = null, code = null, head, lotId = null, quantity } = picked;
    const { notices, reason } = restrictions.check(head, world.wall());
    if (reason !== null)
      refuse("RESTRICTED", `${head.name}: ${reason}`, {
        field: "code",
        details: { notices: [...notices] },
      });
    // A label with its own amount says what it holds.
    if (amount === null) needWhole(head, quantity);
    const piece = pieceOf(head, picked);
    expired.check({
      head,
      quantity,
      lotId,
      serialId: piece?.type === SERIAL ? piece.id : null,
    });
    const { basis, unitPrice } = prices.quote({
      variantId: head.variantId,
      quantity,
      lotId,
      unitId: picked.unitId ?? null,
    });
    return pos.carts.addLine(cart, {
      item: { type: VARIANT, id: head.variantId },
      code,
      name: head.name,
      quantity: quantity as Qty4,
      unit: head.unit,
      unitDecimals: head.decimals,
      unitPrice,
      vatRate: head.vatRate as never,
      exemptionCode: head.exemptionCode,
      priceBasis: {
        ...basis,
        ...(lotId === null ? {} : { lotId }),
      } as unknown as JsonObject,
      unitRef: piece,
      ...(amount === null
        ? {}
        : { fixedAmount: amount as Kurus, isSeparate: true }),
    });
  };

  const addScanned: Sales["addScanned"] = (
    cart,
    { amount, code, expiresOn, lotId, quantity, serialNo, unitId, variant },
    times
  ) => {
    expired.check({ head: variant, quantity, lotId, expiresOn });
    if (quantity === 0)
      refuse("INVALID", `${variant.name} için satış fiyatı girilmemiş.`, {
        field: "unit_price",
        details: { reason: "priceMissing", product: variant.productId },
      });
    return add(cart, {
      head: variant,
      // A label with its own amount is one parcel, however many were asked for.
      quantity: amount === null ? mulDiv(quantity, times, ONE) : quantity,
      code,
      amount,
      unitId,
      serialNo,
      lotId,
    });
  };

  const priceOf = (
    variantId: VariantHead["variantId"],
    unitId: string | null
  ) => {
    try {
      return prices.quote({ variantId, unitId, quantity: ONE }).unitPrice;
    } catch {
      // Not priced yet: it is still found, and adding it says what is missing.
      return null;
    }
  };
  const find: Sales["find"] = (text) =>
    world.product.variants
      .pick(text, MAX_OFFERS)
      .toSorted((a, b) => a.name.localeCompare(b.name, "tr-TR"))
      .flatMap(({ variantId }): Offer[] => {
        const head = headOf(variantId);
        const offer = {
          product: head.productId,
          name: head.name,
          unit: head.unit,
          onHand: stock.onHand(variantId),
        };
        const pieces =
          head.tracking === "serial"
            ? read.all<{ id: string; code: string; gross: number | null }>(
                `SELECT u.id, u.code, json_extract(u.custom_json, '$.gross') AS gross
                  FROM retail_unit u JOIN stock_serial_state s ON s.serial_id = u.serial_id
                  WHERE u.variant_id = ? AND u.deleted_at IS NULL AND s.status = 'in_stock'
                  ORDER BY u.code LIMIT ?`,
                variantId,
                MAX_OFFERS
              )
            : [];
        return pieces.length === 0
          ? [{ ...offer, piece: null, price: priceOf(variantId, null) }]
          : pieces.map((piece) => ({
              ...offer,
              piece,
              price: priceOf(variantId, piece.id),
            }));
      })
      .slice(0, MAX_OFFERS);

  return { add, addScanned, demands, find, goodsValue, pos };
};

export type { GoodsDetail, LineBasis, Offer, Picked, Sales };
export {
  bullionIn,
  createSales,
  GOLD_BASE_CODE,
  goldOf,
  PAYMENT_SOURCE,
  TENDER_SOURCE,
};
