import { OUTPUT, paymentType } from "@handijitcom/engine-specialty-retail";
import type { PaymentType } from "@handijitcom/engine-specialty-retail";
import type { Kurus, Pct2, Price4, Qty4 } from "@handijitcom/decimal";
import { allocate, mulDiv } from "@handijitcom/decimal";
import type { PaymentInput, PaymentMethod } from "@handijitcom/domain-pos";
import { z } from "zod";

import { paymentInput } from "./checkout";
import type { Checkout } from "./checkout";
import type { Expired } from "./expired";
import { said } from "./goods";
import { askFirst, IN, lira, refuse } from "./kit";
import type { Question } from "./kit";
import type { Sales } from "./sales";
import type { Scan } from "./scan";
import type { RetailWorld, StoredRow, VariantHead } from "./world";

const ONE = 10_000;
/** What the institution collects through the pharmacy for the doctor's visit; no sale of its own. */
const EXAM_CARD = {
  code: "MUAYENE",
  name: "Muayene katılım payı",
  vatRate: 0,
};

type ClaimRow = StoredRow & {
  readonly no: string;
  readonly cart_id: string | null;
  readonly institution_contact_id: string;
  readonly patient_contact_id: string;
  readonly kind: string;
  readonly external_ref: string;
  readonly claim_on: string;
  readonly auth_no: string;
  readonly status: "draft" | "approved" | "rejected" | "cancelled";
  readonly period: string | null;
  readonly group_code: string;
  readonly seq_no: number | null;
  readonly patient_share: number;
  readonly price_difference: number;
  readonly exam_fee: number;
  readonly institution_share: number;
  readonly check_status: "unchecked" | "ok" | "issue";
  readonly prescriber: string;
};
type ClaimLineRow = StoredRow & {
  readonly claim_id: string;
  readonly seq: number;
  readonly variant_id: string;
  readonly qty: number;
  readonly serials_json: string;
  readonly lot_id: string | null;
  readonly dosage: string;
  readonly report_no: string;
  readonly equivalent_given: number;
  readonly retail_amount: number;
  readonly institution_amount: number;
  readonly patient_amount: number;
};
/** What was written of a claim's answer, or a row that takes one back. */
type AnswerRow = StoredRow &
  Pick<ClaimRow, "auth_no" | "institution_share" | "patient_share"> & {
    readonly status: "approved" | "rejected";
  };
type PeriodRow = StoredRow & {
  readonly institution_contact_id: string;
  readonly period: string;
  readonly group_code: string;
  readonly status: "open" | "checked" | "finalized";
  readonly document_id: string | null;
  readonly finalize_ref: string;
};

const money = z.number().int().min(0).max(1e13);
/** What MEDULA answered, written down by hand. */
const approvalInput = z.object({
  authNo: z.string().trim().min(1, "Takip numarasını yazın.").max(40),
  patientShare: money,
  priceDifference: money.default(0),
  examFee: money.default(0),
  institutionShare: money,
  group: z.string().trim().max(10).default(""),
  seqNo: z.number().int().min(1).max(1e6).nullable().default(null),
  /** Each medicine's own amounts; left out, the totals are shared by price. */
  lines: z
    .array(z.object({ line: IN.id, institution: money, patient: money }))
    .default([]),
  /** Asked with the answer when a controlled medicine's prescription has none yet. */
  prescriber: z.string().trim().max(120).optional(),
  externalRef: z.string().trim().max(40).optional(),
  accept: IN.accept,
});
type Approval = z.output<typeof approvalInput>;
const completeInput = z.object({
  claim: IN.id,
  version: IN.version,
  requestId: IN.id,
  approval: approvalInput.optional(),
  staff: IN.id.nullable().default(null),
  payments: z.array(paymentInput).max(20).default([]),
  accept: IN.accept,
});
/** How the patient's money goes back: the ways it came, or all of it one way. */
const AS_PAID = "as_paid";

