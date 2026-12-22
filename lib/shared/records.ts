import type { RecordDefinition } from "@handijitcom/engine-kit";

import {
  BARCODE_RULE,
  CAMPAIGN,
  CASH_ACCOUNT,
  CLAIM,
  CLAIM_PERIOD,
  CONTACT,
  COOLER_READING,
  COUNT_SESSION,
  EMPLOYEE,
  ID_RULE,
  INVOICE,
  ITEM_DEBT,
  JOB,
  LABEL,
  LABOUR,
  LOT,
  MARGIN_TARGET,
  NOTICE,
  NUMBER_SERIES,
  PATIENT_REPORT,
  PRICE_RULE,
  PRODUCT,
  PRODUCT_GROUP,
  PURCHASE_ORDER,
  QUICK_KEY,
  RECEIVING,
  RESTRICTION,
  RETURN_LIST,
  SALE,
  SHORTAGE,
  SUPPLIER_TERM,
  UNIT,
  WAREHOUSE,
} from "./records/index";

/** The records engine-kit keeps itself (their tables come from the definition): none here. */
const RECORDS: readonly RecordDefinition[] = Object.freeze([]);

/** The records a domain package or the engine's own service keeps (`serviceRecordOps`). */
const SERVICE_RECORDS = Object.freeze([
  CONTACT,
  EMPLOYEE,
  CASH_ACCOUNT,
  SALE,
  INVOICE,
  NUMBER_SERIES,
  ID_RULE,
  PRODUCT_GROUP,
  PRODUCT,
  BARCODE_RULE,
  QUICK_KEY,
  PRICE_RULE,
  MARGIN_TARGET,
  LABOUR,
  CAMPAIGN,
  RESTRICTION,
  WAREHOUSE,
  UNIT,
  LOT,
  ITEM_DEBT,
  RETURN_LIST,
  COUNT_SESSION,
  LABEL,
  SUPPLIER_TERM,
  SHORTAGE,
  PURCHASE_ORDER,
  RECEIVING,
  JOB,
  CLAIM,
  CLAIM_PERIOD,
  PATIENT_REPORT,
  NOTICE,
  COOLER_READING,
]) as unknown as readonly RecordDefinition[];

/** Every record, in the order the export and the import list them. */
const ALL_RECORDS: readonly RecordDefinition[] = Object.freeze([
  ...RECORDS,
  ...SERVICE_RECORDS,
]);

/** Whether a record goes into the Excel export; one that declares no columns stays out. */
const isExported = (record: Pick<RecordDefinition, "export">): boolean =>
  record.export !== undefined;

/** Whether a spreadsheet can bring the record in. */
const isImported = (record: Pick<RecordDefinition, "import">): boolean =>
  record.import !== undefined;

export { ALL_RECORDS, isExported, isImported, RECORDS, SERVICE_RECORDS };
