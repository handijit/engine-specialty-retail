// A list a screen asks for by something its record does not know is refused at every reading, and a
// screen that shows only what arrived shows an empty list: every filter written in the screens is
// one the lists take.
import { readdirSync, readFileSync } from "node:fs";

import { ALL_RECORDS } from "@handijitcom/engine-specialty-retail";
import { expect, test } from "vitest";

import { openShop } from "./support/shop";

const SCREENS = new URL("../lib/react/", import.meta.url);
const BODY = String.raw`\{((?:[^{}]|\{[^{}]*\})*)\}`;
const LISTS = [
  String.raw`"([\w.-]+):list",\s*\{[^{}]*?filters: ${BODY}`,
  String.raw`useRows(?:<\w+>)?\("([\w.-]+)",\s*\{[^{}]*?filters: ${BODY}`,
  String.raw`everyRow(?:<\w+>)?\(\s*call,\s*"([\w.-]+)",\s*${BODY}`,
  String.raw`channel="([\w.-]+)"\s+filters=\{${BODY}\}`,
].map((pattern) => new RegExp(pattern, "gu"));

/** The lists the screens ask for, with the names they are narrowed by. */
const asked = (): Set<string> => {
  const found = new Set<string>();
  for (const file of readdirSync(SCREENS, { recursive: true }) as string[]) {
    if (!/\.tsx?$/u.test(file)) continue;
    const text = readFileSync(new URL(file, SCREENS), "utf8");
    for (const list of LISTS)
      for (const [, channel, body] of text.matchAll(list))
        for (const [, name] of (body as string)
          .replaceAll(/\{[^{}]*\}|\[[^\]]*\]|\([^()]*\)/gu, "")
          .matchAll(/(?:^|,)\s*(\w+)\b/gu))
          found.add(`${channel as string} ${name as string}`);
  }
  return found;
};

test("the lists take every filter the screens send", () => {
  const known = new Map(
    ALL_RECORDS.map(({ channel, list }) => [
      channel,
      (list.filters ?? []).map(({ id }) => id),
    ])
  );
  const filters = asked();
  expect(filters.size).toBeGreaterThan(10);
  expect(
    [...filters].filter((each) => {
      const [channel, name] = each.split(" ") as [string, string];
      return known.get(channel)?.includes(name) !== true;
    })
  ).toEqual([]);
});

/** What the screens send by a constant or a tab of theirs, as it is sent. */
const BY_NAME: readonly (readonly [string, object])[] = [
  ["catalog.product", { critical: true }],
  ["claims.claim", { status: ["draft"] }],
  ["claims.claim", { status: ["approved"] }],
  ["claims.claim", { status: ["rejected"] }],
  ["claims.notice", { status: ["pending"] }],
  ["claims.period", { status: ["open", "checked", "finalized", "paid"] }],
  ["expiry.return-list", { status: ["draft"] }],
  ["labels.queue", { printed: false }],
  ["party.contact", { kind: ["institution"] }],
  ["party.contact", { kind: ["workshop"] }],
  ["party.contact", { kind: ["customer"], debtor: true, overdue: true }],
  ["pricing.rule", { kind: ["official_price"], active: true }],
  ["promotions.campaign", { status: ["active", "upcoming", "ended", "off"] }],
  ["purchase.receiving", { status: ["scanning", "checked", "posted"] }],
  ["repairs.job", { status: ["open", "in_progress"] }],
  ["repairs.job", { status: ["completed", "delivered"] }],
  ["replenish.order", { status: ["draft"] }],
  ["staff.employee", { active: false }],
  ["stock.item-debt", { open: true }],
  ["stock.unit", { status: ["in_stock", "sold"], hold: ["none"] }],
  ["stock.unit", { hold: ["melt_reserved"] }],
];

test("the lists answer what the tabs ask", () => {
  const shop = openShop();
  for (const [channel, filters] of BY_NAME)
    expect(
      Array.isArray(shop.rows(channel, { filters })),
      `${channel} ${JSON.stringify(filters)}`
    ).toBe(true);
  // A name no list knows is refused: what the two tests stand on.
  expect(() =>
    shop.rows("claims.claim", { filters: { person: ["x"] } })
  ).toThrow();
});
