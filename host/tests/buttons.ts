// The runs of the buttons: every control of every screen, as qa chooses them. The sections of
// Ayarlar stand on one page, so each is pressed within its own card.
const CONTROLS = [
  "button",
  "a[href]",
  '[role="button"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="tab"]',
  'input[type="button"]',
  'input[type="submit"]',
  "summary",
  'input[type="checkbox"]',
  'input[type="radio"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
].join(", ");
/** The sections of Ayarlar with the ids of their cards: all of them stand on one page. */
const SECTIONS: Readonly<Record<string, string>> = {
  Firma: "company",
  "Mesaj metinleri": "messages",
  "Belge serileri": "series",
  "Belge seçenekleri": "documents",
  Cihazlar: "devices",
  Görünüm: "display",
  "İçe ve dışa aktarma": "transfer",
  Yedekleme: "backup",
  "Örnek veri": "sample",
  Lisans: "license",
};
const SETTINGS = "Ayarlar: ";
const GROUP = 5;

type Named = { readonly name: string };
type Pressed<Route extends Named> = {
  readonly routes: Route[];
  readonly buttons: { selector?: string };
};

/** The runs of the buttons: a few screens at a time, then each section of Ayarlar on its own card. */
export const pressedOf = <Route extends Named>(
  all: readonly Route[]
): readonly Pressed<Route>[] => {
  const screens = all.filter(({ name }) => !name.startsWith(SETTINGS));
  return [
    ...Array.from({ length: Math.ceil(screens.length / GROUP) }, (_, at) => ({
      routes: screens.slice(at * GROUP, (at + 1) * GROUP),
      buttons: {},
    })),
    ...all
      .filter(({ name }) => name.startsWith(SETTINGS))
      .map((route) => {
        const id = SECTIONS[route.name.slice(SETTINGS.length)];
        if (id === undefined) throw new Error(`${route.name} is no section`);
        return {
          routes: [route],
          buttons: { selector: `#hd-settings-${id} :is(${CONTROLS})` },
        };
      }),
  ];
};
