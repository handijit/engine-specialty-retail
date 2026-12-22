import type { LICENSE_SECTION } from "@handijitcom/app-kit/program-react";

/** Ayarlar's sections. */
type SettingsSection =
  | "company"
  | "devices"
  | "groups"
  | "scale-labels"
  | "price-rules"
  | "margins"
  | "quick-keys"
  | "warehouses"
  | "labels"
  | "limits"
  | "messages"
  | "import"
  | "sample"
  | "backup"
  | typeof LICENSE_SECTION;

/** Every screen of the program: one route per screen, a record's page carries its id. */
type Route =
  | { readonly view: "today" }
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
  | { readonly view: "receiving"; readonly id: string }
  | { readonly view: "supplier-return" }
  | { readonly view: "return-lists" }
  | { readonly view: "return-list"; readonly id: string }
  | { readonly view: "replenish"; readonly tab?: string }
  | { readonly view: "order"; readonly id: string }
  | { readonly view: "suppliers" }
  | { readonly view: "supplier"; readonly id: string; readonly tab?: string }
  | { readonly view: "prices" }
  | { readonly view: "units"; readonly tab?: string }
  | { readonly view: "unit"; readonly id: string }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSection };

export type { Route, SettingsSection };
