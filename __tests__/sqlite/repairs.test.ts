import { describe, expect, it } from "vitest";

import { ONE } from "../support/shop";
import type { Row } from "../support/shop";
import { cash, openCounter, request, tl } from "../support/till";

const IBAN = "TR330006100519786457841326";
const g = (value: number): number => Math.round(value * ONE);

type Detail = {
  readonly job: Row;
  readonly measures: readonly { phase: string; quantity: number }[];
  readonly difference: number;
  readonly isOver: boolean;
  readonly history: readonly { status: string }[];
  readonly sale: { id: string; total: number } | null;
};

const openBench = () => {
  const shop = openCounter();
  const person = shop.save("party.contact", {
    name: "Elif Kara",
    kind: "customer",
    phone: "+905329000007",
  });
  const workshop = shop.save("party.contact", {
    name: "Usta Atölye",
    kind: "supplier",
  });
  const detail = (job: string): Detail =>
    shop.call<Detail>("repairs.detail", { job });
  const step = (operation: string, job: string, more: object = {}): void => {
    shop.call(`repairs.${operation}`, {
      job,
      version: detail(job).job.version,
      ...more,
    });
  };
  return {
    ...shop,
    person,
    workshop,
    detail,
    step,
    asked: (operation: string, job: string, more: object = {}) =>
      shop.refused(`repairs.${operation}`, {
        job,
        version: detail(job).job.version,
        ...more,
      }),
    intake: (more: object = {}): string =>
      shop.call<{ id: string }>("repairs.intake", {
        contact: person.id,
        piece: "22 ayar bilezik",
        wanted: "Kilidi değişecek",
        quantity: g(12.4),
        ...more,
      }).id,
    deliver: (job: string, more: object = {}) =>
      shop.call<{ sale: string | null; change: number }>("repairs.deliver", {
        job,
        version: detail(job).job.version,
        requestId: request(),
        quantity: g(12.1),
        ...more,
      }),
  };
};

