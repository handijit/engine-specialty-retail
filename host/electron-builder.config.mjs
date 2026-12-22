// `npm run dist:dir`: an unpacked application, unsigned and never published.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

// The Electron the root installed, not a download of its own.
const electron = createRequire(import.meta.url).resolve(
  "electron/package.json"
);
const { version } = createRequire(import.meta.url)(electron);

export default {
  appId: "com.handijit.engine-specialty-retail-host",
  directories: { output: "dist" },
  files: ["out/**", "package.json"],
  asar: true,
  npmRebuild: false,
  electronVersion: version,
  electronDist: join(dirname(electron), "dist"),
  mac: { identity: null },
  publish: null,
};
