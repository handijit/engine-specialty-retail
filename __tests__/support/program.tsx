// The whole program in a page over a shop's own file: what the screen tests share.
import {
  FIRST_RUN_SEEN,
  TOUR_OFFER_SEEN,
} from "@handijitcom/app-kit/program-react";
import { RetailProgram } from "@handijitcom/engine-specialty-retail/react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import { NOW } from "./shop";
import type { Shop } from "./shop";

/** Main's own answers; what the page asks of the data goes to the open file. */
const MAIN: Readonly<Record<string, unknown>> = {
  "program:seen": [FIRST_RUN_SEEN, TOUR_OFFER_SEEN],
  "core-theme:get": { source: "light", resolved: "light" },
  "license:get-state": {
    status: "active",
    holder: "Demir Market",
    keyLast4: "ABCD",
    expiresAt: null,
    daysLeft: null,
    lastCheckedAt: null,
    isLocal: true,
    activation: { pending: false, error: null },
  },
  "encryption:state": { status: "off" },
  "update:get-state": { status: "idle" },
  "backup:list": [],
};

/** What the preload exposes, with every channel there. */
const every = <Value,>(of: (channel: string) => Value): object =>
  new Proxy(
    {},
    {
      get: (_, channel) => of(String(channel)),
      getOwnPropertyDescriptor: (_, channel) => ({
        configurable: true,
        value: of(String(channel)),
      }),
    }
  );

/** A license that ended: the program reads, prints and exports, and writes nothing. */
const ENDED = {
  "license:get-state": {
    ...(MAIN["license:get-state"] as object),
    status: "expired",
  },
};

// The screens' day is the file's.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});

/** The whole program in a page, over the shop's file; `own`: other answers of main's. */
const show = (
  shop: Pick<Shop, "answer">,
  own: Readonly<Record<string, unknown>> = {}
): void => {
  const invoke = async (channel: string, input?: unknown): Promise<unknown> => {
    if (channel !== "program:invoke") return { ...MAIN, ...own }[channel];
    const asked = input as { channel: string; input?: unknown };
    return shop.answer(asked.channel, asked.input);
  };
  const bridge = { invoke, on: () => () => undefined };
  vi.stubGlobal("desktop", {
    invoke: every((channel) => (input: unknown) => invoke(channel, input)),
    on: every(() => bridge.on),
  });
  render(<RetailProgram program={PROGRAM} bridge={bridge as never} />);
};

/** What the page asked for has come. */
const settled = async (): Promise<void> => {
  for (let turn = 0; turn < 3; turn += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
};
const press = async (
  role: "button" | "link" | "tab",
  name: string | RegExp
): Promise<void> => {
  const [found] = await screen.findAllByRole(role, { name });
  fireEvent.click(found as HTMLElement);
  await settled();
};
/** A table's rows without its heading, once there are any. */
const rowsIn = async (name: string): Promise<HTMLElement[]> => {
  const table = await screen.findByRole("table", { name });
  await within(table).findAllByRole("cell");
  return within(table).getAllByRole("row").slice(1);
};
/** Types into a cell that is edited in its place and leaves it with Enter. */
const type = async (
  row: HTMLElement,
  column: RegExp,
  value: string
): Promise<void> => {
  fireEvent.click(within(row).getByRole("button", { name: column }));
  const box = await within(row).findByRole("textbox");
  fireEvent.change(box, { target: { value } });
  fireEvent.keyDown(box, { key: "Enter" });
  await settled();
};

/** Of what was found, what is on view: the tabs behind stay in the page, undrawn. */
const onView = <Found extends Element>(found: readonly Found[]): Found[] =>
  found.filter((each) => each.closest('[style*="none"]') === null);

/** What the user reads: the tabs behind the one on view stay in the page, undrawn. */
const shownText = (from: Element = document.body): string =>
  [...from.childNodes]
    .map((node) =>
      node instanceof HTMLElement
        ? node.style.display === "none"
          ? ""
          : shownText(node)
        : (node.textContent ?? "")
    )
    .join("");

export { ENDED, onView, press, rowsIn, settled, show, type, shownText };
