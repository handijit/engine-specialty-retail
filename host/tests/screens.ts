// Every screen, tab and dialog of the engine, as a user reaches it: what qa walks and what the
// screenshots show.
import { REPORTS } from "@handijitcom/engine-specialty-retail";
import type { QaPage, RouteSpec } from "@handijitcom/qa";
import type { Page } from "@playwright/test";

import { isWriteRoute } from "../../lib/react/routes";
import type { Route } from "../../lib/react/routes";
import {
  button,
  dialog as dialogOf,
  field,
  find,
  menu,
  openRow,
  settings,
} from "./drive";

/** qa hands its structural page; the program's page is Playwright's. */
export const asPage = (page: QaPage): Page => page as unknown as Page;

const section = (name: string) => ({
  name: `Ayarlar: ${name}`,
  open: (page: QaPage) => settings(asPage(page), name),
});

/** Ayarlar is a closed list. */
const SETTINGS = [
  "Firma",
  "Mesaj metinleri",
  "Belge seçenekleri",
  "Görünüm",
  "Belge serileri",
  "Cihazlar",
  "İçe ve dışa aktarma",
  "Yedekleme",
  "Örnek veri",
  "Lisans",
] as const;

/** A button by its name, the names of the open tabs left out. */
const click = (page: Page, name: string | RegExp) =>
  page
    .locator(":not(.hd-tab-strip *)")
    .and(page.getByRole("button", { name, exact: typeof name === "string" }))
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
/** The page's first tab: a page left open behind comes back on the tab it was left on. */
const firstTab: Step = async (page) => {
  const first = page
    .locator(".hd-app-shell__content")
    .filter({ visible: true })
    .getByRole("tablist")
    .first()
    .getByRole("tab")
    .first();
  if ((await first.count()) > 0) await first.click();
};
const at =
  (item: string): Step =>
  async (page) => {
    await menu(page, item);
    await firstTab(page);
  };
const tab =
  (name: RegExp): Step =>
  (page) =>
    page.getByRole("tab", { name }).click();
const row =
  (text: RegExp): Step =>
  (page) =>
    openRow(page, text);
/** Opens the row under the first of the tabs that has it: a button of its page moves it on. */
const rowUnder =
  (tabs: readonly RegExp[], text: RegExp): Step =>
  async (page) => {
    const list = page.getByRole("row", { name: text }).first();
    for (const name of tabs) {
      await tab(name)(page);
      const isThere = await list
        .waitFor({ timeout: 2_000 })
        .then(() => true)
        .catch(() => false);
      if (isThere) break;
    }
    await openRow(page, text);
  };
const press =
  (name: string | RegExp): Step =>
  (page) =>
    click(page, name);
const pickMore =
  (name: string): Step =>
  (page) =>
    choose(page, name);
/** The count goes on: a press of "Saymayı bitir" before this visit had ended its reading. */
const goOnCounting: Step = async (page) => {
  const scanning = page.getByRole("tab", { name: /^Okutma/ });
  await page.getByRole("tab", { name: /^Farklar/ }).waitFor();
  if ((await scanning.count()) > 0) return;
  await choose(page, "Saymaya devam et");
  await scanning.waitFor();
};
/** Simit is suggested by its shortage note: closed or ordered by a press before, it is written anew. */
const suggestSimit: Step = async (page) => {
  const asked = page.getByRole("button", { name: "Tedarikçiyi seç: Simit" });
  const isThere = await asked
    .waitFor({ timeout: 3_000 })
    .then(() => true)
    .catch(() => false);
  if (isThere) return;
  await tab(/^Eksikler/)(page);
  await click(page, "Yeni eksik notu");
  const box = dialogOf(page);
  await find(box.getByRole("combobox", { name: /^Ürün/ }), "Simit");
  await field(box, /^Miktar/).fill("10");
  await button(box, "Kaydet").click();
  await box.waitFor({ state: "hidden" });
  await tab(/^Öneri/)(page);
};
/** Only a prescription with something in it is finished: its one box was taken out by a press before. */
const refillClaim: Step = async (page) => {
  const complete = page.getByRole("button", { name: "Tamamla", exact: true });
  const isThere = await complete
    .waitFor({ timeout: 3_000 })
    .then(() => true)
    .catch(() => false);
  if (isThere) return;
  await click(page, "İlaç ekle");
  const box = dialogOf(page);
  // By hand only what has no data matrix is added.
  await find(box.getByRole("combobox", { name: /^İlaç/ }), "Simit");
  await field(box, /^Miktar/).fill("1");
  await button(box, "Ekle").click();
  await box.waitFor({ state: "hidden" });
};
/** Ticks the row with `text`; a second visit finds it ticked. */
const tick =
  (text: RegExp): Step =>
  (page) =>
    page.getByRole("row", { name: text }).first().getByRole("checkbox").check();

