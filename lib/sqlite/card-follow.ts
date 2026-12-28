import type { DataContext } from "@handijitcom/data/sqlite";
import type {
  CommercialDocument,
  PartyInput,
} from "@handijitcom/domain-commercial-document";
import type { CommercialDocumentService } from "@handijitcom/domain-commercial-document/sqlite";

/** What a paper copies of the card it is made out to, by the card's own column. */
const COLUMNS = {
  name: "name",
  taxNumber: "tax_number",
  taxOffice: "tax_office",
  address: "address",
  district: "district",
  city: "city",
  country: "country",
  postalCode: "postal_code",
  email: "email",
  phone: "phone_e164",
} as const satisfies Partial<Record<keyof PartyInput, string>>;
type Field = keyof typeof COLUMNS;
const FIELDS = Object.keys(COLUMNS) as readonly Field[];

/** A card's values as text, empty where it says nothing. */
type Card = Readonly<Record<Field, string>>;
/** Whether a value was the card's own word for word before it changed. */
type WasOwn = (field: Field, value: string) => boolean;

/** A copied value as the card says it now, if it was the card's own; else as it is. */
type Renewed = (field: Field, value: string) => string;

/** What besides the drafts lives with a card and copies it. */
type Copies = {
  /** Writes what is copied of the card anew (`renewed`). */
  readonly follow: (contact: string, renewed: Renewed) => void;
  /** SQL answering `id`: the cards something waits for. */
  readonly waiting: string;
};

type CardFollow = {
  /** Runs a change of these cards; what waits for them takes their new values with it. */
  readonly through: <T>(contacts: readonly string[], change: () => T) => T;
  /** A draft made of an older paper, or brought back: it says the card as it is today. */
  readonly renew: (draft: CommercialDocument) => CommercialDocument;
  /**
   * Puts right what an earlier version left behind: only a value the journal proves was the card's
   * own. A file needs it once.
   */
  readonly catchUp: () => void;
};

const said = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

/**
 * What still waits lives with its card: a draft not issued yet, and what the engine adds
 * (`copies`), take a card's new values in the same step, also as two cards become one and are two
 * again. Only what was the card's own word for word changes: what is written otherwise by hand
 * stays, and what was issued or ended says what it said.
 */
const createCardFollow = (
  { db, journal }: Pick<DataContext, "db" | "journal">,
  documents: Pick<CommercialDocumentService, "get" | "updateDraft">,
  copies: Copies
): CardFollow => {
  const rowOf = db.prepare(
    `SELECT ${Object.values(COLUMNS).join(", ")} FROM party_contact WHERE id = ?`
  );
  const cardOf = (contact: string): Card => {
    const row = rowOf.get(contact) as
      Readonly<Record<string, unknown>> | undefined;
    return Object.fromEntries(
      FIELDS.map((field) => [field, said(row?.[COLUMNS[field]])])
    ) as Card;
  };
  const contactOf = db.prepare(
    "SELECT contact_id AS id FROM party_account WHERE id = ?"
  );
  const drafts = db.prepare(
    `SELECT d.id AS id FROM party_account a JOIN commercialdocument_document d ON d.account_id = a.id
      WHERE a.contact_id = ? AND a.deleted_at IS NULL AND d.status = 'draft'
        AND d.party_name IS NOT NULL AND d.deleted_at IS NULL`
  );

  const settle = (contact: string, wasOwn: WasOwn): void => {
    const card = cardOf(contact);
    const renewed: Renewed = (field, value) =>
      value !== "" && wasOwn(field, value) ? card[field] : value;
    for (const { id } of drafts.all(contact) as { id: string }[]) {
      const draft = documents.get(id) as NonNullable<
        ReturnType<typeof documents.get>
      >;
      const party = draft.party as PartyInput;
      const name = said(party.name);
      // What the card did not say yet is empty; so is what was left out under a name written by hand.
      const isTheirs = wasOwn("name", name) || name === card.name;
      const changed = FIELDS.filter((field) => {
        const value = said(party[field]);
        return (
          value !== card[field] &&
          (value !== "" || isTheirs) &&
          wasOwn(field, value)
        );
      });
      if (changed.length > 0)
        documents.updateDraft(id, draft.version, {
          party: {
            ...party,
            ...Object.fromEntries(
              changed.map((field) => [field, card[field] || null])
            ),
          },
        });
    }
    copies.follow(contact, renewed);
  };

  /** The cards that became this one, theirs too. */
  const mergedInto = db.prepare(
    `WITH RECURSIVE gone (id) AS (
        SELECT old_id FROM data_merge_map
          WHERE table_name = 'party_contact' AND new_id = ? AND deleted_at IS NULL
        UNION SELECT m.old_id FROM data_merge_map m JOIN gone g ON m.new_id = g.id
          WHERE m.table_name = 'party_contact' AND m.deleted_at IS NULL)
      SELECT id FROM gone`
  );
  /** What the card, and those that became it, said before: read when it is first asked. */
  const provenOf = (contact: string): WasOwn => {
    let proven: Set<string> | null = null;
    const read = (): Set<string> => {
      const found = new Set<string>();
      const gone = (mergedInto.all(contact) as { id: string }[]).map(
        ({ id }) => id
      );
      for (const id of gone)
        for (const [field, value] of Object.entries(cardOf(id)))
          found.add(`${field}:${value}`);
      for (const id of [contact, ...gone])
        for (const { changes, op } of journal.read({
          table: "party_contact",
          rowId: id,
          limit: Number.MAX_SAFE_INTEGER,
        }))
          if (op === "update")
            for (const field of FIELDS) {
              const pair = changes[COLUMNS[field]];
              if (Array.isArray(pair)) found.add(`${field}:${said(pair[0])}`);
            }
      return found;
    };
    return (field, value) => (proven ??= read()).has(`${field}:${value}`);
  };

  return {
    through: (contacts, change) => {
      const before = contacts.map(cardOf);
      const answer = change();
      for (const contact of contacts)
        settle(contact, (field, value) =>
          before.some((card) => card[field] === value)
        );
      return answer;
    },
    renew: (draft) => {
      // Somebody without a card has no account either.
      for (const { id } of contactOf.all(draft.accountId) as { id: string }[])
        settle(id, provenOf(id));
      return documents.get(draft.id) as CommercialDocument;
    },
    catchUp: () => {
      for (const { id } of db
        .prepare(
          `SELECT DISTINCT a.contact_id AS id FROM commercialdocument_document d
              JOIN party_account a ON a.id = d.account_id AND a.deleted_at IS NULL
            WHERE d.status = 'draft' AND d.deleted_at IS NULL
          UNION ${copies.waiting}`
        )
        .all() as { id: string }[])
        settle(id, provenOf(id));
    },
  };
};

/** The card another one became, while the merge stands. */
const keptBy = (
  { db }: Pick<DataContext, "db">,
  contact: string
): string | null =>
  (
    db
      .prepare(
        `SELECT new_id AS id FROM data_merge_map
          WHERE table_name = 'party_contact' AND old_id = ? AND deleted_at IS NULL`
      )
      .get(contact) as { id: string } | undefined
  )?.id ?? null;

/** Kept in the file once `catchUp` ran. */
const FOLLOWED_SETTING = "party.cardsFollowed";

export type { CardFollow };
export { createCardFollow, FOLLOWED_SETTING, keptBy };
