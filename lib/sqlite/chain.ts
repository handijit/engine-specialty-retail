import { DOC_TEMPLATE_MODULE } from "@handijitcom/doc-template/sqlite";
import { defineEngineModule } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  EngineModuleSpec,
} from "@handijitcom/engine-kit/sqlite";
import { REPORT_MODULE } from "@handijitcom/report/sqlite";

import { ENGINE, RETAIL_SCHEMA_V1_SQL, RETAIL_TABLES } from "./schema";

/** The packages' tables, in the engine document's order (section 3.3). */
const PACKAGE_MODULES: readonly EngineModuleSpec[] = [
  REPORT_MODULE,
  DOC_TEMPLATE_MODULE,
];

/** The engine's own module. */
const RETAIL_MODULE: EngineModule = defineEngineModule({
  name: ENGINE.name,
  layer: "engine",
  tables: RETAIL_TABLES,
  steps: [RETAIL_SCHEMA_V1_SQL],
});

/** The migration chain (engine document section 3.3): it only ever grows. */
const RETAIL_MIGRATION_CHAIN: readonly EngineModule[] = Object.freeze([
  ...PACKAGE_MODULES.map((module) => defineEngineModule(module)),
  RETAIL_MODULE,
]);

export { RETAIL_MIGRATION_CHAIN, RETAIL_MODULE };
