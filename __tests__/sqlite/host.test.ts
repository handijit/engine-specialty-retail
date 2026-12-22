import {
  defineSectorModule,
  migrateModules,
} from "@handijitcom/engine-kit/sqlite";
import { newId } from "@handijitcom/data";
import {
  ATTACHMENT_RECORDS_CHANNEL,
  MODULE_LIST,
  defineRetailProgram,
} from "@handijitcom/engine-specialty-retail";
import {
  RETAIL_MIGRATION_CHAIN,
  RETAIL_TABLES,
} from "@handijitcom/engine-specialty-retail/sqlite";
import { createTestWorld } from "@handijitcom/engine-specialty-retail/testing";
import type { TestWorldOptions } from "@handijitcom/engine-specialty-retail/testing";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, onTestFinished } from "vitest";

const open = (options: TestWorldOptions = {}) => {
  const world = createTestWorld(options);
  onTestFinished(world.close);
  return world;
};

describe("the migration chain", () => {
  it("makes every declared table and changes nothing the second time", () => {
    const db = new DatabaseSync(":memory:");
    migrateModules(db, RETAIL_MIGRATION_CHAIN);
    const made = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name GLOB 'retail_*'"
      )
      .all()
      .map((row) => String(row["name"]));
    expect(made.sort()).toEqual(
      [...RETAIL_TABLES.map(({ name }) => name), "retail_schema"].sort()
    );
    expect(
      migrateModules(db, RETAIL_MIGRATION_CHAIN).every(
        ({ from, to }) => from === to
      )
    ).toBe(true);
  });
});