describe("a piece left for repair", () => {
  it("goes to the workshop, is weighed back, paid and handed over", () => {
    const shop = openBench();
    const job = shop.intake({
      workshop: shop.workshop.id,
      dueOn: "2026-12-24",
      fee: tl(500),
      condition: "Taşı çizik",
    });
    expect(shop.detail(job)).toMatchObject({
      job: {
        number: "TE000001",
        kind: "repair",
        status: "open",
        quantity: g(12.4),
        workshop_name: "Usta Atölye",
        due_on: "2026-12-24",
        is_late: false,
      },
      isOver: false,
      sale: null,
    });
    const slip = () =>
      shop.call<{ html: string }>("outputs.render", {
        output: "repair-slip",
        record: job,
      }).html;
    expect(slip()).toContain("KABUL FİŞİ");
    expect(slip()).toContain("0532 900 00 07");
    expect(slip()).toContain("Mali değeri yoktur, bilgi amaçlıdır.");
    shop.step("advance", job, { to: "workshop" });
    // 12,40 g in, 12,10 g back: 0,30 g is over the scale's 0,20 g.
    expect(
      shop.call("repairs.returnMeasure", { job, quantity: g(12.1) })
    ).toEqual({ difference: g(-0.3), isOver: true });
    shop.step("advance", job, { to: "ready" });
    const { change, sale } = shop.deliver(job, {
      fee: tl(500),
      payments: [cash(600)],
    });
    expect(change).toBe(tl(100));
    const done = shop.detail(job);
    expect(done).toMatchObject({
      job: { status: "delivered", fee: tl(500) },
      sale: { id: sale, total: tl(500) },
    });
    expect(done.measures.map(({ phase }) => phase)).toEqual([
      "intake",
      "return",
      "delivery",
    ]);
    expect(done.history.map(({ status }) => status)).toEqual(
      expect.arrayContaining(["in_progress", "completed", "delivered"])
    );
    expect(slip()).toContain("TESLİM FİŞİ");
    expect(slip()).toMatch(/Ödenen[\s\S]*500,00/u);
    expect(slip()).not.toContain("borcunuz");
    const [report] = shop.call<{ rows: { values: object }[] }>(
      "dashboard.report.page",
      {
        id: "repairs.jobs",
        request: {
          filters: { status: "delivered" },
          limit: 10,
        },
      }
    ).rows;
    expect(report?.values).toMatchObject({
      status_name: "Teslim edildi",
      difference: g(-0.3),
      fee: tl(500),
    });
    // The sale belongs to the delivery and goes back only with it.
    const { cart } = shop.call<{ cart: { version: number } }>(
      "pos.sale.detail",
      { sale }
    );
    expect(
      shop.refused("pos.cart.void", {
        cart: sale,
        version: cart.version,
        reason: "Yanlış",
      }).message
    ).toContain("tamirin sayfasından");
    shop.step("takeBack", job, { reason: "Müşteri vazgeçti" });
    expect(shop.detail(job)).toMatchObject({
      job: { status: "completed" },
      sale: null,
    });
    expect(shop.held("Kasa")).toBe(0);
  });

  it("is given back free of charge, and taken back without a sale", () => {
    const shop = openBench();
    const job = shop.intake({ kind: "safekeeping" });
    shop.step("advance", job, { to: "ready" });
    expect(shop.deliver(job)).toMatchObject({ sale: null, change: 0 });
    shop.step("takeBack", job, { reason: "Yanlış kişi" });
    expect(shop.detail(job).job).toMatchObject({
      status: "completed",
      kind: "safekeeping",
    });
  });

  it("is handed over at once: it was ready at that moment", () => {
    const shop = openBench();
    const straight = shop.intake();
    const away = shop.intake();
    shop.step("advance", away, { to: "workshop" });
    // 12,40 g in, 12,10 g back: the difference is said here too.
    for (const job of [straight, away]) {
      const answer = shop.deliver(job, {
        fee: tl(500),
        payments: [cash(500)],
      });
      expect(answer).toMatchObject({ difference: g(-0.3), isOver: true });
      const { history, job: row } = shop.detail(job);
      expect(row.status).toBe("delivered");
      expect(history.map(({ status }) => status).slice(-3)).toEqual([
        "in_progress",
        "completed",
        "delivered",
      ]);
    }
    expect(
      shop.asked("deliver", away, { requestId: request(), quantity: g(1) })
        .message
    ).toContain("zaten teslim edilmiş");
    // All or nothing: a payment that does not fit leaves the piece where it was.
    const kept = shop.intake();
    expect(
      shop.asked("deliver", kept, {
        requestId: request(),
        quantity: g(12.4),
        fee: tl(500),
        payments: [cash(1)],
      }).code
    ).toBeTruthy();
    expect(shop.detail(kept)).toMatchObject({
      job: { status: "open" },
      measures: [{ phase: "intake" }],
      sale: null,
    });
  });

  it("takes no step out of turn", () => {
    const shop = openBench();
    const job = shop.intake();
    expect(shop.asked("takeBack", job, { reason: "x" }).code).toBe(
      "WRONG_STATUS"
    );
    shop.step("advance", job, { to: "workshop", workshop: shop.workshop.id });
    expect(shop.asked("advance", job, { to: "workshop" }).code).toBe(
      "WRONG_STATUS"
    );
    shop.step("advance", job, { to: "ready", workshop: null });
    expect(shop.detail(job).job.workshop).toBeNull();
    expect(shop.asked("advance", job, { to: "ready" }).code).toBe(
      "WRONG_STATUS"
    );
    expect(shop.asked("cancel", job, { reason: "x" }).code).toBe(
      "WRONG_STATUS"
    );
    const other = shop.intake();
    shop.step("cancel", other, { reason: "Müşteri istemedi" });
    expect(
      shop.refused("repairs.returnMeasure", { job: other, quantity: g(1) }).code
    ).toBe("WRONG_STATUS");
    expect(
      shop.call<{ html: string }>("outputs.render", {
        output: "repair-slip",
        record: other,
      }).html
    ).toContain("İPTAL EDİLDİ");
    expect(shop.refused("repairs.detail", { job: "yok" }).code).toBe(
      "NOT_FOUND"
    );
  });

  it("is edited and found, never opened or removed as a bare record", () => {
    const shop = openBench();
    const job = shop.intake({ dueOn: "2026-12-22" });
    const { version } = shop.detail(job).job;
    shop.call("repairs.job:save", {
      id: job,
      version,
      piece: "Gümüş kolye",
      due_on: null,
      wanted: null,
      condition: null,
      fee: tl(250),
    });
    expect(shop.detail(job).job).toMatchObject({
      piece: "Gümüş kolye",
      due_on: null,
      wanted: null,
      fee: tl(250),
    });
    for (const search of ["kolye", "gümüş", "GUMUS te0"])
      expect(shop.rows("repairs.job", { search })).toHaveLength(1);
    expect(
      shop.rows("repairs.job", { filters: { kind: ["safekeeping"] } })
    ).toHaveLength(0);
    expect(shop.rows("repairs.job", { filters: { late: true } })).toHaveLength(
      0
    );
    expect(
      shop.rows("repairs.job", { sort: { field: "due_on", direction: "asc" } })
    ).toHaveLength(1);
    expect(
      shop.refusal("repairs.job:save", {
        contact: shop.person.id,
        piece: "Yüzük",
        kind: "repair",
      })
    ).toBe("WRONG_STATUS");
    expect(
      shop.refusal("repairs.job:remove", {
        id: job,
        version: shop.detail(job).job.version,
      })
    ).toBe("WRONG_STATUS");
    expect(
      shop.refused("repairs.intake", {
        contact: shop.person.id,
        piece: "Yüzük",
        quantity: g(1),
        dueOn: "2026-12-01",
      }).fields
    ).toMatchObject([{ field: "dueOn" }]);
    expect(
      shop.refused("repairs.intake", {
        contact: shop.person.id,
        piece: "Yüzük",
        quantity: g(1),
        workshop: "yok",
      }).code
    ).toBe("NOT_FOUND");
    const found = shop.engine.registry.sources.flatMap(({ find }) =>
      find("kolye", 5)
    );
    expect(found).toMatchObject([{ title: "TE000001 · Gümüş kolye" }]);
  });
});

