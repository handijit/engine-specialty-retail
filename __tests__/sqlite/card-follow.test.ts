// What still waits for a person carries their card: a draft not issued, a slip put aside.
import type { ContactId } from "@handijitcom/domain-party";
import type { RetailWorld } from "@handijitcom/engine-specialty-retail/sqlite";
import { describe, expect, it } from "vitest";

import { ONE, openShop } from "../support/shop";
import type { Row } from "../support/shop";
import { cash, openCounter } from "../support/till";

const VELI = {
  name: "Veli Can",
  kind: "supplier",
  phone: "+905321112233",
  tax_office: "Kadıköy",
};
const HAKAN = {
  name: "Hakan Uslu",
  kind: "supplier",
  phone: "+905334445566",
  email: "hakan@example.com",
  address: "Çınar Sok. 5",
  tax_number: "10000000146",
};
const says = ({
  name,
  phone,
  ...more
}: Partial<typeof VELI & typeof HAKAN>) => ({
  name,
  phone,
  email: more.email ?? null,
  address: more.address ?? null,
  taxNumber: more.tax_number ?? null,
  taxOffice: more.tax_office ?? null,
});

/** Every row of the file, its search text too, but for how often and when it was written. */
const rowsOf = ({ data: { db } }: RetailWorld): string[] =>
  (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%'"
      )
      .all() as { name: string }[]
  ).flatMap(({ name }) =>
    /^(data|enginekit|sqlite)_|^party_(movement|allocation|account_balance|open_item)$|_fts/.test(
      name
    )
      ? []
      : (db.prepare(`SELECT * FROM ${name}`).all() as Row[]).map(
          (row) =>
            `${name} ${JSON.stringify({ ...row, version: null, updated_at: null })}`
        )
  );

const openDesk = () => {
  let opened: RetailWorld | undefined;
  const shop = openCounter(
    openShop({
      sector: {
        operations: (world) => {
          opened = world;
          return {};
        },
      },
    })
  );
  /** The services of the file as it is open now. */
  const engine = (): RetailWorld => opened as RetailWorld;
  const tea = shop.stocked({ name: "Çay" });
  const keep = shop.save("party.contact", VELI);
  const going = shop.save("party.contact", HAKAN);
  const invoiceOf = (customer: Row): string => {
    const sale = shop.sale(tea, 1, [cash(100)], { customer: customer.id });
    return shop.call<Row>("billing.invoice.draft", { sale: sale.id }).id;
  };
  const orderOf = (supplier: Row): string => {
    shop.call("replenish.createOrders", {
      rows: [{ product: tea.id, supplier: supplier.id, quantity: ONE }],
    });
    return shop.rows("replenish.order", { search: supplier["name"] })[0]
      ?.id as string;
  };
  const issue = (invoice: string): void => {
    const { version } = engine().documents.get(invoice as never) as Row;
    shop.call("billing.invoice.issue", { invoice, version });
  };
  const holdFor = (customer: Row): string => {
    shop.add(tea);
    const { id, version } = shop.head({ customer: customer.id });
    shop.call("pos.cart.hold", { cart: id, version });
    return id;
  };
  const partyOf = (id: string) =>
    engine().documents.get(id as never)?.party ?? null;
  const cardOf = (id: string): Row => shop.call("party.contact:get", id);
  return {
    ...shop,
    engine,
    keep,
    going,
    invoiceOf,
    orderOf,
    issue,
    holdFor,
    partyOf,
    nameOn: (cart: string): unknown =>
      engine().read.one<{ name: string }>(
        "SELECT customer_name AS name FROM pos_cart WHERE id = ?",
        cart
      )?.name,
    foundBy: (search: string): readonly string[] =>
      shop.rows("billing.invoice", { search }).map(({ id }) => id),
    rename: (card: Row, values: object) =>
      shop.save("party.contact", { ...values }, cardOf(card.id)),
    merge: () =>
      shop.call("party.duplicates.merge", {
        keep: keep.id,
        merge: going.id,
        version: cardOf(going.id).version,
      }),
    unmerge: () => shop.call("party.duplicates.unmerge", { merge: going.id }),
    /** As a version before 1.0.13 did it: what waits is left as it was. */
    old: {
      merge: () =>
        engine().party.contacts.merge({
          keepId: keep.id as ContactId,
          mergeId: going.id as ContactId,
          mergeVersion: cardOf(going.id).version,
        }),
      rename: (card: Row, name: string) =>
        engine().party.contacts.save({
          id: card.id as ContactId,
          version: cardOf(card.id).version,
          kind: "supplier",
          name,
        }),
    },
  };
};

