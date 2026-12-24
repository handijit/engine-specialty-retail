import {
  auditPartyMerge,
  findPartyReferences,
} from "@handijitcom/domain-party/testing";
import { describe, expect, it } from "vitest";

import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";

const merge = (shop: Shop, kept: Row, gone: Row): void => {
  shop.engine.party.contacts.merge({
    keepId: kept.id,
    mergeId: gone.id,
    mergeVersion: gone.version,
  } as never);
};

/** Columns that never name a card, though their name says a record of any kind. */
const NEVER_A_CARD = {
  "access_scope_assignment.value_id": "no program has users or their scopes",
  "commercialdocument_document.origin_id": "a sale, an order or a return list",
  "commercialdocument_line.origin_id": "a line of another document",
  "print_job.source_id": "the printer's history: what was printed then",
  "retail_id_record.subject_id": "a sale or goods given as payment",
  "retail_official_notice.source_id": "a purchase, a claim or a return list",
  "retail_price_rule_scope.scope_id": "a product, its variant or a group",
  "stock_reservation.source_id": "an order's own reservation",
  "treasury_account.owner_id": "a member of the staff",
  "treasury_deposit.source_id": "the record that took the deposit",
  "treasury_expected_receipt.source_id": "the sale that is waited for",
  "treasury_movement.source_id": "the record that moved the money",
  "workflow_transition.subject_id": "a repair",
};

describe("a merge of two cards", () => {
  it("moves every column of the whole file that names one", () => {
    const { engine } = openShop();
    const { checked, problems } = auditPartyMerge({
      data: engine.data,
      party: engine.party,
      exempt: NEVER_A_CARD,
    });
    expect(problems).toEqual([]);
    expect(checked.length).toBeGreaterThan(20);
  });

  it("leaves the card that went in no row, in no list and in no key", () => {
    const shop = openShop();
    const [kept, gone] = [shop.supplier("A"), shop.supplier("B")];
    const milk = shop.product({ name: "Süt" });
    const account = shop.engine.accountOf(gone.id);
    shop.save("replenish.supplier-term", {
      supplier: gone.id,
      product: milk.id,
      list_price: ONE,
      valid_from: "2026-01-01",
    });
    shop.save("expiry.return-list", { supplier: gone.id });
    shop.call("replenish.createOrders", {
      rows: [{ product: milk.id, supplier: gone.id, quantity: ONE }],
    });
    merge(shop, kept, gone);
    const { db } = shop.engine.data;
    expect(findPartyReferences(db, gone.id)).toEqual([]);
    expect(findPartyReferences(db, account)).toEqual([]);
  });

  it("puts an institution's month together, but not one that has its invoice", () => {
    const shop = openShop();
    const [kept, gone] = [shop.supplier("SGK"), shop.supplier("S.G.K.")];
    const periods = shop.engine.store("claim_period");
    const add = (institution: Row, period: string, status = "checked") =>
      periods.insert({
        institution_contact_id: institution.id,
        period,
        status,
      } as never);
    add(kept, "2026-11");
    add(gone, "2026-11");
    add(gone, "2026-12");
    const closed = add(gone, "2026-10", "finalized");
    const open = add(kept, "2026-10");
    expect(() => merge(shop, kept, gone)).toThrow(/2026-10 dönemi/);
    periods.remove(open.id, open.version);
    merge(shop, kept, gone);
    expect(
      periods.list({}).map((row) => [row["period"], row["status"]])
    ).toEqual(
      expect.arrayContaining([
        ["2026-10", "finalized"],
        ["2026-11", "open"],
        ["2026-12", "checked"],
      ])
    );
    expect(periods.require(closed.id)["institution_contact_id"]).toBe(kept.id);
    shop.engine.party.contacts.unmerge({ mergeId: gone.id } as never);
    expect(
      periods
        .list({})
        .map((row) => [
          row["institution_contact_id"],
          row["period"],
          row["status"],
        ])
        .sort()
    ).toEqual(
      [
        [kept.id, "2026-11", "checked"],
        [gone.id, "2026-10", "finalized"],
        [gone.id, "2026-11", "checked"],
        [gone.id, "2026-12", "checked"],
      ].sort()
    );
  });
});
