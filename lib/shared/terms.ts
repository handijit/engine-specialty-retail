import { createTerms } from "@handijitcom/engine-kit";

/**
 * The engine's words by key: a record names itself with them (`terms`) and a sector may say one
 * its own way with all its forms (`plural`, `acc`).
 */
const ENGINE_TERMS = createTerms({
  record: "Kayıt",
  "record.plural": "Kayıtlar",
  "record.acc": "kaydı",
});

export { ENGINE_TERMS };
