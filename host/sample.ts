// The host's sample: a small market with weighed, dated and pieced goods, written through the
// engine's operations as a user would.
import type { RetailSampleScript } from "@handijitcom/engine-specialty-retail/sqlite";

import { tillSample } from "./sample-till";

const ONE = 10_000;

type Row = { readonly id: string; readonly version: number };
type Sampled = {
  readonly name: string;
  readonly group: string;
  readonly price: number;
  readonly cost: number;
  readonly vat?: number;
  readonly stock?: number;
  readonly critical?: number;
  readonly multiple?: number;
  readonly shelf?: string;
  readonly plu?: number;
  readonly grams?: number;
  readonly unit?: string;
  /** Batches: how many days they still have, and how many pieces. */
  readonly lots?: readonly (readonly [string, number, number])[];
};

const PRODUCTS: readonly Sampled[] = [
  {
    name: "Günlük süt 1 L",
    group: "Süt ürünleri",
    price: 42.5,
    cost: 34,
    critical: 24,
    multiple: 12,
    shelf: "D1",
    lots: [
      ["S-1207", 4, 18],
      ["S-1214", 11, 30],
    ],
  },
  {
    name: "Yoğurt 1 kg",
    group: "Süt ürünleri",
    price: 78.9,
    cost: 61,
    critical: 10,
    shelf: "D1",
    grams: 1_000,
    lots: [
      ["Y-88", -1, 3],
      ["Y-91", 9, 14],
    ],
  },
  {
    name: "Beyaz peynir 500 g",
    group: "Süt ürünleri",
    price: 169.9,
    cost: 128,
    critical: 8,
    shelf: "D2",
    grams: 500,
    lots: [["P-401", 26, 12]],
  },
  {
    name: "Tereyağı 250 g",
    group: "Süt ürünleri",
    price: 154,
    cost: 121,
    shelf: "D2",
    grams: 250,
    lots: [["T-77", 64, 20]],
  },
  {
    name: "Ekmek 200 g",
    group: "Fırın",
    price: 12.5,
    cost: 9,
    stock: 60,
    shelf: "F1",
    grams: 200,
  },
  {
    name: "Simit",
    group: "Fırın",
    price: 15,
    cost: 9.5,
    stock: 25,
    shelf: "F1",
  },
  {
    name: "Çay 1 kg",
    group: "Kuru gıda",
    price: 259.9,
    cost: 205,
    stock: 18,
    critical: 12,
    multiple: 6,
    shelf: "A3",
    grams: 1_000,
  },
  {
    name: "Pirinç 1 kg",
    group: "Kuru gıda",
    price: 84.9,
    cost: 66,
    stock: 9,
    critical: 20,
    multiple: 10,
    shelf: "A3",
    grams: 1_000,
  },
  {
    name: "Makarna 500 g",
    group: "Kuru gıda",
    price: 24.9,
    cost: 17.5,
    stock: 72,
    critical: 20,
    multiple: 20,
    shelf: "A4",
    grams: 500,
  },
  {
    name: "Ayçiçek yağı 5 L",
    group: "Kuru gıda",
    price: 429.9,
    cost: 362,
    stock: 3,
    critical: 6,
    multiple: 4,
    shelf: "A5",
  },
  {
    name: "Su 0,5 L",
    group: "İçecek",
    price: 8,
    cost: 4.2,
    vat: 100,
    stock: 144,
    critical: 48,
    multiple: 24,
    shelf: "B1",
  },
  {
    name: "Maden suyu 200 ml",
    group: "İçecek",
    price: 14.5,
    cost: 9.1,
    vat: 1_000,
    stock: 40,
    critical: 24,
    multiple: 24,
    shelf: "B1",
  },
  {
    name: "Bulaşık deterjanı 750 ml",
    group: "Temizlik",
    price: 74.9,
    cost: 52,
    vat: 2_000,
    stock: 22,
    critical: 6,
    shelf: "C2",
  },
  {
    name: "Tuvalet kâğıdı 12'li",
    group: "Temizlik",
    price: 189.9,
    cost: 141,
    vat: 1_000,
    stock: 5,
    critical: 8,
    multiple: 4,
    shelf: "C1",
  },
  {
    name: "Domates",
    group: "Manav",
    price: 39.9,
    cost: 26,
    stock: 34.5,
    plu: 12,
    unit: "kg",
  },
  {
    name: "Muz",
    group: "Manav",
    price: 89.9,
    cost: 64,
    stock: 12.75,
    plu: 14,
    unit: "kg",
  },
  {
    // Sold out: a delivery asks for its shelf label.
    name: "Toz şeker 1 kg",
    group: "Kuru gıda",
    price: 46.9,
    cost: 34,
    shelf: "A6",
  },
];

