import { workText } from "@handijitcom/engine-kit/sqlite";
import { discountName } from "@handijitcom/app-kit";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import {
  commercialDocumentLiveData,
  commercialDocumentPaper,
  commercialDocumentPrintData,
  commercialDocumentTemplates,
} from "@handijitcom/domain-commercial-document";
import type {
  CommercialDocument,
  Party,
} from "@handijitcom/domain-commercial-document";
import {
  accountStatementData,
  accountStatementFile,
  accountStatementTemplate,
  statementDocumentData,
  statementTemplate,
} from "@handijitcom/domain-party";
import type { Contact, ContactId } from "@handijitcom/domain-party";
import {
  POS_TEXTS,
  saleSlipData,
  saleSlipLive,
  saleSlipTemplate,
} from "@handijitcom/domain-pos";
import type { Cart, Payment } from "@handijitcom/domain-pos";
import {
  receiptLiveData,
  receiptPrintData,
  sessionPrintData,
  treasuryTemplates,
} from "@handijitcom/domain-treasury";
import {
  saleDiscount,
  OUTPUT,
  OUTPUT_NAMES,
  paymentType,
  SUPPLIER_KINDS,
} from "@handijitcom/engine-specialty-retail";

import { PEOPLE_TEXTS } from "./account";
import type { PeopleAccounts } from "./account";
import type { Claims } from "./claims";
import type { Identities } from "./idcheck";
import { refuse } from "./kit";
import { goldText } from "./gold";
import { said } from "./goods";
import type { GoodsDetail, Sales } from "./sales";
import { goldOf } from "./sales";
import { OWN_MONEY, ownMoney, registerSlips } from "./slips";
import { CHARGE_SOURCE, SALE_SOURCE } from "./sources";
import type { DayEndRow, ItemCount } from "./modules/treasury";
import { TILL_KINDS } from "./world";
import { daysOf } from "./file-names";
import type { RetailWorld } from "./world";

const field = (label: string, value: string): string =>
  `<div class="hd-field"><span class="hd-field__label">${label}</span><span class="hd-field__value">{{${value}}}</span></div>`;

/**
 * Gün sonu tutanağı: every till of the day under one head, then the gold counted with them. The
 * same source is printed on a sheet and on a roll.
 */
const DAY_END_SOURCE = `{{> letterhead}}
<div class="hd-boxes">
${field("Gün", "day | day")}
${field("Kapanış", "closedAt | datetime")}
{{#if zTotal}}${field("Yazarkasa Z toplamı", "zTotal | money")}{{/if}}
</div>
{{#each tills as till}}
<div class="hd-section">{{till.account}}</div>
<table class="hd-table">
<thead><tr><th>Hareket</th><th class="num">Giren</th><th class="num">Çıkan</th></tr></thead>
<tbody>
{{#each till.byKind as row}}<tr><td>{{row.label}}</td><td class="num">{{row.in | amount:till.currency}}</td><td class="num">{{row.out | amount:till.currency}}</td></tr>{{else}}<tr><td colspan="3" class="hd-muted">Hareket yok.</td></tr>{{/each}}
</tbody>
</table>
<table class="hd-totals">
<tr><td>Açılış</td><td>{{till.openingCount | money:till.currency}}</td></tr>
<tr><td>Beklenen</td><td>{{till.expected | money:till.currency}}</td></tr>
<tr><td>Sayılan</td><td>{{till.counted | money:till.currency}}</td></tr>
<tr><td>Fark</td><td>{{till.differenceText}}</td></tr>
</table>
{{#if till.comparisons}}
<table class="hd-table">
<thead><tr><th>Karşılaştırma</th><th class="num">Beklenen</th><th class="num">Bildirilen</th><th class="num">Fark</th></tr></thead>
<tbody>
{{#each till.comparisons as row}}<tr><td>{{row.label}}</td><td class="num">{{row.expected | amount}}</td><td class="num">{{row.reported | amount}}</td><td class="num">{{row.differenceText}}</td></tr>{{/each}}
</tbody>
</table>
{{/if}}
{{#if till.note}}<p class="hd-note">Not: {{till.note}}</p>{{/if}}
{{/each}}
{{#if items}}
<div class="hd-section">Sarrafiye ve hurda sayımı</div>
<table class="hd-table">
<thead><tr><th>Ürün</th><th class="num">Beklenen</th><th class="num">Sayılan</th><th class="num">Fark</th><th>Not</th></tr></thead>
<tbody>
{{#each items as item}}<tr><td>{{item.name}}</td><td class="num">{{item.expected}}</td><td class="num">{{item.counted}}</td><td class="num">{{item.difference}}</td><td>{{item.note}}</td></tr>{{/each}}
</tbody>
</table>
{{/if}}
<div class="hd-signs"><div><span class="hd-sign__title">Sayan</span></div><div><span class="hd-sign__title">Teslim alan</span></div></div>
{{> footer}}`;

