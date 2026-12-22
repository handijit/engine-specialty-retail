// A backup of the shop holds every file its records name, and brings each back (ORTAK section 12).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { createProgramBackup } from "@handijitcom/app-kit/program";
import { exportTables } from "@handijitcom/data/sheet";
import {
  createAttachmentService,
  createFileStore,
} from "@handijitcom/domain-attachment/node";
import { createAttachmentStore } from "@handijitcom/domain-attachment/sqlite";
import { expect, it } from "vitest";

import { openShop } from "../support/shop";
import type { Shop } from "../support/shop";

const attachmentsOf = (shop: Shop): string =>
  join(shop.directory, "data", "attachments");

/** The backup as app-kit's `startProgram` makes it when a program says nothing of its files. */
const backupOf = (shop: Shop) =>
  createProgramBackup({
    data: shop.data,
    directory: join(shop.directory, "backups"),
    program: { slug: "test", productName: "Test", version: "0.1.0" },
    settings: {
      get: () => ({
        autoEnabled: true,
        keepAuto: 14,
        extraFolder: null,
        lastAutoAt: null,
        extraFolderError: null,
      }),
      set: () => Promise.reject(new Error("not asked")),
    } as never,
    attachments: { directory: attachmentsOf(shop) },
    onError: (cause) => {
      throw cause;
    },
  }).service;

const filesOf = (shop: Shop): Record<string, string> =>
  Object.fromEntries(
    readdirSync(attachmentsOf(shop), { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map(({ name }) => [
        name,
        readFileSync(join(attachmentsOf(shop), name)).toString("base64"),
      ])
  );

it("a backup brings back Word, Excel, text, PDF and picture files on another computer", async () => {
  const shop = openShop();
  const other = openShop();
  const product = shop.product();
  const workbook = (cell: string): Uint8Array =>
    exportTables(
      [
        {
          name: "Liste",
          columns: [{ header: "Ad", kind: "text" }],
          rows: [[cell]],
        },
      ],
      "xlsx"
    );
  const contents: Record<string, Uint8Array | string> = {
    // A Word file is told from its extension over the same zip container.
    "sozlesme.docx": workbook("Sözleşme"),
    "liste.xlsx": workbook("Liste"),
    "not.txt": "Koliler cuma günü gelecek.\n",
    "belge.pdf": "%PDF-1.4\n%%EOF\n",
    "raf.jpg": Buffer.from(
      "ffd8ffe000104a46494600010100000100010000ffd9",
      "hex"
    ),
  };
  const chosen = join(shop.directory, "chosen");
  mkdirSync(chosen);
  const service = createAttachmentService({
    records: createAttachmentStore(shop.engine.data),
    files: createFileStore({ directory: attachmentsOf(shop) }),
    openDirectory: join(shop.directory, "opened"),
  });
  const outcomes = await service.attachFiles({
    entity: { type: "catalog.product", id: product.id },
    paths: Object.entries(contents).map(([name, content]) => {
      writeFileSync(join(chosen, name), content);
      return join(chosen, name);
    }),
  });
  expect(outcomes.map(({ status }) => status)).toEqual(
    Object.keys(contents).map(() => "added")
  );
  const attached = filesOf(shop);
  expect(
    Object.keys(attached)
      .map((name) => name.slice(name.lastIndexOf(".") + 1))
      .toSorted()
  ).toEqual(["docx", "jpg", "pdf", "txt", "xlsx"]);

  const taken = await backupOf(shop).create("manual");
  expect(taken.missing ?? []).toEqual([]);
  await backupOf(other).restore(taken.path);
  expect(filesOf(other)).toEqual(attached);
  expect(other.rows("catalog.product")).toHaveLength(1);
});
