import { ONE, openShop } from "./shop";
import type { Row } from "./shop";
import { openCounter } from "./till";

const TODAY = "2026-12-22";

/** A jeweller's counter: the day's gold at 6.000 lira a gram, 22 carat labour of 60 milyem. */
const openJeweller = (options?: Parameters<typeof openShop>[0]) => {
  const shop = openCounter(openShop(options));
  shop.call("pricing.daily.save", {
    day: TODAY,
    rows: [
      { key: "gold.24", buy: 5_900 * ONE, sell: 6_000 * ONE },
      { key: "gold.exchange", sell: 5_950 * ONE },
      { key: "coin.quarter", buy: 10_000 * ONE, sell: 10_400 * ONE },
      { key: "coin.gram", buy: 5_900 * ONE, sell: 6_100 * ONE },
      { key: "currency.usd", buy: 40 * ONE, sell: 41 * ONE },
    ],
  });
  shop.save("pricing.labour", { carat: "22", sell: 60, least: 40 });
  let made = 0;
  const gold = (kind: "jewel" | "coin" | "scrap", values: object = {}): Row =>
    shop.product({
      name: { jewel: "Bilezik", coin: "Çeyrek", scrap: "Hurda 22" }[kind],
      gold: kind,
      tracking: kind === "jewel" ? "serial" : "none",
      sale_price: null,
      vat_rate: kind === "scrap" ? 0 : 2_000,
      unit: kind === "scrap" ? "g" : "adet",
      ...(kind === "coin" ? { price_key: "coin.quarter" } : { carat: "22" }),
      ...values,
    });
  return {
    ...shop,
    gold,
    /** A piece of a jewel, tagged and in stock. */
    piece: (product: Row, gross: number): Row => {
      const { id } = shop.save("stock.unit", {
        product: product.id,
        code: `T${String(++made)}`,
        gross: Math.round(gross * ONE),
        net: Math.round(gross * ONE),
        unit_cost: 20_000 * ONE,
      });
      return shop.call<Row>("stock.unit:get", id);
    },
  };
};

export { openJeweller };
