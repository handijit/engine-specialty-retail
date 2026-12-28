// "Geri al" beside a done message keeps its word: every operation a screen offers it for is done
// here on rows of its own and taken back, and what it wrote is as it was. A new offer without a
// case fails the last test.
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect, it } from "vitest";

import { openPharmacy } from "../support/pharmacy";
import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";

const TODAY = "2026-12-22";
const CODE = "8690000000012";

/** Does the operation; answers what is read before it and after it was taken back. */
type Case = () => {
  readonly shop: Pick<Shop, "call">;
  readonly run: () => unknown;
  readonly read: () => unknown;
};

/** A row without what every write moves on. */
const plain = (row: Row): unknown => ({
  ...row,
  updated_at: null,
  version: null,
});
const rowOf = (shop: Shop, channel: string, id: string) => (): unknown =>
  plain(shop.call<Row>(`${channel}:get`, id));
const fresh = (shop: Shop, channel: string, { id }: Row): object => {
  const { version } = shop.call<Row>(`${channel}:get`, id);
  return { id, version };
};

/** A batch near its last day. */
const withBatch = () => {
  const shop = openShop();
  const milk = shop.product({ tracking: "lot", purchase_price: 10 * ONE });
  shop.call("stock.enter", {
    product: milk.id,
    quantity: 5 * ONE,
    lot: "A",
    expires_on: "2026-12-25",
  });
  const near = () =>
    shop.call<{ rows: { lot: string }[] }>("expiry.list", {}).rows;
  return { shop, near, lot: near()[0]?.lot as string };
};

const withReturnList = () => {
  const { lot, shop } = withBatch();
  const list = shop.save("expiry.return-list", {
    supplier: shop.supplier().id,
  });
  const lines = shop.call<{ line: string }[]>("expiry.returnList.add", {
    list: list.id,
    rows: [{ lot, quantity: 2 * ONE }],
  });
  const detail = () => {
    const kept = shop.call<Row>("expiry.return-list:get", list.id);
    return [
      plain(kept),
      shop.read("SELECT count(*) AS n FROM retail_return_list_line"),
    ];
  };
  return { shop, list, lines, detail };
};

const statusOfList =
  (status: string, before?: string): Case =>
  () => {
    const { detail, list, shop } = withReturnList();
    const move = (to: string): unknown =>
      shop.call("expiry.returnList.status", {
        ...fresh(shop, "expiry.return-list", list),
        status: to,
      });
    if (before !== undefined) move(before);
    return { shop, run: () => move(status), read: detail };
  };

const statusOfCount =
  (status: string, before?: string): Case =>
  () => {
    const shop = openShop();
    shop.product();
    const session = shop.call<Row>("count.session.open", { scope: "all" });
    const move = (to: string): unknown =>
      shop.call("count.session.status", {
        ...fresh(shop, "count.session", session),
        status: to,
      });
    if (before !== undefined) move(before);
    return {
      shop,
      run: () => move(status),
      read: rowOf(shop, "count.session", session.id),
    };
  };

