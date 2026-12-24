// The general tour walks the whole sidebar: every item the program has, in the menu's order, then
// what stands under it.
import { MODULE_LIST } from "@handijitcom/engine-specialty-retail";
import type { MenuItemId } from "@handijitcom/engine-specialty-retail";
import { expect, it } from "vitest";

import { MENU } from "../lib/react/menu";
import { toursOf } from "../lib/react/tours";

const ITEMS = Object.keys(MENU) as MenuItemId[];
const programWith = (menu: readonly MenuItemId[]) => ({
  menu,
  term: (key: string) => `${key} word`,
  isModuleOn: (module: string) => MODULE_LIST.some((each) => each === module),
});

it.each([
  ["every item", ITEMS],
  ["the items of a program, in its own order", ["today", "staff", "till"]],
] as const)("tells of %s", (_, menu) => {
  const [general] = toursOf(programWith(menu), []);
  expect(general?.id).toBe("general");
  expect(general?.steps.map(({ id }) => id)).toEqual([
    ...menu,
    "settings",
    "help",
  ]);
  expect(general?.steps.slice(0, -2).map(({ title }) => title)).toEqual(
    menu.map((item) => `${MENU[item].term} word`)
  );
});
