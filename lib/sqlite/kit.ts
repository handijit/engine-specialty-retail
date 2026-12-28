import type { FieldIssue, JsonValue } from "@handijitcom/data";
import { uniqueKey } from "@handijitcom/data";
import type { SqlValue } from "@handijitcom/data/sqlite";
import { EngineError } from "@handijitcom/engine-kit";
import type { SqlConnection } from "@handijitcom/data/sqlite";
import { z } from "zod";

/** The refusals of the engine's own rules (engine document section 5). */
type RetailRefusal =
  | "INVALID"
  | "NOT_FOUND"
  | "CONFLICT"
  | "WRONG_STATUS"
  | "RESTRICTED"
  | "ALREADY_SOLD"
  | "PERIOD_LOCKED"
  | "UNSTABLE";

/** Throws a refusal; `field` is the one to correct, `details` the facts a page reads. */
const refuse = (
  code: RetailRefusal,
  message: string,
  {
    details = {},
    field,
  }: {
    readonly field?: string;
    readonly details?: Readonly<Record<string, JsonValue>>;
  } = {}
): never => {
  const fields: readonly FieldIssue[] =
    field === undefined ? [] : [{ field, message }];
  throw new EngineError(message, code, { fields, details });
};

/** The code a person gives a record, refused in a sentence when another one has it. */
const freeCode = (
  store: {
    readonly list: (query: {
      readonly where: string;
      readonly params: readonly SqlValue[];
    }) => readonly { readonly id: string }[];
  },
  code: string,
  id: string | null = null
): { readonly code: string; readonly code_key: string } => {
  const key = uniqueKey(code);
  const [taken] = store.list({ where: "code_key = ?", params: [key] });
  if (taken !== undefined && taken.id !== id)
    refuse("CONFLICT", `${code} kodu başka bir kayıtta kullanılıyor.`, {
      field: "code",
    });
  return { code, code_key: key };
};

/** What the person wrote; else the first free number, so a code nobody needs is not asked for. */
const numberedCode = (
  typed: unknown,
  isTaken: (code: string) => boolean
): string => {
  const own = typeof typed === "string" ? typed.trim() : "";
  if (own !== "") return own;
  let next = 1;
  while (isTaken(String(next))) next += 1;
  return String(next);
};

/** Goods sold by the piece are never sold in part: 3,5 of them would read as 4 on the slip. */
const needWhole = (
  { decimals, name }: { readonly decimals: number; readonly name: string },
  quantity: number,
  field = "quantity"
): void => {
  if (decimals === 0 && quantity % 10_000 !== 0)
    refuse("INVALID", `${name} adetle satılır, tam sayı yazın.`, { field });
};

/** `Kurus` as a sentence writes it: 1.250,00 TL. */
const lira = (kurus: number): string =>
  `${(kurus / 100).toLocaleString("tr-TR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} TL`;

/** A day as a sentence writes it: 01.01.2025. */
const dayText = (day: string): string => day.split("-").reverse().join(".");

/** Something unusual the user may still mean. `word` is what a "yes" sends back. */
type Question = { readonly word: string; readonly text: string };
/**
 * Refuses with the first question not answered yet (`details.accept`, its word); the same input
 * with the word in `accept` passes it, and the next one is asked.
 */
const askFirst = (
  accepted: readonly string[],
  questions: readonly (Question | null)[]
): void => {
  const open = questions.filter(
    (question): question is Question =>
      question !== null && !accepted.includes(question.word)
  );
  const [first] = open;
  if (first === undefined) return;
  // One yes answers one word: what else there is to ask comes after it.
  const { word } = first;
  refuse(
    "INVALID",
    open.flatMap((each) => (each.word === word ? [each.text] : [])).join(" "),
    { details: { accept: word } }
  );
};

/** Reads of the open file. */
type Reader = {
  readonly all: <R>(sql: string, ...params: SqlValue[]) => R[];
  readonly one: <R>(sql: string, ...params: SqlValue[]) => R | undefined;
};

const createReader = (db: SqlConnection): Reader => ({
  all: <R>(sql: string, ...params: SqlValue[]) =>
    db.prepare(sql).all(...params) as R[],
  one: <R>(sql: string, ...params: SqlValue[]) =>
    db.prepare(sql).get(...params) as R | undefined,
});

/** The inputs operations share. */
const id = z.string().min(1).max(200);
const day = z.iso.date("Geçerli bir tarih yazın.");
const version = z.number().int().min(1);
const quantity = z
  .number()
  .int()
  .positive("Miktar sıfırdan büyük olmalı.")
  .max(1e13);
const price = z.number().int().min(0, "Fiyat eksi olamaz.").max(1e13);
const note = z.string().trim().max(300).default("");
const noInput = z.object({}).optional();
/** Kept where something is taken back without a word: the reason is asked, never demanded. */
const NO_REASON = "Neden yazılmadı";
const why = z
  .string()
  .trim()
  .max(300)
  .default("")
  .transform((text) => (text === "" ? NO_REASON : text));

/** The questions of `askFirst` the user said yes to. */
const accept = z.array(z.string().min(1).max(40)).max(20).default([]);

const IN = {
  id,
  day,
  version,
  quantity,
  price,
  note,
  noInput,
  why,
  accept,
} as const;

/** The page of a list an operation answers. */
const page = {
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).max(500).default(100),
};

/** Every row of a list that is read a page at a time: what is counted or added up is never cut. */
const allPages = <Row>(
  read: (offset: number) => {
    readonly rows: readonly Row[];
    readonly total: number;
  }
): Row[] => {
  const rows: Row[] = [];
  for (;;) {
    const next = read(rows.length);
    rows.push(...next.rows);
    if (next.rows.length === 0 || rows.length >= next.total) return rows;
  }
};

/** `?` for each value, for an `IN (…)`. */
const marks = (values: readonly unknown[]): string =>
  values.map(() => "?").join(", ");

/** A condition for the products of some groups and of every group under them. */
const inGroups = (ids: readonly string[]): string =>
  `p.group_id IN (WITH RECURSIVE down(id) AS (
    SELECT id FROM product_group WHERE id IN (${marks(ids)})
    UNION SELECT g.id FROM product_group g JOIN down ON g.parent_id = down.id
  ) SELECT id FROM down)`;

export type { Question, Reader, RetailRefusal };
export {
  allPages,
  askFirst,
  createReader,
  dayText,
  freeCode,
  IN,
  inGroups,
  lira,
  marks,
  needWhole,
  numberedCode,
  NO_REASON,
  page,
  refuse,
};
