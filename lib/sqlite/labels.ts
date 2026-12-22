import type { Store } from "@handijitcom/data/sqlite";
import { renderLabelsHtml } from "@handijitcom/print";
import type { LabelData } from "@handijitcom/print";
import { SETTING } from "@handijitcom/engine-specialty-retail";
import { mulDiv } from "@handijitcom/decimal";

import { companyLetterhead } from "@handijitcom/engine-kit/sqlite";

import { said } from "./goods";
import { refuse } from "./kit";
import { labelTemplate } from "./label-templates";
import type { LabelKind } from "./label-templates";
import type { Prices } from "./prices";
import type { UsageLine, Usages } from "./usages";
import { lotQuantity } from "./world";
import type {
  PriceChanged,
  RetailWorld,
  StoredRow,
  VariantHead,
} from "./world";

type LabelRow = StoredRow & {
  readonly variant_id: string;
  readonly kind: LabelKind;
  readonly reason: string;
  readonly old_price: number | null;
  readonly new_price: number | null;
  readonly changed_on: string;
  readonly unit_id: string | null;
  readonly lot_id: string | null;
  readonly copies: number;
  readonly printed_at: string | null;
};

type Asked = {
  readonly variantId: string;
  readonly kind: LabelKind;
  readonly reason: string;
  readonly oldPrice?: number | null;
  readonly newPrice: number | null;
  readonly unitId?: string | null;
  readonly lotId?: string | null;
  readonly copies?: number;
};

/** A sheet of labels ready to print (app-kit's `Printouts.show`). */
type LabelSheet = {
  readonly title: string;
  readonly html: string;
  readonly widthMm: number;
  readonly heightMm: number;
};

type Labels = {
  readonly queue: Store<LabelRow>;
  /** Puts a label in the queue; one that waits already is brought up to date instead. */
  readonly enqueue: (asked: Asked) => string;
  /** A changed price asks for a new shelf label; one that came back to the old asks for none. */
  readonly priceChanged: (change: PriceChanged) => void;
  /** Takes the waiting labels of something that is gone out of the queue. */
  readonly forget: (
    column: "variant_id" | "unit_id" | "lot_id",
    id: string
  ) => void;
  /** The labels of the rows, a sheet per kind, each on the size the settings give it. */
  readonly draw: (rows: readonly LabelRow[]) => readonly LabelSheet[];
  /** The usage labels of medicines on a sale or a prescription. */
  readonly drawUsage: (
    usages: readonly { readonly type: UsageLine; readonly line: string }[]
  ) => readonly LabelSheet[];
  /**
   * One label waits for one thing: a print or a discard taken back puts its label beside the one
   * asked for since. The later one stays, with the price that is still on the shelf.
   */
  readonly mergeWaiting: () => void;
  readonly markPrinted: (rows: readonly LabelRow[]) => void;
};

const LIRA = 10_000;
const ONE = 10_000;
const MAX_COPIES = 999;

const SIZE_SETTING = {
  shelf: SETTING.shelfLabel,
  discount: SETTING.discountLabel,
  unit: SETTING.unitLabel,
} as const;

const TITLES = {
  shelf: "Raf etiketi",
  discount: "İndirim etiketi",
  unit: "Takı etiketi",
} as const;

/** 42,50 TL. */
const money = (price: number): string =>
  `${(price / LIRA).toLocaleString("tr-TR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} TL`;
const dayOf = (day: string): string => day.split("-").reverse().join(".");

