import type { HelpArticle } from "@handijitcom/app-kit/react";
import { omit } from "@handijitcom/engine-specialty-retail";
import type {
  MenuItemId,
  RetailProgramDefinition,
} from "@handijitcom/engine-specialty-retail";

import { MENU } from "./menu";
import type { Route } from "./routes";

type Article = HelpArticle<Route> & {
  /** The sidebar item its screens are under; none for what every program has. */
  readonly item?: MenuItemId;
};

/** Every article, naming the sidebar's items in the program's words. */
const articles = (menu: (item: MenuItemId) => string): readonly Article[] => [
  {
    id: "sale",
    item: "till",
    title: "Satış yapmak",
    summary:
      "Ürünleri okutun; ödemeyi F8 ile nakit, F9 ile kredi kartıyla alın.",
    body: (
      <p>
        Okuyucu {menu("till")} sayfasında her yerde çalışır; ürünü adıyla da
        arayabilirsiniz. Satıra basınca miktarı, fiyatı ve iskontoyu
        değiştirirsiniz. Ödeme penceresinde Ödeme ekle ile tutarı ikiye bölün.
        Müşteri bekleyecekse Beklet&apos;e basın; satış Bekleyenler&apos;de
        durur.
      </p>
    ),
    keywords: ["kasa", "nakit", "kart", "bölünmüş ödeme", "beklet"],
    screens: ["till"],
    route: { view: "till" },
  },
  {
    id: "return",
    item: "till",
    title: "İade almak, ürünü değiştirmek",
    summary: "Fişteki numarayı yazın ya da ürünün barkodunu okutun.",
    body: (
      <p>
        {menu("till")} &gt; Satışlar&apos;da İade al&apos;a basın, satışı bulun,
        geri gelen miktarı yazın. Neden yazmak isteğe bağlıdır. Parayı ödendiği
        gibi geri verebilir ya da Değişim ile yeni satışa sayabilirsiniz.
        Bugünkü yanlış satışı satışın sayfasında İptal et ile geri alın.
      </p>
    ),
    keywords: ["iade", "değişim", "iptal", "geri ödeme"],
    screens: ["till", "sale", "return"],
    route: { view: "return" },
  },
  {
    id: "invoice",
    item: "till",
    title: "Fatura kesmek",
    summary:
      "Satışın sayfasında Fatura hazırla, sonra Faturayı kes; e-belgeyi dosya olarak kaydedin.",
    body: (
      <p>
        Fatura, satıştaki müşteriye kesilir; başkasına da kesebilirsiniz. Yanlış
        kesilen faturayı kendi sayfasında Faturayı iptal et ile iptal edin:
        satış ve ödeme değişmez, fatura yeniden kesilir. Program faturayı
        kendisi göndermez: dosyasını kaydedip e-Fatura ya da e-Arşiv portalına
        yükleyin, aldığınız numarayı faturaya yazın.
      </p>
    ),
    keywords: ["e-fatura", "e-arşiv", "xml", "portal"],
    screens: ["sale", "invoice"],
    route: { view: "till", tab: "invoices" },
  },
  {
    id: "day-end",
    item: "till",
    title: "Gün sonu yapmak",
    summary: "Kasadaki parayı sayın, yazarkasanın Z toplamını yazın.",
    body: (
      <p>
        {menu("till")} &gt; Gün sonu&apos;nda sayılanla olması gereken
        karşılaştırılır; fark varsa nedenini yazın. İadeler Z toplamına girmez.
        Kapanan gün değişmez, sonraki satış yeni günü açar. Tutanağı Gün sonları
        sekmesinden yeniden yazdırabilirsiniz.
      </p>
    ),
    keywords: ["kasa sayımı", "z raporu", "fark", "tutanak"],
    screens: ["till", "day-end"],
    route: { view: "day-end" },
  },
  {
    id: "debt",
    item: "people",
    title: "Veresiye ve tahsilat",
    summary: "Müşteriyi seçip F10; borcunu kişinin sayfasında tahsil edin.",
    body: (
      <p>
        {menu("people")} &gt; Borçlular&apos;da kimin ne kadar borcu olduğunu
        görün, sayfasında Tahsil et&apos;e basın. Defterdeki eski borcu kişinin
        bilgilerine Önceki borcu olarak yazın. Hesap dökümünü ya da Hesabı
        onaylatma yazısını aynı sayfadan yazdırabilirsiniz.
      </p>
    ),
    keywords: ["borç", "veresiye", "tahsilat", "hesap dökümü", "mutabakat"],
    screens: ["people", "person", "till"],
    route: { view: "people" },
  },
  {
    id: "campaign",
    item: "campaigns",
    title: "Kampanya açmak",
    summary:
      "Yüzde, sabit fiyat, 3 al 2 öde: indirim kasada kendiliğinden düşer.",
    body: (
      <p>
        {menu("campaigns")} &gt; Yeni kampanya ile ürünleri ya da grupları,
        günleri ve saatleri seçin. Kampanyanın sayfasında ne kadar indirim
        verdiğini ve ne kadar satış getirdiğini görürsünüz.
      </p>
    ),
    keywords: ["indirim", "3 al 2 öde", "promosyon"],
    screens: ["campaigns", "campaign"],
    route: { view: "campaigns" },
  },
  {
    id: "gold-prices",
    item: "prices",
    title: "Günün fiyatını girmek",
    summary: "Önceki günü kopyalayın, değişenleri yazın, kaydedin.",
    body: (
      <p>
        Takının satış fiyatı günün has fiyatından, ayarından ve işçiliğinden
        hesaplanır. Fiyatı gün içinde yeniden yazabilirsiniz; yapılan satışlar
        değişmez. İşçilik tablosu her ayar için milyemi ve en azını tutar.
      </p>
    ),
    keywords: ["has", "altın", "döviz", "işçilik", "milyem"],
    screens: ["prices"],
    route: { view: "prices" },
  },
  {
    id: "unit",
    item: "units",
    title: "Takı eklemek ve etiketlemek",
    summary: "Her parça gramıyla kaydedilir, kodu etiketinde yazar.",
    body: (
      <p>
        Mal kabulde parçaları tek tek tartın; program her birine kod verir.
        Parçanın sayfasında fotoğrafını ekleyin, Etiket bas ile etiketini alın.
        Satışta etiketi okutmak yeter.
      </p>
    ),
    keywords: ["takı", "gram", "etiket", "ayar"],
    screens: ["units", "unit"],
    route: { view: "units" },
  },
  {
    id: "buyback",
    item: "buyback",
    title: "Hurda ve sarrafiye almak",
    summary: "Tek ekranda tartın, değerini görün, ödeyin.",
    body: (
      <p>
        {menu("buyback")}&apos;da altını tartın ya da gramını yazın; değer günün
        alış fiyatından gelir. Müşteri seçmek zorunlu değildir. Ödemeye
        geç&apos;e basınca tutar kimlik eşiğini aşıyorsa program kimlik
        bilgisini sorar. Fiş, gider pusulasının yerine geçmez.
      </p>
    ),
    keywords: ["hurda", "bozdurma", "kimlik", "çeyrek"],
    screens: ["buyback"],
    route: { view: "buyback" },
  },
  {
    id: "repair",
    item: "repairs",
    title: "Tamir ve emanet almak",
    summary: "Ürünü tartın, işi yazın, fişini verin.",
    body: (
      <p>
        {menu("repairs")} &gt; Yeni kayıt ile kişiyi, ürünü, istenen işi ve
        gramı yazın; ücret ve atölye alttaki kapalı bölümdedir. Atölyeden
        dönünce yeniden tartın: fark tartı payını aşarsa program uyarır. Müşteri
        gelince Teslim et ile ücreti alın. Haber verecekseniz önce Hazır&apos;a
        basın, sonra Mesaj yaz&apos;a.
      </p>
    ),
    keywords: ["tamir", "atölye", "gram farkı", "teslim"],
    screens: ["jobs", "job", "new-job"],
    route: { view: "jobs" },
  },
  {
    id: "claim",
    item: "claims",
    title: "Reçete karşılamak",
    summary: "Hastayı seçin, kutuları okutun, takip no ve payları yazın.",
    body: (
      <p>
        {menu("claims")} &gt; Yeni reçete&apos;de hastayı seçip karekodları
        okutun. Program MEDULA&apos;ya bağlanmaz: orada aldığınız takip
        numarasını, hasta ve kurum payını Tamamla penceresine yazın. Hastadan
        alınan tutar kasaya, kurum payı dönem sonuna gider.
      </p>
    ),
    keywords: ["medula", "karekod", "takip no", "provizyon"],
    screens: ["claims", "claim"],
    route: { view: "claims" },
  },
  {
    id: "notices",
    item: "claims",
    title: "İTS bildirimleri",
    summary: "Bekleyenleri İTS'de bildirin, burada yapıldı diye işaretleyin.",
    body: (
      <p>
        Satılan, alınan ve iade edilen her kutu {menu("claims")} &gt; İTS
        bildirimleri&apos;nde bekler. Program bildirimi kendisi yapmaz; listeyi
        dosyaya alıp İTS&apos;ye yükleyebilirsiniz.
      </p>
    ),
    keywords: ["its", "karekod", "bildirim"],
    screens: ["claims"],
    route: { view: "claims", tab: "notices" },
  },
  {
    id: "period",
    item: "periods",
    title: "Dönem sonu yapmak",
    summary: "Kontrol edin, sonlandırma numarasını yazın, faturayı kesin.",
    body: (
      <p>
        {menu("periods")}&apos;nda dönemi açın: eksik reçeteler Düzeltilecekler
        altındadır. Sonlandırdıktan sonra kurum faturasını ve icmali yazdırın.
        İptal ettiğiniz faturayı dönemin sayfasından yeniden kesin. Para gelince
        Ödeme geldi&apos;ye, eksik geldiyse Kesinti yaz&apos;a basın.
      </p>
    ),
    keywords: ["icmal", "kurum faturası", "kesinti", "sgk"],
    screens: ["periods", "period", "institutions", "institution"],
    route: { view: "periods" },
  },
  {
    id: "cooler",
    item: "coolers",
    title: "Buzdolabı sıcaklığını yazmak",
    summary: "Her gün Sıcaklık gir; sınır dışıysa ne yaptığınızı yazın.",
    body: (
      <p>
        Kayıtlar sonradan değişmez. Dolapların adını ve sınırlarını Buzdolapları
        sekmesinde belirlersiniz; çizelgeyi Raporlar&apos;dan yazdırabilirsiniz.
      </p>
    ),
    keywords: ["sıcaklık", "soğuk zincir", "dolap"],
    screens: ["coolers"],
    route: { view: "coolers" },
  },
  {
    id: "limits",
    item: "staff",
    title: "İskonto sınırları",
    summary: "Sınırı aşan iskontoda program neden sorar.",
    body: (
      <p>
        Herkes için sınırı {menu("staff")} &gt; Kurallar&apos;da, bir
        kişininkini kendi kaydında yazın. Aşılan iskontolar Raporlar &gt;
        İskontolar ve sınır aşımları&apos;nda görünür.
      </p>
    ),
    keywords: ["iskonto", "indirim", "sınır", "kasiyer"],
    screens: ["staff"],
    route: { view: "staff" },
  },
  {
    id: "new-product",
    item: "products",
    title: "Ürün eklemek",
    summary: "Barkodu okutun, adını ve fiyatını yazın.",
    body: (
      <p>
        Kayıtlı olmayan bir barkodu okutunca program ürünü eklemeyi önerir. Koli
        barkodunu ürünün sayfasında Yeni barkod ile yazın: koli okutulunca
        içindeki kadar sayılır.
      </p>
    ),
    keywords: ["ürün", "barkod", "koli"],
    screens: ["products", "product", "new-product"],
    route: { view: "new-product" },
  },
  {
    id: "bulk-prices",
    item: "products",
    title: "Fiyatları toplu değiştirmek",
    summary: "Bir gruba yüzde ya da tutar ekleyin; önce sonucu görün.",
    body: (
      <p>
        {menu("products")} sayfasında Diğer işlemler &gt; Toplu fiyat değiştir
        ile grubu ve oranı seçin. Fiyatı değişen ürünlerin etiketi sıraya girer.
        Ürün çoksa ne kadarının bittiği görünür; bu sırada başka ekranda
        çalışabilirsiniz. Yanlış olduysa çıkan mesajdaki Geri al ile dönersiniz.
      </p>
    ),
    keywords: ["zam", "yüzde", "geri al", "fiyat"],
    screens: ["products", "bulk-prices"],
    route: { view: "bulk-prices" },
  },
  {
    id: "labels",
    item: "products",
    title: "Etiket basmak",
    summary: "Fiyatı değişen ürünlerin etiketi kendiliğinden sıraya girer.",
    body: (
      <p>
        {menu("products")} &gt; Etiket bekleyen sekmesinde hepsini birden basın.
        Ayarlar &gt; Cihazlar&apos;da etiket yazıcısı seçiliyse etiketler
        sorulmadan çıkar.
      </p>
    ),
    keywords: ["raf", "yazıcı", "etiket"],
    screens: ["products", "product"],
    route: { view: "products", tab: "labels" },
  },
  {
    id: "expiry",
    item: "products",
    title: "Son tarihi yaklaşan ürünler",
    summary: "İndirim yapın, fire yazın ya da iade listesine ekleyin.",
    body: (
      <p>
        {menu("products")} &gt; Miadı yaklaşan sekmesinde lotları seçin. İndirim
        yapınca üstünde yeni barkodu olan indirim etiketi basılır; o barkod
        okutulunca indirimli fiyat gelir.
      </p>
    ),
    keywords: ["miat", "skt", "son kullanma", "indirim"],
    screens: ["products", "return-lists", "return-list"],
    route: { view: "products", tab: "expiring" },
  },
  {
    id: "receiving",
    item: "receiving",
    title: "Mal kabul yapmak",
    summary: "Faturayı seçin, gelenleri okutun, farkı görün, kesinleştirin.",
    body: (
      <p>
        E-fatura dosyasını ya da Excel listesini seçebilir, belgesiz de
        başlayabilirsiniz. Stoğa okuttuğunuz miktar girer. Faturadaki bir ürün
        tanınmazsa bir kez seçmeniz yeter; program hatırlar.
      </p>
    ),
    keywords: ["irsaliye", "fatura", "stok girişi", "xml"],
    screens: ["receivings", "receiving", "new-receiving"],
    route: { view: "new-receiving" },
  },
  {
    id: "count",
    item: "products",
    title: "Sayım yapmak",
    summary: "Bir rafı, grubu ya da bütün dükkânı okutarak sayın.",
    body: (
      <p>
        Sayarken satış sürebilir; program aradaki hareketleri de sayar. Fark
        ekranında eksik ve fazlayı görün, onaylayınca stok düzelir.
      </p>
    ),
    keywords: ["stok", "envanter", "fark"],
    screens: ["counts", "count", "new-count"],
    route: { view: "counts" },
  },
  {
    id: "replenish",
    item: "replenish",
    title: "Sipariş vermek",
    summary: "Biten ürünleri tedarikçisine göre görün, siparişi oluşturun.",
    body: (
      <p>
        Öneri kritik seviyeye ya da satış hızına göre hazırlanır; miktarı ve
        fiyatı tabloda düzeltebilirsiniz. Program siparişi kendisi göndermez:
        yazdırın ya da dosyasını kaydedip gönderin.
      </p>
    ),
    keywords: ["kritik stok", "tedarikçi", "alış"],
    screens: ["replenish", "order"],
    route: { view: "replenish" },
  },
  {
    id: "devices",
    title: "Barkod okuyucu ve yazıcı",
    summary: "Ayarlar > Cihazlar: okuyucuyu deneyin, yazıcıyı seçin.",
    body: (
      <p>
        Okuyucu yanlış ya da eksik okuyorsa Okuyucuyu dene ile bir ürün okutun;
        program neyin yanlış olduğunu söyler.
      </p>
    ),
    keywords: ["okuyucu", "çekmece", "yazıcı"],
    screens: ["settings"],
    route: { view: "settings", section: "devices" },
  },
  {
    id: "document-choices",
    title: "Belgede ne görüneceğini seçmek",
    summary:
      "Ayarlar > Belge seçenekleri: logo, telefon, imza yeri ve alt not.",
    body: (
      <p>
        Seçtikleriniz bundan sonra kesilen belgelerde geçerlidir; kesilmiş belge
        olduğu gibi kalır. Müşterinin imzaladığı fişte ve bilgilendirme
        yazısında imza yeri hep basılır; faturada KDV hep yazar.
      </p>
    ),
    keywords: ["logo", "imza", "kaşe", "not", "belge", "telefon"],
    screens: ["settings"],
    route: { view: "settings", section: "documents" },
  },
  {
    id: "backup",
    title: "Yedek almak ve geri yüklemek",
    summary: "Ayarlar > Yedekleme: otomatik yedek, şimdi yedek al, geri yükle.",
    body: (
      <p>
        Program her gün bir kez ve kapanırken yedek alır. Ayarlar &gt;
        Yedekleme&apos;den hemen yedek alabilir, bir USB belleği ikinci klasör
        seçebilir ve eski bir yedeği geri yükleyebilirsiniz.
      </p>
    ),
    keywords: ["yedek", "geri yükle", "usb"],
    screens: ["settings"],
    route: { view: "settings", section: "backup" },
  },
];

/** The help panel's articles (TASARIM section 11): one per main task the program has. */
const helpOf = ({
  menu,
  term,
}: Pick<
  RetailProgramDefinition,
  "menu" | "term"
>): readonly HelpArticle<Route>[] =>
  articles((item) => term(MENU[item].term))
    .filter(({ item }) => item === undefined || menu.includes(item))
    .map((article) => omit(article, "item"));

export { helpOf };
