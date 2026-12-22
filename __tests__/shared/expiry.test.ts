import { expiryName } from "@handijitcom/engine-specialty-retail";
import { describe, expect, it } from "vitest";

describe("the name of a package's day", () => {
  it("is the product's own kind, a medicine's own word, and the stricter one while unknown", () => {
    const name = (expiryKind: string | null, isBox = false) =>
      expiryName({ expiryKind, isBox });
    expect(name("use_by")).toBe("Son tüketim tarihi");
    expect(name("best_before")).toBe("Tavsiye edilen tüketim tarihi");
    expect(name(null)).toBe("Son tüketim tarihi");
    expect(name("use_by", true)).toBe("Son kullanma tarihi");
  });
});
