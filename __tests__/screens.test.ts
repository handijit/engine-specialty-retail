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