/** Puts a product on the register, unless the sale has it from the visit before. */
const sell =
  (name: string): Step =>
  async (page) => {
    const register = page.getByTestId("register").filter({ visible: true });
    const line = register.getByRole("button", { name, exact: true });
    await register.getByRole("textbox", { name: /Barkod/ }).waitFor();
    if ((await line.count()) > 0) return;
    const bar = register.getByRole("textbox", { name: /Barkod/ });
    await bar.fill(name);
    await bar.press("Enter");
    await line.waitFor();
  };

const dialog = (name: string, button: string | RegExp = name) => ({
  name,
  open: steps(press(button)),
});
/** A dialog under the page's "Diğer işlemler". */
const more = (name: string) => ({ name, open: steps(pickMore(name)) });

/** A page's small lists and its rules: tabs beside its records. */
const panels = (
  item: string,
  all: readonly (readonly [name: string, ...dialogs: string[]])[]
) =>
  all.map(([name, ...dialogs]) => ({
    name: `${item}: ${name}`,
    open: steps(at(item), tab(new RegExp(`^${name}`))),
    dialogs: dialogs.map((each) => dialog(each)),
  }));

/** A screen opened by its menu item or by steps, never by an address. */
type Way = Omit<RouteSpec, "open"> & {
  open: Exclude<RouteSpec["open"], string>;
};
type Screen = Way & {
  /** The page's own route, where it may be a form: the engine says whether it is. */
  readonly view?: Route["view"];
  /** Reached only by writing, though its route is not a form's: a sale rung up, a day closed. */
  readonly isWritten?: boolean;
};
const isOpenToRead = ({ isWritten = false, view }: Screen): boolean =>
  !isWritten && (view === undefined || !isWriteRoute({ view } as Route));

