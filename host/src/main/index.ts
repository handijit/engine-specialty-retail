// The host's main process: app-kit's one start with the engine's part and a local licence.
import { join } from "node:path";

import { programLicense, startProgram } from "@handijitcom/app-kit/program";
import type { BuildTarget } from "@handijitcom/electron/build";
import { retailProgramOptions } from "@handijitcom/engine-specialty-retail/main";
import { startProgramUpdater } from "@handijitcom/electron/update";
import { app, dialog } from "electron";
import electronUpdater from "electron-updater";

import { PROGRAM } from "../../program";

declare const __BUILD_TARGET__: BuildTarget;
const target = __BUILD_TARGET__;

const here = import.meta.dirname;

startProgram({
  product: PROGRAM.id,
  name: PROGRAM.name,
  paths: {
    renderer: join(here, "../renderer"),
    preload: join(here, "../preload/index.cjs"),
    dataProcess: join(here, "data.js"),
  },
  ...retailProgramOptions(PROGRAM),
  // The host is always a local build: `--handijit-license=revoked` opens it read-only.
  license: programLicense(target, {
    product: PROGRAM.id,
    version: app.getVersion(),
    localState: app.commandLine.getSwitchValue("handijit-license"),
  }),
  testHooks: target.testHooks,
  // The page asks for the updater's state as in every program; a local build never downloads.
  updater: (context) =>
    startProgramUpdater({
      slug: PROGRAM.id,
      apiBaseUrl: target.apiBaseUrl,
      engine: electronUpdater.autoUpdater as never,
      context,
    }),
}).catch((error: unknown) => {
  process.stderr.write(`The host could not start: ${String(error)}\n`);
  dialog.showErrorBox(`${PROGRAM.name} açılamadı`, String(error));
  app.exit(1);
});
