import type { MovementId, StockDocumentQuery } from "@handijitcom/domain-stock";

import type { Reader } from "./kit";

/** A purchase document's own movements: goods received or sent back. */
const DOCUMENT_SOURCE = "commercialdocument.document";
/** A stock movement written by hand. */
const HAND_SOURCE = "retail.movement";
/** Scrap given for a debt: the goods and what they paid carry the same source. */
const SCRAP_SOURCE = "retail.scrap_payment";
/** Gold taken as money in a sale: the goods' own movement names the payment's line. */
const TENDER_SOURCE = "retail.goods_tender";
/** A debt written on a customer by hand ("Borç yaz"). */
const CHARGE_SOURCE = "retail.charge";
/** The stock movements of an approved count carry it as their source. */
const COUNT_SOURCE = "retail.count";

/** A sale, a purchase over the counter or a return: domain-pos's cart. */
const SALE_SOURCE = "pos.cart";

/** An institution's month: its one debt, and its invoice's origin. */
const PERIOD_SOURCE = "retail.claim_period";

/** What the patients paid the pharmacy for the visit, and what the institution kept back of the month. */
const EXAM_SOURCE = "retail.claim_exam_fee";
const DEDUCTION_SOURCE = "retail.claim_deduction";

/** A person of domain-party, as a cart and an attachment name them. */
const CONTACT = "party.contact";

/** What a stock movement came from, and the page that shows it. */
type MovementDocument = {
  readonly label: string;
  readonly view: "receiving" | "count" | "return-list" | "sale" | null;
  readonly id: string;
};

const FROM: Readonly<Record<string, string>> = {
  [SALE_SOURCE]: `SELECT CASE kind WHEN 'sale' THEN 'Satış ' WHEN 'return' THEN 'İade ' ELSE 'Alım ' END
      || receipt_no AS label, 'sale' AS view, id FROM pos_cart WHERE id = ?`,
  [TENDER_SOURCE]: `SELECT 'Satış ' || c.receipt_no AS label, 'sale' AS view, c.id FROM retail_goods_tender g
    JOIN pos_payment y ON y.id = g.payment_id JOIN pos_cart c ON c.id = y.cart_id WHERE g.id = ?`,
  [COUNT_SOURCE]: `SELECT 'Sayım ' || no AS label, 'count' AS view, id
    FROM retail_count_session WHERE id = ?`,
  [DOCUMENT_SOURCE]: `SELECT CASE WHEN r.id IS NULL THEN 'İade ' ELSE 'Mal kabul ' END
      || COALESCE(NULLIF(d.external_ref, ''), d.number) AS label,
    CASE WHEN r.id IS NOT NULL THEN 'receiving' WHEN b.id IS NOT NULL THEN 'return-list' END AS view,
    COALESCE(r.id, b.id, d.id) AS id
    FROM commercialdocument_document d LEFT JOIN retail_receiving r ON r.document_id = d.id
    LEFT JOIN retail_return_list b ON b.document_id = d.id WHERE d.id = ?`,
  [SCRAP_SOURCE]:
    "SELECT 'Borca verilen hurda' AS label, NULL AS view, ? AS id",
};

/** The papers behind a page of movements; one made by hand has none. */
const movementDocuments =
  (read: Reader) =>
  (
    movements: readonly StockDocumentQuery[]
  ): ReadonlyMap<MovementId, MovementDocument> =>
    new Map(
      movements.flatMap(({ movementId, source }) => {
        const sql = FROM[source.type];
        return sql === undefined
          ? []
          : [
              [
                movementId,
                read.one(sql, source.id) as unknown as MovementDocument,
              ] as const,
            ];
      })
    );

export type { MovementDocument };
export {
  CHARGE_SOURCE,
  CONTACT,
  COUNT_SOURCE,
  DEDUCTION_SOURCE,
  DOCUMENT_SOURCE,
  EXAM_SOURCE,
  HAND_SOURCE,
  movementDocuments,
  PERIOD_SOURCE,
  SALE_SOURCE,
  SCRAP_SOURCE,
  TENDER_SOURCE,
};