const PARENTS: Readonly<Record<string, string>> = {
  "Süt ürünleri": "Gıda",
  "Kuru gıda": "Gıda",
  Fırın: "Gıda",
  Manav: "Gıda",
};

/** The same EAN-13 for the same product every time, its check digit computed. */
const barcodeOf = (index: number): string => {
  const body = `869000${String(index + 1).padStart(6, "0")}`;
  const sum = [...body].reduce(
    (total, digit, at) => total + Number(digit) * (at % 2 === 0 ? 1 : 3),
    0
  );
  return `${body}${String((10 - (sum % 10)) % 10)}`;
};

const shift = (day: string, days: number): string =>
  new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);

export const SAMPLE: RetailSampleScript = (call, tools) => {
  const { has, on, today } = tools;
  /** A record's channels answer `{ row }`, an operation its value. */
  const save = (channel: string, values: object): Row =>
    call<{ readonly row: Row }>(`${channel}:save`, values).row;
  const versionOf = (channel: string, id: string): number =>
    call<{ readonly row: Row }>(`${channel}:get`, id).row.version;
  const groups = new Map<string, string>();
  const groupOf = (name: string): string => {
    const known = groups.get(name);
    if (known !== undefined) return known;
    const parent = PARENTS[name];
    const { id } = save("catalog.group", {
      name,
      ...(parent === undefined ? {} : { parent: groupOf(parent) }),
    });
    groups.set(name, id);
    return id;
  };
  const [wholesaler, dairy] = [
    {
      name: "Yıldız Toptan Gıda",
      tax_number: "1234567890",
      tax_office: "Kadıköy",
      phone: "02165550101",
      city: "İstanbul",
    },
    {
      name: "Ova Süt Dağıtım",
      tax_number: "9876543217",
      tax_office: "Pendik",
      phone: "02165550202",
      city: "İstanbul",
    },
  ].map((values) => save("party.contact", { ...values, kind: "supplier" })) as [
    Row,
    Row,
  ];

  const made = new Map<string, string>();
  on(shift(today, -40), () => {
    PRODUCTS.forEach((product, index) => {
      const { id } = save("catalog.product", {
        name: product.name,
        group: groupOf(product.group),
        barcode: product.plu === undefined ? barcodeOf(index) : null,
        unit: product.unit ?? "adet",
        tracking: product.lots === undefined ? "none" : "lot",
        vat_rate: product.vat ?? 100,
        sale_price: Math.round(product.price * ONE),
        purchase_price: Math.round(product.cost * ONE),
        origin: product.group === "Manav" ? "Türkiye" : null,
        scale_plu: product.plu ?? null,
        net_weight: product.grams ?? null,
        critical:
          product.critical === undefined ? null : product.critical * ONE,
        order_multiple:
          product.multiple === undefined ? null : product.multiple * ONE,
        shelf: product.shelf ?? null,
        ...(product.stock === undefined
          ? {}
          : { opening_stock: product.stock * ONE }),
      });
      made.set(product.name, id);
      for (const [lot, days, pieces] of product.lots ?? [])
        call("stock.enter", {
          product: id,
          quantity: pieces * ONE,
          lot,
          expires_on: shift(today, days),
        });
    });
  });
  const idOf = (name: string): string => made.get(name) as string;
  call("catalog.product.addBarcode", {
    product: idOf("Su 0,5 L"),
    code: "18690000000119",
    unit: "koli",
    factor: 24 * ONE,
  });
  save("catalog.barcode-rule", {
    name: "Reyon terazisi",
    prefix: "27",
    measure: "weight",
    item_digits: 5,
    value_digits: 5,
    decimals: 3,
  });
  const ring = save("catalog.product", {
    name: "Alyans 14 ayar",
    group: groupOf("Takı"),
    unit: "adet",
    tracking: "serial",
    vat_rate: 2_000,
    ...(has("idcheck")
      ? { gold: "jewel", carat: "14" }
      : { sale_price: 18_500 * ONE }),
    purchase_price: 14_200 * ONE,
  });
  for (const [grams, shelf] of [
    [3.42, "V1"],
    [4.1, "V2"],
  ] as const)
    save("stock.unit", {
      product: ring.id,
      gross: Math.round(grams * ONE),
      net: Math.round(grams * ONE),
      shelf,
    });
  if (has("labels")) call("labels.clear");

  if (has("pricing")) {
    for (const [days, rise] of [
      [-1, 1],
      [0, 1.01],
    ] as const)
      call("pricing.daily.save", {
        day: shift(today, days),
        rows: [
          { key: "gold.24", buy: 5_940, sell: 6_010 },
          { key: "gold.22", buy: 5_440, sell: 5_560 },
          { key: "gold.14", buy: 3_460, sell: 3_540 },
          { key: "gold.exchange", buy: 5_930, sell: 5_990 },
          { key: "coin.quarter", buy: 9_980, sell: 10_260 },
          { key: "currency.usd", buy: 42.6, sell: 42.9 },
        ].map(({ buy, key, sell }) => ({
          key,
          buy: Math.round(buy * rise * ONE),
          sell: Math.round(sell * rise * ONE),
        })),
      });
    save("pricing.margin", {
      group: groupOf("Kuru gıda"),
      target: 2_800,
      rounding: "x90",
    });
    on(shift(today, -12), () => {
      call("pricing.bulkChange", {
        groups: [groupOf("Temizlik")],
        change: { kind: "percent", percent: 800 },
        step: 10,
      });
    });
  }
  if (has("replenish")) {
    for (const [supplier, name, price, extra] of [
      [wholesaler, "Pirinç 1 kg", 65, { bonus_base: 10 * ONE, bonus: ONE }],
      [wholesaler, "Ayçiçek yağı 5 L", 355, { discount: 300 }],
      [wholesaler, "Tuvalet kâğıdı 12'li", 128, {}],
      [dairy, "Günlük süt 1 L", 33, {}],
    ] as const)
      save("replenish.supplier-term", {
        supplier: supplier.id,
        product: idOf(name),
        list_price: price * ONE,
        valid_from: shift(today, -30),
        ...extra,
      });
    save("replenish.shortage", {
      product: idOf("Simit"),
      quantity: 10 * ONE,
      note: "Sabah erken bitiyor",
    });
    const { orders } = call<{ orders: string[] }>("replenish.createOrders", {
      deliveryDate: shift(today, 2),
      rows: [
        {
          product: idOf("Ayçiçek yağı 5 L"),
          supplier: wholesaler.id,
          quantity: 8 * ONE,
        },
        {
          product: idOf("Tuvalet kâğıdı 12'li"),
          supplier: wholesaler.id,
          quantity: 12 * ONE,
        },
      ],
    });
    const order = orders[0] as string;
    call("replenish.order.finalize", {
      id: order,
      version: versionOf("replenish.order", order),
    });
  }
  if (has("purchase")) {
    const receive = (
      supplier: Row,
      number: string,
      rows: readonly (readonly [string, number, number])[]
    ) => {
      const { id } = call<Row>("purchase.receiving.start", {
        source: "manual",
        supplier: supplier.id,
        number,
      });
      for (const [name, pieces, price] of rows)
        call("purchase.receiving.line", {
          id,
          product: idOf(name),
          quantity: pieces * ONE,
          unitPrice: Math.round(price * ONE),
        });
      return id;
    };
    on(shift(today, -5), () => {
      const id = receive(wholesaler, "YLD2026000000412", [
        ["Makarna 500 g", 40, 17.2],
        ["Çay 1 kg", 12, 201.5],
        ["Su 0,5 L", 48, 4.1],
      ]);
      call("purchase.receiving.fill", { id });
      call("purchase.receiving.post", {
        id,
        version: versionOf("purchase.receiving", id),
      });
    });
    const open = receive(dairy, "OVA2026000001187", [
      ["Günlük süt 1 L", 24, 33.4],
      ["Tereyağı 250 g", 10, 119],
    ]);
    call("purchase.receiving.scan", {
      id: open,
      product: idOf("Günlük süt 1 L"),
      quantity: 24 * ONE,
      lot: "S-1221",
      expiresOn: shift(today, 16),
    });
  }
  if (has("count")) {
    const session = call<Row>("count.session.open", {
      scope: "group",
      ids: [groupOf("Temizlik")],
    });
    call("count.entry.set", {
      session: session.id,
      product: idOf("Bulaşık deterjanı 750 ml"),
      total: 21 * ONE,
    });
  }
  if (has("expiry")) {
    const { rows } = call<{
      rows: { lot: string; quantity: number; daysLeft: number }[];
    }>("expiry.list", {});
    const [oldest, next] = rows as [
      (typeof rows)[number],
      (typeof rows)[number],
    ];
    const list = save("expiry.return-list", {
      supplier: dairy.id,
      note: "Aralık iadesi",
    });
    call("expiry.returnList.add", {
      list: list.id,
      rows: [
        {
          lot: oldest.lot,
          quantity: oldest.quantity,
          reason: "Son tarihi geçti",
        },
      ],
    });
    call("expiry.discount", { lots: [next.lot], percent: 3_000 });
  }
  if (has("labels"))
    call("labels.enqueue", {
      products: [idOf("Pirinç 1 kg"), idOf("Makarna 500 g")],
    });
  tillSample(call, tools, { groupOf, idOf, shift });
};
