import {
  ALL_RECORDS,
  defineRetailProgram,
  isExported,
  isImported,
  MENU_ITEMS,
  MESSAGE_TEXTS,
  MODULE_LIST,
  OUTPUT_NAMES,
  RECORDS,
  REPORTS,
  SERVICE_RECORDS,
  SETTING_DEFAULTS,
  RETAIL_CHANNELS,
} from "@handijitcom/engine-specialty-retail";
import { describe, expect, it } from "vitest";

const SPEC = { id: "deneme", name: "Deneme", glyph: "program-frame" };

describe("a program on the engine", () => {
  it("has the engine's whole menu and every module unless its sector names fewer", () => {
    const program = defineRetailProgram(SPEC);
    expect(program.menu).toEqual(MENU_ITEMS);
    expect(program.modules).toEqual(MODULE_LIST);
    expect(program.isModuleOn("core")).toBe(true);
    expect(program.isModuleOn("unknown")).toBe(false);
  });

  it("refuses a module set that lacks what one of its modules needs", () => {
    expect(() =>
      defineRetailProgram({
        ...SPEC,
        modules: MODULE_LIST.filter((module) => module !== "core"),
      })
    ).toThrow(TypeError);
  });

  it("says the engine's words the sector's way", () => {
    const program = defineRetailProgram({
      ...SPEC,
      terms: {
        record: "Dosya",
        "record.plural": "Dosyalar",
        "record.acc": "dosyayı",
      },
    });
    expect(program.term("record")).toBe("Dosya");
    expect(program.lookup("record.plural")).toBe("Dosyalar");
    expect(program.lookup("unknown")).toBeUndefined();
    expect(program.text({ term: "record" })).toBe("Dosya");
    expect(program.text("Ad")).toBe("Ad");
    expect(program.terms["record.acc"]).toBe("dosyayı");
  });
});

it("keeps accounts in the program's own currencies", () => {
  const { records } = defineRetailProgram({ ...SPEC, currencies: ["TRY"] });
  expect(records).toHaveLength(ALL_RECORDS.length);
  const account = records.find(({ id }) => id === "account");
  expect(account?.fields["currency"]).toMatchObject({
    options: [{ value: "TRY" }],
  });
});

describe("what a program asks of a product", () => {
  const TRADES = {
    gold: { currencies: ["TRY", "HAS-G"], flags: [], isLoose: false },
    loose: { currencies: ["TRY"], flags: ["alcohol"], isLoose: true },
  } as const;
  const asked = (trade: keyof typeof TRADES): readonly string[] =>
    Object.keys(
      defineRetailProgram({ ...SPEC, ...TRADES[trade] }).product.fields
    );

  it("is its trade's fields only", () => {
    const own = [
      "carat",
      "scale_plu",
      "equivalent_group",
      "alcohol",
      "medicine",
    ];
    expect(own.filter((field) => asked("gold").includes(field))).toEqual([
      "carat",
    ]);
    expect(own.filter((field) => asked("loose").includes(field))).toEqual([
      "scale_plu",
      "equivalent_group",
      "alcohol",
    ]);
  });
});

describe("the engine's lists", () => {
  it("keeps the outputs to main and guards every write", () => {
    expect(RETAIL_CHANNELS.all).toContain("core.settings.get");
    expect(RETAIL_CHANNELS.all).not.toContain("outputs.render");
    expect(RETAIL_CHANNELS.internal).toContain("outputs.render");
    expect(RETAIL_CHANNELS.writes).toContain("core.settings.save");
    expect(RETAIL_CHANNELS.writes).not.toContain("dashboard.report.page");
  });

  it("puts every record and report in a module of the engine", () => {
    for (const { module } of [...RECORDS, ...SERVICE_RECORDS])
      expect(MODULE_LIST).toContain(module);
    for (const { group } of REPORTS) expect(MODULE_LIST).toContain(group);
  });

  it("has a default for every message text, with only the marks the text fills", () => {
    for (const { setting, marks } of MESSAGE_TEXTS) {
      const known = new Set([...marks, "müşteri", "firma", "telefon"]);
      const used = [
        ...String(SETTING_DEFAULTS[setting]).matchAll(/\{([^}]+)\}/gu),
      ].map((match) => match[1] as string);
      expect(used.filter((mark) => !known.has(mark))).toEqual([]);
    }
  });

  it("exports and imports the records that say how", () => {
    expect(isExported({ export: { columns: ["name"] } })).toBe(true);
    expect(isExported({})).toBe(false);
    expect(isImported({ import: {} })).toBe(true);
    expect(isImported({})).toBe(false);
  });

  it("names every output", () => {
    for (const name of Object.values(OUTPUT_NAMES)) expect(name).not.toBe("");
  });
});
