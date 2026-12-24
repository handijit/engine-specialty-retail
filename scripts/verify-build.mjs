// Checks the built entries the way a process loads them: each imports only what its process can
// load, and another entry only by the package's published name; ES modules and CommonJS export
// the same names; every path package.json promises exists.
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const SELF = "@handijitcom/engine-specialty-retail";
/** A house package's pure entry, which loads in every process. */
const PURE = /^@handijitcom\/[a-z][a-z-]*$/;
const NO_PAGE_KIT = /^@handijitcom\/ui$/;
/** Per entry: what it may import, and what it may not although a rule before allows it. */
const RULES = {
  index: { allow: [PURE], deny: [NO_PAGE_KIT, SELF] },
  sqlite: {
    allow: [
      PURE,
      /^@handijitcom\/[a-z][a-z-]*\/(sqlite|sheet|print)$/,
      "@handijitcom/data/electron",
      "zod",
    ],
    deny: [NO_PAGE_KIT],
  },
  react: {
    allow: [
      PURE,
      /^@handijitcom\/[a-z][a-z-]*\/(browser|react|program-react|records|calendar)$/,
      // The cells edited in place are page code, so only this entry loads them.
      "@handijitcom/ui/table-cells",
      "react",
      "react/jsx-runtime",
      "react-bootstrap-icons",
    ],
    deny: [],
  },
  testing: {
    allow: [
      PURE,
      /^node:(crypto|fs|os|path|sqlite)$/,
      /^@handijitcom\/[a-z][a-z-]*\/(sqlite|testing)$/,
    ],
    deny: [NO_PAGE_KIT],
  },
  main: {
    allow: [
      PURE,
      /^node:/,
      /^@handijitcom\/[a-z][a-z-]*\/(main|program|electron|node)$/,
      "electron",
      "zod",
    ],
    deny: [NO_PAGE_KIT],
  },
  preload: { allow: ["@handijitcom/app-kit/preload"], deny: [] },
};

// Statements only, at the start of a line as Rollup writes them: a comment is no import.
const IMPORT_PATTERNS = [
  /^(?:import|export)\b[^;]*?\bfrom\s*["']([^"'\s]+)["']/gm,
  /^import\s*["']([^"'\s]+)["']/gm,
  /\bimport\(\s*["']([^"'\s]+)["']\s*\)/g,
  /\brequire\(\s*["']([^"'\s]+)["']\s*\)/g,
];

const importsOf = (file) => {
  const source = readFileSync(file, "utf8");
  return new Set(
    IMPORT_PATTERNS.flatMap((pattern) =>
      [...source.matchAll(pattern)].map((match) => match[1])
    )
  );
};

const matches = (specifier) => (rule) =>
  typeof rule === "string" ? rule === specifier : rule.test(specifier);

const failures = [];
const fail = (message) => failures.push(message);

for (const [entry, { allow, deny }] of Object.entries(RULES))
  for (const extension of ["mjs", "cjs"]) {
    const file = `build/${entry}.${extension}`;
    if (!existsSync(file)) {
      fail(`${file} is missing; run "npm run build" first`);
      continue;
    }
    for (const specifier of importsOf(file))
      if (
        !allow.some(matches(specifier)) ||
        deny.some(matches(specifier)) ||
        specifier === `${SELF}/${entry}`
      )
        fail(`${file} imports "${specifier}", which its process may not load`);
  }

// The entries reach each other by the package's own name, which resolves to this build. `main`
// and `preload` load only inside Electron: their names are read from the files instead.
const require = createRequire(import.meta.url);
const ELECTRON_ENTRIES = new Set(["main", "preload"]);
const exportedNames = (file) =>
  [...readFileSync(file, "utf8").matchAll(/^export \{([^}]*)\}/gm)]
    .flatMap((match) => match[1].split(","))
    .map((part) =>
      part
        .trim()
        .split(/\s+as\s+/)
        .at(-1)
    )
    .filter(Boolean);
const cjsExportNames = (file) =>
  [
    ...readFileSync(file, "utf8").matchAll(/^exports\.([A-Za-z_$][\w$]*) =/gm),
  ].map((match) => match[1]);
for (const entry of Object.keys(RULES)) {
  const [mjs, cjs] = [`build/${entry}.mjs`, `build/${entry}.cjs`];
  if (!existsSync(mjs) || !existsSync(cjs)) continue;
  const isElectron = ELECTRON_ENTRIES.has(entry);
  const names = isElectron
    ? [exportedNames(mjs), cjsExportNames(cjs)]
    : [
        Object.keys(await import(pathToFileURL(mjs).href)),
        Object.keys(require(`../${cjs}`)),
      ];
  const [esm, common] = names.map((list) => [...list].sort().join(","));
  if (esm === "" || esm !== common)
    fail(`${mjs} exports [${esm}] but ${cjs} exports [${common}]`);
}

const manifest = JSON.parse(readFileSync("package.json", "utf8"));
const promised = new Set([manifest.main, manifest.module, manifest.types]);
const collect = (target) => {
  if (typeof target === "string") promised.add(target);
  else if (target !== null && typeof target === "object")
    Object.values(target).forEach(collect);
};
collect(manifest.exports);
collect(manifest.typesVersions);
for (const path of promised)
  if (!existsSync(path))
    fail(`package.json promises ${path}, which the build lacks`);

if (failures.length > 0) {
  for (const message of failures) console.error(`verify-build: ${message}`);
  process.exit(1);
}
console.log(
  `verify-build: ${Object.keys(RULES).length} entries, ${promised.size} promised paths OK`
);
