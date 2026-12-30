import { existsSync, readFileSync } from "node:fs";
import { brotliCompressSync, gzipSync } from "node:zlib";

// The ES module of each entry is what a bundler reads; each has a gzip budget. The files ship
// unminified with their comments (the consumer's bundler minifies), so the budgets sit a little
// above the measured size: enough to catch another entry bundled in by a relative import or a
// peer copied into the build. All of it is the engine's own code.
const BUDGETS = {
  // Measures 40_253 B: the bar's figures and the discount of a whole sale; 1 % is left.
  "build/index.mjs": 40_650,
  // Measures 161_762 B: questions before unusual writes, what is taken back in its place, debts
  // written by hand; 1 % is left.
  "build/sqlite.mjs": 163_400,
  // Measures 155_847 B: the same on the screens, the open tabs and the bottom bar; 1 % is left.
  "build/react.mjs": 157_400,
  "build/testing.mjs": 3_000,
  "build/main.mjs": 4_500,
  "build/preload.mjs": 1_000,
};
const ENTRIES = ["index", "sqlite", "react", "testing", "main", "preload"];
const OUTPUTS = [
  ...Object.keys(BUDGETS),
  ...ENTRIES.map((entry) => `build/${entry}.cjs`),
  ...ENTRIES.map((entry) => `build/${entry}.d.ts`),
];

const missing = OUTPUTS.filter((file) => !existsSync(file));
if (missing.length > 0) {
  console.error(
    `report-size: missing ${missing.join(", ")}; run "npm run build" first`
  );
  process.exit(1);
}

const formatBytes = (bytes) => `${(bytes / 1000).toFixed(2)} kB`;

const rows = OUTPUTS.map((file) => {
  const content = readFileSync(file);
  return {
    file,
    raw: content.length,
    gzip: gzipSync(content, { level: 9 }).length,
    brotli: brotliCompressSync(content).length,
  };
});

console.log("| File | Raw | Gzip | Brotli | Gzip budget |");
console.log("| --- | --- | --- | --- | --- |");
for (const { file, raw, gzip, brotli } of rows) {
  const budget = BUDGETS[file];
  console.log(
    `| \`${file}\` | ${formatBytes(raw)} | ${formatBytes(gzip)} | ${formatBytes(brotli)} | ${budget === undefined ? "" : formatBytes(budget)} |`
  );
}

const over = rows.filter(
  ({ file, gzip }) => BUDGETS[file] !== undefined && gzip > BUDGETS[file]
);
for (const { file, gzip } of over) {
  console.error(
    `report-size: ${file} is ${gzip} B gzip, over its ${BUDGETS[file]} B budget`
  );
}
if (over.length > 0) process.exit(1);
console.log("\nEvery entry is within its gzip budget.");
