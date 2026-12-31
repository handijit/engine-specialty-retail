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

it("a step of a task names its page's tab, whatever tab the page was left on", () => {
  const [, ...tasks] = toursOf(programWith(ITEMS), []);
  const unnamed = tasks.flatMap(({ id, steps }) =>
    steps
      .filter(
        ({ route }) =>
          route !== undefined && route.view !== "today" && !("tab" in route)
      )
      .map((step) => `${id}: ${step.id}`)
  );
  expect(tasks.length).toBeGreaterThan(5);
  expect(unnamed).toEqual([]);
});
