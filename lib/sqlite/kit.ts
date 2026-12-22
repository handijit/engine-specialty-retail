import type { FieldIssue, JsonValue } from "@handijitcom/data";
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

const IN = { id, day, version, quantity, price, note, noInput } as const;

/** `?` for each value, for an `IN (…)`. */
const marks = (values: readonly unknown[]): string =>
  values.map(() => "?").join(", ");

export type { Reader, RetailRefusal };
export { createReader, IN, marks, refuse };
