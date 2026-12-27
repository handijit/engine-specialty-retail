import { EMPLOYEE, SETTING, omit } from "@handijitcom/engine-specialty-retail";
import { staffRecord } from "@handijitcom/domain-employee/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";

import { refuse } from "../kit";
import type { RetailWorld } from "../world";

/** Each person's own discount limit (`Pct2`), by their id. */
type StaffLimits = Readonly<Record<string, number>>;

/** Where a person's name must stay readable: they leave, they are not removed. */
const MENTIONS = [
  "SELECT 1 FROM pos_cart WHERE staff_id = ? AND deleted_at IS NULL",
  "SELECT 1 FROM retail_cooler_reading WHERE staff_id = ? AND deleted_at IS NULL",
];

/** `staff`: who works in the shop, and how much each may take off. */
const staffModule = ({
  data,
  employee,
  party,
  read,
  record,
  settings,
}: RetailWorld): OperationTable => {
  const limits = (): StaffLimits =>
    settings.read(SETTING.staffLimits) as StaffLimits;
  const service = staffRecord(data, employee, {
    contacts: party.contacts,
    extra: {
      read: (card) => ({ discount_limit: limits()[card.id] ?? null }),
      save: (id, { values }) => {
        if (!Object.hasOwn(values, "discount_limit")) return;
        const others = omit(limits(), id);
        const limit = (values.discount_limit ?? null) as number | null;
        settings.save(
          SETTING.staffLimits,
          limit === null ? others : { ...others, [id]: limit },
          settings.entry(SETTING.staffLimits).version ?? undefined
        );
      },
    },
  }) as unknown as RecordService;
  const checked =
    (act: RecordService["remove"]): RecordService["remove"] =>
    (item, previous) => {
      if (
        MENTIONS.some(
          (sql) => read.one(`${sql} LIMIT 1`, item.id) !== undefined
        )
      )
        refuse(
          "WRONG_STATUS",
          "Satışta adı geçen çalışan silinmez; Çalışıyor işaretini kaldırın."
        );
      return act(item, previous);
    };
  return record(EMPLOYEE as never, {
    ...service,
    remove: checked(service.remove),
    // An import taken back removes nobody "Sil" would keep.
    undoInsert: checked(service.undoInsert as RecordService["remove"]),
  });
};

export { staffModule };
export type { StaffLimits };
