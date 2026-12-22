// The rest of the host's sample: a week at the till, the jeweller's counter and the pharmacy's
// prescriptions, written through the engine's operations as a user would.
import type { RetailSampleScript } from "@handijitcom/engine-specialty-retail/sqlite";

const ONE = 10_000;
const GS = "\u001D";

type Row = { readonly id: string; readonly version: number };
type Call = Parameters<RetailSampleScript>[0];
type Tools = Parameters<RetailSampleScript>[1];
type Goods = {
  readonly idOf: (name: string) => string;
  readonly groupOf: (name: string) => string;
  readonly shift: (day: string, days: number) => string;
};
type Payment = Readonly<Record<string, unknown>> & {
  readonly method: string;
  /** What it pays; the rest of the sale when it is not said. */
  readonly amount?: number;
};

/** A day at the till, as its end reads it. */
type Day = {
  readonly tills: readonly {
    readonly accountId: string;
    readonly summary: {
      readonly session: { readonly id: string };
      readonly expected: number;
    };
    readonly comparisons: readonly { readonly expected: number }[];
  }[];
};

const tl = (value: number): number => Math.round(value * 100);
const grams = (value: number): number => Math.round(value * ONE);

/** A week of sales, a campaign, people who owe and the evenings the till was counted. */
export const tillSample = (
  call: Call,
  { has, isTillNew, on, today }: Tools,
  { groupOf, idOf, shift }: Goods
): void => {
  const save = (channel: string, values: object): Row =>
    call<{ readonly row: Row }>(`${channel}:save`, values).row;
  const versionOf = (channel: string, id: string): number =>
    call<{ readonly row: Row }>(`${channel}:get`, id).row.version;
  let asked = 0;
  const requestId = (): string => {
    asked += 1;
    return `ornek-${today}-${String(asked)}`;
  };
  const sell = (
    lines: readonly (readonly [product: string, quantity: number])[],
    payments: readonly Payment[] = [{ method: "cash" }],
    head: object = {}
  ): string => {
    const { id } = call<Row>("pos.cart.current");
    let cart: Row & { readonly total: number } = call("pos.cart.current");
    for (const [product, quantity] of lines)
      cart = call("pos.cart.add", {
        cart: id,
        product,
        quantity: Math.round(quantity * ONE),
      });
    if (Object.keys(head).length > 0)
      cart = call("pos.cart.head", {
        cart: id,
        version: cart.version,
        ...head,
      });
    const said = payments.reduce((sum, { amount = 0 }) => sum + amount, 0);
    return call<Row>("pos.cart.complete", {
      cart: id,
      version: cart.version,
      requestId: requestId(),
      payments: payments.map((payment) => ({
        amount: cart.total - said,
        ...payment,
      })),
    }).id;
  };
  const people = new Map<string, string>(
    (
      [
        ["Ayşe Yılmaz", "05325550303"],
        ["Mehmet Demir", "05335550404"],
        ["Elif Kara", "05345550505"],
        ["Hasan Çelik", "05355550606"],
      ] as const
    ).map(([name, phone]) => [
      name,
      save("party.contact", {
        name,
        kind: "customer",
        phone,
        // Whoever takes an invoice, with what its file asks for.
        ...(name === "Hasan Çelik"
          ? {
              tax_number: "10000000146",
              address: "Moda Cad. No: 12",
              district: "Kadıköy",
              city: "İstanbul",
            }
          : {}),
      }).id,
    ])
  );
  const person = (name: string): string => people.get(name) as string;

  const cashiers = has("staff")
    ? [
        { name: "Zeynep Aydın", title: "Kasiyer", discount_limit: 500 },
        { name: "Can Öztürk", title: "Kasiyer", discount_limit: 500 },
      ].map((values) => save("staff.employee", values).id)
    : [];
  if (has("promotions"))
    save("promotions.campaign", {
      name: "3 al 2 öde: Makarna",
      kind: "buy_pay",
      buy: 3,
      pay: 2,
      products: [idOf("Makarna 500 g")],
      valid_from: shift(today, -3),
      valid_to: shift(today, 11),
    });

  const readDay = () => call<Day>("treasury.session.read");
  // A till the shop opened itself has no evenings before: the sample begins with today's.
  const isNew = isTillNew();
  if (has("treasury"))
    on(isNew ? shift(today, -7) : today, () => {
      call("treasury.expense", {
        account: readDay().tills[0]?.accountId,
        amount: tl(20_000),
        kind: "income",
        description: "Açılış parası",
      });
    });
  const baskets: readonly (readonly (readonly [string, number])[])[] = [
    [
      ["Ekmek 200 g", 3],
      ["Çay 1 kg", 1],
    ],
    [
      ["Pirinç 1 kg", 2],
      ["Makarna 500 g", 3],
      ["Domates", 1.35],
    ],
    [
      ["Su 0,5 L", 6],
      ["Muz", 0.82],
    ],
    [["Bulaşık deterjanı 750 ml", 1]],
  ];
  if (has("pos") && isNew)
    for (let back = 6; back >= 1; back -= 1)
      on(shift(today, -back), () => {
        baskets.forEach((basket, index) => {
          if ((back + index) % 3 === 0) return;
          const head =
            cashiers.length === 0 ? {} : { staff: cashiers[index % 2] };
          const lines = basket.map(
            ([name, quantity]) => [idOf(name), quantity] as const
          );
          if (index === 1 && back % 2 === 0)
            sell(lines, [{ method: "account" }], {
              ...head,
              customer: person(back === 4 ? "Ayşe Yılmaz" : "Mehmet Demir"),
            });
          else
            sell(
              lines,
              [{ method: (back + index) % 2 === 0 ? "card" : "cash" }],
              head
            );
        });
        call("treasury.session.close", {
          counts: readDay().tills.map(({ comparisons, summary }) => ({
            sessionId: summary.session.id,
            counted: summary.expected,
            comparisons: comparisons.map((row) => ({
              ...row,
              reported: row.expected,
            })),
          })),
        });
      });
  if (has("pos")) {
    sell(
      [
        [idOf("Ayçiçek yağı 5 L"), 1],
        [idOf("Ekmek 200 g"), 2],
      ],
      [{ method: "cash", amount: tl(200) }, { method: "card" }]
    );
    sell([[idOf("Çay 1 kg"), 2]], [{ method: "account" }], {
      customer: person("Hasan Çelik"),
    });
  }

  jeweller();
  pharmacy();

  /** Scrap taken at the counter, coins, a piece sold and four pieces left for repair. */
  function jeweller(): void {
    if (!has("repairs") || !has("pricing")) return;
    const scrap = save("catalog.product", {
      name: "Hurda 22 ayar",
      group: groupOf("Takı"),
      unit: "g",
      gold: "scrap",
      carat: "22",
      vat_rate: 0,
    });
    save("catalog.product", {
      name: "Çeyrek altın",
      group: groupOf("Takı"),
      unit: "adet",
      gold: "coin",
      price_key: "coin.quarter",
      vat_rate: 0,
      opening_stock: 25 * ONE,
      purchase_price: 10_050 * ONE,
    });
    save("pricing.labour", { carat: "22", sell: 60, least: 40 });
    save("pricing.labour", { carat: "14", sell: 180, least: 120 });
    call("pos.buyback", {
      requestId: requestId(),
      contact: person("Ayşe Yılmaz"),
      items: [{ product: scrap.id, gross: grams(1.85) }],
      payments: [{ method: "cash", amount: buyWorth(scrap.id, 1.85) }],
    });
    const workshop = save("party.contact", {
      name: "Usta Atölyesi",
      kind: "supplier",
      phone: "02125550707",
    });
    // The gold till's own stock, and what the workshop is owed for its last work.
    const goldTill = save("treasury.account", {
      name: "Has altın kasası",
      kind: "cash",
      currency: "HAS-G",
    });
    call("treasury.expense", {
      account: goldTill.id,
      amount: 40_000,
      kind: "income",
      rate: 5_999_400_000,
      description: "Açılış altını",
    });
    call("party.movement.post", {
      contact: workshop.id,
      kind: "gold_debt",
      amount: 12_500,
    });
    const jobs = (
      [
        ["Ayşe Yılmaz", "22 ayar bilezik", "Kilidi değişecek", 12.4, 3],
        ["Elif Kara", "14 ayar kolye", "Kopan halka kaynatılacak", 4.75, 1],
        ["Hasan Çelik", "Tektaş yüzük", "Bir numara büyütülecek", 3.1, 5],
        ["Mehmet Demir", "Gümüş künye", "Cila yapılacak", 18.2, 2],
      ] as const
    ).map(([name, piece, wanted, weight, days], index) =>
      call<Row>("repairs.intake", {
        contact: person(name),
        piece,
        wanted,
        quantity: grams(weight),
        workshop: workshop.id,
        dueOn: shift(today, days),
        fee: tl(350 + index * 150),
      })
    );
    const advance = (job: Row | undefined, to: string): void => {
      const id = job?.id as string;
      const { job: row } = call<{ job: Row }>("repairs.detail", { job: id });
      call("repairs.advance", { job: id, version: row.version, to });
    };
    advance(jobs[0], "workshop");
    advance(jobs[1], "workshop");
    call("repairs.returnMeasure", {
      job: jobs[1]?.id,
      quantity: grams(4.72),
    });
    advance(jobs[1], "ready");
  }

  function buyWorth(product: string, weight: number): number {
    return call<{ readonly value: number }>("pos.goods.value", {
      product,
      gross: grams(weight),
    }).value;
  }

  /** Boxes with a karekod, a finished and a waiting prescription, a report and the fridge. */
  function pharmacy(): void {
    if (!has("claims")) return;
    const medicines = (
      [
        ["Parol 500 mg 20 tablet", "8699500000010", 68.4, false],
        ["Augmentin 1000 mg 14 tablet", "8699500000027", 187.9, false],
        ["Xanax 0,5 mg 50 tablet", "8699500000034", 96.2, true],
      ] as const
    ).map(([name, barcode, price, controlled]) => ({
      barcode,
      id: save("catalog.product", {
        name,
        group: groupOf("İlaç"),
        barcode,
        tracking: "box",
        unit: "adet",
        vat_rate: 1_000,
        sale_price: Math.round(price * ONE),
        purchase_price: Math.round(price * 0.78 * ONE),
        medicine: true,
        controlled,
      }).id,
    }));
    const boxOf = (index: number, serial: number): string =>
      `]d201${(medicines[index]?.barcode ?? "").padStart(14, "0")}21K${String(serial)}${GS}17${shift(today, 400).slice(2).replaceAll("-", "")}10P${String(index)}`;
    const depot = save("party.contact", {
      name: "Marmara Ecza Deposu",
      kind: "supplier",
      phone: "02165550808",
    });
    const receiving = call<Row>("purchase.receiving.start", {
      source: "manual",
      supplier: depot.id,
      number: "MED2026000002210",
    });
    for (const index of [0, 1, 2])
      for (const serial of [1, 2, 3, 4, 5])
        call("purchase.receiving.scan", {
          id: receiving.id,
          code: boxOf(index, serial),
        });
    call("purchase.receiving.post", {
      id: receiving.id,
      version: versionOf("purchase.receiving", receiving.id),
    });
    const sgk = save("party.contact", { name: "SGK", kind: "institution" });
    save("claims.report", {
      patient: person("Elif Kara"),
      report_no: "RAP-20418",
      diagnosis: "I10",
      substances: "Amlodipin",
      starts_on: shift(today, -300),
      ends_on: shift(today, 5),
    });
    const claim = (
      name: string,
      boxes: readonly string[],
      day = today
    ): string => {
      const { id } = save("claims.claim", {
        patient: person(name),
        institution: sgk.id,
        claim_on: day,
        kind: "normal",
      });
      for (const text of boxes)
        call("claims.claim.addLine", { claim: id, text });
      return id;
    };
    const complete = (
      id: string,
      authNo: string,
      [patientShare, institutionShare, examFee]: readonly [
        number,
        number,
        number,
      ]
    ): void => {
      const { claim: row } = call<{ claim: Row }>("claims.claim.detail", {
        claim: id,
      });
      call("claims.claim.complete", {
        claim: id,
        version: row.version,
        requestId: requestId(),
        approval: {
          authNo,
          patientShare: tl(patientShare),
          institutionShare: tl(institutionShare),
          examFee: tl(examFee),
        },
        payments: [{ method: "cash", amount: tl(patientShare + examFee) }],
      });
    };
    complete(
      claim("Elif Kara", [boxOf(0, 1), boxOf(1, 1)]),
      "3JX72K9",
      [51.26, 205.04, 20]
    );
    // Last month's prescription, its month closed and invoiced to the institution.
    const lastMonth = shift(`${today.slice(0, 7)}-01`, -3);
    complete(
      claim("Mehmet Demir", [boxOf(1, 2)], lastMonth),
      "3HT40M2",
      [37.58, 150.32, 20]
    );
    const month = (): Row & { readonly period: string } =>
      call<{ rows: readonly (Row & { readonly period: string })[] }>(
        "claims.period:list",
        { limit: 50 }
      ).rows.find(({ period }) =>
        period.includes(lastMonth.slice(0, 7))
      ) as never;
    call("claims.period.check", {
      period: month().id,
      version: month().version,
    });
    call("claims.period.finalize", {
      period: month().id,
      version: month().version,
      reference: "SNL-1120",
    });
    claim("Hasan Çelik", [boxOf(2, 1)]);
    save("stock.item-debt", {
      contact: person("Hasan Çelik"),
      product: medicines[0]?.id,
      quantity: ONE,
      kind: "held_for_customer",
      note: "Yarın alacak",
    });
    if (has("cooler"))
      for (const [back, value, note] of [
        [3, 48, undefined],
        [2, 51, undefined],
        [1, 93, "Kapı açık kalmıştı, kapatıldı"],
        [0, 46, undefined],
      ] as const)
        on(shift(today, -back), () => {
          call("cooler.reading.add", {
            cooler: "Buzdolabı",
            value,
            ...(note === undefined ? {} : { note }),
          });
        });
  }
};