const CASES: Readonly<Record<string, readonly Case[]>> = {
  "pricing.setPrices": [
    () => {
      const shop = openShop();
      const { id } = shop.product();
      return {
        shop,
        run: () =>
          shop.call("pricing.setPrices", {
            rows: [{ product: id, price: 120 * ONE }],
          }),
        read: () => shop.call<Row>("catalog.product:get", id)["sale_price"],
      };
    },
  ],
  "pricing.officialList.import": [
    () => {
      const shop = openShop();
      const { id } = shop.product({ barcode: CODE });
      return {
        shop,
        run: () =>
          shop.call("pricing.officialList.import", {
            day: TODAY,
            dryRun: false,
            rows: [{ code: CODE, price: 120 * ONE }],
          }),
        read: () => shop.call("pricing.history", { product: id }),
      };
    },
  ],
  "pricing.daily.copyPrevious": [
    () => {
      const shop = openShop();
      shop.call("pricing.daily.save", {
        day: "2026-12-20",
        rows: [{ key: "HAS", buy: 100 * ONE, sell: 110 * ONE }],
      });
      return {
        shop,
        run: () => shop.call("pricing.daily.copyPrevious", { day: TODAY }),
        read: () => shop.call("pricing.daily.list", { day: TODAY }),
      };
    },
  ],
  "catalog.product.removeBarcode": [
    () => {
      const shop = openShop();
      const { id: product } = shop.product({ barcode: CODE });
      return {
        shop,
        run: () =>
          shop.call("catalog.product.removeBarcode", { product, code: CODE }),
        read: () => shop.answer("catalog.scan.resolve", { code: CODE }),
      };
    },
  ],
  "labels.discard": [
    () => {
      const shop = openShop();
      shop.product();
      const waiting = () =>
        shop.rows("labels.queue", { filters: { printed: false } });
      return {
        shop,
        run: () =>
          shop.call("labels.discard", { ids: waiting().map(({ id }) => id) }),
        read: () => waiting().length,
      };
    },
  ],
  "expiry.discount.end": [
    () => {
      const { lot, near, shop } = withBatch();
      shop.call("expiry.discount", { lots: [lot], price: 50 * ONE });
      return {
        shop,
        run: () => shop.call("expiry.discount.end", { lots: [lot] }),
        read: near,
      };
    },
  ],
  "expiry.returnList.status": [
    statusOfList("final"),
    statusOfList("draft", "final"),
    statusOfList("cancelled"),
  ],
  "expiry.returnList.remove": [
    () => {
      const { detail, lines, list, shop } = withReturnList();
      return {
        shop,
        run: () =>
          shop.call("expiry.returnList.remove", {
            list: list.id,
            line: lines[0]?.line,
          }),
        read: detail,
      };
    },
  ],
  "count.session.status": [
    statusOfCount("reviewing"),
    statusOfCount("open", "reviewing"),
    statusOfCount("cancelled"),
  ],
  "purchase.receiving.line": [
    () => {
      const shop = openShop();
      const { id: product } = shop.product();
      const { id } = shop.call<Row>("purchase.receiving.start", {
        source: "manual",
        supplier: shop.supplier().id,
      });
      type Compared = { readonly lines: readonly { readonly line: string }[] };
      const { lines } = shop.call<Compared>("purchase.receiving.line", {
        id,
        product,
        quantity: 5 * ONE,
        unitPrice: 10 * ONE,
      });
      return {
        shop,
        run: () =>
          shop.call("purchase.receiving.line", {
            id,
            line: lines[0]?.line,
            remove: true,
          }),
        read: () =>
          shop.call<Compared>("purchase.receiving.compare", { id }).lines,
      };
    },
  ],
  "purchase.receiving.vat": [
    () => {
      const shop = openShop();
      const { id } = shop.call<Row>("purchase.receiving.start", {
        source: "manual",
        supplier: shop.supplier().id,
      });
      type Compared = { readonly lines: readonly { readonly line: string }[] };
      const { lines } = shop.call<Compared>("purchase.receiving.line", {
        id,
        product: shop.product().id,
        quantity: 5 * ONE,
        unitPrice: 10 * ONE,
      });
      return {
        shop,
        run: () =>
          shop.call("purchase.receiving.vat", {
            id,
            lines: [{ line: lines[0]?.line, vatRate: 1_000 }],
            vatCorrections: [{ rate: 1_000, difference: 1, base: 5_000 }],
          }),
        read: () => shop.call("purchase.receiving.compare", { id }),
      };
    },
  ],
  "replenish.createOrders": [
    () => {
      const shop = openShop();
      const { id: product } = shop.product();
      const { id: supplier } = shop.supplier();
      shop.save("replenish.shortage", { product, quantity: ONE });
      return {
        shop,
        run: () =>
          shop.call("replenish.createOrders", {
            rows: [{ product, supplier, quantity: 24 * ONE, unitPrice: ONE }],
          }),
        read: () => [
          shop.rows("replenish.order").length,
          shop.rows("replenish.shortage")[0]?.["status"],
        ],
      };
    },
  ],
  "replenish.shortage.close": [
    () => {
      const shop = openShop();
      const { id: product } = shop.product();
      const note = shop.save("replenish.shortage", { product, quantity: ONE });
      return {
        shop,
        run: () =>
          shop.call(
            "replenish.shortage.close",
            fresh(shop, "replenish.shortage", note)
          ),
        read: rowOf(shop, "replenish.shortage", note.id),
      };
    },
  ],
  "replenish.supplier-term:remove": [
    () => {
      const shop = openShop();
      const term = shop.save("replenish.supplier-term", {
        product: shop.product().id,
        supplier: shop.supplier().id,
        list_price: 100 * ONE,
        valid_from: "2026-12-01",
      });
      return {
        shop,
        run: () =>
          shop.call(
            "replenish.supplier-term:remove",
            fresh(shop, "replenish.supplier-term", term)
          ),
        read: () => shop.rows("replenish.supplier-term").map(plain),
      };
    },
  ],
  "staff.employee:remove": [
    () => {
      const shop = openShop();
      const person = shop.save("staff.employee", { name: "Can Öztürk" });
      return {
        shop,
        run: () =>
          shop.call(
            "staff.employee:remove",
            fresh(shop, "staff.employee", person)
          ),
        read: () => shop.rows("staff.employee").map(plain),
      };
    },
  ],
  "SETTINGS_CHANNELS.save": [
    () => {
      const shop = openShop();
      return {
        shop,
        run: () =>
          shop.call("core.settings.save", { key: "cooler.list", value: [] }),
        read: () => shop.call("core.settings.get", { keys: ["cooler.list"] }),
      };
    },
  ],
  "claims.notice.markDone": [
    () => {
      const shop = openPharmacy();
      shop.receive(CODE, ["S1"]);
      return {
        shop,
        run: () =>
          shop.call("claims.notice.markDone", {
            notices: shop.notices().map(({ id }) => id),
            note: "",
          }),
        read: () => shop.notices().map(({ status }) => status),
      };
    },
  ],
  "claims.notice.markPending": [
    () => {
      const shop = openPharmacy();
      shop.receive(CODE, ["S1"]);
      const notices = shop.notices().map(({ id }) => id);
      shop.call("claims.notice.markDone", { notices });
      return {
        shop,
        run: () => shop.call("claims.notice.markPending", { notices }),
        read: () => shop.notices().map(({ status }) => status),
      };
    },
  ],
  "claims.claim.reopen": [
    () => {
      const shop = openPharmacy();
      const claim = shop.claim();
      const version = () => shop.detail(claim).claim.version;
      shop.call("claims.claim.reject", {
        claim: claim.id,
        version: version(),
        reason: "Rapor yok",
      });
      return {
        shop,
        run: () =>
          shop.call("claims.claim.reopen", {
            claim: claim.id,
            version: version(),
          }),
        read: () => shop.detail(claim).claim.status,
      };
    },
  ],
  "claims.claim.removeLine": [
    () => {
      const shop = openPharmacy();
      shop.receive(CODE, ["S1"]);
      const claim = shop.claim();
      const [line] = shop.addBox(claim, CODE, "S1").lines;
      return {
        shop,
        run: () =>
          shop.call("claims.claim.removeLine", {
            line: line?.id,
            version: line?.version,
          }),
        read: () => shop.detail(claim).lines.length,
      };
    },
  ],
};

it.each(
  Object.entries(CASES).flatMap(([channel, cases]) =>
    cases.map(
      (make, index) => [`${channel} (${String(index + 1)})`, make] as const
    )
  )
)("%s is taken back", (_, make) => {
  const { read, run, shop } = make();
  const was = read();
  run();
  expect(read()).not.toEqual(was);
  shop.call("core.undo");
  expect(read()).toEqual(was);
});

it("is tried above for every operation a screen offers it for", () => {
  const folder = resolve(import.meta.dirname, "../../lib/react");
  const offered = readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx") && file !== "kit.tsx")
    .flatMap((file) =>
      readFileSync(resolve(folder, file), "utf8")
        .split(/\bonUndone:/)
        .slice(0, -1)
        // The operation an offer belongs to is the last one run before it.
        .map(
          (part) =>
            [...part.matchAll(/\brun(?:<[^(]*>)?\(\s*"?([\w.:-]+)/g)].at(
              -1
            )?.[1]
        )
    );
  expect([...new Set(offered)].sort()).toEqual(Object.keys(CASES).sort());
});