type Claims = {
  readonly need: (id: string) => ClaimRow;
  readonly linesOf: (claim: string) => readonly ClaimLineRow[];
  /** A medicine onto a prescription: read box by box, or picked with a quantity. */
  readonly add: (
    claim: string,
    asked:
      | { readonly text: string }
      | { readonly product: string; readonly quantity: number }
  ) => string;
  readonly approve: (
    claim: string,
    version: number,
    approval: Approval
  ) => ClaimRow;
  /** What the prescription must say because a medicine on it is a controlled one. */
  readonly needsPrescriber: (claim: string) => boolean;
  /** An answer or a refusal written by mistake: the prescription is a draft again. */
  readonly reopen: (claim: string, version: number) => ClaimRow;
  /** The patient's money a cancellation has to give back by hand; null when the sale is just undone. */
  readonly refundOf: (claim: string) => {
    readonly amount: number;
    readonly ways: readonly { readonly id: string; readonly label: string }[];
  } | null;
  /** Written down as turned down, with why. */
  readonly reject: (claim: string, version: number, reason: string) => ClaimRow;
  readonly complete: (input: z.output<typeof completeInput>) => {
    readonly sale: string;
    readonly change: number;
  };
  readonly cancel: (
    claim: string,
    version: number,
    asked: { readonly reason: string; readonly refund: string }
  ) => ClaimRow;
};

const serialsOf = (line: Pick<ClaimLineRow, "serials_json">): string[] =>
  JSON.parse(line.serials_json) as string[];
const isFollowed = ({ tracking }: VariantHead): boolean =>
  tracking === "serial";

