import {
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
  expect(options.extension?.contract.invoke).toHaveProperty("hardware:print");
});

it("exposes one bridge, window.desktop", () => {
  exposeRetailProgramBridge();
  expect(contextBridge.exposeInMainWorld).toHaveBeenCalledWith(
    "desktop",
    expect.anything()
  );
});
