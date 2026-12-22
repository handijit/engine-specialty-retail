import type { HelpArticle } from "@handijitcom/app-kit/react";

import type { Route } from "./routes";

/** The help panel's articles (TASARIM section 11): one per main task, the open screen's first. */
const HELP: readonly HelpArticle<Route>[] = [
  {
    id: "new-product",
    title: "Ürün eklemek",
    summary: "Barkodu okutun, adını ve fiyatını yazın.",
    body: (
      <p>
        Kayıtlı olmayan bir barkodu okutunca program ürünü eklemeyi önerir. Koli
        barkodunu ürünün sayfasında Barkod ekle ile yazın: koli okutulunca
        içindeki kadar sayılır.
      </p>
    ),
    keywords: ["ürün", "barkod", "koli"],
    screens: ["products", "product", "new-product"],
    route: { view: "new-product" },
  },
  {
    id: "bulk-prices",
    title: "Fiyatları toplu değiştirmek",
    summary: "Bir gruba yüzde ya da tutar ekleyin; önce sonucu görün.",
    body: (
      <p>
        Ürünler sayfasında Diğer işlemler &gt; Toplu fiyat değiştir ile grubu ve
        oranı seçin. Fiyatı değişen ürünlerin etiketi sıraya girer. Yanlış
        olduysa çıkan mesajdaki Geri al ile dönersiniz.
      </p>
    ),
    keywords: ["zam", "yüzde", "geri al", "fiyat"],
    screens: ["products", "bulk-prices"],
    route: { view: "bulk-prices" },
  },
  {
    id: "labels",
    title: "Etiket basmak",
    summary: "Fiyatı değişen ürünlerin etiketi kendiliğinden sıraya girer.",
    body: (
      <p>
        Ürünler &gt; Etiket bekleyen sekmesinde hepsini birden basın. Ayarlar
        &gt; Cihazlar&apos;da etiket yazıcısı seçiliyse etiketler sorulmadan
        çıkar.
      </p>
    ),
    keywords: ["raf", "yazıcı", "etiket"],
    screens: ["products", "product"],
    route: { view: "products", tab: "labels" },
  },
  {
    id: "expiry",
    title: "Son tarihi yaklaşan ürünler",
    summary: "İndirim yapın, fire yazın ya da iade listesine ekleyin.",
    body: (
      <p>
        Ürünler &gt; Miadı yaklaşan sekmesinde lotları seçin. İndirim yapınca
        üstünde yeni barkodu olan indirim etiketi basılır; o barkod okutulunca
        indirimli fiyat gelir.
      </p>
    ),
    keywords: ["miat", "skt", "son kullanma", "indirim"],
    screens: ["products", "return-lists", "return-list"],
    route: { view: "products", tab: "expiring" },
  },
  {
    id: "receiving",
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
    title: "Sayım yapmak",
    summary: "Bir rafı, grubu ya da bütün dükkânı okutarak sayın.",
    body: (
      <p>
        Sayarken satış sürebilir; program aradaki hareketleri hesaba katar. Fark
        ekranında eksik ve fazlayı görün, onaylayınca stok düzelir.
      </p>
    ),
    keywords: ["stok", "envanter", "fark"],
    screens: ["counts", "count", "new-count"],
    route: { view: "counts" },
  },
  {
    id: "replenish",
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

export { HELP };
