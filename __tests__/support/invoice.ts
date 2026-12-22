type InvoiceLine = {
  readonly name: string;
  readonly quantity: number;
  readonly price: number;
  readonly vat?: number;
  readonly code?: string;
  readonly gtin?: string;
  readonly discount?: number;
  /** ÖTV of list (IV), a percentage of the line; VAT is taken on it too. */
  readonly otv?: number;
  /** What VAT is taken on when that is not the whole line (gold less its bullion), in lira. */
  readonly special?: number;
};

const kurus = (value: number): string => value.toFixed(2);

/** A supplier's e-invoice as it arrives (UBL-TR), with what the engine reads of it. */
const invoiceXml = (
  lines: readonly InvoiceLine[],
  {
    currency = "TRY",
    number = "ABC2026000000001",
    supplier = "Yıldız Toptan",
    taxNumber = "1234567890",
  } = {}
): string => {
  const amounts = lines.map(({ discount = 0, price, quantity }) =>
    Number(kurus(quantity * price - discount))
  );
  const base = amounts.reduce((sum, each) => sum + each, 0);
  const vat = lines.reduce(
    (sum, line, index) =>
      sum + ((amounts[index] as number) * (line.vat ?? 20)) / 100,
    0
  );
  const rows = lines.map(
    (
      {
        code,
        discount = 0,
        gtin,
        name,
        otv = 0,
        price,
        quantity,
        special: vatBase,
        vat: rate = 20,
      },
      at
    ) => {
      const amount = amounts[at] as number;
      const special = Number(kurus((amount * otv) / 100));
      const subtotal = (code: string, base: number, percent: number): string =>
        `<cac:TaxSubtotal><cbc:TaxableAmount currencyID="TRY">${kurus(base)}</cbc:TaxableAmount><cbc:TaxAmount currencyID="TRY">${kurus((base * percent) / 100)}</cbc:TaxAmount><cbc:Percent>${String(percent)}</cbc:Percent><cac:TaxCategory><cac:TaxScheme><cbc:TaxTypeCode>${code}</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>`;
      return `
<cac:InvoiceLine><cbc:ID>${String(at + 1)}</cbc:ID>
<cbc:InvoicedQuantity unitCode="C62">${String(quantity)}</cbc:InvoicedQuantity>
<cbc:LineExtensionAmount currencyID="TRY">${kurus(amounts[at] as number)}</cbc:LineExtensionAmount>
${discount === 0 ? "" : `<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:Amount currencyID="TRY">${kurus(discount)}</cbc:Amount></cac:AllowanceCharge>`}
<cac:TaxTotal><cbc:TaxAmount currencyID="TRY">${kurus(special + ((amount + special) * rate) / 100)}</cbc:TaxAmount>${subtotal("0015", vatBase ?? amount + special, rate)}${otv === 0 ? "" : subtotal("0074", amount, otv)}</cac:TaxTotal>
<cac:Item><cbc:Name>${name}</cbc:Name>${code === undefined ? "" : `<cac:SellersItemIdentification><cbc:ID>${code}</cbc:ID></cac:SellersItemIdentification>`}${gtin === undefined ? "" : `<cac:StandardItemIdentification><cbc:ID>${gtin}</cbc:ID></cac:StandardItemIdentification>`}</cac:Item>
<cac:Price><cbc:PriceAmount currencyID="TRY">${String(price)}</cbc:PriceAmount></cac:Price></cac:InvoiceLine>`;
    }
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns:cac="a" xmlns:cbc="b"><cbc:ID>${number}</cbc:ID><cbc:UUID>11111111-1111-1111-1111-111111111111</cbc:UUID>
<cbc:ProfileID>TEMELFATURA</cbc:ProfileID><cbc:InvoiceTypeCode>SATIS</cbc:InvoiceTypeCode>
<cbc:IssueDate>2026-12-20</cbc:IssueDate><cbc:DocumentCurrencyCode>${currency}</cbc:DocumentCurrencyCode>
<cac:AccountingSupplierParty><cac:Party><cac:PartyIdentification><cbc:ID schemeID="VKN">${taxNumber}</cbc:ID></cac:PartyIdentification><cac:PartyName><cbc:Name>${supplier}</cbc:Name></cac:PartyName></cac:Party></cac:AccountingSupplierParty>
<cac:TaxTotal><cbc:TaxAmount currencyID="TRY">${kurus(vat)}</cbc:TaxAmount></cac:TaxTotal>
<cac:LegalMonetaryTotal><cbc:TaxExclusiveAmount currencyID="TRY">${kurus(base)}</cbc:TaxExclusiveAmount><cbc:PayableAmount currencyID="TRY">${kurus(base + vat)}</cbc:PayableAmount></cac:LegalMonetaryTotal>
${rows.join("")}</Invoice>`;
};

export type { InvoiceLine };
export { invoiceXml };
