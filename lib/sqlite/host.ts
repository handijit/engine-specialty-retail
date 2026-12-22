import type { DataHost } from "@handijitcom/data/node";
import type { RetailProgramDefinition } from "@handijitcom/engine-specialty-retail";
import { RECORDS } from "@handijitcom/engine-specialty-retail";
import { createEngineDataHost } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  OperationTable,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { RETAIL_MIGRATION_CHAIN } from "./chain";
import { createGoods } from "./goods";
import { createLabels } from "./labels";
import { catalogModule } from "./modules/catalog";
import { coreModule } from "./modules/core";
import { countModule } from "./modules/count";
import { dashboardModule } from "./modules/dashboard";
import { expiryModule } from "./modules/expiry";
import { labelsModule } from "./modules/labels";
import { partyModule } from "./modules/party";
import { pricingModule } from "./modules/pricing";
import { purchaseModule } from "./modules/purchase";
import { replenishModule } from "./modules/replenish";
import { sampleModule } from "./modules/sample";
import { shellModule } from "./modules/shell";
import { stockModule } from "./modules/stock";
import { transferModule } from "./modules/transfer";
import { createPrices } from "./prices";
import { createPurchases } from "./purchase";
import { createScan } from "./scan";
import { ENGINE } from "./schema";
import { createWorld } from "./world";
import type { RetailWorld } from "./world";

type RetailDataHostOptions = {
  readonly program: RetailProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()` of `@handijitcom/print/node`). */
  readonly stylesheet: string;
  /** The sector's data part: its `paket_` tables, its operations and its sample. */
  readonly sector?: {
    readonly modules?: readonly EngineModule[];
    readonly operations?: (world: RetailWorld) => OperationTable;
    readonly sample?: SampleScript;
  };
  /** The clock in milliseconds; default `Date.now()`. */
  readonly now?: () => number;
};

const NO_SAMPLE: SampleScript = () => undefined;

/** The data process's host of a program on the engine, over `data.sqlite`. */
const createRetailDataHost = ({
  program,
  stylesheet,
  sector = {},
  now,
}: RetailDataHostOptions): DataHost =>
  createEngineDataHost({
    engine: ENGINE,
    databaseFile: "data.sqlite",
    modules: RETAIL_MIGRATION_CHAIN,
    records: RECORDS,
    isModuleOn: program.isModuleOn,
    text: program.text,
    ...(now === undefined ? {} : { now }),
    ...(sector.modules === undefined
      ? {}
      : { sector: { modules: sector.modules } }),
    operations: (engine) => {
      const world = createWorld(engine, { program, stylesheet });
      const prices = createPrices(world);
      const scan = createScan(world);
      const goods = createGoods(world);
      const labels = createLabels(world, { prices });
      const purchases = createPurchases(world, { goods });
      const operations = {
        ...coreModule(world),
        ...partyModule(world),
        ...catalogModule(world, { prices, scan }),
        ...pricingModule(world, { prices }),
        ...stockModule(world, { goods, labels }),
        ...countModule(world, { goods, prices, scan }),
        ...labelsModule(world, { labels }),
        ...purchaseModule(world, { labels, purchases, scan }),
        ...expiryModule(world, { goods, labels, prices, purchases }),
        ...replenishModule(world, { purchases }),
        ...shellModule(world, {
          sources: world.registry.sources,
          hasRecords: () =>
            world.read.one(
              "SELECT 1 FROM product_product WHERE deleted_at IS NULL LIMIT 1"
            ) !== undefined,
          scan,
        }),
        ...dashboardModule(world),
        ...transferModule(world),
        ...sampleModule(world, sector.sample ?? NO_SAMPLE),
        ...sector.operations?.(world),
      };
      world.outputs.install();
      if (program.isModuleOn("stock")) world.shop();
      if (program.isModuleOn("purchase")) purchases.installSeries();
      return operations;
    },
  });

export type { RetailDataHostOptions };
export { createRetailDataHost };
