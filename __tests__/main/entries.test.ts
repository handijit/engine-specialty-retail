import {
  ATTACHMENTS_CHANNEL,
  defineRetailProgram,
  OUTPUT_NAMES,
  RETAIL_CHANNELS,
} from "@handijitcom/engine-specialty-retail";
import { retailProgramOptions } from "@handijitcom/engine-specialty-retail/main";
import { exposeRetailProgramBridge } from "@handijitcom/engine-specialty-retail/preload";
import { contextBridge } from "electron";
import { expect, it } from "vitest";

const program = defineRetailProgram({
  id: "deneme",
  name: "Deneme",
  glyph: "program-frame",
});

it("gives startProgram the page's channels, the guarded writes and the outputs' names", () => {
  const options = retailProgramOptions(program);
  expect(options.channels).toEqual(RETAIL_CHANNELS.all);
  expect(options.writeChannels).toEqual(
    expect.arrayContaining([...RETAIL_CHANNELS.writes])
  );
  const { titleOf } = options.outputs(undefined as never);
  for (const [output, name] of Object.entries(OUTPUT_NAMES))
    expect(titleOf?.(output)).toBe(name);
  expect(titleOf?.("unknown")).toBeUndefined();
  expect(options.serialPort).toBe(true);
  expect(options.writeChannels).toContain(ATTACHMENTS_CHANNEL);
  const channels = Object.keys(options.extension?.contract.invoke ?? {});
  expect(channels).toEqual(
    expect.arrayContaining(["hardware:print", ATTACHMENTS_CHANNEL])
  );
  // Every channel of the contract is answered.
  const handlers = options.extension?.handlers({
    data: { request: () => Promise.reject(new Error("the data is not open")) },
    folders: { attachments: "none" },
    guard: { check: () => null },
  } as never);
  expect(Object.keys(handlers ?? {}).sort()).toEqual(channels.sort());
});

it("looks for reminders every day, where the program has messages", () => {
  const jobsOf = (of: typeof program): readonly string[] =>
    retailProgramOptions(of)
      .jobs({ request: () => Promise.resolve() } as never)
      .map(({ id }) => id);
  expect(jobsOf(program)).toEqual(["messaging.reminders.scan"]);
  expect(jobsOf({ ...program, modules: ["core"] })).toEqual([]);
});

it("exposes one bridge, window.desktop", () => {
  exposeRetailProgramBridge();
  expect(contextBridge.exposeInMainWorld).toHaveBeenCalledWith(
    "desktop",
    expect.anything()
  );
});
