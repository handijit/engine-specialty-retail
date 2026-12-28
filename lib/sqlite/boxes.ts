import type { SerialId } from "@handijitcom/domain-stock";

import { refuse } from "./kit";
import type { Scan } from "./scan";
import type { RetailWorld, VariantHead } from "./world";

/** A box or a piece in the stock, by what is read or typed of it. */
type Boxes = {
  /** Its data matrix, its own code or only its serial number; refused when it is not in the stock. */
  readonly find: (
    head: VariantHead,
    code: string
  ) => { readonly id: SerialId; readonly serialNo: string };
};

const createBoxes = (
  { read, stock }: Pick<RetailWorld, "read" | "stock">,
  { scan }: { readonly scan: Scan }
): Boxes => ({
  find: (head, code) => {
    const typed = code.trim();
    const say = (message: string): never =>
      refuse("INVALID", `${head.name}: ${message}`, { field: "code" });
    if (typed === "") return say("kutunun karekodunu okutun.");
    const scanned = scan(typed);
    if (scanned !== null && scanned.variant.variantId !== head.variantId)
      return say(`okutulan kod ${scanned.variant.name} ürününün.`);
    if (scanned !== null && scanned.serialNo === null)
      return say("bu, ürünün barkodu. Kutunun karekodunu okutun.");
    const serial = stock.serials.find(
      head.variantId,
      scanned?.serialNo ?? typed
    );
    if (serial === null) return say("bu kutu kayıtlı değil.");
    if (
      read.one(
        "SELECT 1 FROM stock_serial_state WHERE serial_id = ? AND status = 'in_stock'",
        serial.id
      ) === undefined
    )
      return say("bu kutu satılmış ya da çıkmış.");
    return { id: serial.id, serialNo: serial.serialNo };
  },
});

export type { Boxes };
export { createBoxes };
