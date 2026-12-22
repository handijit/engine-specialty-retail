import type { DataContext } from "@handijitcom/data/sqlite";
import type { Outputs } from "@handijitcom/doc-template/sqlite";
import {
  createDocTemplateStore,
  createOutputs,
} from "@handijitcom/doc-template/sqlite";
import type { RetailProgramDefinition } from "@handijitcom/engine-specialty-retail";
import { SETTING_DEFAULTS } from "@handijitcom/engine-specialty-retail";
import {
  companyLetterhead,
  createCompanyClock,
  createSettingStore,
} from "@handijitcom/engine-kit/sqlite";
import type {
  CompanyClock,
  EngineWorld,
  OperationWorld,
  SettingStore,
} from "@handijitcom/engine-kit/sqlite";

import { SETTING_TABLE } from "./schema";

/** What a world is made with. */
type WorldOptions = {
  readonly program: RetailProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()`). */
  readonly stylesheet: string;
};

/** One open file's services (`createWorld`). */
type RetailWorld = EngineWorld & {
  readonly program: RetailProgramDefinition;
  readonly data: DataContext;
  readonly operations: OperationWorld;
  readonly clock: CompanyClock;
  readonly settings: SettingStore;
  readonly outputs: Outputs;
};

/**
 * One open file's services, made once and handed to every module: engine-kit's world, the
 * company's clock, the settings and the outputs. A module adds the domain services it owns.
 */
const createWorld = (
  engine: EngineWorld,
  { program, stylesheet }: WorldOptions
): RetailWorld => {
  const { context, undo } = engine;
  const { data, transaction } = context;
  const operations: OperationWorld = {
    isModuleOn: program.isModuleOn,
    track: undo.track,
    transaction,
  };
  return {
    ...engine,
    program,
    data,
    operations,
    clock: createCompanyClock(data),
    settings: createSettingStore(data, {
      table: SETTING_TABLE,
      defaults: SETTING_DEFAULTS,
    }),
    outputs: createOutputs({
      data,
      store: createDocTemplateStore(data),
      company: () => companyLetterhead(data),
      stylesheet,
    }),
  };
};

export type { RetailWorld, WorldOptions };
export { createWorld };
