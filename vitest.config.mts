import { fileURLToPath } from "node:url";

import { library } from "@handijitcom/config/vitest";
import { mergeConfig } from "vitest/config";

const lib = fileURLToPath(new URL("./lib/", import.meta.url));

// Testing Library's cleanup and act environment; the jsdom project only.
const DOM_SETUP = "./vitest.setup.dom.ts";

// Node (node:sqlite) and jsdom projects, 100 % coverage. The logic-free entry barrels and the
// type-only files are measured by the surface tests; the screens where they run, in the host
// shell (host/tests: its tasks and the QA gates).
const preset = library({
  barrels: [
    "lib/index.ts",
    "lib/sqlite.ts",
    "lib/react.ts",
    "lib/testing.ts",
    "lib/main.ts",
    "lib/preload.ts",
    "lib/types/**",
    "lib/react/**",
  ],
});

const projects = preset.test?.projects?.map((project) =>
  typeof project === "object" &&
  "test" in project &&
  project.test?.name === "jsdom"
    ? // Rendering whole screens takes a few seconds on a shared CI runner: a looser default.
      mergeConfig(project, {
        test: { setupFiles: [DOM_SETUP], testTimeout: 30_000 },
      })
    : project
);

export default mergeConfig(
  { ...preset, test: { ...preset.test, projects } },
  {
    test: {
      // The house packages that import Electron go through Vite, so the alias above reaches them.
      server: {
        deps: { inline: [/@handijitcom\/(electron|license|app-kit)/] },
      },
    },
    resolve: {
      // The published names of this package's entries point at their barrels, as in
      // tsconfig.json: the entries import each other by those names, as consumers do.
      alias: [
        // Electron runs only in the host shell; the tests get a fake (ORTAK.md section 18).
        {
          find: /^electron$/,
          replacement: fileURLToPath(
            new URL("./__tests__/support/electron.ts", import.meta.url)
          ),
        },
        {
          find: /^@handijitcom\/engine-specialty-retail$/,
          replacement: `${lib}index.ts`,
        },
        {
          find: /^@handijitcom\/engine-specialty-retail\/(sqlite|react|testing|main|preload)$/,
          replacement: `${lib}$1.ts`,
        },
      ],
    },
  }
);
