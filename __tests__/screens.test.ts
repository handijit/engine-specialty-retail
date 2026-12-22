/// <reference types="vite/client" />
// What the engine's other tests do not see: main passes on only the channels of the list, and a
// dialog that is not the kit's drops what is typed in it without a question.
import {
  auditDialogs,
  auditEngineChannels,
} from "@handijitcom/engine-kit/testing";
import {
  RETAIL_CHANNELS,
  SETTING_DEFAULTS,
} from "@handijitcom/engine-specialty-retail";
import { expect, it } from "vitest";

import { openShop } from "./support/shop";

const PAGES = import.meta.glob<string>("../lib/react/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

it("lists every operation of the data process, and the screens call only listed ones", () => {
  expect(
    auditEngineChannels({
      channels: RETAIL_CHANNELS,
      operations: openShop().engine.ops,
      pages: PAGES,
      // The line of a sale a paper is printed of: a record type, called as its module is.
      names: [...Object.keys(SETTING_DEFAULTS), "pos.cart_line"],
    })
  ).toEqual([]);
});

it("asks before what is typed in a dialog is dropped", () => {
  expect(auditDialogs({ pages: PAGES })).toEqual([]);
});

/** The screens a module has to itself: opened only from a menu item of its own. */
const OWN_PAGES: Readonly<Record<string, readonly string[]>> = {
  claims: ["ClaimPages", "InstitutionPages", "PeriodPages"],
  cooler: ["CoolersPage"],
  expiry: ["ReturnPages", "product-dialogs"],
  idcheck: [],
  promotions: ["CampaignPages"],
  repairs: ["JobPages"],
  replenish: ["ReplenishPages"],
};

it("asks whether the program has a module before a shared screen calls it", () => {
  const unasked = Object.entries(OWN_PAGES).flatMap(([module, own]) =>
    Object.entries(PAGES)
      .filter(
        ([path, source]) =>
          !own.some((page) => path.endsWith(`/${page}.tsx`)) &&
          new RegExp(`"${module}\\.[a-z]`).test(source) &&
          !source.includes(`has("${module}")`)
      )
      .map(([path]) => `${path}: ${module}`)
  );
  // The patient's own tabs are there only with the prescriptions (`hasClaims`).
  expect(unasked).toEqual(["../lib/react/pages/PeoplePages.tsx: claims"]);
});
