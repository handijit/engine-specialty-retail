import type { SettingsSectionId } from "@handijitcom/app-kit/react";

type Exchange = {
  readonly sale: string;
  readonly lines: readonly {
    readonly line: string;
    readonly quantity: number;
  }[];
};

/** Every screen of the program: one route per screen, a record's page carries its id. */
type Route =
  | { readonly view: "today" }
  | {
      readonly view: "till";
      readonly tab?: string;
      /** Of Kasalar, only the tills or only the banks. */
      readonly kind?: "cash" | "bank";
      /** What a customer gives back, its worth counted towards the new sale. */
      readonly exchange?: Exchange;
    }
  | { readonly view: "sale"; readonly id: string }
  | {
      readonly view: "return";
      readonly sale?: string;
      /** Everything that may still come back is written already. */
      readonly isWhole?: boolean;
    }
  | { readonly view: "invoice"; readonly id: string }
  | { readonly view: "day-end" }
  | { readonly view: "account"; readonly id: string }
  | { readonly view: "buyback" }
  | { readonly view: "people"; readonly tab?: string }
  | { readonly view: "person"; readonly id: string; readonly tab?: string }
  | { readonly view: "campaigns"; readonly tab?: string }
  | { readonly view: "campaign"; readonly id: string }
  | { readonly view: "staff"; readonly tab?: string }
  | { readonly view: "jobs"; readonly tab?: string }
  | { readonly view: "new-job"; readonly contact?: string }
  | { readonly view: "job"; readonly id: string }
  | {
      readonly view: "claims";
      readonly tab?: string;
      /** Opens on the form of a new prescription. */
      readonly isNew?: boolean;
      /** Whose prescription it is, when it is opened from the person's page. */
      readonly patient?: string;
    }
  | { readonly view: "claim"; readonly id: string }
  | { readonly view: "periods"; readonly tab?: string }
  | { readonly view: "period"; readonly id: string }
  | { readonly view: "institutions" }
  | { readonly view: "institution"; readonly id: string }
  | { readonly view: "coolers"; readonly tab?: string }
  | { readonly view: "products"; readonly tab?: string }
  | { readonly view: "product"; readonly id: string; readonly tab?: string }
  /** Yeni ürün; a barcode read that is not registered comes with it. */
  | { readonly view: "new-product"; readonly barcode?: string }
  | { readonly view: "bulk-prices"; readonly tab?: string }
  | { readonly view: "official-prices" }
  | { readonly view: "counts" }
  | { readonly view: "new-count" }
  | { readonly view: "count"; readonly id: string; readonly tab?: string }
  | { readonly view: "receivings"; readonly tab?: string }
  | {
      readonly view: "new-receiving";
      readonly order?: string;
      readonly supplier?: string;
    }
  | { readonly view: "receiving"; readonly id: string; readonly tab?: string }
  | { readonly view: "supplier-return" }
  | { readonly view: "return-lists" }
  | { readonly view: "return-list"; readonly id: string }
  | { readonly view: "replenish"; readonly tab?: string }
  | { readonly view: "order"; readonly id: string }
  | { readonly view: "suppliers" }
  | { readonly view: "supplier"; readonly id: string; readonly tab?: string }
  | { readonly view: "prices"; readonly tab?: string }
  | { readonly view: "units"; readonly tab?: string }
  | { readonly view: "unit"; readonly id: string; readonly tab?: string }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSectionId };

const WRITE_VIEWS: ReadonlySet<Route["view"]> = new Set([
  "bulk-prices",
  "new-count",
  "new-job",
  "new-product",
  "new-receiving",
  "official-prices",
  "return",
  "supplier-return",
]);
/** The pages that are a form from the start: a read-only program opens none of them. */
const isWriteRoute = ({ view }: Route): boolean => WRITE_VIEWS.has(view);

export type { Exchange, Route };
export { isWriteRoute };