describe("what waits for a person", () => {
  it("takes the card's new values as it is saved, and what was issued stays", () => {
    const desk = openDesk();
    const [issued, draft] = [
      desk.invoiceOf(desk.going),
      desk.invoiceOf(desk.going),
    ];
    desk.issue(issued);
    const [order, slip] = [desk.orderOf(desk.going), desk.holdFor(desk.going)];
    const { version } = desk.engine().documents.get(draft as never) as Row;
    // Written by hand on the draft: it is nobody's card.
    desk.engine().documents.updateDraft(draft as never, version, {
      party: { ...HAKAN, name: "Hakan Uslu", address: "Depo Yolu 9" } as never,
    });
    const next = {
      name: "Hakan Uslu Ltd.",
      address: "Gül Cad. 1",
      tax_number: "1234567890",
      email: "yeni@example.com",
      phone: "+905359990011",
    };
    desk.rename(desk.going, next);
    expect(desk.partyOf(issued)).toMatchObject(says(HAKAN));
    expect(desk.partyOf(order)).toMatchObject(says({ ...HAKAN, ...next }));
    expect(desk.partyOf(draft)).toMatchObject({
      name: next.name,
      address: "Depo Yolu 9",
    });
    expect(desk.nameOn(slip)).toBe(next.name);
    // "Geri al" takes both back in one step.
    desk.call("core.undo");
    expect(desk.partyOf(order)).toMatchObject(says(HAKAN));
    expect(desk.nameOn(slip)).toBe(HAKAN.name);
  });

  it("learns and forgets with the card, and never under a name written by hand", () => {
    const desk = openDesk();
    const [own, other] = [1, 2].map(() => desk.invoiceOf(desk.going)) as [
      string,
      string,
    ];
    const { version } = desk
      .engine()
      .documents.get(other as never) as unknown as {
      version: number;
    };
    desk.engine().documents.updateDraft(other as never, version, {
      party: { name: "Uslu İnşaat" } as never,
    });
    const written = desk.partyOf(other);
    desk.rename(desk.going, { email: null, tax_number: null } as never);
    expect(desk.partyOf(own)).toMatchObject({ email: null, taxNumber: null });
    desk.rename(desk.going, {
      email: "yeni@example.com",
      tax_number: "1234567890",
    });
    expect(desk.partyOf(own)).toMatchObject({
      email: "yeni@example.com",
      taxNumber: "1234567890",
    });
    expect(desk.partyOf(other)).toEqual(written);
  });

  it("stays under another name than the card's, and nothing comes apart that was never one", () => {
    const desk = openDesk();
    const slip = desk.holdFor(desk.going);
    desk.old.rename(desk.going, "Ara Ad");
    desk.rename(desk.going, { name: "Son Ad" });
    expect(desk.nameOn(slip)).toBe(HAKAN.name);
    expect(desk.unmerge).toThrow(/birleştir/iu);
    expect(desk.nameOn(slip)).toBe(HAKAN.name);
  });

  it("makes a purchase of an older order out to the card of the day", () => {
    const desk = openDesk();
    const order = desk.orderOf(desk.going);
    const { version } = desk.engine().documents.get(order as never) as Row;
    desk.call("replenish.order.finalize", { id: order, version });
    desk.rename(desk.going, { name: "Hakan Uslu Ltd." });
    desk.call("purchase.receiving.start", {
      source: "manual",
      supplier: desk.going.id,
      order,
    });
    expect(
      desk
        .engine()
        .read.one<{ name: string }>(
          "SELECT party_name AS name FROM commercialdocument_document WHERE type = 'purchase_invoice'"
        )?.name
    ).toBe("Hakan Uslu Ltd.");
  });

  it.each([
    ["as it was", null],
    ["renamed meanwhile", { name: "Veli Yeni", phone: "+905357778899" }],
  ])(
    "goes with two cards made one and comes back with each, the one that stayed %s",
    (_, renamed) => {
      const desk = openDesk();
      const papers = [desk.keep, desk.going].map((card) => ({
        draft: desk.invoiceOf(card),
        order: desk.orderOf(card),
        slip: desk.holdFor(card),
      }));
      const said = () =>
        papers.map(({ draft, order, slip }) => [
          desk.partyOf(draft),
          desk.partyOf(order),
          desk.nameOn(slip),
        ]);
      const before = said();
      const rows = rowsOf(desk.engine());
      const [stayed, moved] = papers as [
        (typeof papers)[number],
        (typeof papers)[number],
      ];

      desk.merge();
      expect(said()[1]).toEqual(before[0]);
      expect(desk.partyOf(moved.draft)).toMatchObject(says(VELI));
      expect(desk.foundBy("Hakan")).toEqual([]);

      if (renamed !== null) desk.rename(desk.keep, renamed);
      desk.unmerge();
      if (renamed === null) expect(rowsOf(desk.engine())).toEqual(rows);
      expect(said()[1]).toEqual(before[1]);
      expect(desk.partyOf(stayed.draft)).toMatchObject(
        says({ ...VELI, ...renamed })
      );
      expect(desk.foundBy("Hakan")).toEqual([moved.draft]);
      desk.issue(moved.draft);
      expect(desk.partyOf(moved.draft)).toMatchObject(says(HAKAN));
    }
  );

  it("is put right once in a file an earlier version left behind", () => {
    const desk = openDesk();
    const { documents } = desk.engine();
    const [own, moved, byHand, issued] = [
      desk.invoiceOf(desk.keep),
      desk.invoiceOf(desk.going),
      desk.invoiceOf(desk.going),
      desk.invoiceOf(desk.going),
    ];
    const slip = desk.holdFor(desk.going);
    desk.issue(issued);
    const { version } = documents.get(byHand as never) as Row;
    documents.updateDraft(byHand as never, version, {
      party: { name: "Uslu İnşaat" } as never,
    });
    const written = desk.partyOf(byHand);
    desk.old.merge();
    desk.old.rename(desk.keep, "Veli Yeni");
    expect(desk.partyOf(moved)).toMatchObject(says(HAKAN));

    // It has not been opened by this version yet.
    desk
      .engine()
      .data.db.exec(
        "DELETE FROM retail_setting WHERE key = 'party.cardsFollowed'"
      );
    desk.restart();
    const now = says({ ...VELI, name: "Veli Yeni" });
    expect(desk.partyOf(own)).toMatchObject(now);
    expect(desk.partyOf(moved)).toMatchObject(now);
    expect(desk.nameOn(slip)).toBe("Veli Yeni");
    // The journal knows no card that was called so.
    expect(desk.partyOf(byHand)).toEqual(written);
    expect(desk.partyOf(issued)).toMatchObject(says(HAKAN));

    const last = desk.engine().data.journal.lastSeq();
    desk.restart();
    expect(desk.engine().data.journal.lastSeq()).toBe(last);
    // A merge of an earlier version still comes apart, each with their own.
    desk.unmerge();
    expect(desk.partyOf(moved)).toMatchObject(says(HAKAN));
    expect(desk.nameOn(slip)).toBe(HAKAN.name);
  });
});