const dayEndTemplate = (
  paper: TemplateDefinition["paper"]
): TemplateDefinition => ({
  key: `retail.day-end-${String(paper).toLowerCase()}`,
  name: OUTPUT_NAMES[OUTPUT.cashClose] as string,
  kind: "report",
  paper,
  source: DAY_END_SOURCE,
});

/** What the person who sold gold signs (`buyback-slip`). */
const BUYBACK_SOURCE = `{{#if seller}}<p>Yukarıda gramı ve ayarı yazılı ürünü {{total | money}} karşılığında {{company.name}} işletmesine sattım. Ürünün bana ait olduğunu beyan ederim. Satan: {{seller.name}}{{#if seller.nationalId}}, {{seller.nationalId}}{{/if}}, imza.</p>
<div class="hd-signs"><div><span class="hd-sign__title">Satan</span></div></div>{{/if}}
<p class="hd-note">Bu fiş gider pusulası yerine geçmez.</p>`;

/** The engine's printed outputs of money: the data; the look is the packages'. */
const registerOutputs = (
  world: RetailWorld,
  {
    accounts,
    claims,
    identities,
    sales: { pos },
  }: {
    readonly accounts: PeopleAccounts;
    readonly claims: Claims;
    readonly identities: Identities;
    readonly sales: Sales;
  }
): void => {
  const {
    clock,
    contacts,
    documents,
    outputs,
    party,
    program,
    read,
    treasury,
  } = world;

  /** What is still owed for a sale or a document. */
  const openOf = (id: string, type = SALE_SOURCE): number =>
    party.ledger
      .sourceDebts({ sourceType: type, sourceId: id })
      .reduce((sum, { movement }) => sum + movement.openAmount, 0);

  registerSlips(world, { claims, openOf });

  // --- The slips --------------------------------------------------------------------------------
  const cartOf = (id: string): Cart => pos.carts.get(id) as Cart;
  const accountIn = (cart: Cart): string | null =>
    cart.customer === null
      ? null
      : (
          party.accounts
            .forContact(cart.customer.id as never)
            .find(({ currency }) => currency === "TRY") as { id: string }
        ).id;
  /** Gold given for a payment, with what was weighed. */
  const paidWith = (payment: Payment): string => {
    const detail = payment.detail as unknown as GoodsDetail | null;
    if (paymentType(payment.method)?.kind !== "goods" || detail === null)
      return "";
    const { name, unit } = world.variantOf(detail.product);
    return ` · ${name} ${said(detail.gross, unit)}`;
  };
  const slipData = (
    id: string,
    company: Parameters<typeof saleSlipData>[2]["company"]
  ) => {
    const cart = cartOf(id);
    const payments = pos.payments.list({ cartId: id });
    const data = saleSlipData(cart, payments, {
      company,
      texts: {
        ...POS_TEXTS,
        print: {
          ...POS_TEXTS.print,
          cartDiscount: discountName(saleDiscount(cart)),
        },
      },
      methods: pos.methods,
      returnOf:
        cart.returnOfId === null ? null : cartOf(cart.returnOfId).receiptNo,
      account: null,
    });
    const taken = payments.filter(({ reversesId }) => reversesId === null);
    return {
      ...data,
      lines: data.lines.map((line, n) => {
        const basis = goldOf(cart.lines[n] as Cart["lines"][number]);
        return basis === null
          ? line
          : { ...line, name: `${line.name} · ${goldText(basis, line.name)}` };
      }),
      payments: data.payments.map((row, n) => ({
        ...row,
        label: row.label + paidWith(taken[n] as Payment),
      })),
    };
  };
  const slip = saleSlipTemplate();
  const isVoided = (id: string) => saleSlipLive(cartOf(id));
  outputs.register({
    code: OUTPUT.saleSlip,
    fileName: (id) => {
      const { customerName, kind, receiptNo } = cartOf(id);
      return {
        of: customerName,
        document: kind === "return" ? "İade fişi" : "Satış fişi",
        detail: receiptNo,
      };
    },
    layouts: { "receipt-80": slip },
    title: (id) => {
      const { kind, receiptNo } = cartOf(id);
      return `${kind === "return" ? "İade fişi" : "Satış fişi"} ${receiptNo as string}`;
    },
    data: slipData,
    frozen: () => true,
    live: isVoided,
  });
  const buyback = saleSlipTemplate({ beforeFooter: BUYBACK_SOURCE });
  const buybackOn = (
    paper: TemplateDefinition["paper"]
  ): TemplateDefinition => ({
    ...buyback,
    key: `retail.buyback-${String(paper).toLowerCase()}`,
    name: OUTPUT_NAMES[OUTPUT.buybackSlip] as string,
    paper,
  });
  outputs.register({
    code: OUTPUT.buybackSlip,
    fileName: (id) => ({
      of: identities.of(id)?.fullName ?? cartOf(id).customerName,
      document: OUTPUT_NAMES[OUTPUT.buybackSlip] as string,
      detail: cartOf(id).receiptNo,
    }),
    layouts: { "receipt-80": buybackOn("receipt-80"), A5: buybackOn("A5") },
    title: (id) =>
      `${OUTPUT_NAMES[OUTPUT.buybackSlip] as string} ${cartOf(id).receiptNo as string}`,
    data: (id, company) => {
      const { customerName, kind } = cartOf(id);
      if (kind !== "purchase")
        refuse("WRONG_STATUS", "Hurda alım fişi yalnız alımdan basılır.");
      const identity = identities.of(id);
      const name = identity?.fullName ?? customerName;
      const slip = slipData(id, company);
      return {
        ...slip,
        document: {
          ...slip.document,
          title: OUTPUT_NAMES[OUTPUT.buybackSlip] as string,
        },
        // A person who sells their own gold adds no VAT to it.
        vatRows: [],
        seller:
          name === "" ? null : { name, nationalId: identity?.nationalId ?? "" },
      };
    },
    frozen: () => true,
    live: isVoided,
  });

  // --- Money ------------------------------------------------------------------------------------
  const templates = treasuryTemplates();
  const receiptOf = (movement: string) =>
    treasury.receiptData(movement as never);
  /** Who paid, how they are reached, and what the money closed: the sales and the debts by hand. */
  const paidFor = (
    movement: string
  ): { partyPhone: string | null; purpose: string } => {
    const { names, phone } = read.one<{ names: string; phone: string | null }>(
      `SELECT c.phone_e164 AS phone, (SELECT json_group_array(w.name) FROM (
            SELECT CASE d.source_type WHEN '${SALE_SOURCE}' THEN 'Satış ' || d.reference ELSE d.description END AS name
              FROM party_allocation l JOIN party_movement d ON d.id = l.debit_id
              WHERE l.credit_id = m.party_movement_id AND l.reversed_by IS NULL AND l.reversal_of IS NULL
                AND d.source_type IN ('${SALE_SOURCE}', '${CHARGE_SOURCE}') ORDER BY d.date, d.id) w) AS names
        FROM treasury_movement m LEFT JOIN party_account a ON a.id = m.party_account_id
        LEFT JOIN party_contact c ON c.id = a.contact_id WHERE m.id = ?`,
      movement
    ) as { names: string; phone: string | null };
    return { partyPhone: phone, purpose: workText(names) };
  };
  outputs.register({
    code: OUTPUT.receipt,
    fileName: (movement) => {
      const { kind, number, partyName } = receiptOf(movement);
      return {
        of: partyName,
        document:
          kind === "payment"
            ? "Ödeme makbuzu"
            : (OUTPUT_NAMES[OUTPUT.receipt] as string),
        detail: number,
      };
    },
    layouts: {
      "receipt-80": templates.receiptRoll,
      "A5-landscape": templates.receipt,
    },
    // Money taken and money paid are two papers of one output.
    title: (movement) => {
      const { kind, number } = receiptOf(movement);
      return `${kind === "payment" ? "Ödeme makbuzu" : (OUTPUT_NAMES[OUTPUT.receipt] as string)} ${number}`;
    },
    data: (movement, company) =>
      receiptPrintData(receiptOf(movement), {
        company,
        ...paidFor(movement),
      }),
    frozen: () => true,
    live: (movement) => receiptLiveData(receiptOf(movement)),
  });
  outputs.register({
    code: OUTPUT.cashClose,
    title: (_id, _params, printed) =>
      `${OUTPUT_NAMES[OUTPUT.cashClose] as string} · ${(printed["document"] as { subtitle: string }).subtitle}`,
    fileName: (_id, _params, printed) => ({
      document: OUTPUT_NAMES[OUTPUT.cashClose] as string,
      detail: printed["day"] as string,
    }),
    layouts: {
      A4: dayEndTemplate("A4"),
      "receipt-80": dayEndTemplate("receipt-80"),
    },
    data: (id, company) => {
      const row = read.one<DayEndRow>(
        "SELECT * FROM retail_day_end WHERE id = ?",
        id
      ) as DayEndRow;
      return {
        company,
        document: {
          title: OUTPUT_NAMES[OUTPUT.cashClose] as string,
          subtitle: row.day.split("-").reverse().join("."),
        },
        day: row.day,
        closedAt: row.closed_at,
        zTotal: row.z_total,
        tills: (JSON.parse(row.session_ids_json) as string[]).map((session) =>
          sessionPrintData(treasury.sessionSummary(session as never), {
            company,
            kinds: TILL_KINDS,
          })
        ),
        items: (JSON.parse(row.item_counts_json) as ItemCount[]).map(
          ({ counted, expected, name, note, unit }) => ({
            name,
            note,
            expected: said(expected, unit),
            counted: said(counted, unit),
            difference:
              counted === expected
                ? "–"
                : `${counted < expected ? "Eksik" : "Fazla"} ${said(Math.abs(counted - expected), unit)}`,
          })
        ),
      };
    },
    frozen: () => true,
  });

  // --- The invoice and the account --------------------------------------------------------------
  /** Our own invoice, or the one of what came back: a supplier's paper is its own to print. */
  const documentOf = (id: string): CommercialDocument => {
    const document = documents.get(id);
    return document === null ||
      !["sales_invoice", "sales_return"].includes(document.type)
      ? refuse("NOT_FOUND", "Fatura bulunamadı.")
      : document;
  };
  /** Whether what the invoice is for is owed on the account it is made out to. */
  const isOwed = ({ accountId, origin }: CommercialDocument): boolean => {
    const cart = pos.carts.get(origin?.id as string);
    return cart === null || accountIn(cart) === accountId;
  };
  outputs.register({
    code: OUTPUT.invoice,
    fileName: (id) => {
      const { number, party: buyer, type } = documentOf(id);
      return {
        // Made out to an account: it has a buyer.
        of: (buyer as Party).name,
        document:
          type === "sales_invoice" ? program.term("invoice") : "İade faturası",
        detail: number,
      };
    },
    layouts: {
      A4: commercialDocumentTemplates(undefined, {
        beforeFooter: OWN_MONEY,
      }).invoice,
    },
    title: (id) => {
      const { number, type } = documentOf(id);
      return [
        type === "sales_invoice" ? program.term("invoice") : "İade faturası",
        number,
      ]
        .filter(Boolean)
        .join(" ");
    },
    data: (id, company) => {
      const document = documentOf(id);
      const { payable } = document.totals;
      return {
        ...commercialDocumentPrintData(document, { company }),
        // Made out to another, it says nothing of what the buyer owes.
        money:
          document.type === "sales_invoice" && isOwed(document)
            ? ownMoney(
                payable,
                Math.min(
                  openOf(document.origin?.id as string, document.origin?.type),
                  payable
                )
              )
            : null,
      };
    },
    frozen: (id) => commercialDocumentPaper(documentOf(id)),
    live: (id) => commercialDocumentLiveData(documentOf(id)),
  });
  /** The account a paper is asked for, and its days. */
  const askedOf = (
    contact: string,
    { currency, from, to }: Readonly<Record<string, unknown>>
  ) => {
    const code = typeof currency === "string" ? currency : "TRY";
    return {
      account:
        party.accounts
          .forContact(contact as ContactId)
          .find((each) => each.currency === code) ??
        refuse("NOT_FOUND", "Bu kişinin henüz hareketi yok."),
      range: {
        ...(typeof from === "string" ? { from } : {}),
        ...(typeof to === "string" ? { to } : {}),
      },
    };
  };
  const statementOf = (
    contact: string,
    params: Readonly<Record<string, unknown>>
  ) => {
    const card = contacts.get(contact) as Readonly<Record<string, unknown>>;
    const { account, range } = askedOf(contact, params);
    return {
      statement: accounts.statement(account.id, range),
      customer: {
        name: card.name as string,
        phone: card.phone as string | null,
      },
      today: clock.today(),
    };
  };
  /** The paper's name and whose account it is of. */
  const titled =
    (output: string) =>
    (contact: string): string =>
      `${OUTPUT_NAMES[output] as string} · ${(contacts.get(contact) as Readonly<Record<string, string>>).name as string}`;
  const filed =
    (output: string) =>
    (contact: string, params: Readonly<Record<string, unknown>>) => ({
      of: (contacts.get(contact) as Readonly<Record<string, string>>)
        .name as string,
      document: OUTPUT_NAMES[output] as string,
      detail: daysOf(params, clock.today()),
    });
  const isSupplier = (contact: string): boolean =>
    (SUPPLIER_KINDS as readonly unknown[]).includes(
      (contacts.get(contact) as Readonly<Record<string, unknown>>).kind
    );
  outputs.register({
    code: OUTPUT.accountStatement,
    fileName: filed(OUTPUT.accountStatement),
    layouts: { A4: accountStatementTemplate() },
    title: titled(OUTPUT.accountStatement),
    data: (contact, company, params) => ({
      company,
      ...accountStatementData({
        ...statementOf(contact, params),
        isSupplier: isSupplier(contact),
      }),
    }),
    // Named after the customer as the paper is, so the tables alone are given.
    excel: (contact, params) => {
      const { tables } = accountStatementFile({
        ...statementOf(contact, params),
        isSupplier: isSupplier(contact),
      });
      return { tables };
    },
  });
  // What the two sides agree on: the account as it stands, and the request to say if it is not so.
  outputs.register({
    code: OUTPUT.reconciliation,
    fileName: filed(OUTPUT.reconciliation),
    layouts: {
      A4: {
        ...statementTemplate(),
        name: OUTPUT_NAMES[OUTPUT.reconciliation] as string,
      },
    },
    title: titled(OUTPUT.reconciliation),
    data: (contact, company, params) => {
      const { account, range } = askedOf(contact, params);
      return statementDocumentData({
        statement: party.ledger.statement({ accountId: account.id, ...range }),
        contact: party.contacts.get(contact as ContactId) as Contact,
        account,
        company,
        printedOn: clock.today(),
        isReconciliation: true,
        texts: PEOPLE_TEXTS,
      });
    },
  });
};

export { registerOutputs };
