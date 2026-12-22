import type { MovementId } from "@handijitcom/domain-stock";

import type { RetailWorld, StoredRow } from "./world";

type NoticeKind = "purchase" | "sale" | "sale_cancel" | "return" | "destroy";

/** A box as İTS asks for it. */
type Box = {
  readonly serial: string;
  readonly gtin: string;
  readonly serialNo: string;
  readonly lotNo: string;
  readonly expiresOn: string | null;
  readonly name: string;
};
type NoticeRow = StoredRow & {
  readonly kind: NoticeKind;
  readonly source_type: string;
  readonly source_id: string;
  readonly serials_json: string;
  readonly status: "pending" | "done_manual";
  readonly done_at: string | null;
  readonly note: string;
};
type Moved = Box & {
  readonly movementKind: string;
  readonly direction: number;
  readonly sourceType: string;
  readonly sourceId: string;
  readonly isUndone: number;
};

/** What a movement is to İTS; one that is not here is the shop's own affair. */
const KIND_OF: Readonly<Record<string, NoticeKind>> = {
  receipt: "purchase",
  issue: "sale",
  sales_return: "sale_cancel",
  purchase_return: "return",
  scrap: "destroy",
};
/** What takes a reported move back; a box destroyed or sent back has no way back to report. */
const TAKEN_BACK: Partial<
  Record<NoticeKind, { of: NoticeKind; as: NoticeKind | null }>
> = {
  sale: { of: "sale", as: "sale_cancel" },
  purchase: { of: "purchase", as: "return" },
  return: { of: "return", as: null },
  destroy: { of: "destroy", as: null },
};

const boxesOf = (row: Pick<NoticeRow, "serials_json">): readonly Box[] =>
  JSON.parse(row.serials_json) as Box[];

/**
 * İTS bildirimleri: every move of a box with a data matrix that the pharmacist reports by hand.
 * A sale that goes back before it was reported leaves nothing to report.
 */
const installNotices = (world: RetailWorld): void => {
  const { read, registry, store } = world;
  const notices = store<NoticeRow>("official_notice");

  const add = (
    kind: NoticeKind,
    { sourceId, sourceType }: Pick<Moved, "sourceId" | "sourceType">,
    boxes: readonly Box[]
  ): void => {
    const [open] = notices.list({
      where: "kind = ? AND source_type = ? AND source_id = ?",
      params: [kind, sourceType, sourceId],
    });
    if (open === undefined)
      notices.insert({
        system: "its",
        kind,
        source_type: sourceType,
        source_id: sourceId,
        serials_json: boxes,
      });
    else
      notices.update(open.id, open.version, {
        serials_json: [...boxesOf(open), ...boxes],
        status: "pending",
        done_at: null,
      });
  };
  /** Drops the boxes from notices nobody has sent yet; those already reported are left over. */
  const drop = (of: NoticeKind, boxes: readonly Box[]): readonly Box[] =>
    boxes.filter(({ serial }) => {
      const open = read.one<NoticeRow>(
        `SELECT n.* FROM retail_official_notice n, json_each(n.serials_json) b
          WHERE n.kind = ? AND n.status = 'pending' AND n.deleted_at IS NULL
            AND json_extract(b.value, '$.serial') = ? ORDER BY n.id DESC LIMIT 1`,
        of,
        serial
      );
      if (open === undefined) return true;
      const left = boxesOf(open).filter((box) => box.serial !== serial);
      if (left.length === 0) notices.remove(open.id, open.version);
      else notices.update(open.id, open.version, { serials_json: left });
      return false;
    });

  registry.movementListeners.push((movements: readonly MovementId[]) => {
    const groups = new Map<string, Moved[]>();
    for (const row of read.all<Moved>(
      `SELECT n.id AS serial, n.serial_no AS serialNo, COALESCE(l.lot_no, '') AS lotNo,
          l.expires_on AS expiresOn, p.name AS name, m.kind AS movementKind, m.direction,
          m.source_type AS sourceType, m.source_id AS sourceId, m.reverses_id IS NOT NULL AS isUndone,
          COALESCE((SELECT b.code FROM product_barcode b WHERE b.variant_id = m.variant_id
            AND b.deleted_at IS NULL ORDER BY length(b.code) DESC, b.id LIMIT 1), '') AS gtin
        FROM stock_movement m JOIN stock_serial n ON n.id = m.serial_id
        LEFT JOIN stock_lot l ON l.id = n.lot_id JOIN product_variant v ON v.id = m.variant_id
        JOIN product_product p ON p.id = v.product_id
        WHERE m.id IN (SELECT value FROM json_each(?)) ORDER BY m.id`,
      JSON.stringify(movements)
    )) {
      const key = `${row.movementKind}|${String(row.isUndone)}|${row.sourceId}`;
      const group = groups.get(key);
      if (group === undefined) groups.set(key, [row]);
      else group.push(row);
    }
    for (const rows of groups.values()) {
      const [first] = rows as [Moved];
      const kind = KIND_OF[first.movementKind];
      if (kind === undefined) continue;
      const boxes = rows.map(
        ({ expiresOn, gtin, lotNo, name, serial, serialNo }): Box => ({
          serial,
          gtin,
          serialNo,
          lotNo,
          expiresOn,
          name,
        })
      );
      const back =
        kind === "sale_cancel"
          ? TAKEN_BACK.sale
          : first.isUndone === 1
            ? TAKEN_BACK[kind]
            : undefined;
      if (back === undefined) {
        add(kind, first, boxes);
        continue;
      }
      const reported = drop(back.of, boxes);
      if (reported.length > 0 && back.as !== null)
        add(back.as, first, reported);
    }
  });
};

export type { Box, NoticeKind, NoticeRow };
export { boxesOf, installNotices };
