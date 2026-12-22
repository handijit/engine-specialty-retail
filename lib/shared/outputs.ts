/** The outputs' codes, as a page asks for them (`useEngine().print({ output, record })`). */
const OUTPUT = Object.freeze({
  receivingSlip: "receiving-slip",
  countDifference: "count-diff",
  purchaseOrder: "purchase-order",
  returnList: "return-list",
  saleSlip: "sale-slip",
  buybackSlip: "buyback-slip",
  receipt: "receipt",
  cashClose: "cash-close",
  invoice: "invoice",
  accountStatement: "account-statement",
  reconciliation: "reconciliation",
  repairSlip: "repair-slip",
  claimBack: "claim-back",
  periodSummary: "period-summary",
  depositSlip: "deposit-slip",
  privacyNotice: "privacy-notice",
} as const);

/** Each output's name, on screen and as a file, by the code a page asks for it with. */
const OUTPUT_NAMES: Readonly<Record<string, string>> = Object.freeze({
  [OUTPUT.receivingSlip]: "Mal kabul fişi",
  [OUTPUT.countDifference]: "Sayım fark tutanağı",
  [OUTPUT.purchaseOrder]: "Tedarikçi sipariş listesi",
  [OUTPUT.returnList]: "İade listesi",
  [OUTPUT.saleSlip]: "Satış fişi",
  [OUTPUT.buybackSlip]: "Hurda alım fişi",
  [OUTPUT.receipt]: "Tahsilat makbuzu",
  [OUTPUT.cashClose]: "Gün sonu tutanağı",
  [OUTPUT.invoice]: "Fatura",
  [OUTPUT.accountStatement]: "Hesap dökümü",
  [OUTPUT.reconciliation]: "Mutabakat mektubu",
  [OUTPUT.repairSlip]: "Tamir ve emanet fişi",
  [OUTPUT.claimBack]: "Reçete arkası satış dökümü",
  [OUTPUT.periodSummary]: "Dönem icmali ve teslim tutanağı",
  [OUTPUT.depositSlip]: "Emanet ilaç fişi",
  [OUTPUT.privacyNotice]: "Bilgilendirme metni",
});

export { OUTPUT, OUTPUT_NAMES };
