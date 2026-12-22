import { z } from "zod";

import { IN, refuse } from "./kit";
import type { RetailWorld, StoredRow } from "./world";

type IdRuleRow = StoredRow & {
  readonly operation: "sale" | "purchase" | "exchange" | "any";
  readonly threshold: number;
  readonly required_fields_json: string;
  readonly require_image: number;
  readonly valid_from: string;
  readonly source_note: string;
};

type IdOperation = IdRuleRow["operation"];

/** What a sale or a purchase of an amount asks of the person's identity. */
type IdAsked = {
  readonly required: boolean;
  readonly rule: string | null;
  readonly threshold: number | null;
  readonly fields: readonly string[];
  readonly image: boolean;
};

type IdCheck = {
  readonly required: (
    operation: IdOperation,
    amount: number,
    day?: string
  ) => IdAsked;
  readonly isRecorded: (subject: string) => boolean;
};

const NOT_ASKED: IdAsked = {
  required: false,
  rule: null,
  threshold: null,
  fields: [],
  image: false,
};

/** The identity rule of a day: the newest dated one of its operation, else of any. */
const createIdCheck = ({
  clock,
  program,
  read,
}: Pick<RetailWorld, "clock" | "program" | "read">): IdCheck => {
  const isOn = program.isModuleOn("idcheck");
  return {
    required: (operation, amount, day = clock.today()) => {
      const rule = isOn
        ? read.one<IdRuleRow>(
            `SELECT * FROM retail_id_rule WHERE operation IN (?, 'any') AND valid_from <= ?
              AND deleted_at IS NULL ORDER BY valid_from DESC, operation = 'any' LIMIT 1`,
            operation,
            day
          )
        : undefined;
      return rule === undefined
        ? NOT_ASKED
        : {
            required: amount >= rule.threshold,
            rule: rule.id,
            threshold: rule.threshold,
            fields: JSON.parse(rule.required_fields_json) as string[],
            image: rule.require_image === 1,
          };
    },
    isRecorded: (subject) =>
      read.one(
        "SELECT 1 FROM retail_id_record WHERE subject_type = 'pos.cart' AND subject_id = ? LIMIT 1",
        subject
      ) !== undefined,
  };
};

/** A person's identity as it is taken down at the counter. */
const identityInput = z.object({
  fullName: z.string().trim().min(1, "Adı soyadı yazın.").max(200),
  nationalId: z.string().trim().max(20).default(""),
  docType: z.string().trim().max(40).default(""),
  address: z.string().trim().max(300).default(""),
  phone: z.string().trim().max(40).default(""),
  /** The document's photo (`domain-attachment`). */
  attachment: IN.id.nullable().default(null),
});

type Identity = z.output<typeof identityInput>;
type IdRecordRow = StoredRow & {
  readonly full_name: string;
  readonly national_id: string;
  readonly doc_type: string;
  readonly extra_json: string;
  readonly attachment_id: string | null;
};

type Identities = {
  /** Keeps the identity behind a sale or a purchase; what the rule asks for must be there. */
  readonly add: (cart: string, identity: Identity) => string;
  /** With where the document's photo is kept, for its page. */
  readonly of: (
    cart: string
  ) => (Identity & { readonly photos: string | null }) | null;
};

/** What a rule may ask for, by the name it is kept under. */
const ASKED: Readonly<
  Record<string, { readonly field: keyof Identity; readonly text: string }>
> = {
  full_name: { field: "fullName", text: "Adı soyadı yazın." },
  national_id: { field: "nationalId", text: "T.C. kimlik numarasını yazın." },
  doc_type: { field: "docType", text: "Kimlik belgesinin türünü seçin." },
  address: { field: "address", text: "Adresi yazın." },
  phone: { field: "phone", text: "Telefonu yazın." },
};

const createIdentities = (
  { read, store }: Pick<RetailWorld, "read" | "store">,
  idCheck: IdCheck
): Identities => {
  const records = store<IdRecordRow>("id_record");
  return {
    add: (cart, identity) => {
      const { fields, image, rule } = idCheck.required("any", 0);
      for (const name of fields) {
        const asked = ASKED[name];
        if (asked !== undefined && identity[asked.field] === "")
          refuse("INVALID", asked.text, { field: `identity.${asked.field}` });
      }
      if (image && identity.attachment === null)
        refuse("INVALID", "Kimliğin görüntüsünü ekleyin.", {
          field: "identity.attachment",
        });
      const { address, attachment, docType, fullName, nationalId, phone } =
        identity;
      return records.insert({
        subject_type: "pos.cart",
        subject_id: cart,
        rule_id: rule,
        full_name: fullName,
        national_id: nationalId,
        doc_type: docType,
        extra_json: { address, phone },
        attachment_id: attachment,
      }).id;
    },
    of: (cart) => {
      const row = read.one<IdRecordRow>(
        `SELECT * FROM retail_id_record WHERE subject_type = 'pos.cart' AND subject_id = ?
          ORDER BY created_at DESC LIMIT 1`,
        cart
      );
      return row === undefined
        ? null
        : {
            fullName: row.full_name,
            nationalId: row.national_id,
            docType: row.doc_type,
            attachment: row.attachment_id,
            photos:
              read.one<{ id: string }>(
                "SELECT entity_id AS id FROM attachment_document WHERE id = ?",
                row.attachment_id
              )?.id ?? null,
            ...(JSON.parse(row.extra_json) as {
              address: string;
              phone: string;
            }),
          };
    },
  };
};

export type { IdAsked, IdCheck, Identities, Identity, IdOperation, IdRuleRow };
export { createIdCheck, createIdentities, identityInput };
