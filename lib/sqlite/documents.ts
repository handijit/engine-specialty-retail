import type { TemplateDefinition } from "@handijitcom/doc-template";
import type { DocumentCompany } from "@handijitcom/document-theme";
import type { OutputProvider } from "@handijitcom/doc-template/sqlite";
import { OUTPUT_NAMES } from "@handijitcom/engine-specialty-retail";

/*
 * The engine's A4 documents: doc-template's language over `@handijitcom/document-theme`'s classes
 * (ORTAK section 15). They ship with the program; nobody edits them. Each is the same sheet: who
 * and when at the top, one table, its totals, and the signatures where a paper is signed.
 */

type Cell = {
  readonly label: string;
  /** The template's own words for the value: `line.name`, `line.amount | money`. */
  readonly value: string;
  readonly isNumber?: boolean;
};
type Box = { readonly label: string; readonly value: string };

type Sheet = {
  readonly key: string;
  readonly output: string;
  readonly boxes: readonly Box[];
  readonly heading: string;
  readonly cells: readonly Cell[];
  /** What the table says when it has no line; a paper that always has one leaves it out. */
  readonly empty?: string;
  /** `breakdown`: a commercial document's own amounts (`facts.breakdown`, `breakdownRows`). */
  readonly totals: "breakdown" | readonly Box[];
  readonly signatures?: readonly string[];
};

/** A sheet's template. */
const sheetTemplate = ({
  boxes,
  cells,
  empty,
  heading,
  key,
  output,
  signatures = [],
  totals,
}: Sheet): TemplateDefinition => {
  const numeric = (cell: Cell): string => (cell.isNumber ? ' class="num"' : "");
  return {
    key,
    name: OUTPUT_NAMES[output] as string,
    kind: "letter",
    paper: "A4",
    source: `{{> letterhead}}
<div class="hd-section">01 · BELGE</div>
<div class="hd-boxes hd-boxes--3">
${boxes
  .map(
    // What is not known yet (the day of an approval still to come) has no box.
    ({ label, value }) =>
      `{{#if ${value.split(" | ")[0] as string}}}  <div class="hd-field"><span class="hd-field__label">${label}</span><span class="hd-field__value">{{${value}}}</span></div>{{/if}}`
  )
  .join("\n")}
</div>
{{#if facts.note}}<p class="hd-note">{{facts.note}}</p>{{/if}}
<div class="hd-section">02 · ${heading}</div>
<table class="hd-table">
  <thead><tr>${cells
    .map((cell) => `<th${numeric(cell)}>${cell.label}</th>`)
    .join("")}</tr></thead>
  <tbody>
{{#each lines as line}}    <tr>${cells
      .map((cell) => `<td${numeric(cell)}>{{${cell.value}}}</td>`)
      .join("")}</tr>
${
  empty === undefined
    ? ""
    : `{{else}}    <tr><td colspan="${String(cells.length)}" class="hd-muted">${empty}</td></tr>\n`
}{{/each}}  </tbody>
</table>
<table class="hd-totals"><tbody>${
      totals === "breakdown"
        ? "{{#each facts.breakdown as row}}<tr><td>{{row.label}}</td><td>{{row.amount | money}}</td></tr>{{/each}}"
        : totals
            .map(
              ({ label, value }) =>
                `<tr><td>${label}</td><td>{{${value}}}</td></tr>`
            )
            .join("")
    }{{#if facts.unpriced}}<tr><td colspan="2">{{facts.unpriced}}</td></tr>{{/if}}</tbody></table>
${
  signatures.length === 0
    ? ""
    : `<div class="hd-signs">${signatures
        .map((label) => `<div><div class="hd-sign__title">${label}</div></div>`)
        .join("")}</div>
`
}{{> footer}}`,
  };
};

type SheetData = {
  /** What tells this document from the others: its number. */
  readonly no: string;
  readonly facts: Readonly<Record<string, unknown>>;
  readonly lines: readonly Readonly<Record<string, unknown>>[];
};

/** A sheet as the outputs print it: a record's facts and lines under the company's letterhead. */
const sheetOutput = (
  sheet: Sheet,
  {
    frozen,
    live,
    read,
  }: {
    readonly read: (record: string) => SheetData;
    /**
     * Whether the record is final: its first printout is then kept. A text names which of the
     * record's papers it is, for one that was opened again.
     */
    readonly frozen: (record: string) => boolean | string;
    /** What the paper says when the record was cancelled after it was printed. */
    readonly live?: (record: string) => Readonly<Record<string, unknown>>;
  }
): OutputProvider => {
  const name = OUTPUT_NAMES[sheet.output] as string;
  return {
    code: sheet.output,
    layouts: { A4: sheetTemplate(sheet) },
    fileName: (_record, _params, printed) => ({
      of: ((printed["facts"] as Record<string, unknown>)["supplier"] ??
        null) as string | null,
      document: name,
      detail: (printed["document"] as { subtitle: string }).subtitle,
    }),
    title: (_record, _params, printed) =>
      `${name} · ${(printed["document"] as { subtitle: string }).subtitle}`,
    data: (record, company: DocumentCompany) => {
      const { facts, lines, no } = read(record);
      return {
        company,
        document: { title: name.toLocaleUpperCase("tr-TR"), subtitle: no },
        facts: { unpriced: null, ...facts },
        lines,
      };
    },
    frozen,
    ...(live === undefined ? {} : { live }),
  };
};

export type { Sheet, SheetData };
export { sheetOutput };
