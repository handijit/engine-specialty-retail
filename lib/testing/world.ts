import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { serviceErrorFrom } from "@handijitcom/data";
import type { DataReply, DataRequest } from "@handijitcom/data";
import type { BackupServiceOptions, DataHost } from "@handijitcom/data/node";
import { COMPANY_CHANNELS } from "@handijitcom/engine-kit";
import type { Refusal } from "@handijitcom/engine-kit";
import { watchTransactions } from "@handijitcom/engine-kit/testing";
import type { TransactionWatch } from "@handijitcom/engine-kit/testing";
import {
  defineRetailProgram,
  RETAIL_CHANNELS,
} from "@handijitcom/engine-specialty-retail";
import { createRetailDataHost } from "@handijitcom/engine-specialty-retail/sqlite";
import type { RetailDataHostOptions } from "@handijitcom/engine-specialty-retail/sqlite";

const known: ReadonlySet<string> = new Set([
  ...RETAIL_CHANNELS.all,
  ...RETAIL_CHANNELS.internal,
]);

/** What `createTestWorld` takes: the data host's own options, every one with a default. */
type TestWorldOptions = Partial<RetailDataHostOptions> & {
  /** The company the file is set up as; default "Örnek İşletme". */
  readonly company?: string;
};

/** The program a test runs when it names none: every module of the engine. */
const TEST_PROGRAM = defineRetailProgram({
  id: "test",
  name: "Test",
  glyph: "program-frame",
});

/** A world of the engine for a test (`createTestWorld`). */
type TestWorld = {
  readonly directory: string;
  /** The data process as main's data client asks it: what a backup is taken over. */
  readonly data: BackupServiceOptions<Record<string, unknown>>["data"];
  /** An operation's whole answer; a refusal is answered as it is. */
  readonly answer: <T = Record<string, unknown>>(
    channel: string,
    input?: unknown
  ) => T;
  /** An operation's value (a record's saved row); a refusal is thrown with its code. */
  readonly call: <T = Record<string, unknown>>(
    channel: string,
    input?: unknown
  ) => T;
  /** The code an operation refuses with; undefined when it does not. */
  readonly refusal: (channel: string, input?: unknown) => string | undefined;
  /** Rows of the file through a second, read-only connection. */
  readonly read: <R = Record<string, unknown>>(
    sql: string,
    ...params: (string | number | null)[]
  ) => R[];
  /** Closes the data process and opens it again over the same folder. */
  readonly restart: () => void;
  readonly close: () => void;
};

/**
 * test world (ORTAK section 18): the engine's data process on a real file in a temporary
 * folder, driven as main drives it, without Electron.
 */
const createTestWorld = ({
  company = "Örnek İşletme",
  program = TEST_PROGRAM,
  sector = {},
  stylesheet = "",
  ...options
}: TestWorldOptions = {}): TestWorld => {
  const directory = mkdtempSync(join(tmpdir(), "engine-specialty-retail-"));
  let id = 0;
  /** The sector's own channels, which its program names to main. */
  const own = new Set<string>();
  /** No operation writes outside one transaction: a fault halfway leaves nothing of it. */
  let watch: TransactionWatch | undefined;
  const open = (): DataHost => {
    const host = createRetailDataHost({
      program,
      stylesheet,
      ...options,
      sector: {
        ...sector,
        operations: (world) => {
          const operations = sector.operations?.(world) ?? {};
          for (const channel of Object.keys(operations)) own.add(channel);
          watch = watchTransactions(world.db.raw);
          return operations;
        },
      },
    });
    const ready = host.answer(++id, {
      type: "init",
      dataDirectory: join(directory, "data"),
      backupDirectory: join(directory, "backups"),
    });
    if (!ready.ok) {
      host.close();
      rmSync(directory, { recursive: true, force: true });
      throw serviceErrorFrom(ready.error as never);
    }
    return host;
  };
  let host = open();
  const resultOf = (reply: DataReply): unknown => {
    if (!reply.ok) throw serviceErrorFrom(reply.error as never);
    return reply.result;
  };
  const ask = (request: DataRequest): unknown =>
    resultOf(host.answer(++id, request));
  const answer = <T = Record<string, unknown>>(
    channel: string,
    input?: unknown
  ): T => {
    // A page reaches only the channels main was given: one left out there works in no program.
    if (!known.has(channel) && !own.has(channel))
      throw new Error(`${channel} is not one of RETAIL_CHANNELS`);
    return (watch as TransactionWatch).measure(channel, () =>
      ask({ type: "op", channel, input, actorId: null })
    ) as T;
  };
  const call = <T = Record<string, unknown>>(
    channel: string,
    input?: unknown
  ): T => {
    const given = answer<unknown>(channel, input);
    if (given === null || typeof given !== "object" || !("ok" in given))
      return given as T;
    if (given.ok === false) {
      const refusal = given as Refusal;
      throw Object.assign(new Error(`${channel}: ${refusal.message}`), {
        code: refusal.code,
        refusal,
      });
    }
    if ("value" in given) return given.value as T;
    return ("row" in given ? given.row : given) as T;
  };
  const refusal = (channel: string, input?: unknown): string | undefined => {
    const given = answer<{ ok?: boolean; code?: string } | null>(
      channel,
      input
    );
    return given?.ok === false ? given.code : undefined;
  };
  call(COMPANY_CHANNELS.ensure, { name: company });
  return {
    directory,
    data: {
      request: async <T>(request: DataRequest): Promise<T> =>
        resultOf(
          request.type === "copy-to"
            ? await host.answerCopy(++id, request)
            : host.answer(++id, request)
        ) as T,
    },
    answer,
    call,
    refusal,
    read: <R = Record<string, unknown>>(
      sql: string,
      ...params: (string | number | null)[]
    ): R[] => {
      const reader = new DatabaseSync(join(directory, "data", "data.sqlite"), {
        readOnly: true,
      });
      try {
        return reader.prepare(sql).all(...params) as R[];
      } finally {
        reader.close();
      }
    },
    restart: (): void => {
      host.close();
      host = open();
    },
    close: (): void => {
      host.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
};

export type { TestWorld, TestWorldOptions };
export { createTestWorld };
