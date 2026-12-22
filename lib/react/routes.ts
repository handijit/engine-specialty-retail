import type { LICENSE_SECTION } from "@handijitcom/app-kit/program-react";

/** Ayarlar's sections. */
type SettingsSection =
  | "company"
  | "messages"
  | "import"
  | "sample"
  | "backup"
  | typeof LICENSE_SECTION;

/** Every screen of the program: one route per screen, a record's page carries its id. */
type Route =
  | { readonly view: "today" }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSection };

export type { Route, SettingsSection };