describe("the data process", () => {
  it("asks for the first start once and keeps its answer over a restart", () => {
    const world = open();
    expect(world.call("shell.firstRun")).toMatchObject({
      due: true,
      company: { name: "Örnek İşletme" },
    });
    world.call("shell.firstRun.done");
    world.restart();
    expect(world.call("shell.firstRun")).toMatchObject({ due: false });
  });

  it("keeps a setting under its version", () => {
    const world = open();
    world.call("core.settings.save", { key: "shell.zoom", value: 2 });
    expect(world.call("core.settings.get", { keys: ["shell.zoom"] })).toEqual({
      "shell.zoom": { value: 2, version: 1 },
    });
    expect(
      world.refusal("core.settings.save", {
        key: "shell.zoom",
        value: 3,
        version: 7,
      })
    ).toBe("VERSION_CONFLICT");
  });

  it("loads and removes the sector's sample", () => {
    const world = open({
      sector: {
        sample: (call) => {
          call("core.settings.save", { key: "sample.note", value: "örnek" });
        },
      },
    });
    const note = (): unknown =>
      world.call<Record<string, { value: unknown }>>("core.settings.get", {
        keys: ["sample.note"],
      })["sample.note"]?.value;
    // A setting is no record: it is not counted, and goes with the sample all the same.
    expect(world.call("sample.load")).toEqual({ rows: 0 });
    expect(note()).toBe("örnek");
    world.call("sample.clear");
    expect(note()).toBeNull();
    expect(open().call("sample.load")).toEqual({ rows: 0 });
  });

  it("answers the reports, the search and the transfer", () => {
    const world = open({ now: () => Date.parse("2026-12-22T09:00:00Z") });
    expect(world.call("dashboard.report.list")).toBeInstanceOf(Array);
    expect(world.call("shell.search", { text: "yok" })).toEqual([]);
    expect(world.call("transfer.export.tables")).toBeInstanceOf(Array);
    expect(
      world.refusal("outputs.render", { output: "yok", record: "1" })
    ).toBe("NOT_FOUND");
    expect(world.refusal("outputs.merge", { items: [] })).toBe("INVALID");
    expect(
      world.refusal("outputs.merge", {
        items: [{ output: "yok", record: "1" }],
      })
    ).toBe("NOT_FOUND");
  });

  it("refuses the operations of a module the program lacks", () => {
    const world = open({
      program: defineRetailProgram({
        id: "az",
        name: "Az",
        glyph: "program-frame",
        modules: MODULE_LIST.filter((module) => module !== "dashboard"),
      }),
    });
    expect(world.refusal("dashboard.report.list")).toBe("ENGINE_MODULE_OFF");
  });

  it("asks a file only for what the program keeps", () => {
    const world = open({
      program: defineRetailProgram({
        id: "bakkal",
        name: "Bakkal",
        glyph: "program-frame",
        currencies: ["TRY"],
        flags: ["alcohol"],
      }),
    });
    const kinds = world.call("transfer.import.kinds") as {
      fields: { label: string }[];
    }[];
    const labels = kinds.flatMap(({ fields }) =>
      fields.map(({ label }) => label)
    );
    expect(labels).toContain("Alkol");
    expect(
      labels.filter((label) => /has|USD|EUR|Ayar|Altın|İlaç/.test(label))
    ).toEqual([]);
  });

  it("takes a sector's tables and operations", () => {
    const world = open({
      sector: {
        modules: [
          defineSectorModule("deneme", {
            tables: [],
            steps: ["CREATE TABLE paket_deneme_not (id TEXT PRIMARY KEY);"],
          }),
        ],
        operations: ({ clock }) => ({ "sector.today": () => clock.today() }),
      },
    });
    expect(world.call("sector.today")).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(world.read("SELECT id FROM paket_deneme_not")).toEqual([]);
  });

  it("never keeps an empty message text", () => {
    const world = open();
    const key = "messaging.text.deneme";
    expect(world.refusal("core.settings.save", { key, value: " " })).toBe(
      "INVALID"
    );
  });

  it("prints an output under the company's letterhead", () => {
    const world = open({
      company: "Demir Ticaret",
      sector: {
        operations: ({ outputs }) => {
          outputs.register({
            code: "deneme",
            layouts: {
              A5: {
                key: "deneme",
                name: "Deneme",
                kind: "receipt",
                paper: "A5",
                source: "{{> letterhead}}<p>{{note}}</p>",
              },
            },
            title: () => "Deneme",
            data: (record, company) => ({
              company,
              document: { title: "DENEME", subtitle: "" },
              note: `Kayıt ${record}`,
            }),
          });
          return {
            "sector.saved": () => ({ ok: true, row: { id: "7" } }),
            "sector.none": () => null,
            "sector.count": () => ({ ok: true, rows: 2 }),
          };
        },
      },
    });
    const { html } = world.call<{ html: string }>("outputs.render", {
      output: "deneme",
      record: "12",
    });
    expect(html).toContain("Demir Ticaret");
    expect(html).toContain("Kayıt 12");
    // A record's save answers its row, a value of its own is answered as it is.
    expect(world.call("sector.saved")).toEqual({ id: "7" });
    expect(world.call("sector.none")).toBeNull();
    expect(world.call("sector.count")).toEqual({ ok: true, rows: 2 });
    expect(world.refusal("sector.none")).toBeUndefined();
  });

  it("keeps the papers' records for main, where the program has papers", async () => {
    const ask = (world: ReturnType<typeof open>) =>
      world.data.request({
        type: "op",
        channel: ATTACHMENT_RECORDS_CHANNEL,
        input: {
          method: "listDocuments",
          args: [{ entity: { type: "stock.unit", id: newId() } }],
        },
        actorId: null,
      });
    await expect(ask(open())).resolves.toMatchObject({ ok: true, value: [] });
    const bare = defineRetailProgram({
      id: "bare",
      name: "Bare",
      glyph: "program-frame",
      modules: ["core", "party"],
    });
    await expect(ask(open({ program: bare }))).rejects.toThrow();
  });

  it("answers only the channels a page is given, and says a fault of the data process", async () => {
    const world = open();
    expect(() => world.call("billing.unknown")).toThrow("RETAIL_CHANNELS");
    await expect(
      world.data.request({
        type: "op",
        channel: "billing.unknown",
        input: undefined,
        actorId: null,
      })
    ).rejects.toThrow();
  });

  it("says why a file does not open", () => {
    const broken = defineSectorModule("deneme", {
      tables: [],
      steps: ["BU SQL DEĞİL"],
    });
    expect(() => createTestWorld({ sector: { modules: [broken] } })).toThrow();
  });

  it("throws a fault with its code", () => {
    const world = open();
    expect(() => world.call("no.such.operation")).toThrow();
    world.call("core.settings.save", { key: "a", value: 1 });
    expect(() =>
      world.call("core.settings.save", { key: "a", value: 1, version: 9 })
    ).toThrow(/core\.settings\.save/);
  });
});
