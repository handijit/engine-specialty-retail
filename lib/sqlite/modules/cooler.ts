import { COOLER_READING, SETTING } from "@handijitcom/engine-specialty-retail";
import type { Cooler } from "@handijitcom/engine-specialty-retail";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { IN, refuse } from "../kit";
import { RETAIL_TABLE } from "../schema";
import type { RetailWorld } from "../world";

/** 4,2 °C as a user reads it. */
const degrees = (tenths: number): string =>
  `${(tenths / 10).toLocaleString("tr-TR", { minimumFractionDigits: 1 })} °C`;

/** `cooler`: the day's temperature of every cooler, written by hand and never changed. */
const coolerModule = (world: RetailWorld): OperationTable => {
  const { clock, data, operations, read, record, settings, store } = world;
  const readings = store("cooler_reading");
  const coolers = (): readonly Cooler[] =>
    settings.read(SETTING.coolers) as unknown as readonly Cooler[];

  const kept = (): never =>
    refuse("WRONG_STATUS", "Sıcaklık kaydı değişmez ve silinmez.");
  const view = tableView(data, {
    table: RETAIL_TABLE.cooler_reading,
    joins:
      "LEFT JOIN employee_staff e ON e.id = t.staff_id LEFT JOIN party_contact c ON c.id = e.contact_id",
    select:
      "t.cooler, t.value_c10, t.measured_at, c.name AS staff_name, t.note, t.is_out",
    booleans: ["is_out"],
    read: (row) => ({
      value: degrees(row.value_c10 as number),
      note: row.note || null,
    }),
    search: "lower(t.cooler)",
    name: "t.id",
    sorts: { measured_at: "t.measured_at" },
    filters: {
      out: (value) => ({
        sql: `t.is_out = ${value === true ? "1" : "0"}`,
        params: [],
      }),
    },
  });
  const service: RecordService = { ...view, save: kept, remove: kept };

  return {
    ...record(COOLER_READING as never, service),
    ...operationTable(operations, "cooler", {
      "cooler.state": operation({
        input: IN.noInput,
        run: () => {
          const today = clock.today();
          return coolers().map((cooler) => {
            const last = read.one<{ value: number; at: string; day: string }>(
              `SELECT value_c10 AS value, measured_at AS at, day FROM retail_cooler_reading
                WHERE cooler = ? ORDER BY measured_at DESC, id DESC LIMIT 1`,
              cooler.name
            );
            return {
              ...cooler,
              last:
                last === undefined
                  ? null
                  : { ...last, text: degrees(last.value) },
              isMissing: last?.day !== today,
            };
          });
        },
      }),
      "cooler.reading.add": operation({
        input: z.object({
          cooler: z.string().trim().min(1, "Dolabı seçin.").max(60),
          /** Tenths of a degree. */
          value: z.number().int().min(-400).max(600),
          staff: IN.id.nullable().default(null),
          note: IN.note,
        }),
        write: true,
        run: ({ cooler, note, staff, value }) => {
          const known =
            coolers().find(({ name }) => name === cooler) ??
            refuse("NOT_FOUND", "Bu dolap Buzdolapları'nda yok.", {
              field: "cooler",
            });
          const isOut = value < known.min || value > known.max;
          if (isOut && note === "")
            refuse(
              "INVALID",
              `Sıcaklık ${degrees(known.min)} ile ${degrees(known.max)} dışında; ne yapıldığını yazın.`,
              { field: "note" }
            );
          const { id } = readings.insert({
            cooler,
            value_c10: value,
            is_out: isOut ? 1 : 0,
            day: clock.today(),
            measured_at: clock.now(),
            staff_id: staff,
            note,
          });
          return { id, isOut };
        },
      }),
    }),
  };
};

export { coolerModule, degrees };
