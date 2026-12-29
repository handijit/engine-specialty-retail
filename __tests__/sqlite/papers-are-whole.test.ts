// Every paper of the sample, read as whoever is given it reads it: named, with no empty box.
import { expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { openShop } from "../support/shop";
import { openCounter } from "../support/till";

const PAPERS: Readonly<Record<string, string>> = {
  "sale-slip":
    "SELECT id FROM pos_cart WHERE kind IN ('sale', 'return') AND status = 'completed'",
  "account-statement":
    "SELECT c.id FROM party_contact c JOIN party_account a ON a.contact_id = c.id",
  reconciliation:
    "SELECT c.id FROM party_contact c JOIN party_account a ON a.contact_id = c.id",
  "receiving-slip": "SELECT id FROM retail_receiving",
  "count-diff": "SELECT id FROM retail_count_session",
  "return-list": "SELECT id FROM retail_return_list",
  "period-summary": "SELECT id FROM retail_claim_period",
  "deposit-slip":
    "SELECT id FROM retail_item_debt WHERE kind = 'held_for_customer'",
};
/** The engine's own sheets: a box is there only once it has something in it. */
const OWN = new Set(["receiving-slip", "count-diff", "return-list"]);

it("has a name, and no box for what is not known yet", () => {
  const shop = openCounter(openShop({ sector: { sample: SAMPLE } }));
  shop.call("sample.load");
  for (const [output, sql] of Object.entries(PAPERS)) {
    const records = shop.read<{ id: string }>(sql);
    expect(records.length, output).toBeGreaterThan(0);
    for (const { id } of records) {
      const { fileName, html, title } = shop.call<{
        html: string;
        title?: string;
        fileName?: { document: string; detail?: string | null };
      }>("outputs.render", { output, record: id });
      expect(title, output).toBeTruthy();
      expect(fileName?.document, output).toBeTruthy();
      expect(fileName?.detail, output).toBeTruthy();
      expect(html, output).not.toMatch(/undefined|NaN|\[object/u);
      if (OWN.has(output))
        expect(html, output).not.toMatch(/hd-field__value">(?:–|\s*)</u);
    }
  }
});

it("names the statement's spreadsheet after whose it is, as its paper", () => {
  const shop = openCounter();
  const { id } = shop.save("party.contact", {
    name: "Veli Can",
    kind: "customer",
  });
  const asked = {
    output: "account-statement",
    record: id,
    params: { from: "2026-12-01", to: "2026-12-22" },
  };
  const nameOf = (channel: string): unknown =>
    shop.call<{ fileName: unknown }>(channel, asked).fileName;
  expect(nameOf("outputs.excel")).toMatchObject({ of: "Veli Can" });
  expect(nameOf("outputs.excel")).toEqual(nameOf("outputs.render"));
});
