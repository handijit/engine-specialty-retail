# Progress of engine-specialty-retail

Deleted when the engine is ready for its first release. The contract is program-docs
`engines/engine-specialty-retail-doc.md`, the screens `ux/specialty-retail.md`.

## Done

Every module of the contract, with its records, invariants, operations, outputs, reports, screens,
help and tours. The acceptance scenarios are in `__tests__/sqlite/scenarios.test.ts` and beside
their modules; random worlds hold the invariants of section 3.4 (`world.test.ts` for the stock,
`till-world.test.ts` for the till).

## Open

- The volume run at 50.000 products and the whole host run with its QA gates on the current
  packages: queued.
- Never tried on real devices: a receipt printer and its drawer, a scale, a customer's monitor, and
  the program on Windows and Linux.
- The tours of what only one trade does are written in its program.

## Pitfalls

- The scanner's settings live in `ScannerProvider`, above the screens: a screen that loads them
  itself restarts listening in the middle of a scan.
- In an end-to-end test a code is read with `scan` (`host/tests/drive.ts`), not Playwright's
  keyboard: that one waits between keys as no scanner does.
- "Geri al" may take back a step that later writes stand on, when those are not undo steps
  themselves (a delivery, a bulk price change): what must stay single is merged in `undoListeners`.
- A reading is never changed: it is taken back by a row with `reverses_id`.
- In a sample script a record's `:save` answers `{ row }`, an operation its value.
- Speed is measured with `SCALE=50000 npx vitest run __tests__/scale.test.ts --silent=false`.
- The SQL of the first migration may change until 1.0.0; a data file of an older build is thrown away.
