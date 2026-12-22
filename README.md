# @handijitcom/engine-specialty-retail

The Özel perakende engine of Han Dijit desktop programs. A program on it is a sector file and four
one-line entries; everything a user sees and every rule of the data comes from here.

| Entry         | Where it runs    | What it has                                                   |
| ------------- | ---------------- | ------------------------------------------------------------- |
| `.`           | everywhere       | `defineRetailProgram`, records, words, channels, output names |
| `/sqlite`     | the data process | `createRetailDataHost`, the migration chain                   |
| `/react`      | the page         | `RetailProgram`, the whole program                            |
| `/main`       | the main process | `retailProgramOptions` for app-kit's `startProgram`           |
| `/preload`    | the preload      | `exposeRetailProgramBridge`                                   |
| `/testing`    | tests            | `createTestWorld`                                             |
| `/styles.css` | the page         | the one stylesheet a program imports                          |

A program's data process gives its sector's part to `createRetailDataHost({ program, stylesheet, sector })`:
`setup` writes the ready lists of a new file (product groups with their VAT, scale labels, labour) once,
before the first start; `sample` writes the sample. Both write through the engine's operations, with
`createSectorWriter(call, context)`: `save`, `group`, `sell`, `receive`, `post`, `closeDay`.

`host/src` is a whole program on the engine and shows each entry's use.

## Commands

- `npm run dev`: the host program (every module on), its screens reloading as they change.
- `npm run verify`: lint, layers, types, tests at 100 %, build, build checks, sizes and the
  smoke test of the packed package.
- `npm run test:host`: the host built and driven in Electron: its tasks and the QA gates.
- `npm run dist:dir`: the host as an installed program would be, in `host/dist` (not packed).

The version stays 0.x while the engine is written; a push to `master` is then verified and never
published. Version 1.0.0 is the first release.
