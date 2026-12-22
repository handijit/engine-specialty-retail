// The design standard's acceptance gates (TASARIM section 12) on the built host, with
// @handijitcom/qa: every screen, tab and dialog in both themes and the size set. The report goes
// to host/qa-report. The screens are in `screens.ts`.
import { join } from "node:path";

import {
  assertQaPassed,
  defineQa,
  electronHooks,
  runQa,
} from "@handijitcom/qa";
import type { QaPage } from "@handijitcom/qa";
import { test } from "@playwright/test";

import { PROGRAM } from "../program";
import { button, menu, settings, tab } from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";
import { asPage, screens } from "./screens";

test("QA gates", async () => {
  test.setTimeout(60 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Market", isSample: true });
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    routes: screens({ hasDialogs: true }),
  });
  const report = await runQa(page, qa, {
    out: join(import.meta.dirname, "../qa-report"),
  });
  await app.close();
  assertQaPassed(report);
});

test("QA guided tours", async () => {
  test.setTimeout(10 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Market", isSample: true });
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    routes: [{ name: "Bugün", open: { menu: "Bugün" } }],
    viewports: [{ width: 1280, height: 800 }],
    themes: ["light"],
    tours: {
      open: () => page.getByText("Yardım", { exact: true }).first().click(),
    },
  });
  const report = await runQa(page, qa, {
    out: join(import.meta.dirname, "../qa-report/tours"),
    checks: ["tours"],
  });
  await app.close();
  assertQaPassed(report);
});

test("QA imports", async () => {
  test.setTimeout(10 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Market", isSample: true });
  const list = (item: string, name: RegExp) => async (at: QaPage) => {
    await menu(asPage(at), item);
    await tab(asPage(at), name);
  };
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    routes: [{ name: "Bugün", open: { menu: "Bugün" } }],
    viewports: [{ width: 1280, height: 800 }],
    themes: ["light"],
    imports: {
      open: async (at) => {
        await settings(asPage(at), "İçe ve dışa aktarma");
        await button(asPage(at), "İçe aktarmayı başlat").click();
      },
      values: {
        "party.contact": { kind: "Müşteri" },
        "catalog.product": { unit: "Adet" },
        "replenish.supplier-term": {
          supplier: "Yıldız Toptan Gıda",
          // A product the sample has no terms of.
          product: "Simit",
        },
      },
      names: { "replenish.supplier-term": "product" },
      lists: {
        "party.contact": list("Kişiler", /^Tümü/),
        "catalog.product": list("Ürünler", /^Tümü/),
        "replenish.supplier-term": list("Sipariş önerisi", /^Alış koşulları/),
      },
    },
  });
  const report = await runQa(page, qa, {
    out: join(import.meta.dirname, "../qa-report/imports"),
    checks: ["imports"],
  });
  await app.close();
  assertQaPassed(report);
});

test("QA gates of the read-only program", async () => {
  test.setTimeout(30 * 60_000);
  const { app, page } = await launchReadOnlyHost("Demir Market");
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    routes: screens({ hasDialogs: false }),
  });
  const report = await runQa(page, qa, {
    out: join(import.meta.dirname, "../qa-report/read-only"),
  });
  await app.close();
  assertQaPassed(report);
});
