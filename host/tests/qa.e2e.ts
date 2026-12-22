// The design standard's acceptance gates (TASARIM section 12) on the built host, with
// @handijitcom/qa: every screen, tab and dialog in both themes and the size set. The report goes
// to host/qa-report. The engine adds its screens, dialogs and tasks (program-docs ux/) here.
import { join } from "node:path";

import {
  assertQaPassed,
  defineQa,
  electronHooks,
  runQa,
} from "@handijitcom/qa";
import type { QaPage } from "@handijitcom/qa";
import { test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { REPORTS } from "@handijitcom/engine-specialty-retail";
import { PROGRAM } from "../program";
import { menu, openRow, settings } from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";

/** qa hands its structural page; the program's page is Playwright's. */
const asPage = (page: QaPage): Page => page as unknown as Page;

const section = (name: string) => ({
  name: `Ayarlar: ${name}`,
  open: (page: QaPage) => settings(asPage(page), name),
});

const click = (page: Page, name: string | RegExp) =>
  page
    .getByRole("button", { name, exact: typeof name === "string" })
    .first()
    .click();
const choose = async (page: Page, name: string): Promise<void> => {
  await click(page, "Diğer işlemler");
  await page.getByRole("menuitem", { name, exact: true }).click();
};
type Step = (page: Page) => Promise<unknown>;
const steps =
  (...all: readonly Step[]) =>
  async (page: QaPage): Promise<void> => {
    for (const step of all) await step(asPage(page));
  };
const at =
  (item: string): Step =>
  (page) =>
    menu(page, item);
const tab =
  (name: RegExp): Step =>
  (page) =>
    page.getByRole("tab", { name }).click();
const row =
  (text: RegExp): Step =>
  (page) =>
    openRow(page, text);
const press =
  (name: string | RegExp): Step =>
  (page) =>
    click(page, name);
const pickMore =
  (name: string): Step =>
  (page) =>
    choose(page, name);
/** Ticks the row with `text`; a second visit finds it ticked. */
const tick =
  (text: RegExp): Step =>
  (page) =>
    page.getByRole("row", { name: text }).first().getByRole("checkbox").check();

const dialog = (name: string, button: string | RegExp = name) => ({
  name,
  open: steps(press(button)),
});
/** A dialog under the page's "Diğer işlemler". */
const more = (name: string) => ({ name, open: steps(pickMore(name)) });

/** Every screen of the engine; the read-only turn opens no dialog, its ways in are greyed. */
const routes = ({ hasDialogs }: { readonly hasDialogs: boolean }) =>
  [
    { name: "Bugün", open: { menu: "Bugün" } },
    {
      name: "Ürünler",
      open: { menu: "Ürünler" },
      tabs: [
        "Tümü",
        "Kritik stok",
        "Etiket bekleyen",
        "Miadı yaklaşan",
        "Emanet ve borç",
      ],
    },
    {
      name: "Miadı yaklaşanlar",
      open: steps(at("Ürünler"), tab(/^Miadı/)),
      dialogs: [
        {
          name: "İndirim uygula",
          open: steps(tick(/Y-91/), press("İndirim uygula")),
        },
      ],
    },
    {
      name: "Emanetler",
      open: steps(at("Ürünler"), tab(/^Emanet/)),
      dialogs: [dialog("Emanet ya da borç ekle")],
    },
    {
      name: "Ürün",
      open: steps(at("Ürünler"), row(/Çay 1 kg/)),
      tabs: ["Özet", "Stok ve lotlar", "Fiyat geçmişi", "Hareketler"],
      dialogs: [
        dialog("Barkod ekle"),
        more("Stok gir"),
        dialog("Fire yaz"),
        more("Satışa kapat"),
      ],
    },
    {
      name: "Lotlu ürün",
      open: steps(at("Ürünler"), row(/Günlük süt/)),
      tabs: ["Özet", "Stok ve lotlar"],
      dialogs: [more("Stok gir")],
    },
    { name: "Yeni ürün", open: steps(at("Ürünler"), press("Yeni ürün")) },
    {
      name: "Toplu fiyat",
      open: steps(at("Ürünler"), pickMore("Toplu fiyat değiştir")),
    },
    {
      name: "Hedef kâra göre fiyat",
      open: steps(at("Ürünler"), pickMore("Hedef kâra göre fiyat öner")),
    },
    {
      name: "Fiyat listesi",
      open: steps(at("Ürünler"), pickMore("Fiyat listesi içe al")),
    },
    { name: "Sayımlar", open: steps(at("Ürünler"), pickMore("Sayımlar")) },
    {
      name: "Sayım başlat",
      open: steps(at("Ürünler"), pickMore("Sayım başlat")),
    },
    {
      name: "Sayım",
      open: steps(at("Ürünler"), pickMore("Sayımlar"), row(/Temizlik/)),
      tabs: ["Okutma", "Farklar", "Sayılmayanlar"],
    },
    {
      name: "İade listeleri",
      open: steps(at("Ürünler"), pickMore("İade listeleri")),
      dialogs: [dialog("Yeni iade listesi")],
    },
    {
      name: "İade listesi",
      open: steps(at("Ürünler"), pickMore("İade listeleri"), row(/Ova Süt/)),
    },
    {
      name: "Mal kabul",
      open: { menu: "Mal kabul" },
      tabs: ["Taslak", "Kesinleşen", "Tümü"],
    },
    {
      name: "Mal kabul başlat",
      open: steps(at("Mal kabul"), press("Mal kabul başlat")),
    },
    {
      name: "Açık mal kabul",
      open: steps(at("Mal kabul"), row(/Ova Süt/)),
      tabs: ["Okutma", "Belge"],
      dialogs: [dialog("Elle ekle"), dialog("Kesinleştir")],
    },
    {
      name: "Kesinleşen mal kabul",
      open: steps(at("Mal kabul"), tab(/^Kesinleşen/), row(/Yıldız/)),
    },
    {
      name: "Tedarikçiye iade",
      open: steps(at("Mal kabul"), pickMore("Tedarikçiye iade")),
      dialogs: [dialog("Ürün ekle")],
    },
    {
      name: "Tedarikçiler",
      open: steps(at("Mal kabul"), pickMore("Tedarikçiler")),
      dialogs: [dialog("Yeni tedarikçi")],
    },
    {
      name: "Tedarikçi",
      open: steps(at("Mal kabul"), pickMore("Tedarikçiler"), row(/Yıldız/)),
      tabs: ["Özet", "Alış koşulları", "Belgeler"],
    },
    {
      name: "Sipariş önerisi",
      open: { menu: "Sipariş önerisi" },
      tabs: ["Öneri", "Eksikler", "Siparişler", "Alış koşulları"],
      dialogs: [
        dialog("Süz"),
        dialog("Tedarikçiyi seç", "Tedarikçiyi seç: Simit"),
      ],
    },
    {
      name: "Eksikler",
      open: steps(at("Sipariş önerisi"), tab(/^Eksikler/)),
      dialogs: [dialog("Eksik notu ekle")],
    },
    {
      name: "Alış koşulları",
      open: steps(at("Sipariş önerisi"), tab(/^Alış koşulları/)),
      dialogs: [dialog("Alış koşulu ekle")],
    },
    {
      name: "Sipariş",
      open: steps(at("Sipariş önerisi"), tab(/^Siparişler/), row(/Yıldız/)),
    },
    {
      name: "Takılar",
      open: { menu: "Takılar" },
      dialogs: [dialog("Yeni takı")],
    },
    {
      name: "Takı",
      open: steps(at("Takılar"), row(/Alyans/)),
      tabs: ["Özet", "Hareketler"],
    },
    {
      name: "Fiyatlar",
      open: { menu: "Fiyatlar" },
      dialogs: [dialog("Sabitle", /^Sabitle/)],
    },
    { name: "Raporlar", open: { menu: "Raporlar" } },
    ...REPORTS.map(({ title }) => ({
      name: `Rapor: ${title}`,
      open: steps(at("Raporlar"), press(new RegExp(`^${title}`))),
    })),
    ...[
      ["Firma"],
      ["Ürün grupları", "Ürün grubu ekle"],
      ["Fiyat kuralları", "Fiyat kuralı ekle"],
      ["Hedef kâr", "Hedef kâr ekle"],
      ["Tartı etiketi", "Tartı etiketi ekle"],
      ["Hızlı tuşlar", "Hızlı tuş ekle"],
      ["Depolar", "Depo ekle"],
      ["Etiket ölçüleri"],
      ["Cihazlar"],
      ["Uyarı ve sınırlar"],
      ["İçe ve dışa aktarma"],
      ["Örnek veri"],
      ["Yedekleme"],
      ["Lisans"],
    ].map(([name = "", ...dialogs]) => ({
      ...section(name),
      dialogs: dialogs.map((each) => dialog(each)),
    })),
  ].map((route) => (hasDialogs ? route : { ...route, dialogs: [] }));

test("QA gates", async () => {
  test.setTimeout(60 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Market", isSample: true });
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    routes: routes({ hasDialogs: true }),
  });
  const report = await runQa(page, qa, {
    out: join(import.meta.dirname, "../qa-report"),
  });
  await app.close();
  assertQaPassed(report);
});

test("QA gates of the read-only program", async () => {
  test.setTimeout(30 * 60_000);
  const { app, page } = await launchReadOnlyHost("Demir Market");
  const qa = defineQa({
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    routes: routes({ hasDialogs: false }),
  });
  const report = await runQa(page, qa, {
    out: join(import.meta.dirname, "../qa-report/read-only"),
  });
  await app.close();
  assertQaPassed(report);
});
