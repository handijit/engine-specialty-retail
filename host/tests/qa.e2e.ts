// The design standard's acceptance gates (TASARIM section 12) on the built host, with
// @handijitcom/qa: every screen, tab and dialog in both themes and the size set. The report goes
// to host/qa-report. The screens are in `screens.ts`.
import { join } from "node:path";

import {
  assertQaPassed,
  DEFAULT_ALLOW,
  defineQa,
  electronHooks,
  runQa,
} from "@handijitcom/qa";
import type { QaDefinition, QaPage } from "@handijitcom/qa";
import type { ElectronApplication } from "@playwright/test";
import { test } from "@playwright/test";

import { PROGRAM } from "../program";
import { button, menu, settings, tab } from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";
import { plugScale } from "./scale";
import { asPage, screens } from "./screens";

const REPORTS = join(import.meta.dirname, "../qa-report");
const START = { company: "Demir Market", isSample: true };

/** A way to pay and what card companies are still to pay out, by their names in ux/specialty-retail.md section 6. */
const ALLOW = [
  ...DEFAULT_ALLOW,
  "Kart alacağı",
  "Yemek kartı",
  /^Nakit, Kart$/u,
  // The firm's own, at a bank.
  /^Banka hesapları$/u,
  /^Banka hesabı ekle$/u,
  // The letter a customer confirms their account with.
  /^Hesabı onaylatma yazısı$/u,
];

/** The shop's own money (TASARIM section 9 speaks of people): what a till holds, what came and went. */
const MONEY_SCREENS = [
  "Kasa › Kasalar",
  "Kasalar",
  "Bir kasa",
  "Rapor: Ödeme türü dağılımı",
];

/** Where a control lands that is not named like its screen. */
const LANDINGS: readonly (readonly [RegExp, string])[] = [
  [/^Reçete karşıla/u, "Reçeteler"],
  [/^Bugünkü satış/u, "Kasa"],
  // The figures at the foot, shown or hidden.
  [/^(?:Kasa|Banka) (?=[-−\d•])/u, "Kasa"],
  [/^Alacak (?=[-−\d•])/u, "Kişiler"],
  [/^Borç (?=[-−\d•])/u, "Tedarikçiler"],
  [/^Kurum alacağı(?=\s|$)/u, "Kurumlar"],
  [/^Kritik stok(?=\s|$)/u, "Ürünler"],
  [/^Miadı (?=\p{L})/u, "Ürünler"],
  // The names of open records, where they are not their page's heading.
  [/^RC\d+ ·/u, "Reçeteler"],
  [/^TE\d+ ·/u, "Tamir ve emanet"],
  [/^\d{2}\.\d{4}$/u, "Dönem sonu"],
];
const TARGETS = new Proxy<Record<string, string>>(
  {},
  {
    get: (_, label) =>
      LANDINGS.find(([begins]) => begins.test(String(label)))?.[1],
  }
);

/** What a check that depends on neither theme nor size is run on. */
const ONCE = {
  viewports: [{ width: 1280, height: 800 }],
  themes: ["light"],
} satisfies Partial<QaDefinition>;

const qaOf = (
  app: ElectronApplication,
  own: Partial<QaDefinition> & Pick<QaDefinition, "routes">
) =>
  defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    allow: ALLOW,
    targets: TARGETS,
    rules: { balanceExempt: MONEY_SCREENS },
    ...own,
  });

test("QA gates", async () => {
  test.setTimeout(60 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, START);
  const report = await runQa(
    page,
    qaOf(app, { routes: screens({ hasDialogs: true }) }),
    { out: REPORTS, checks: ["tour"] }
  );
  await app.close();
  assertQaPassed(report);
});

// Every button of every screen, a few screens at a time: pressing them changes the data, so each
// group starts on a sample of its own.
const GROUP = 5;
const ALL = screens({ hasDialogs: true });
for (let from = 0; from < ALL.length; from += GROUP) {
  const group = ALL.slice(from, from + GROUP);
  test(`QA buttons: ${group.map(({ name }) => name).join(", ")}`, async () => {
    test.setTimeout(30 * 60_000);
    const { app, page } = await launchHost();
    await passFirstStart(page, START);
    await plugScale(app, page);
    const report = await runQa(page, qaOf(app, { ...ONCE, routes: group }), {
      out: join(REPORTS, `buttons-${from / GROUP}`),
      checks: ["buttons"],
    });
    await app.close();
    assertQaPassed(report);
  });
}

// Every field of every dialog, written in the moment it opens: nothing typed is lost.
test("QA typing", async () => {
  test.setTimeout(30 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, START);
  const report = await runQa(page, qaOf(app, { ...ONCE, routes: ALL }), {
    out: join(REPORTS, "typing"),
    checks: ["typing"],
  });
  await app.close();
  assertQaPassed(report);
});

test("QA guided tours", async () => {
  test.setTimeout(10 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, START);
  const report = await runQa(
    page,
    qaOf(app, {
      ...ONCE,
      routes: [{ name: "Bugün", open: { menu: "Bugün" } }],
      tours: {
        open: () =>
          page
            .getByText("Yardım", { exact: true })
            .filter({ visible: true })
            .first()
            .click(),
      },
    }),
    { out: join(REPORTS, "tours"), checks: ["tours"] }
  );
  await app.close();
  assertQaPassed(report);
});

test("QA imports", async () => {
  test.setTimeout(10 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, START);
  const list = (item: string, name: RegExp) => async (at: QaPage) => {
    await menu(asPage(at), item);
    await tab(asPage(at), name);
  };
  const report = await runQa(
    page,
    qaOf(app, {
      ...ONCE,
      routes: [{ name: "Bugün", open: { menu: "Bugün" } }],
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
    }),
    { out: join(REPORTS, "imports"), checks: ["imports"] }
  );
  await app.close();
  assertQaPassed(report);
});

test("QA gates of the read-only program", async () => {
  test.setTimeout(30 * 60_000);
  const { app, page } = await launchReadOnlyHost(START.company);
  const report = await runQa(
    page,
    qaOf(app, { routes: screens({ hasDialogs: false }) }),
    // Its buttons are the shell test's: which are greyed, which stay open.
    { out: join(REPORTS, "read-only"), checks: ["tour"] }
  );
  await app.close();
  assertQaPassed(report);
});
