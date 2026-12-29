// A window nothing was typed in closes at once; one that was typed in asks first.
import { fireEvent, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { press, settled, show } from "../support/program";
import { openShop } from "../support/shop";

it("asks nothing before it closes a window opened only to look", async () => {
  show(openShop());
  await press("link", "Buzdolapları");
  await press("tab", /^Buzdolapları/u);
  const leave = async (): Promise<void> => {
    fireEvent.click(
      within(screen.getByTestId("cooler-dialog")).getByRole("button", {
        name: "Vazgeç",
      })
    );
    await settled();
  };
  await press("button", "Yeni buzdolabı");
  await leave();
  expect(screen.queryByRole("dialog")).toBeNull();
  await press("button", "Yeni buzdolabı");
  fireEvent.input(
    within(screen.getByTestId("cooler-dialog")).getByLabelText(/^Ad/u),
    { target: { value: "Aşı dolabı" } }
  );
  await leave();
  expect(
    screen.queryByRole("button", { name: "Yazmaya devam et" })
  ).not.toBeNull();
}, 60_000);
