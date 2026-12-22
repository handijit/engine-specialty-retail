/** The outputs' codes, as a page asks for them (`useEngine().print({ output, record })`). */
const OUTPUT = Object.freeze({
  receivingSlip: "receiving-slip",
  countDifference: "count-diff",
  purchaseOrder: "purchase-order",
  returnList: "return-list",
} as const);

/** Each output's name, on screen and as a file, by the code a page asks for it with. */
const OUTPUT_NAMES: Readonly<Record<string, string>> = Object.freeze({
  [OUTPUT.receivingSlip]: "Mal kabul fişi",
  [OUTPUT.countDifference]: "Sayım fark tutanağı",
  [OUTPUT.purchaseOrder]: "Tedarikçi sipariş listesi",
  [OUTPUT.returnList]: "İade listesi",
});

export { OUTPUT, OUTPUT_NAMES };
