import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { SETTING } from "@handijitcom/engine-specialty-retail";
import type { CustomerView } from "@handijitcom/engine-specialty-retail";
import { formatMoney } from "@handijitcom/ui";
import { useEffect } from "react";

import { useBridge } from "../devices";
import { quantity } from "../kit";
import type { RegisterCart } from "./cart";

/** The lines a customer can read at a glance; the last ones scanned. */
const SHOWN = 8;

/**
 * Keeps the customer's monitor on the sale of the till: its lines and total, then the change. A shop
 * without one has nothing sent, and a monitor that is gone never holds up a sale.
 */
const useCustomerScreen = (
  cart: RegisterCart | null,
  change: number | null
): void => {
  const { call } = useEngine();
  const bridge = useBridge();
  const { data } = useLoad(async () => {
    const [company, settings] = await Promise.all([
      call<{ name: string }>("core.company.get"),
      call<Record<string, { value: unknown }>>("core.settings.get", {
        keys: [SETTING.customerScreen],
      }),
    ]);
    return {
      company: company.name,
      screen: settings[SETTING.customerScreen]?.value as string,
    };
  }, []);
  const screen = data?.screen ?? "";
  const lines = cart?.lines ?? [];
  const total: CustomerView["total"] =
    cart !== null && lines.length > 0
      ? { label: "Toplam", amount: formatMoney(cart.totals.total) }
      : change !== null && change > 0
        ? { label: "Para üstü", amount: formatMoney(change) }
        : null;
  const view = JSON.stringify({
    company: data?.company ?? "",
    lines: lines.slice(-SHOWN).map((line) => ({
      name: line.name,
      quantity: quantity(line.quantity, line.unit),
      amount: formatMoney(line.total),
    })),
    total,
  } satisfies CustomerView);
  useEffect(() => {
    if (screen === "") return;
    void bridge
      .invoke("hardware:customer-screen", {
        screen,
        view: JSON.parse(view) as CustomerView,
      })
      .catch(() => undefined);
  }, [bridge, screen, view]);
  const company = data?.company ?? "";
  useEffect(() => {
    if (screen === "") return;
    // Another page is opened: the sale is not shown on.
    return () =>
      void bridge
        .invoke("hardware:customer-screen", {
          screen,
          view: { company, lines: [], total: null },
        })
        .catch(() => undefined);
  }, [bridge, screen, company]);
};

export { useCustomerScreen };