/** The label queue and the labels drawn from it. */
const createLabels = (
  world: RetailWorld,
  { prices, usages }: { readonly prices: Prices; readonly usages: Usages }
): Labels => {
  const { clock, data, read, settings, stylesheet } = world;
  const queue = world.store<LabelRow>("label_queue");

  /** The label already waiting for the same thing. */
  const waiting = ({ kind, lotId = null, unitId = null, variantId }: Asked) =>
    read.one<LabelRow>(
      `SELECT * FROM retail_label_queue WHERE variant_id = ? AND kind = ? AND printed_at IS NULL
        AND unit_id IS ? AND lot_id IS ? AND deleted_at IS NULL LIMIT 1`,
      variantId,
      kind,
      unitId,
      lotId
    );

  /** Writes a label over the one that waits already (`kept`), or as a new one. */
  const put = (asked: Asked, kept: LabelRow | undefined): string => {
    const {
      copies = 1,
      kind,
      lotId = null,
      newPrice,
      oldPrice = null,
      reason,
      unitId = null,
      variantId,
    } = asked;
    const row = {
      reason,
      new_price: newPrice,
      changed_on: clock.today(),
      copies: Math.min(Math.max(copies, 1), MAX_COPIES),
    };
    // A shelf label remembers the price on the shelf; a discount label is worked out anew.
    if (kept !== undefined)
      return queue.update(kept.id, kept.version, {
        ...row,
        ...(kind === "discount" ? { old_price: oldPrice } : {}),
      }).id;
    return queue.insert({
      ...row,
      variant_id: variantId,
      kind,
      old_price: oldPrice,
      unit_id: unitId,
      lot_id: lotId,
    }).id;
  };

  const enqueue = (asked: Asked): string => put(asked, waiting(asked));

  /** A changed price asks for a new shelf label; one that came back to the old asks for none. */
  const priceChanged = ({ after, before, variantId }: PriceChanged): void => {
    if (after === before) return;
    const kept = waiting({
      variantId,
      kind: "shelf",
      reason: "",
      newPrice: null,
    });
    if (
      after === null ||
      (kept?.reason === "price_change" && kept.old_price === after)
    ) {
      if (kept !== undefined) queue.remove(kept.id, kept.version);
      return;
    }
    put(
      {
        variantId,
        kind: "shelf",
        reason: kept?.reason ?? "price_change",
        oldPrice: before,
        newPrice: after,
      },
      kept
    );
  };

  const mergeWaiting = (): void => {
    const twins = read.all<{ first: string; last: string }>(
      `SELECT a.id AS first, b.id AS last FROM retail_label_queue a
        JOIN retail_label_queue b ON b.variant_id = a.variant_id AND b.kind = a.kind
          AND b.unit_id IS a.unit_id AND b.lot_id IS a.lot_id
          AND (b.created_at, b.id) > (a.created_at, a.id)
        WHERE a.printed_at IS NULL AND a.deleted_at IS NULL
          AND b.printed_at IS NULL AND b.deleted_at IS NULL`
    );
    for (const twin of twins) {
      const first = queue.require(twin.first);
      const last = queue.require(twin.last);
      queue.remove(first.id, first.version);
      if (last.reason === "price_change" && last.new_price === first.old_price)
        queue.remove(last.id, last.version);
      else queue.update(last.id, last.version, { old_price: first.old_price });
    }
  };

  const forget: Labels["forget"] = (column, id) => {
    for (const row of queue.list({
      where: `printed_at IS NULL AND ${column} = ?`,
      params: [id],
    }))
      queue.remove(row.id, row.version);
  };

  const priceText = (price: number | null): string =>
    price === null ? "" : money(price);

  type Provenance = { readonly ref_no: string; readonly origin: string };
  const TAG = `SELECT r.ref_no, r.origin FROM retail_lot_provenance r JOIN stock_lot l ON l.id = r.lot_id
    WHERE r.deleted_at IS NULL AND l.deleted_at IS NULL`;
  /** The künye of a batch, or of the product's latest batch still in stock. */
  const provenanceOf = (
    head: VariantHead,
    lot: string | null
  ): Provenance | undefined =>
    lot === null
      ? read.one<Provenance>(
          `${TAG} AND l.product_id = ? AND ${lotQuantity("l.id")} > 0
            ORDER BY r.received_on DESC, r.created_at DESC, r.id DESC LIMIT 1`,
          head.productId
        )
      : read.one<Provenance>(`${TAG} AND l.id = ?`, lot);
  const tagText = (tag: Provenance | undefined): string =>
    tag === undefined ? "" : `Künye no: ${tag.ref_no}`;

  const shelfData = (row: LabelRow, head: VariantHead): LabelData => {
    const card = read.one<{ grams: number | null; origin: string | null }>(
      `SELECT p.weight_g AS grams, json_extract(p.custom_json, '$.origin') AS origin
        FROM product_product p WHERE p.id = ?`,
      head.productId
    );
    const { price } = prices.listPrice(head);
    const tag = provenanceOf(head, null);
    const origin = tag?.origin || card?.origin;
    const grams = card?.grams ?? 0;
    return {
      name: head.name,
      price: priceText(price),
      unitPrice:
        // The price of a kilo is the price itself: the label does not say it twice.
        price === null || grams <= 0 || grams === 1_000
          ? ""
          : `1 kg: ${money(mulDiv(price, 1_000, grams))}`,
      origin: origin ? `Üretim yeri: ${origin}` : "",
      tag: tagText(tag),
      since: dayOf(row.changed_on),
      barcode: head.barcode ?? head.code,
    };
  };
  const discountData = (row: LabelRow, head: VariantHead): LabelData => {
    const cut = read.one(
      `SELECT d.code AS code, d.sell_price AS price, l.expires_on AS expires
        FROM retail_daily_price d LEFT JOIN stock_lot l ON l.id = d.lot_id
        WHERE d.kind = 'intraday' AND d.price_key = ? AND d.lot_id IS ? AND d.deleted_at IS NULL
        ORDER BY d.priced_on DESC LIMIT 1`,
      head.variantId,
      row.lot_id
    ) as { code: string; price: number | null; expires: string };
    return {
      name: head.name,
      price: priceText(cut.price ?? row.new_price),
      before: `Önceki: ${priceText(row.old_price)}`,
      expires: `Son tarih: ${dayOf(cut.expires)}`,
      tag: tagText(provenanceOf(head, row.lot_id)),
      since: dayOf(row.changed_on),
      barcode: cut.code,
    };
  };
  const unitData = (row: LabelRow, head: VariantHead): LabelData => {
    const piece = read.one(
      `SELECT code, json_extract(custom_json, '$.gross') AS gross FROM retail_unit WHERE id = ?`,
      row.unit_id
    ) as { code: string; gross: number };
    return {
      name: head.name,
      code: piece.code,
      weight: said(piece.gross, "g"),
    };
  };
  const DATA = { shelf: shelfData, discount: discountData, unit: unitData };

  /** The labels of the rows, a sheet per kind, each on the size the settings give it. */
  const draw = (rows: readonly LabelRow[]): readonly LabelSheet[] =>
    (["shelf", "discount", "unit"] as const).flatMap((kind) => {
      const own = rows.filter((row) => row.kind === kind);
      if (own.length === 0) return [];
      const labels = own.map((row) => ({
        data: DATA[kind](row, world.headOf(row.variant_id)),
        copies: row.copies,
      }));
      const template = labelTemplate(
        kind,
        settings.read(SIZE_SETTING[kind]) as string,
        labels.map(({ data: said }) => String(said.price ?? ""))
      );
      return [
        {
          title: TITLES[kind],
          widthMm: template.widthMm,
          heightMm: template.heightMm,
          html: renderLabelsHtml(template, labels, { css: stylesheet }),
        },
      ];
    });

  const TIMINGS = {
    "": "",
    before_meal: ", aç karnına",
    after_meal: ", tok karnına",
    with_meal: ", yemekle",
  } as const;
  const usageData = (type: UsageLine, line: string): LabelData => {
    const usage =
      usages.of(type, line) ??
      refuse("NOT_FOUND", "Önce ilacın nasıl kullanılacağını yazın.");
    const { customer, name } = read.one(
      type === "pos.cart_line"
        ? `SELECT l.name AS name, t.customer_name AS customer FROM pos_cart_line l
            JOIN pos_cart t ON t.id = l.cart_id WHERE l.id = ?`
        : `SELECT p.name AS name, c.name AS customer FROM retail_claim_line l
            JOIN retail_claim r ON r.id = l.claim_id JOIN party_contact c ON c.id = r.patient_contact_id
            JOIN product_variant v ON v.id = l.variant_id JOIN product_product p ON p.id = v.product_id
            WHERE l.id = ?`,
      line
    ) as { name: string; customer: string };
    const { days, dose, instructions, timesPerDay, timing } = usage;
    const each =
      dose === null
        ? ""
        : ` × ${(dose / ONE).toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`;
    return {
      patient: customer,
      name,
      dose:
        timesPerDay === null
          ? ""
          : `Günde ${String(timesPerDay)}${each || " kez"}${TIMINGS[timing]}`,
      instructions: [days === null ? "" : `${String(days)} gün`, instructions]
        .filter(Boolean)
        .join(", "),
      firm: companyLetterhead(data).name,
    };
  };
  const drawUsage: Labels["drawUsage"] = (asked) => {
    const template = labelTemplate(
      "usage",
      settings.read(SETTING.usageLabel) as string
    );
    return [
      {
        title: "Kullanım etiketi",
        widthMm: template.widthMm,
        heightMm: template.heightMm,
        html: renderLabelsHtml(
          template,
          asked.map(({ line, type }) => ({
            data: usageData(type, line),
            copies: 1,
          })),
          { css: stylesheet }
        ),
      },
    ];
  };

  const markPrinted = (rows: readonly LabelRow[]): void => {
    const at = data.now();
    for (const { id, version } of rows)
      queue.update(id, version, { printed_at: at });
  };
  return {
    draw,
    drawUsage,
    enqueue,
    forget,
    markPrinted,
    mergeWaiting,
    priceChanged,
    queue,
  };
};

export type { LabelRow, Labels, LabelSheet };
export { createLabels, money };
