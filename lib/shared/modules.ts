/**
 * The engine's modules (engine document section 2) in their order. A program has a module or it
 * does not, fixed when it is built; nothing in the program switches one.
 */
const MODULE_LIST = [
  "core",
  "party",
  "staff",
  "attachments",
  "messaging",
  "hardware",
  "catalog",
  "pricing",
  "stock",
  "count",
  "labels",
  "documents",
  "treasury",
  "billing",
  "purchase",
  "promotions",
  "pos",
  "expiry",
  "replenish",
  "repairs",
  "claims",
  "idcheck",
  "cooler",
  "shell",
  "sample",
  "transfer",
  "dashboard",
] as const;

type RetailModule = (typeof MODULE_LIST)[number];

/** The module a module needs: a program that has the first must have the second. */
const MODULE_NEEDS: Readonly<Record<string, string>> = Object.freeze({
  party: "core",
  staff: "party",
  attachments: "core",
  messaging: "party",
  hardware: "core",
  catalog: "party",
  pricing: "catalog",
  stock: "catalog",
  count: "stock",
  labels: "pricing",
  documents: "stock",
  treasury: "party",
  billing: "treasury",
  purchase: "labels",
  promotions: "catalog",
  pos: "billing",
  expiry: "labels",
  replenish: "purchase",
  repairs: "pos",
  claims: "pos",
  idcheck: "pos",
  cooler: "staff",
  dashboard: "core",
});

export type { RetailModule };
export { MODULE_LIST, MODULE_NEEDS };
