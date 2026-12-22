import { useEngine } from "@handijitcom/app-kit/program-react";
import { sheetLines } from "@handijitcom/engine-specialty-retail";
import type {
  SheetCell,
  SheetLine,
} from "@handijitcom/engine-specialty-retail";
import { toast } from "@handijitcom/ui";
import { useState } from "react";

type Sheet = {
  readonly fileName: string;
  readonly rows: readonly (readonly SheetCell[])[];
};

const UNREADABLE = {
  quantity:
    "Dosyada Barkod ya da Ürün adı ile Miktar sütunu bulunamadı. İlk satıra sütun adlarını yazın.",
  price:
    "Dosyada Barkod ile Fiyat sütunu bulunamadı. İlk satıra sütun adlarını yazın.",
} as const;

/** Reads the first sheet of an Excel or CSV file the user picks; null when none was picked. */
const useSheet = (): {
  readonly isReading: boolean;
  readonly readSheet: () => Promise<Sheet | null>;
  /** The same as lines with a code and what is needed; a file without them is said. */
  readonly readLines: (needed: keyof typeof UNREADABLE) => Promise<{
    readonly fileName: string;
    readonly lines: readonly SheetLine[];
  } | null>;
} => {
  const { client } = useEngine();
  const [isReading, setReading] = useState(false);
  const readSheet = async (): Promise<Sheet | null> => {
    setReading(true);
    try {
      const { error, fileName, sheets } = await client.transfer.readSheet();
      if (error !== null) toast.error(error);
      const [first] = sheets;
      return error !== null || fileName === null || first === undefined
        ? null
        : { fileName, rows: first.rows };
    } finally {
      setReading(false);
    }
  };
  return {
    isReading,
    readSheet,
    readLines: async (needed) => {
      const sheet = await readSheet();
      if (sheet === null) return null;
      const lines = sheetLines(sheet.rows, needed)?.filter(
        ({ code }) => code !== ""
      );
      if (lines !== undefined && lines.length > 0)
        return { fileName: sheet.fileName, lines };
      toast.error(UNREADABLE[needed]);
      return null;
    },
  };
};

export type { Sheet };
export { useSheet };
