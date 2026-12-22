# Progress of engine-specialty-retail

Deleted when the engine is ready for its first release. The contract is program-docs
`engines/engine-specialty-retail-doc.md`, the screens `ux/specialty-retail.md`.

## Done

`core`, `catalog`, `pricing`, `stock`, `expiry`, `count`, `labels`, `hardware`, `replenish`, `transfer`,
`sample`, `shell`, and of `purchase`, `party` and `dashboard` what these need: records, invariants,
operations, outputs, reports, screens. Every table of section 3.1 is in the first migration.

## Where the next modules plug in

- `treasury` first, then `billing` and `pos`: `purchase.receiving.post` and `purchase.return.create`
  (`lib/sqlite/purchase.ts`) write the paper and the stock, not yet the supplier's debt
  (`party.movement`); invariant 12 needs it with the first of these modules.
- `pricing.quote` (`lib/sqlite/prices.ts`) prices a sale's line: the batch's reduced price, then the
  rule, then the card. `rate_and_labor` rules are refused until the jeweller's module.
- `catalog.scan.resolve` reads every code, a discount label's (`D000001`) and a scale's too.
- The end of day's lock goes to `createEngineDataHost({ beforeWrite })` too, so that an undo cannot change a
  closed day; a test refuses such an undo.
- Ayarlar › Hızlı tuşlar is written; the sale screen will show the keys.
- `hardware`: the drawer opens over a network receipt printer; journaling it and the customer's
  screen come with `pos`.
- `party` has only the card: customers, debts and reminders have no screen; only suppliers do.
- Message texts (`messaging`): the settings section appears when a module gives texts.
- A merge of two cards: `lib/sqlite/contact-merge.ts`; its test fails when a new table with a
  contact is not moved.

## Open

- Modules `treasury`, `billing`, `pos`, `promotions`, `claims`, `idcheck`, `cooler`, `repairs`,
  `documents`, `messaging`, and the menu of each program.
- A scale on a serial port: `@handijitcom/electron` refuses the serial permission, and app-kit's
  `startProgram` has no way to give it. Grams are typed until then.
- `attachments`: its tables, its backup and a merge are there; main's service, its channels and the
  panel (`AttachmentPanel` with `hasOpenButton`) come with the first screen that shows files.
- The jeweller's fine gold and carat fields of a piece, and the precious metal helper.
- A default VAT rate per product group.

## Pitfalls

- A refusal's `details` do not reach the page through app-kit's `call`: `useAsk` (`lib/react/kit.tsx`).
- The scanner's settings live in `ScannerProvider`, above the screens: a screen that loads them
  itself restarts listening in the middle of a scan.
- In an end-to-end test a code is read with `scan` (`host/tests/drive.ts`), not Playwright's
  keyboard: that one waits between keys as no scanner does.
- A reading is never changed: it is taken back by a row with `reverses_id`.
- In a sample script a record's `:save` answers `{ row }`, an operation its value.
- Speed is measured with `SCALE=50000 npx vitest run __tests__/scale.test.ts --silent=false`.
- The SQL of the first migration may change until 1.0.0; a data file of an older build is thrown away.
