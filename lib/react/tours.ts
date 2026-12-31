import { tourTargets } from "@handijitcom/app-kit/react";
import type { GuidedTour } from "@handijitcom/app-kit/react";
import type {
  MenuItemId,
  RetailProgramDefinition,
} from "@handijitcom/engine-specialty-retail";

import { MENU, SETTINGS_ITEM } from "./menu";
import type { Route } from "./routes";

const { action, listRow, nextStep, tab } = tourTargets;
const SCAN_BOX = '[data-testid="register"] .hd-sales__scan';

type Tour = GuidedTour<Route>;
type Program = Pick<RetailProgramDefinition, "isModuleOn" | "menu" | "term">;

/** What the general tour says of each menu item; an item without its words does not compile. */
const STOPS: Readonly<Record<MenuItemId, string>> = {
  today:
    "Bugün yapılacaklar ve dikkat isteyenler burada toplanır. Bir kutuya tıklayınca listesi açılır.",
  till: "Satış, iade, fatura ve gün sonu bu sayfadadır. Ürünü okutun ya da adını yazın.",
  claims:
    "Reçeteyi burada karşılarsınız. Yapılmayı bekleyen İTS bildirimleri de buradadır.",
  buyback:
    "Müşterinin getirdiği hurdayı ve sarrafiyeyi burada tartıp alırsınız. Değeri günün alış fiyatından hesaplanır.",
  products:
    "Ürünler, stokları ve basılmayı bekleyen etiketler buradadır. Sayımı da buradan başlatırsınız.",
  receiving:
    "Tedarikçiden gelen malı buradan alırsınız. Stok ve tedarikçiye borcunuz birlikte yazılır.",
  replenish:
    "Azalan ürünler tedarikçisine göre burada önerilir. Miktarları düzeltip siparişi buradan oluşturursunuz.",
  prices:
    "Güne fiyatları girerek başlayın. Satış ve hurda alımı bu fiyatlarla hesaplanır.",
  units:
    "Her parça kendi koduyla ve gramıyla durur. Satılan parça listeden kendiliğinden düşer.",
  repairs:
    "Tamire ya da emanete bırakılan ürünler, teslim günüyle burada durur.",
  people:
    "Müşterilerin borcu, ödemeleri ve geçmiş satışları kendi sayfasındadır.",
  campaigns:
    "İndirimi, koşulunu ve tarihlerini burada yazarsınız. Günü gelince kasa indirimi kendiliğinden uygular.",
  periods:
    "Ay bitince reçeteleri kontrol eder, kurum faturasını buradan kesersiniz.",
  institutions:
    "Reçete faturası kestiğiniz kurumlar ve onlardan alacağınız buradadır.",
  coolers:
    "Buzdolaplarının sıcaklığını buraya yazarsınız. Sınırın dışındaki ölçümde ne yaptığınız da sorulur.",
  staff:
    "Çalışanlarınız ve her birinin yapabileceği en yüksek iskonto buradadır.",
  reports:
    "Ciro, kâr, stok ve borç raporları buradadır. Hepsini yazdırabilir ya da Excel'e aktarabilirsiniz.",
};

/** Every item of the program's menu in its own order, then the two that stand under it. */
const generalTour = ({ menu, term }: Program): Tour => ({
  id: "general",
  title: "Programı tanıyın",
  summary: "Sol menünün her bölümü, baştan sona.",
  steps: [
    ...menu.map((item) => {
      const title = term(MENU[item].term);
      return {
        id: item,
        target: tourTargets.menu(title),
        title,
        content: STOPS[item],
        // Beside the menu, not over it.
        placement: "right" as const,
        route: MENU[item].route,
      };
    }),
    {
      id: SETTINGS_ITEM.id,
      target: tourTargets.menu("Ayarlar"),
      title: "Ayarlar",
      content:
        "Firma bilgileriniz, yazıcı ve öteki cihazlar, dosyadan aktarma, yedekleme ve lisans buradadır.",
      placement: "right",
      route: SETTINGS_ITEM.route,
    },
    {
      id: "help",
      target: tourTargets.menu("Yardım"),
      title: "Yardım",
      content:
        "Takıldığınızda buraya ya da F1'e basın. Açık sayfanın konusu önce gelir; bu turlar da oradadır.",
      placement: "right",
      route: { view: "today" },
    },
  ],
});

