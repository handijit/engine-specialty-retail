// Ayarlar over the shop's own file: every read of its sections is one the data process answers.
import { screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { press, settled, show } from "../support/program";
import { openShop } from "../support/shop";
import type { Shop } from "../support/shop";

it("reads what every section of Ayarlar shows", async () => {
  const shop = openShop();
  const asked = new Set<string>();
  const refused: unknown[] = [];
  show({
    answer: ((channel: string, input?: unknown) => {
      const given = shop.answer<{ ok?: boolean } | null>(channel, input);
      asked.add(channel);
      if (given?.ok === false) refused.push([channel, input]);
      return given;
    }) as Shop["answer"],
  });
  await press("link", "Ayarlar");
  await settled();
  for (const name of ["Firma", "Belge serileri", "Cihazlar", "Örnek veri"])
    expect(screen.getByRole("heading", { name })).toBeTruthy();
  expect([...asked]).toEqual(
    expect.arrayContaining([
      "billing.series:list",
      "core.company.get",
      "core.document.choices",
      "core.settings.get",
      "sample.status",
    ])
  );
  expect(refused).toEqual([]);
});