/** Prescriptions: read, answered by the institution, paid and given (ORTAK section 17). */
const createClaims = (
  world: RetailWorld,
  {
    checkout,
    expired,
    sales,
    scan,
  }: {
    readonly checkout: Checkout;
    readonly expired: Expired;
    readonly sales: Sales;
    readonly scan: Scan;
  }
): Claims => {
  const { clock, headOf, outputs, program, read, registry, stock } = world;
  const { pos } = sales;
  const claims = world.store<ClaimRow>("claim");
  const answers = world.store<AnswerRow>("claim_answer");
  const claimLines = world.store<ClaimLineRow>("claim_line");
  const periods = world.store<PeriodRow>("claim_period");

  const need: Claims["need"] = (id) =>
    claims.get(id) ?? refuse("NOT_FOUND", "Reçete bulunamadı.");
  const needDraft = (id: string): ClaimRow => {
    const row = need(id);
    return row.cart_id !== null || !["approved", "draft"].includes(row.status)
      ? refuse("WRONG_STATUS", "Bu reçete tamamlanmış ya da kapanmış.")
      : row;
  };
  const linesOf: Claims["linesOf"] = (claim) =>
    claimLines.list({
      where: "claim_id = ?",
      params: [claim],
      orderBy: "seq",
    });

  if (program.isModuleOn("claims"))
    // The slip it was given with, and the one it came back with when it was cancelled later.
    registry.saleRules.push((cart) =>
      read.one(
        `SELECT 1 FROM pos_cart t JOIN retail_claim c ON c.cart_id IN (t.id, t.return_of_id)
          WHERE t.id = ? LIMIT 1`,
        cart
      ) === undefined
        ? null
        : {
            void: "Bu satış bir reçetenin; reçeteyi kendi sayfasından iptal edin.",
            return:
              "Reçeteyle verilen ilaç ayrı iade alınmaz; reçeteyi iptal edin.",
            invoice:
              "Reçetenin faturası dönem sonunda kuruma kesilir; ayrı fatura kesilmez.",
          }
    );

  /** What the report says of a claim today; what it said before is taken back, today too. */
  const say = (row: ClaimRow): ClaimRow => {
    const at = clock.now();
    for (const {
      id,
      auth_no,
      institution_share,
      patient_share,
      status,
    } of answers.list({
      where: `claim_id = ? AND reverses_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM retail_claim_answer x WHERE x.reverses_id = retail_claim_answer.id
          AND x.deleted_at IS NULL)`,
      params: [row.id],
    }))
      answers.insert({
        claim_id: row.id,
        at,
        status,
        auth_no,
        patient_share,
        institution_share,
        note: row.status === "cancelled" ? row.note : "",
        reverses_id: id,
      });
    if (row.status === "approved" || row.status === "rejected")
      answers.insert({
        claim_id: row.id,
        at,
        status: row.status,
        auth_no: row.auth_no,
        patient_share: row.patient_share,
        institution_share: row.institution_share,
        note: row.note,
      });
    return row;
  };

  // --- Lines ------------------------------------------------------------------------------
  const inStock = (serial: string): boolean =>
    read.one(
      "SELECT 1 FROM stock_serial_state WHERE serial_id = ? AND status = 'in_stock'",
      serial
    ) !== undefined;
  const add: Claims["add"] = (claim, asked) => {
    const row = needDraft(claim);
    if (row.status !== "draft")
      refuse("WRONG_STATUS", "Onaylanan reçeteye ilaç eklenmez.");
    let head: VariantHead;
    let quantity = ONE;
    let serial: string | null = null;
    let lot: string | null = null;
    if ("text" in asked) {
      const scanned = scan(asked.text);
      if (scanned === null)
        return refuse("NOT_FOUND", "Bu kod kayıtlı bir ilaca ait değil.", {
          field: "code",
        });
      head = scanned.variant;
      lot = scanned.lotId;
      expired.check({
        head,
        quantity,
        lotId: lot,
        expiresOn: scanned.expiresOn,
      });
      if (isFollowed(head)) {
        if (scanned.serialNo === null)
          refuse("INVALID", `${head.name}: kutunun karekodunu okutun.`, {
            field: "code",
          });
        const box = read.one<{ id: string }>(
          `SELECT id FROM stock_serial WHERE variant_id = ? AND serial_no = ? AND deleted_at IS NULL`,
          head.variantId,
          scanned.serialNo
        );
        if (box === undefined || !inStock(box.id))
          return refuse(
            "INVALID",
            box === undefined
              ? `${head.name}: bu kutu stokta yok. Önce mal kabulünü yapın.`
              : `${head.name}: bu kutu satılmış ya da çıkmış.`,
            { field: "code" }
          );
        if (linesOf(claim).some((line) => serialsOf(line).includes(box.id)))
          refuse("CONFLICT", `${head.name}: bu kutu zaten okutuldu.`, {
            field: "code",
          });
        serial = box.id;
      }
    } else {
      head = world.variantOf(asked.product);
      quantity = asked.quantity;
      if (isFollowed(head))
        refuse("INVALID", `${head.name}: kutunun karekodunu okutun.`, {
          field: "code",
        });
    }
    const lines = linesOf(claim);
    const kept = lines.find(
      ({ lot_id, variant_id }) =>
        variant_id === head.variantId &&
        lot_id === (serial === null ? lot : null)
    );
    const boxes = serial === null ? [] : [serial];
    return kept === undefined
      ? claimLines.insert({
          claim_id: claim,
          seq: (lines.at(-1)?.seq ?? 0) + 1,
          variant_id: head.variantId,
          qty: quantity,
          serials_json: boxes,
          lot_id: serial === null ? lot : null,
        }).id
      : claimLines.update(kept.id, kept.version, {
          qty: kept.qty + quantity,
          serials_json: [...serialsOf(kept), ...boxes],
        }).id;
  };

  // --- The institution's answer -----------------------------------------------------------
  const nextSeq = (
    institution: string,
    period: string,
    group: string
  ): number =>
    (
      read.one(
        `SELECT COALESCE(MAX(seq_no), 0) + 1 AS n FROM retail_claim
          WHERE institution_contact_id = ? AND period = ? AND group_code = ?
            AND status = 'approved' AND deleted_at IS NULL`,
        institution,
        period,
        group
      ) as { n: number }
    ).n;
  const priceOf = ({ qty, variant_id }: ClaimLineRow): number =>
    mulDiv(headOf(variant_id).salePrice ?? 0, qty, 100 * ONE);
  const openPeriod = (institution: string, period: string, group: string) => {
    const [row] = periods.list({
      where: "institution_contact_id = ? AND period = ? AND group_code = ?",
      params: [institution, period, group],
    });
    if (row === undefined)
      periods.insert({
        institution_contact_id: institution,
        period,
        group_code: group,
      });
    else if (row.status === "finalized")
      refuse(
        "WRONG_STATUS",
        "Bu dönem sonlandırılmış; dönemi yeniden açın ya da reçeteyi başka gruba yazın.",
        { field: "group" }
      );
    else if (row.status === "checked")
      periods.update(row.id, row.version, { status: "open" });
  };
  const isControlled = ({ variant_id }: ClaimLineRow): boolean =>
    read.one(
      `SELECT 1 FROM product_flag WHERE product_id = ? AND flag = 'controlled' AND deleted_at IS NULL`,
      headOf(variant_id).productId
    ) !== undefined;
  const needsPrescriber: Claims["needsPrescriber"] = (claim) =>
    linesOf(claim).some(isControlled);
  /** What is unusual in an answer: said once, never refused. */
  const questionsOf = (
    row: ClaimRow,
    lines: readonly ClaimLineRow[],
    { authNo, institutionShare, patientShare }: Approval
  ): readonly (Question | null)[] => {
    const isSaid =
      row.status === "approved" &&
      row.auth_no === authNo &&
      row.patient_share === patientShare &&
      row.institution_share === institutionShare;
    if (isSaid) return [];
    const shares = patientShare + institutionShare;
    const prices = lines.map(priceOf);
    const worth = prices.reduce((sum, price) => sum + price, 0);
    // The institution pays less than the shelf price, never much more.
    const isFar =
      prices.every((price) => price > 0) &&
      (shares * 5 > worth * 6 || shares * 2 < worth);
    const same = read.one<{ no: string }>(
      `SELECT no FROM retail_claim WHERE auth_no = ? AND id <> ? AND status = 'approved'
        AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1`,
      authNo,
      row.id
    );
    const controlled = lines.find(isControlled);
    return [
      isFar
        ? {
            word: "shares",
            text: `Payların toplamı ${lira(shares)}, ilaçların fiyatı ${lira(worth)}. Paylar doğru mu?`,
          }
        : null,
      same === undefined
        ? null
        : {
            word: "same_auth",
            text: `${authNo} takip numarası ${same.no} reçetesinde de var. Doğru mu?`,
          },
      /\d/u.test(authNo)
        ? null
        : {
            word: "auth_no",
            text: `"${authNo}" takip numarasına benzemiyor. Doğru mu?`,
          },
      controlled !== undefined && row.kind === "normal"
        ? {
            word: "normal_kind",
            text: `${headOf(controlled.variant_id).name} kontrole tabi, reçete türü ise Normal. Doğru mu?`,
          }
        : null,
    ];
  };
  const answerWith = (
    id: string,
    version: number,
    answer: Approval,
    others: readonly (Question | null)[]
  ): ClaimRow => {
    const row = needDraft(id);
    const lines = linesOf(id);
    if (lines.length === 0)
      refuse("INVALID", "Reçeteye en az bir ilaç ekleyin.", { field: "code" });
    const {
      authNo,
      examFee,
      group,
      institutionShare,
      lines: given,
      patientShare,
      priceDifference,
      seqNo,
    } = answer;
    if (priceDifference > patientShare)
      refuse(
        "INVALID",
        "Fiyat farkı, hasta payının içindedir; ondan büyük olamaz.",
        {
          field: "priceDifference",
        }
      );
    const total = patientShare + institutionShare;
    if (total === 0)
      refuse("INVALID", "Hasta payını ve kurum payını yazın.", {
        field: "institutionShare",
      });
    const prescriber = answer.prescriber ?? row.prescriber;
    const externalRef = answer.externalRef ?? row.external_ref;
    const controlled = lines.find(isControlled);
    if (controlled !== undefined && (prescriber === "" || externalRef === ""))
      refuse(
        "INVALID",
        `${headOf(controlled.variant_id).name} kontrole tabi: ${
          prescriber === "" ? "hekimi" : "e-reçete numarasını"
        } yazın.`,
        { field: prescriber === "" ? "prescriber" : "externalRef" }
      );
    // What cannot be is said before what is only unusual.
    const period = row.claim_on.slice(0, 7);
    openPeriod(row.institution_contact_id, period, group);
    askFirst(answer.accept, [...questionsOf(row, lines, answer), ...others]);
    const shares = new Map<string, { institution: number; patient: number }>();
    if (given.length === 0) {
      const prices = lines.map(priceOf);
      const weights = prices.every((price) => price === 0)
        ? lines.map(({ qty }) => qty)
        : prices;
      const whole = allocate(total, weights, "largestShare");
      const paid = allocate(institutionShare, whole, "largestShare");
      lines.forEach((line, n) => {
        const institution = paid[n] as number;
        shares.set(line.id, {
          institution,
          patient: (whole[n] as number) - institution,
        });
      });
    } else {
      for (const { institution, line, patient } of given)
        shares.set(line, { institution, patient });
      const sum = (of: "institution" | "patient"): number =>
        lines.reduce(
          (all, { id: line }) => all + (shares.get(line)?.[of] ?? 0),
          0
        );
      if (
        sum("patient") !== patientShare ||
        sum("institution") !== institutionShare
      )
        refuse("INVALID", "İlaçların tutarları toplam paylara eşit değil.", {
          field: "lines",
        });
    }
    for (const line of lines) {
      const { institution, patient } = shares.get(line.id) ?? {
        institution: 0,
        patient: 0,
      };
      claimLines.update(line.id, line.version, {
        retail_amount: institution + patient,
        institution_amount: institution,
        patient_amount: patient,
      });
    }
    const isSame = row.period === period && row.group_code === group;
    return say(
      claims.update(id, version, {
        status: "approved",
        prescriber,
        external_ref: externalRef,
        auth_no: authNo,
        patient_share: patientShare,
        price_difference: priceDifference,
        exam_fee: examFee,
        institution_share: institutionShare,
        period,
        group_code: group,
        seq_no:
          seqNo ??
          (isSame ? row.seq_no : null) ??
          nextSeq(row.institution_contact_id, period, group),
        check_status: "unchecked",
      })
    );
  };
  const approve: Claims["approve"] = (id, version, answer) =>
    answerWith(id, version, answer, []);
  const reopen: Claims["reopen"] = (id, version) => {
    const { cart_id, status } = need(id);
    if (cart_id !== null || (status !== "approved" && status !== "rejected"))
      refuse(
        "WRONG_STATUS",
        cart_id === null
          ? "Bu reçete taslağa döndürülmez."
          : "İlaçları verilmiş reçete taslağa dönmez; iptal edin."
      );
    return say(claims.update(id, version, { status: "draft", note: "" }));
  };
  const reject: Claims["reject"] = (id, version, note) => {
    if (need(id).status !== "draft")
      refuse("WRONG_STATUS", "Yalnız taslak reçete reddedildi yazılır.");
    return say(claims.update(id, version, { status: "rejected", note }));
  };

  // --- Giving the medicines ---------------------------------------------------------------
  /** Goods sold by the count that the records do not have: asked, as the shelf may hold them. */
  const shortagesOf = (claim: string): readonly Question[] => {
    const asked = new Map<string, number>();
    for (const { qty, variant_id } of linesOf(claim))
      asked.set(variant_id, (asked.get(variant_id) ?? 0) + qty);
    return [...asked].flatMap(([variant, quantity]) => {
      const head = headOf(variant);
      const onHand = stock.available(head.variantId, world.shop());
      return head.kind === "stock" &&
        head.tracking === "none" &&
        quantity > onHand
        ? [
            {
              word: "shortage",
              text: `${head.name}: stokta ${said(onHand, head.unit)} var, ${said(quantity, head.unit)} yazılmış. Yine de verilsin mi?`,
            },
          ]
        : [];
    });
  };
  const complete: Claims["complete"] = ({
    accept,
    approval,
    claim: id,
    payments,
    requestId,
    staff,
    version,
  }) => {
    needDraft(id);
    const shortages = shortagesOf(id);
    if (approval === undefined) askFirst(accept, shortages);
    const row =
      approval === undefined
        ? need(id)
        : answerWith(
            id,
            version,
            { ...approval, accept: [...approval.accept, ...accept] },
            shortages
          );
    if (row.status !== "approved")
      refuse("WRONG_STATUS", "Önce takip numarasını ve payları yazın.");
    const paid: PaymentInput[] = [
      ...(row.institution_share > 0
        ? [
            {
              method: "institution",
              amount: row.institution_share as Kurus,
            },
          ]
        : []),
      ...checkout.payments(payments),
    ];
    const cart = checkout.sell({
      accept,
      requestId,
      contact: row.patient_contact_id,
      staff,
      note: `Reçete ${row.no}`,
      payments: paid,
      fill: (cartId) => {
        for (const line of linesOf(id)) {
          const head = headOf(line.variant_id);
          const boxes = serialsOf(line);
          const pieces =
            boxes.length === 0
              ? [{ quantity: line.qty, serial: null }]
              : boxes.map((serial) => ({ quantity: ONE, serial }));
          const amounts = allocate(
            line.retail_amount,
            pieces.map(({ quantity }) => quantity),
            "largestShare"
          );
          pieces.forEach(({ quantity, serial }, n) => {
            pos.carts.addLine(cartId, {
              item: { type: "product.variant", id: head.variantId },
              name: head.name,
              quantity: quantity as Qty4,
              unit: head.unit,
              unitDecimals: head.decimals,
              unitPrice: mulDiv(
                amounts[n] as number,
                100 * ONE,
                quantity
              ) as Price4,
              fixedAmount: amounts[n] as Kurus,
              vatRate: head.vatRate as Pct2,
              isSeparate: true,
              unitRef:
                serial === null ? null : { type: "stock.serial", id: serial },
              priceBasis: { source: "claim", lotId: line.lot_id },
            });
          });
        }
        if (row.exam_fee > 0) {
          const head = world.serviceCard(EXAM_CARD);
          pos.carts.addLine(cartId, {
            item: { type: "product.variant", id: head.variantId },
            name: head.name,
            quantity: ONE as Qty4,
            unit: head.unit,
            unitDecimals: head.decimals,
            unitPrice: (row.exam_fee * 100) as Price4,
            vatRate: 0 as Pct2,
          });
        }
      },
    });
    claims.update(id, need(id).version, { cart_id: cart.id });
    outputs.render({ output: OUTPUT.claimBack, record: id });
    return {
      sale: cart.id,
      change: pos.payments
        .list({ cartId: cart.id })
        .reduce((sum, { change }) => sum + change, 0),
    };
  };

  /** What the patient paid, by the way it goes back when nobody says otherwise. */
  const paidBy = (cart: string): Map<string, number> => {
    const paid = new Map<string, number>();
    for (const { amount, change, method, reversesId } of pos.payments.list({
      cartId: cart as never,
    })) {
      if (reversesId !== null || method === "institution") continue;
      // A payment's way is one of the counter's own.
      const { refundAs: way } = pos.methods.find(
        ({ id }) => id === method
      ) as PaymentMethod;
      paid.set(way, (paid.get(way) ?? 0) + amount - change);
    }
    return paid;
  };
  const labelOf = (way: string): string =>
    (paymentType(way) as PaymentType).label;
  const refundOf: Claims["refundOf"] = (id) => {
    const { cart_id } = need(id);
    const cart = cart_id === null ? null : pos.carts.get(cart_id as never);
    if (
      cart === null ||
      cart.status !== "completed" ||
      checkout.isOfToday(cart)
    )
      return null;
    const paid = paidBy(cart.id);
    const amount = [...paid.values()].reduce((sum, each) => sum + each, 0);
    if (amount === 0) return null;
    const only = paid.size === 1 ? [...paid.keys()][0] : undefined;
    return {
      amount,
      ways: [
        {
          id: AS_PAID,
          label:
            only === undefined
              ? [...paid]
                  .map(([way, each]) => `${labelOf(way)} ${lira(each)}`)
                  .join(", ")
              : labelOf(only),
        },
        ...["cash", "transfer"]
          .filter((way) => way !== only)
          .map((way) => ({ id: way, label: labelOf(way) })),
      ],
    };
  };
  const cancel: Claims["cancel"] = (id, version, { reason, refund }) => {
    const row = need(id);
    if (row.status === "cancelled")
      refuse("WRONG_STATUS", "Bu reçete zaten iptal edilmiş.");
    if (row.period !== null) {
      const [period] = periods.list({
        where: "institution_contact_id = ? AND period = ? AND group_code = ?",
        params: [row.institution_contact_id, row.period, row.group_code],
      });
      if (period?.status === "finalized")
        refuse("WRONG_STATUS", "Dönemi sonlandırılan reçete iptal edilmez.");
      if (period?.status === "checked")
        periods.update(period.id, period.version, { status: "open" });
    }
    if (row.cart_id !== null) {
      const cart = pos.carts.get(row.cart_id) as NonNullable<
        ReturnType<typeof pos.carts.get>
      >;
      // The day's own sale is voided; an older one goes back as a return, share by share.
      if (checkout.isOfToday(cart))
        pos.carts.void(cart.id, cart.version, reason);
      else
        pos.returns.create({
          requestId: `${id}-iptal`,
          saleId: cart.id,
          reason,
          lines: cart.lines.map((line) => ({
            lineId: line.id,
            quantity: line.quantity,
          })),
          payments: [
            ...(row.institution_share > 0
              ? [
                  {
                    method: "institution",
                    amount: row.institution_share as Kurus,
                  },
                ]
              : []),
            ...[...paidBy(cart.id)]
              .filter(([, amount]) => amount > 0)
              .map(([way, amount]) => ({
                method: refund === AS_PAID ? way : refund,
                amount: amount as Kurus,
              })),
          ],
        });
    }
    return say(
      claims.update(id, version, { status: "cancelled", note: reason })
    );
  };

  return {
    need,
    linesOf,
    add,
    approve,
    needsPrescriber,
    reopen,
    refundOf,
    reject,
    complete,
    cancel,
  };
};

export type { Approval, ClaimLineRow, ClaimRow, Claims, PeriodRow };
export { approvalInput, AS_PAID, completeInput, createClaims, serialsOf };
