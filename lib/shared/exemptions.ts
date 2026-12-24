import { TAX_EXEMPTION_REASONS } from "@handijitcom/tr-codes";

/**
 * The reasons a shop meets (YASAL.md), in its own words and first in the list: bullion, scrap and
 * currency (17/4-g), printed books (13/n) and what no exemption covers.
 */
const OFTEN: Readonly<Record<string, string>> = {
  "230": "Külçe altın, külçe gümüş ve kıymetli taş (17/4-g)",
  "231": "Metal, plastik, lastik, kauçuk, kâğıt ve cam hurdası (17/4-g)",
  "232": "Döviz, para, damga pulu ve değerli kâğıt (17/4-g)",
  "335": "Basılı kitap ve süreli yayın (13/n)",
  "351": "İstisna kapsamında olmayan KDV'siz satış",
};
const isOften = (code: string): boolean => Object.hasOwn(OFTEN, code);

/**
 * Why a product is sold without VAT: the partial and the full exemptions of GİB's code list in
 * force, the rest of them in its words.
 */
const NO_VAT_REASONS: readonly {
  readonly value: string;
  readonly label: string;
}[] = Object.freeze(
  TAX_EXEMPTION_REASONS.filter(
    ({ group, validTo }) =>
      validTo === null && (group === "partial" || group === "full")
  )
    .map(({ code, name }) => ({
      value: code,
      label: `${code} · ${OFTEN[code] ?? name}`,
    }))
    .sort(
      (one, other) => Number(isOften(other.value)) - Number(isOften(one.value))
    )
);

export { NO_VAT_REASONS };
