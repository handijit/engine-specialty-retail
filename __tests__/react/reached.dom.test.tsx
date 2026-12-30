// What the engine can do has its button on the screen.
import { screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { press, settled, show } from "../support/program";
import { openShop } from "../support/shop";
import { cash, openCounter, tl } from "../support/till";

it("takes the last day's end back from the list of the days", async () => {
  const shop = openCounter(openShop());
  shop.sale(shop.stocked({ name: "Çay" }), 1, [cash(100)]);
  const [till] = shop.call<{
    tills: [{ summary: { session: { id: string } } }];
  }>("treasury.session.read").tills;
  shop.call("treasury.session.close", {
    counts: [
      { sessionId: till.summary.session.id, counted: tl(90), note: "Yanlış" },
    ],
  });
  show(shop);
  await press("link", "Kasa");
  await press("tab", /^Gün sonları/u);
  await press("button", "Son gün sonunu geri al");
  await press("button", "Gün sonunu geri al");
  await settled();
  expect(shop.call("treasury.day.list", {})).toMatchObject({ total: 0 });
  expect(
    screen.queryByRole("button", { name: "Son gün sonunu geri al" })
  ).toBeNull();
}, 60_000);
