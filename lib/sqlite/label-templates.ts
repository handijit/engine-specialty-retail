import { measureText } from "@handijitcom/print";
import type { LabelItem, LabelTemplate } from "@handijitcom/print";

/** A kind of label the engine draws. */
type LabelKind = "shelf" | "discount" | "unit" | "usage";

/** `60x40` as millimetres. */
const sizeOf = (size: string): readonly [number, number] => {
  const [width, height] = size.split("x").map(Number);
  return [width as number, height as number];
};

type Text = {
  readonly id: string;
  readonly text: string;
  readonly at: readonly [x: number, y: number, width: number, height: number];
  readonly fontSize: number;
  readonly bold?: boolean;
  readonly align?: "left" | "center" | "right";
  readonly maxLines?: number;
};

const text = ({
  align = "left",
  at: [x, y, width, height],
  bold = false,
  fontSize,
  id,
  maxLines = 1,
  text: words,
}: Text): LabelItem => ({
  type: "text",
  id,
  text: words,
  x,
  y,
  width,
  height,
  fontSize,
  bold,
  align,
  maxLines,
});

/** The side margin of every label, in millimetres. */
const EDGE = 2;
const POINT_MM = 25.4 / 72;

/**
 * A price label for the shelf or for a reduced batch: the name, the price with its day, the price
 * of a kilo or a litre, the origin, the künye of market produce, and the barcode. The boxes are shares of the label's size,
 * the letters follow its height. The price is as large as the widest of `prices` allows: it is
 * never cut.
 */
const priceLabel = (
  size: string,
  kind: "shelf" | "discount",
  prices: readonly string[]
): LabelTemplate => {
  const [widthMm, heightMm] = sizeOf(size);
  const inner = widthMm - 2 * EDGE;
  const y = (share: number): number => heightMm * share;
  const letters = (points: number): number =>
    Math.round((points * heightMm) / 4) / 10;
  const priceWidth = inner * 0.58;
  /** The widest price in letters of one point, in millimetres. */
  const widest = Math.max(
    ...prices.map((price) =>
      measureText(price, POINT_MM, { bold: true, font: "inter" })
    )
  );
  const fitting = Math.floor((priceWidth / widest) * 10) / 10;
  return {
    widthMm,
    heightMm,
    items: [
      text({
        id: "name",
        text: "{name}",
        at: [EDGE, y(0.04), inner, y(0.26)],
        fontSize: letters(10),
        bold: true,
        maxLines: 2,
      }),
      text({
        id: "before",
        text: kind === "shelf" ? "{unitPrice}" : "{before}",
        at: [EDGE, y(0.35), inner * 0.42, y(0.1)],
        fontSize: letters(7),
      }),
      text({
        id: "detail",
        text: kind === "shelf" ? "{origin}" : "{expires}",
        at: [EDGE, y(0.48), inner, y(0.09)],
        fontSize: letters(7),
      }),
      text({
        id: "tag",
        text: "{tag}",
        at: [EDGE, y(0.57), inner, y(0.09)],
        fontSize: letters(7),
      }),
      text({
        id: "price",
        text: "{price}",
        at: [EDGE + inner * 0.42, y(0.28), priceWidth, y(0.2)],
        fontSize: Math.min(letters(20), fitting),
        bold: true,
        align: "right",
      }),
      {
        type: "barcode",
        id: "barcode",
        symbology: "auto",
        value: "{barcode}",
        showText: true,
        x: EDGE,
        y: y(0.67),
        width: inner * 0.62,
        height: y(0.29),
      },
      text({
        id: "vat",
        text: "KDV dahil",
        at: [EDGE + inner * 0.64, y(0.69), inner * 0.36, y(0.1)],
        fontSize: letters(6),
        align: "right",
      }),
      text({
        id: "since",
        text: "{since}",
        at: [EDGE + inner * 0.64, y(0.81), inner * 0.36, y(0.1)],
        fontSize: letters(6),
        align: "right",
      }),
    ],
  };
};

/** The label tied to a piece: its code to scan on one wing, its weight on the other. */
const unitLabel = (size: string): LabelTemplate => {
  const [widthMm, heightMm] = sizeOf(size);
  const code = heightMm - 2;
  const wing = widthMm * 0.32;
  return {
    widthMm,
    heightMm,
    items: [
      {
        type: "datamatrix",
        id: "matrix",
        value: "{code}",
        gs1: false,
        x: 1,
        y: 1,
        width: code,
        height: code,
      },
      text({
        id: "code",
        text: "{code}",
        at: [code + 2, 1, wing - code - 2, code / 2],
        fontSize: 6,
        bold: true,
      }),
      text({
        id: "name",
        text: "{name}",
        at: [wing + 1, 1, wing - 1, code / 2],
        fontSize: 6,
      }),
      text({
        id: "weight",
        text: "{weight}",
        at: [wing + 1, 1 + code / 2, wing - 1, code / 2],
        fontSize: 6,
        bold: true,
      }),
    ],
  };
};

/** What goes on a medicine's box: whose it is, how it is taken, until when. */
const usageLabel = (size: string): LabelTemplate => {
  const [widthMm, heightMm] = sizeOf(size);
  const line = (
    id: string,
    top: number,
    height: number,
    points: number,
    more: Pick<Text, "bold" | "maxLines"> = {}
  ): LabelItem =>
    text({
      id,
      text: `{${id}}`,
      at: [EDGE, heightMm * top, widthMm - 2 * EDGE, heightMm * height],
      fontSize: Math.round((points * heightMm) / 4) / 10,
      ...more,
    });
  return {
    widthMm,
    heightMm,
    items: [
      line("patient", 0.04, 0.12, 8),
      line("name", 0.17, 0.2, 9, { bold: true, maxLines: 2 }),
      line("dose", 0.39, 0.22, 10, { bold: true, maxLines: 2 }),
      line("instructions", 0.63, 0.2, 8, { maxLines: 2 }),
      line("firm", 0.84, 0.12, 7),
    ],
  };
};

/** The label of a kind at a size; `prices` are the ones the sheet's labels say. */
const labelTemplate = (
  kind: LabelKind,
  size: string,
  prices: readonly string[] = []
): LabelTemplate => {
  if (kind === "unit") return unitLabel(size);
  return kind === "usage" ? usageLabel(size) : priceLabel(size, kind, prices);
};

export type { LabelKind };
export { labelTemplate };
