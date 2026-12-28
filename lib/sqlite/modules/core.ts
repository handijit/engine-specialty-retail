import { VAT_RATE_SETTING } from "@handijitcom/app-kit";
import { documentChoiceOps } from "@handijitcom/doc-template/sqlite";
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

const rate = z.number().int().min(0).max(10_000);

const RULES: Readonly<Record<string, z.ZodType>> = {
  [SETTING.countLimit]: z.number().int().min(0),
  [SETTING.expiryDays]: z.number().int().min(1).max(3_650),
  [SETTING.scanner]: z.object({
    minLength: z.number().int().min(2).max(32),
    maxInterKeyMs: z.number().int().min(10).max(150),
    suffix: z.enum(["enter", "tab", "any"]),
    repairLayout: z.boolean(),
  }),
  [SETTING.repairTolerance]: z.number().int().min(0).max(100_000),
  [SETTING.discountLimit]: rate,
  [SETTING.staffLimits]: z.record(IN.id, rate),
  [VAT_RATE_SETTING]: rate,
  [SETTING.reminderDays]: z.number().int().min(1).max(365),
  [SETTING.coolers]: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Buzdolabının adını yazın.").max(60),
        min: z.number().int().min(-400).max(400),
        max: z.number().int().min(-400).max(400),
      })
    )
    .max(20)
    .refine(
      (coolers) => coolers.every(({ max, min }) => min < max),
      "En düşük sıcaklık en yüksekten küçük olmalı."
    )
    .refine(
      (coolers) =>
        new Set(coolers.map(({ name }) => name)).size === coolers.length,
      "Bu adla bir buzdolabı var."
    ),
  [SETTING.scale]: z.object({
    baudRate: z.number().int().min(300).max(921_600),
    unit: z.enum(["g", "kg"]),
  }),
  [SETTING.labelPrinter]: z.string().max(300),
  [SETTING.customerScreen]: z.string().max(64),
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
  read,
  registry,
  settings,
  undo,
}: RetailWorld): OperationTable => ({
  ...settingsOps(operations, {
    settings,
    schemaOf,
    terms: program.terms,
    // The IBAN written on a bank account is offered to the papers, not asked for again.
    bankAccounts: () =>
      read.all<{ bank: string; iban: string }>(
        `SELECT COALESCE(NULLIF(bank_name, ''), name) AS bank, iban FROM treasury_account
          WHERE kind = 'bank' AND is_active = 1 AND deleted_at IS NULL AND iban <> '' ORDER BY name`
      ),
  }),
  ...operationTable(operations, "core", {
    "core.undo.peek": operation({
      input: IN.noInput,
      run: () => {
        const step = undo.peek();
        return step === null ? null : { step: step.to, label: step.label };
      },
    }),
    // `step` is the one a message offered: what was written after it is not taken back for it.
    "core.undo": operation({
      input: z.object({ step: z.number().int().optional() }).default({}),
      write: true,
      run: ({ step: asked }) => {
        if (asked !== undefined && undo.peek()?.to !== asked)
          refuse(
            "WRONG_STATUS",
            "Ardından başka bir değişiklik yapıldı; bu işlem artık geri alınmaz."
          );
        const step = undo.undo();
        if (step === null)
          return refuse("NOT_FOUND", "Geri alınacak bir işlem yok.");
        for (const listen of registry.undoListeners) listen();
        return { label: step.label };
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
    // app-kit's `DOCUMENT_CHOICE_CHANNELS`: Ayarlar › Belge seçenekleri asks by these names.
    "core.document.choices": operation({
      input: z.unknown(),
      run: documentChoiceOps(outputs).get,
    }),
    "core.document.choices.save": operation({
      input: z.unknown(),
      undo: "Belge seçenekleri değişti",
      run: documentChoiceOps(outputs).save,
    }),
    // A paper is kept by the operation that issues it (ORTAK section 15), never by a look at it.
    "outputs.render": operation({
      input: outputItem,
      run: (item) => outputs.render(item, { keep: false }),
    }),
    "outputs.merge": operation({
      input: z.object({ items: z.array(outputItem).min(1) }),
      run: ({ items }) => outputs.merge(items, { keep: false }),
    }),
    "outputs.excel": operation({ input: outputItem, run: outputs.excel }),
  }),
});

export { coreModule };
