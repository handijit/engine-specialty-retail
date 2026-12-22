// What an input's schema refuses is read by the user: no schema library's English reaches a form.
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { sayInputsInTurkish } from "../../lib/sqlite/input-texts";

const said = (schema: z.ZodType, value: unknown): string | undefined =>
  schema.safeParse(value).error?.issues[0]?.message;

describe("the inputs' faults", () => {
  it("are said in Turkish, a schema's own sentence first", () => {
    sayInputsInTurkish();
    expect(said(z.number().max(5), 9)).toBe("Değer çok büyük.");
    expect(said(z.string().max(5), "uzun yazı")).toBe(
      "En çok 5 karakter yazılabilir."
    );
    expect(said(z.array(z.string()).max(1), ["a", "b"])).toBe(
      "En çok 1 satır olabilir."
    );
    expect(said(z.number().min(5), 1)).toBe("Değer çok küçük.");
    expect(said(z.string().min(1), "")).toBe("Bu alan boş bırakılamaz.");
    expect(said(z.array(z.string()).min(1), [])).toBe(
      "En az bir satır gerekir."
    );
    expect(said(z.string(), undefined)).toBe("Bu alan boş bırakılamaz.");
    expect(said(z.string(), null)).toBe("Bu alan boş bırakılamaz.");
    expect(said(z.string(), 4)).toBe("Geçersiz değer.");
    expect(said(z.string().min(1, "Adı yazın."), "")).toBe("Adı yazın.");
  });
});