/**
 * The tours of the tasks, each with the module its screens belong to. A step names its page's
 * tab: a page open behind comes back on the tab it was left on.
 */
const taskTours = (
  title: (item: MenuItemId) => string
): readonly (Tour & { readonly module: string })[] => [
  {
    id: "sale",
    module: "pos",
    title: "Satış yapın",
    summary: "Okutun, ödemeyi alın, fişi basın.",
    steps: [
      {
        id: "scan",
        target: SCAN_BOX,
        title: "Ürünleri okutun",
        content:
          "Barkodu okutun ya da ürünün adını yazıp Enter'a basın. Satırı açınca miktarı, fiyatı ve iskontoyu değiştirirsiniz.",
        route: { view: "till", tab: "register" },
      },
      {
        id: "pay",
        target: '[data-testid="register"]',
        title: "Ödemeyi alın",
        content:
          "Nakit için F8'e, kredi kartı için F9'a basın. Ödeme ikiye bölünecekse ödeme penceresinde Ödeme ekle'yi kullanın.",
        route: { view: "till", tab: "register" },
      },
      {
        id: "print",
        target: tab("Satışlar"),
        title: "Fişi sonra da basabilirsiniz",
        content:
          "Satış bitince Fişi yazdır düğmesi çıkar. Eski bir satışın fişi, iadesi ve iptali o satışın sayfasındadır.",
        route: { view: "till", tab: "sales" },
      },
    ],
  },
  {
    id: "credit",
    module: "party",
    title: "Veresiye yazın, borcu tahsil edin",
    summary: "Müşteriyi seçin, F10 ile veresiye yazın.",
    steps: [
      {
        id: "write",
        target: '[data-testid="register"]',
        title: "Veresiye yazın",
        content:
          "Ürünleri okutun, müşteriyi seçin ve F10'a basın. Müşteri yeniyse Yeni müşteri ile oradan eklersiniz.",
        route: { view: "till", tab: "register" },
      },
      {
        id: "debtors",
        target: tab("Borçlular"),
        title: "Borcu olanlar",
        content: `Kimin ne kadar borcu olduğu ${title("people")} sayfasındaki bu sekmededir.`,
        route: { view: "people", tab: "debtors" },
      },
      {
        id: "collect",
        target: nextStep,
        title: "Borcu tahsil edin",
        content:
          "Müşterinin sayfasında Tahsil et'e basın. Tutarı yazınca borcundan düşer, makbuzunu basabilirsiniz.",
        route: { view: "people", tab: "debtors" },
        open: listRow,
      },
    ],
  },
  {
    id: "receiving",
    module: "purchase",
    title: "Gelen malı kabul edin",
    summary: "Faturayı seçin, ürünleri okutun, etiketlerini basın.",
    steps: [
      {
        id: "start",
        target: action("Mal kabul başlat"),
        title: "Mal kabulü başlatın",
        content:
          "Tedarikçiyi seçin. e-Fatura dosyasını verirseniz ürünler ve fiyatlar kendiliğinden gelir; elle de yazabilirsiniz.",
        route: { view: "receivings", tab: "draft" },
      },
      {
        id: "count",
        target: tab("Kesinleşen"),
        title: "Okutup kesinleştirin",
        content:
          "Gelen ürünleri okutun; eksik ve fazla olan satırda yazar. Kesinleştir'e basınca stok artar ve borcunuz yazılır.",
        route: { view: "receivings", tab: "final" },
      },
      {
        id: "labels",
        target: tab("Etiket bekleyen"),
        title: "Etiketleri basın",
        content:
          "Yeni gelen ve fiyatı değişen ürünlerin etiketi burada bekler. Hepsini birden basabilirsiniz.",
        route: { view: "products", tab: "labels" },
      },
    ],
  },
  {
    id: "expiry",
    module: "expiry",
    title: "Miadı yaklaşana indirim yapın",
    summary: "Ürünü seçin, indirimi yazın, etiketini basın.",
    steps: [
      {
        id: "list",
        target: tab("Miadı yaklaşan"),
        title: "Miadı yaklaşanlar",
        content:
          "Son tarihi en yakın olan üstte durur. Son günü geçen ürün kasada satılmaz.",
        route: { view: "products", tab: "expiring" },
      },
      {
        id: "discount",
        target: listRow,
        title: "İndirimi uygulayın",
        content:
          "Ürünleri işaretleyin, indirimi yazın ve etiketini basın. İndirimli etiket okutulunca kasa o fiyatı kullanır.",
        route: { view: "products", tab: "expiring" },
      },
    ],
  },
  {
    id: "order",
    module: "replenish",
    title: "Tedarikçiye sipariş verin",
    summary: "Eksilenlerin önerisinden siparişi oluşturun.",
    steps: [
      {
        id: "create",
        target: action("Siparişi oluştur"),
        title: "Öneriden sipariş oluşturun",
        content:
          "Azalan ürünler tedarikçisine göre ayrılmış gelir. Miktarları değiştirebilirsiniz; her tedarikçiye ayrı sipariş açılır.",
        route: { view: "replenish", tab: "suggestion" },
      },
      {
        id: "orders",
        target: tab("Siparişler"),
        title: "Siparişi verin",
        content:
          "Siparişi açıp Siparişi ver'e basın, sonra yazdırın ya da dosyaya kaydedin. Mal gelince kabulü oradan başlatırsınız.",
        route: { view: "replenish", tab: "orders" },
      },
    ],
  },
  {
    id: "day-end",
    module: "treasury",
    title: "Gün sonunu yapın",
    summary: "Kasayı sayın, farkı görün, tutanağı basın.",
    steps: [
      {
        id: "count",
        target: action("Gün sonu yap"),
        title: "Kasayı sayın",
        content:
          "Kasadaki tutarı ve Z raporunu yazın. İsterseniz Adetler'e basıp her paradan kaç tane olduğunu yazın, toplamı program bulur. Olması gereken tutar yanında yazar.",
        route: { view: "till", tab: "day-ends" },
      },
      {
        id: "report",
        target: listRow,
        title: "Tutanağı basın",
        content:
          "Fark varsa nedenini yazıp günü kapatın. Biten günlerin tutanağı satırına tıklayınca açılır.",
        route: { view: "till", tab: "day-ends" },
      },
    ],
  },
  {
    id: "invoice",
    module: "documents",
    title: "Satıştan fatura kesin",
    summary: "Biten satışı açın, faturasını kesin, dosyasını kaydedin.",
    steps: [
      {
        id: "sale",
        target: nextStep,
        title: "Satışın faturasını kesin",
        content:
          "Satışı açıp Fatura hazırla'ya basın. Fatura satıştaki müşteriye kesilir; müşteri yoksa önce onu seçersiniz.",
        route: { view: "till", tab: "sales" },
        open: listRow,
      },
      {
        id: "file",
        target: tab("Faturalar"),
        title: "e-Fatura dosyasını kaydedin",
        content:
          "Kesilen faturalar bu sekmededir. Faturayı açıp e-Fatura dosyasını kaydeder, kullandığınız portala yüklersiniz.",
        route: { view: "till", tab: "invoices" },
      },
    ],
  },
];

/**
 * The program's guided tours (TASARIM section 11): the general one first, since the first start
 * offers it, then one for each main task of its modules, then the program's own.
 */
const toursOf = (program: Program, own: readonly Tour[]): readonly Tour[] => [
  generalTour(program),
  ...taskTours((item) => program.term(MENU[item].term))
    .filter(({ module }) => program.isModuleOn(module))
    .map(({ id, steps, summary, title }) => ({
      id,
      title,
      steps,
      ...(summary === undefined ? {} : { summary }),
    })),
  ...own,
];

export { toursOf };
