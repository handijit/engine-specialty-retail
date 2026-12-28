import { ONE, openShop } from "./shop";
import type { Row } from "./shop";
import { openCounter, request, tl } from "./till";

const GS = "\u001D";
const CODES = ["8690000000012", "8690000000029", "8690000000036"] as const;

type ClaimLine = {
  readonly id: string;
  readonly version: number;
  readonly boxes: number;
  readonly quantity: number;
  readonly retail: number;
  readonly institution: number;
  readonly patient: number;
  readonly warnings: readonly string[];
  readonly usage: object | null;
};
type ClaimView = {
  readonly claim: Row;
  readonly sale: { readonly id: string; readonly number: string } | null;
  readonly lines: readonly ClaimLine[];
};

/** A pharmacy with boxes of three medicines in stock; `day` moves its clock. */
const openPharmacy = () => {
  let at = Date.parse("2026-12-22T09:00:00.000Z");
  const shop = openCounter(openShop({ now: () => at }));
  const matrix = (code: string, serial: string): string =>
    `]d201${code.padStart(14, "0")}21${serial}${GS}1727013110K1`;
  const medicines = CODES.map((barcode, n) =>
    shop.product({
      name: `İlaç ${String(n + 1)}`,
      barcode,
      tracking: "box",
      sale_price: 100 * ONE,
      vat_rate: 1_000,
      medicine: true,
      controlled: n === 0,
    })
  );
  const depot = shop.supplier("Ecza Deposu");
  const receive = (code: string, serials: readonly string[]): Row => {
    const receiving = shop.call<Row>("purchase.receiving.start", {
      source: "manual",
      supplier: depot.id,
    });
    for (const serial of serials)
      shop.call("purchase.receiving.scan", {
        id: receiving.id,
        code: matrix(code, serial),
      });
    return shop.call<Row>("purchase.receiving.post", {
      id: receiving.id,
      version: receiving.version,
    });
  };
  const patient = shop.save("party.contact", {
    name: "Elif Kara",
    kind: "customer",
    phone: "0532 111 22 33",
  });
  const institution = shop.save("party.contact", {
    name: "SGK",
    kind: "institution",
  });
  const claim = (values: object = {}): Row =>
    shop.save("claims.claim", {
      patient: patient.id,
      institution: institution.id,
      claim_on: "2026-12-22",
      kind: "green",
      prescriber: "Dr. Can Er",
      external_ref: "E1",
      ...values,
    });
  const addBox = (row: Row, code: string, serial: string): ClaimView =>
    shop.call<ClaimView>("claims.claim.addLine", {
      claim: row.id,
      text: matrix(code, serial),
    });
  const detail = (row: Pick<Row, "id">): ClaimView =>
    shop.call<ClaimView>("claims.claim.detail", { claim: row.id });
  const finish = (row: Pick<Row, "id">, more: object = {}) =>
    ({
      claim: row.id,
      version: detail(row).claim.version,
      requestId: request(),
      ...more,
    }) as const;
  return {
    ...shop,
    medicines,
    depot,
    patient,
    institution,
    matrix,
    receive,
    claim,
    addBox,
    detail,
    finish,
    /** A finished prescription of one box: 20 lira from the patient, 80 from the institution. */
    given: (
      serial: string,
      more: Readonly<Record<string, unknown>> & {
        readonly examFee?: number;
      } = {},
      values: object = {}
    ): Row => {
      const row = claim(values);
      addBox(row, CODES[1], serial);
      shop.call(
        "claims.claim.complete",
        finish(row, {
          approval: {
            authNo: `T${serial}`,
            patientShare: tl(20),
            institutionShare: tl(80),
            accept: ["shares"],
            ...more,
          },
          payments: [{ method: "cash", amount: tl(20) + (more.examFee ?? 0) }],
        })
      );
      return detail(row).claim;
    },
    notices: (kind?: string) =>
      shop.rows(
        "claims.notice",
        kind === undefined ? {} : { filters: { kind: [kind] } }
      ),
    moveTo: (day: string): void => {
      at = Date.parse(`${day}T09:00:00.000Z`);
    },
  };
};

export type { ClaimView };
export { CODES, openPharmacy };