it("asks for the fee at the company's bank accounts, and offers the one of the till", () => {
  const shop = openBench();
  const slipOf = (job: string): string =>
    shop.call<{ html: string }>("outputs.render", {
      output: "repair-slip",
      record: job,
    }).html;
  const paid = shop.intake({ fee: tl(500) });
  expect(slipOf(paid)).not.toContain("IBAN");
  shop.save("treasury.account", {
    name: "Banka",
    kind: "bank",
    bank_name: "Örnek Bank",
    iban: IBAN,
  });
  const key = "company.bank_accounts";
  const entry = () =>
    shop.call<Record<string, { suggested?: { iban: string }[] }>>(
      "core.settings.get",
      { keys: [key] }
    )[key];
  expect(entry()?.suggested).toMatchObject([
    { bank: "Örnek Bank", iban: IBAN },
  ]);
  shop.call("core.settings.save", {
    key,
    value: [{ bank: "Örnek Bank", iban: IBAN, holder: "", isShown: true }],
  });
  expect(entry()?.suggested ?? []).toEqual([]);
  // The slip given before the account was written prints as it was given.
  expect(slipOf(paid)).not.toContain("Örnek Bank");
  expect(slipOf(shop.intake({ fee: tl(500) }))).toContain("Örnek Bank");
  // Nothing is to be paid for it: no account is asked to be paid into.
  expect(slipOf(shop.intake())).not.toContain("Örnek Bank");
});
