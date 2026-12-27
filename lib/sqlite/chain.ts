import { ACCESS_MODULE } from "@handijitcom/access/sqlite";
import { DOC_TEMPLATE_MODULE } from "@handijitcom/doc-template/sqlite";
import { ATTACHMENT_MODULE } from "@handijitcom/domain-attachment/sqlite";
import { COMMERCIAL_DOCUMENT_MODULE } from "@handijitcom/domain-commercial-document/sqlite";
import { CUSTOM_FIELD_MODULE } from "@handijitcom/domain-custom-field/sqlite";
import { EMPLOYEE_MODULE } from "@handijitcom/domain-employee/sqlite";
import { PARTY_MODULE } from "@handijitcom/domain-party/sqlite";
import { POS_MODULE } from "@handijitcom/domain-pos/sqlite";
import { PRICING_MODULE } from "@handijitcom/domain-pricing/sqlite";
import { PRODUCT_MODULE } from "@handijitcom/domain-product/sqlite";
import { PROMOTION_MODULE } from "@handijitcom/domain-promotion/sqlite";
import { REMINDER_MODULE } from "@handijitcom/domain-reminder/sqlite";
import { STOCK_MODULE } from "@handijitcom/domain-stock/sqlite";
import { TAX_MODULE } from "@handijitcom/domain-tax/sqlite";
import { TREASURY_MODULE } from "@handijitcom/domain-treasury/sqlite";
import { WORK_ORDER_MODULE } from "@handijitcom/domain-work-order/sqlite";
import { PRINT_MODULE } from "@handijitcom/print/sqlite";
import { REPORT_MODULE } from "@handijitcom/report/sqlite";
import { WORKFLOW_MODULE } from "@handijitcom/workflow/sqlite";
import { defineEngineModule } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  EngineModuleSpec,
} from "@handijitcom/engine-kit/sqlite";

import {
  ENGINE,
  RETAIL_SCHEMA_V1_SQL,
  RETAIL_SCHEMA_V2_SQL,
  RETAIL_SCHEMA_V3_SQL,
  RETAIL_TABLES,
} from "./schema";

/** The packages' tables, in the engine document's order (section 3.3). */
const PACKAGE_MODULES: readonly EngineModuleSpec[] = [
  ACCESS_MODULE,
  WORKFLOW_MODULE,
  PRINT_MODULE,
  REPORT_MODULE,
  DOC_TEMPLATE_MODULE,
  PARTY_MODULE,
  TAX_MODULE,
  CUSTOM_FIELD_MODULE,
  ATTACHMENT_MODULE,
  REMINDER_MODULE,
  PRODUCT_MODULE,
  STOCK_MODULE,
  COMMERCIAL_DOCUMENT_MODULE,
  TREASURY_MODULE,
  POS_MODULE,
  PRICING_MODULE,
  PROMOTION_MODULE,
  EMPLOYEE_MODULE,
  WORK_ORDER_MODULE,
];

/** The engine's own module. */
const RETAIL_MODULE: EngineModule = defineEngineModule({
  name: ENGINE.name,
  layer: "engine",
  tables: RETAIL_TABLES,
  steps: [RETAIL_SCHEMA_V1_SQL, RETAIL_SCHEMA_V2_SQL, RETAIL_SCHEMA_V3_SQL],
});

/** The migration chain (engine document section 3.3): it only ever grows. */
const RETAIL_MIGRATION_CHAIN: readonly EngineModule[] = Object.freeze([
  ...PACKAGE_MODULES.map((module) => defineEngineModule(module)),
  RETAIL_MODULE,
]);

export { RETAIL_MIGRATION_CHAIN, RETAIL_MODULE };
