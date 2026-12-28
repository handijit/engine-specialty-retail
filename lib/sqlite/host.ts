import type { DataHost } from "@handijitcom/data/node";
import type { RetailProgramDefinition } from "@handijitcom/engine-specialty-retail";
import { RECORDS } from "@handijitcom/engine-specialty-retail";
import { createPromotionService } from "@handijitcom/domain-promotion/sqlite";
import { createEngineDataHost } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  OperationTable,
} from "@handijitcom/engine-kit/sqlite";

import { createAccounts } from "./account";
import { RETAIL_MIGRATION_CHAIN } from "./chain";
import { dayLock } from "./day-lock";
import { createGold } from "./gold";
import { createCheckout } from "./checkout";
import { createBoxes } from "./boxes";
import { createClaims } from "./claims";
import { createExpired } from "./expired";
import { createGoods } from "./goods";
import { createIdCheck, createIdentities } from "./idcheck";
import { createLabels } from "./labels";
import { attachmentsModule } from "./modules/attachments";
import { billingModule } from "./modules/billing";
import { catalogModule } from "./modules/catalog";
import { claimsModule } from "./modules/claims";
import { coolerModule } from "./modules/cooler";
import { coreModule } from "./modules/core";
import { countModule } from "./modules/count";
import { dashboardModule } from "./modules/dashboard";
import { expiryModule } from "./modules/expiry";
import { idcheckModule, installIdRule } from "./modules/idcheck";
import { labelsModule } from "./modules/labels";
import { messagingModule } from "./modules/messaging";
import { partyModule } from "./modules/party";
import { posModule } from "./modules/pos";
import { pricingModule } from "./modules/pricing";
import { installRestrictions, promotionsModule } from "./modules/promotions";
import { purchaseModule } from "./modules/purchase";
import { repairsModule } from "./modules/repairs";
import { replenishModule } from "./modules/replenish";
import { sampleModule } from "./modules/sample";
import { shellModule } from "./modules/shell";
import { staffModule } from "./modules/staff";
import { stockModule } from "./modules/stock";
import { transferModule } from "./modules/transfer";
import { treasuryModule } from "./modules/treasury";
import { installNotices } from "./notices";
import { registerOutputs } from "./outputs";
import { createPrices } from "./prices";
import { createPurchases } from "./purchase";
import { createRestrictions } from "./restrictions";
import { createSales } from "./sales";
import { createScan } from "./scan";
import { ENGINE } from "./schema";
import { createTill } from "./till";
import type { RetailSampleScript } from "./sample-script";
import { hasOwnProducts, installSetup } from "./sector-setup";
import type { RetailSetupScript } from "./sector-setup";
import { createUsages } from "./usages";
import { FOLLOWED_SETTING } from "./card-follow";
import { createWorld } from "./world";
import type { RetailWorld } from "./world";

type RetailDataHostOptions = {
  readonly program: RetailProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()` of `@handijitcom/print/node`). */
  readonly stylesheet: string;
  /** The sector's data part: its `paket_` tables, its operations, its ready lists and its sample. */
  readonly sector?: {
    readonly modules?: readonly EngineModule[];
    readonly operations?: (world: RetailWorld) => OperationTable;
    readonly setup?: RetailSetupScript;
    readonly sample?: RetailSampleScript;
  };
  /** The clock in milliseconds; default `Date.now()`. */
  readonly now?: () => number;
};

const NO_SAMPLE: RetailSampleScript = () => undefined;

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
    // Before every write of the file, the undo's among them.
    beforeWrite: dayLock,
    ...(now === undefined ? {} : { now }),
    ...(sector.modules === undefined
      ? {}
      : { sector: { modules: sector.modules } }),
    operations: (engine) => {
      const world = createWorld(engine, { program, stylesheet });
      const accounts = createAccounts(world);
      const till = createTill(world);
      const gold = createGold(world);
      const prices = createPrices(world, { gold });
      const scan = createScan(world);
      const boxes = createBoxes(world, { scan });
      const expired = createExpired(world);
      const goods = createGoods(world, { expired });
      const usages = createUsages(world);
      const labels = createLabels(world, { prices, usages });
      const purchases = createPurchases(world, { goods });
      const promotions = createPromotionService(
        { ...world.data, now: world.clock.now },
        { catalog: world.product }
      );
      const restrictions = createRestrictions(world);
      const idCheck = createIdCheck(world);
      const identities = createIdentities(world, idCheck);
      const sales = createSales(world, {
        expired,
        gold,
        goods,
        idCheck,
        prices,
        promotions,
        restrictions,
        till,
      });
      const checkout = createCheckout(world, { sales, till });
      const claims = createClaims(world, { checkout, expired, sales, scan });
      registerOutputs(world, { accounts, claims, identities, sales });
      const operations = {
        ...coreModule(world),
        ...attachmentsModule(world),
        ...partyModule(world, { accounts }),
        ...staffModule(world),
        ...treasuryModule(world, { goods, till }),
        ...catalogModule(world, { prices, scan }),
        ...pricingModule(world, { prices }),
        ...stockModule(world, { boxes, gold, goods, labels }),
        ...countModule(world, { goods, prices, scan }),
        ...labelsModule(world, { labels }),
        ...purchaseModule(world, { boxes, labels, purchases, scan }),
        ...expiryModule(world, { expired, goods, labels, prices, purchases }),
        ...replenishModule(world, { purchases }),
        ...billingModule(world, { gold, goods, sales, till }),
        ...posModule(world, {
          accounts,
          checkout,
          identities,
          sales,
          scan,
          usages,
        }),
        ...repairsModule(world, { checkout, sales }),
        ...claimsModule(world, { claims, till, usages }),
        ...coolerModule(world),
        ...messagingModule(world),
        ...promotionsModule(world, { promotions, restrictions }),
        ...idcheckModule(world, { idCheck }),
        ...shellModule(world, {
          sources: world.registry.sources,
          hasRecords: () => hasOwnProducts(world),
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
      if (program.isModuleOn("documents")) world.invoices.ensureSeries();
      if (program.isModuleOn("promotions")) installRestrictions(world);
      if (program.isModuleOn("claims")) installNotices(world);
      if (program.isModuleOn("idcheck")) installIdRule(world);
      installSetup(world, operations, sector.setup);
      if (world.settings.entry(FOLLOWED_SETTING).version === null)
        world.context.transaction(() => {
          world.cards.catchUp();
          world.settings.save(FOLLOWED_SETTING, true);
        });
      return operations;
    },
  });

export type { RetailDataHostOptions };
export { createRetailDataHost };