const SCREENS: readonly Screen[] = [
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
  ...panels("Ürünler", [
    ["Ürün grupları", "Yeni ürün grubu"],
    ["Hızlı tuşlar", "Yeni hızlı tuş"],
    ["Depolar", "Yeni depo"],
    ["Kurallar"],
  ]),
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
    dialogs: [dialog("Yeni emanet ya da borç")],
  },
  {
    name: "Ürün",
    open: steps(at("Ürünler"), row(/Çay 1 kg/), tab(/^Özet/)),
    tabs: ["Özet", "Stok ve lotlar", "Fiyat geçmişi", "Hareketler"],
    dialogs: [
      dialog("Yeni barkod"),
      more("Stok gir"),
      dialog("Fire yaz"),
      more("Satışa kapat"),
    ],
  },
  {
    name: "Lotlu ürün",
    open: steps(at("Ürünler"), row(/Günlük süt/), tab(/^Özet/)),
    tabs: ["Özet", "Stok ve lotlar"],
    dialogs: [more("Stok gir")],
  },
  {
    name: "Yeni ürün",
    view: "new-product",
    open: steps(at("Ürünler"), press("Yeni ürün")),
  },
  {
    name: "Toplu fiyat",
    view: "bulk-prices",
    open: steps(at("Ürünler"), pickMore("Toplu fiyat değiştir")),
  },
  {
    name: "Hedef kâra göre fiyat",
    view: "bulk-prices",
    open: steps(at("Ürünler"), pickMore("Hedef kâra göre fiyat öner")),
  },
  {
    name: "Fiyat listesi",
    view: "official-prices",
    open: steps(at("Ürünler"), pickMore("Fiyat listesi içe al")),
  },
  { name: "Sayımlar", open: steps(at("Ürünler"), pickMore("Sayımlar")) },
  {
    name: "Sayım başlat",
    view: "new-count",
    open: steps(at("Ürünler"), pickMore("Sayım başlat")),
  },
  {
    name: "Sayım",
    open: steps(
      at("Ürünler"),
      pickMore("Sayımlar"),
      row(/Temizlik/),
      goOnCounting
    ),
    tabs: ["Okutma", "Farklar", "Sayılmayanlar"],
    dialogs: [
      {
        name: "Sayımı onayla",
        open: steps(press("Saymayı bitir"), press("Sayımı onayla")),
      },
    ],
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
    view: "new-receiving",
    open: steps(at("Mal kabul"), press("Mal kabul başlat")),
  },
  {
    name: "Açık mal kabul",
    open: steps(at("Mal kabul"), row(/Ova Süt/), tab(/^Okutma/)),
    tabs: ["Okutma", "Belge"],
    dialogs: [dialog("Elle ekle"), dialog("Kesinleştir")],
  },
  {
    name: "Kesinleşen mal kabul",
    open: steps(at("Mal kabul"), tab(/^Kesinleşen/), row(/Yıldız/)),
  },
  {
    name: "Tedarikçiye iade",
    view: "supplier-return",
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
    open: steps(at("Sipariş önerisi")),
    tabs: ["Öneri", "Eksikler", "Siparişler", "Alış koşulları"],
    dialogs: [
      dialog("Süz"),
      {
        name: "Tedarikçiyi seç",
        open: steps(suggestSimit, press("Tedarikçiyi seç: Simit")),
      },
    ],
  },
  {
    name: "Eksikler",
    open: steps(at("Sipariş önerisi"), tab(/^Eksikler/)),
    dialogs: [dialog("Yeni eksik notu")],
  },
  {
    name: "Alış koşulları",
    open: steps(at("Sipariş önerisi"), tab(/^Alış koşulları/)),
    dialogs: [dialog("Yeni alış koşulu")],
  },
  {
    name: "Sipariş",
    open: steps(at("Sipariş önerisi"), tab(/^Siparişler/), row(/Yıldız/)),
  },
  {
    name: "Takılar",
    open: steps(at("Takılar")),
    tabs: ["Vitrinde", "Satıldı", "Eritmeye ayrılan", "Tümü"],
    dialogs: [dialog("Yeni takı")],
  },
  {
    name: "Takı",
    open: steps(at("Takılar"), row(/Alyans/)),
    tabs: ["Özet", "Fotoğraf", "Hareketler"],
  },
  {
    name: "Fiyatlar",
    open: steps(at("Fiyatlar")),
    tabs: ["Günün fiyatı", "İşçilik tablosu"],
    dialogs: [
      {
        name: "Sabitle",
        open: steps(tab(/^Günün fiyatı/), press(/^Sabitle/)),
      },
    ],
  },
  ...panels("Fiyatlar", [["Kurallar"]]),
  {
    name: "Kasa",
    open: { menu: "Kasa" },
    tabs: [
      "Satış",
      "Bugünkü satışlar",
      "Satışlar",
      "Faturalar",
      "Gün sonları",
      "Kasalar",
    ],
  },
  ...panels("Kasa", [["Kurallar"]]),
  {
    name: "Dolu kasa",
    isWritten: true,
    open: steps(at("Kasa"), sell("Çay 1 kg")),
    dialogs: [
      dialog("Ödeme", /^Nakit/),
      dialog("Satır", "Çay 1 kg"),
      dialog("İskonto uygula"),
      dialog("Yeni müşteri"),
    ],
  },
  {
    name: "Satış kaydı",
    open: steps(at("Kasa"), tab(/^Satışlar/), row(/Hasan Çelik/)),
    dialogs: [more("İptal et")],
  },
  {
    name: "İade al",
    view: "return",
    open: steps(at("Kasa"), tab(/^Satışlar/), press("İade al")),
  },
  {
    name: "Gün sonu",
    isWritten: true,
    open: steps(at("Kasa"), press("Gün sonu")),
  },
  {
    name: "Kasalar",
    open: steps(at("Kasa"), tab(/^Kasalar/)),
    dialogs: [
      dialog("Gider yaz"),
      more("Para yatır ya da aktar"),
      more("Yeni kasa ya da banka"),
    ],
  },
  {
    name: "Bir kasa",
    open: steps(at("Kasa"), tab(/^Kasalar/), row(/^Kasa/)),
  },
  { name: "Hurda alım", open: { menu: "Hurda alım" } },
  {
    name: "Tamir ve emanet",
    open: { menu: "Tamir ve emanet" },
    tabs: ["Atölyede", "Hazır", "Teslim edildi", "Tümü"],
  },
  ...panels("Tamir ve emanet", [["Kurallar"]]),
  {
    name: "Yeni tamir",
    view: "new-job",
    open: steps(at("Tamir ve emanet"), press("Yeni kayıt")),
  },
  {
    name: "Tamir",
    // Under every state: "Hazır" moves it out of the first tab.
    open: steps(at("Tamir ve emanet"), tab(/^Tümü/), row(/bilezik/)),
    tabs: ["Özet", "Fotoğraf", "Geçmiş"],
  },
  {
    name: "Hazır tamir",
    open: steps(at("Tamir ve emanet"), tab(/^Hazır/), row(/kolye/)),
    // Given back at last: nobody is written to about it then.
    dialogs: [dialog("Mesaj yaz"), dialog("Teslim et")],
  },
  {
    name: "Reçeteler",
    open: steps(at("Reçeteler")),
    tabs: ["Taslak", "Onaylı", "Reddedilen", "Tümü", "İTS bildirimleri"],
    dialogs: [dialog("Yeni reçete")],
  },
  ...panels("Reçeteler", [["Kurallar"]]),
  {
    name: "Taslak reçete",
    open: steps(at("Reçeteler"), row(/Hasan Çelik/), tab(/^İlaçlar/)),
    tabs: ["İlaçlar", "Bilgiler"],
    dialogs: [
      dialog("İlaç ekle"),
      { name: "Tamamla", open: steps(refillClaim, press("Tamamla")) },
    ],
  },
  {
    name: "Tamamlanan reçete",
    open: steps(at("Reçeteler"), tab(/^Onaylı/), row(/Elif Kara/)),
  },
  {
    name: "Kişiler",
    open: steps(at("Kişiler")),
    tabs: [
      "Müşteriler",
      "Borçlular",
      "Emanet ve borç ilacı olan",
      "Raporu bitecek",
      "Toptancı ve atölye",
      "Tümü",
    ],
    dialogs: [dialog("Yeni kişi", /^Yeni/)],
  },
  {
    name: "Kişi",
    open: steps(
      at("Kişiler"),
      tab(/^Müşteriler/),
      row(/Hasan Çelik/),
      tab(/^Özet/)
    ),
    tabs: [
      "Özet",
      "Hesap dökümü",
      "Satışlar",
      "Faturalar",
      "Reçeteler",
      "Raporlar",
      "Emanet",
    ],
    dialogs: [dialog("Tahsil et"), more("Has hareketi"), more("Birleştir")],
  },
  {
    name: "Kampanyalar",
    open: steps(at("Kampanyalar")),
    tabs: ["Etkin", "Gelecek", "Biten", "Tümü"],
    dialogs: [dialog("Yeni kampanya")],
  },
  {
    name: "Kampanya",
    open: steps(at("Kampanyalar"), row(/3 al 2 öde/)),
  },
  {
    name: "Dönem sonu",
    open: { menu: "Dönem sonu" },
    tabs: ["Açık", "Kontrol edildi", "Faturalandı", "Ödendi"],
  },
  {
    name: "Dönem",
    open: steps(at("Dönem sonu"), rowUnder([/^Açık/, /^Kontrol/], /SGK/)),
  },
  {
    name: "Faturalanan dönem",
    open: steps(at("Dönem sonu"), tab(/^Faturalandı/), row(/SGK/)),
    dialogs: [more("Kesinti yaz"), dialog("Ödeme geldi")],
  },
  { name: "Kurumlar", open: { menu: "Kurumlar" } },
  { name: "Kurum", open: steps(at("Kurumlar"), row(/SGK/)) },
  {
    name: "Buzdolapları",
    open: steps(at("Buzdolapları")),
    tabs: ["Sıcaklık kayıtları", "Buzdolapları"],
    dialogs: [dialog("Sıcaklık gir")],
  },
  {
    name: "Personel",
    open: steps(at("Personel")),
    tabs: ["Çalışan", "Ayrılan", "Tümü"],
    dialogs: [dialog("Yeni personel")],
  },
  ...panels("Personel", [["Kurallar"]]),
  { name: "Raporlar", open: { menu: "Raporlar" } },
  ...REPORTS.map(({ title }) => ({
    name: `Rapor: ${title}`,
    open: steps(at("Raporlar"), press(new RegExp(`^${title}`))),
  })),
  ...SETTINGS.map(section),
];

/**
 * Every screen of the engine. The read-only turn opens no form and no dialog: their ways in are
 * greyed (`__tests__/react/read-only.dom.test.tsx`).
 */
export const screens = ({
  hasDialogs,
}: {
  readonly hasDialogs: boolean;
}): Way[] =>
  SCREENS.filter((screen) => hasDialogs || isOpenToRead(screen)).map(
    ({ isWritten: _written, view: _view, ...route }) =>
      hasDialogs ? route : { ...route, dialogs: [] }
  );
