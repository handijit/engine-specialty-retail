import {
  operation,
  operationTable,
  settingsOps,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { LABEL_SIZES, SETTING } from "@handijitcom/engine-specialty-retail";
import { z } from "zod";

import { IN, refuse } from "../kit";
import type { RetailWorld } from "../world";

/** A message text of Ayarlar › Mesaj metinleri: never empty. */
const messageText = z
  .string()
  .trim()
  .min(1, "Mesaj metni boş kalmaz.")
  .max(4000);

const RULES: Readonly<Record<string, z.ZodType>> = {
  [SETTING.countLimit]: z.number().int().min(0),
  [SETTING.expiryDays]: z.number().int().min(1).max(3_650),
  [SETTING.scanner]: z.object({
    minLength: z.number().int().min(2).max(32),
    maxInterKeyMs: z.number().int().min(10).max(150),
    suffix: z.enum(["enter", "tab", "any"]),
    repairLayout: z.boolean(),
  }),
  [SETTING.labelPrinter]: z.string().max(300),
  [SETTING.drawer]: z.object({
    host: z.string().trim().max(255),
    port: z.number().int().min(1).max(65_535),
  }),
  ...Object.fromEntries(
    Object.entries(LABEL_SIZES).map(([key, sizes]) => [key, z.enum(sizes)])
  ),
};

/** The rule of a setting's value, by its key; a setting without one keeps any JSON value. */
const schemaOf = (key: string): z.ZodType | undefined =>
  key.startsWith("messaging.text.") ? messageText : RULES[key];

/** What a limit is about, by the setting that holds it. */
const LIMITS = { count_difference: SETTING.countLimit } as const;

const outputItem = z.object({
  output: z.string(),
  record: z.string(),
  layout: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
});

/** `core`: the settings, the program's words and the outputs main asks for. */
const coreModule = ({
  operations,
  outputs,
  program,
  settings,
  undo,
}: RetailWorld): OperationTable => ({
  ...settingsOps(operations, {
    settings,
    schemaOf,
    terms: program.terms,
  }),
  ...operationTable(operations, "core", {
    "core.undo.peek": operation({
      input: IN.noInput,
      run: () => {
        const step = undo.peek();
        return step === null ? null : { label: step.label };
      },
    }),
    "core.undo": operation({
      input: IN.noInput,
      write: true,
      run: () => {
        const step = undo.undo();
        return step === null
          ? refuse("NOT_FOUND", "Geri alınacak bir işlem yok.")
          : { label: step.label };
      },
    }),
    "core.limit.check": operation({
      input: z.object({
        topic: z.enum(["count_difference"]),
        value: z.number().int().min(0),
      }),
      run: ({ topic, value }) => {
        const limit = settings.read(LIMITS[topic]) as number;
        return { exceeded: value > limit, limit };
      },
    }),
    "outputs.render": operation({ input: outputItem, run: outputs.render }),
    "outputs.merge": operation({
      input: z.object({ items: z.array(outputItem).min(1) }),
      run: ({ items }) => outputs.merge(items),
    }),
    "outputs.excel": operation({ input: outputItem, run: outputs.excel }),
  }),
});

export { coreModule };
