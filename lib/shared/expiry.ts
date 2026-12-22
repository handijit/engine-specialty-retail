/**
 * Which day a dated product's package has on it. A food past its "son tüketim tarihi" is unsafe
 * and may not be given to anyone, not even free (5996 md. 21, Gıda Etiketleme Yön. md. 27); past
 * its "tavsiye edilen tüketim tarihi" it may, and the cashier is told.
 */
const EXPIRY_KIND_OPTIONS = Object.freeze([
  { value: "use_by", label: "Son tüketim tarihi" },
  { value: "best_before", label: "Tavsiye edilen tüketim tarihi" },
] as const);

/**
 * The day's own name on the package; a box with a data matrix is a medicine, whose day is this. A
 * card that does not say yet which day it is gets no guess.
 */
const expiryName = ({
  expiryKind,
  isBox,
}: {
  readonly expiryKind: string | null;
  readonly isBox: boolean;
}): string =>
  isBox
    ? "Son kullanma tarihi"
    : (EXPIRY_KIND_OPTIONS.find(({ value }) => value === expiryKind)?.label ??
      "Ambalajdaki tarih");

export { EXPIRY_KIND_OPTIONS, expiryName };
