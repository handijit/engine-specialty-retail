import type { DocumentChoiceRules } from "@handijitcom/doc-template";
import { OUTPUT } from "@handijitcom/engine-specialty-retail";

/** What a person signs over goods or their data: it names whom to call, and nothing is added to it. */
const BINDING: DocumentChoiceRules = {
  phone: "always",
  signs: "always",
  note: "never",
};
/** A paper of the shop itself: a note to the customer has no place on it. */
const INSIDE: DocumentChoiceRules = { signs: "on", note: "never" };

/**
 * What the company may switch on each document (ORTAK section 15). A document that is not here, and a
 * choice it leaves out, follow doc-template: the logo, the phone and the note are the company's to
 * choose; the signature boxes, the VAT and the photos always print.
 */
const DOCUMENT_RULES: Readonly<Record<string, DocumentChoiceRules>> = {
  [OUTPUT.buybackSlip]: BINDING,
  [OUTPUT.repairSlip]: BINDING,
  [OUTPUT.depositSlip]: BINDING,
  [OUTPUT.privacyNotice]: BINDING,
  // Handed to the institution as they are.
  [OUTPUT.claimBack]: { signs: "always", note: "never" },
  [OUTPUT.periodSummary]: { signs: "always", note: "never" },
  // Goods change hands on them.
  [OUTPUT.receivingSlip]: { signs: "always", note: "never" },
  [OUTPUT.returnList]: { signs: "always" },
  [OUTPUT.receipt]: { signs: "on" },
  [OUTPUT.cashClose]: INSIDE,
  [OUTPUT.countDifference]: INSIDE,
};

export { DOCUMENT_RULES };
