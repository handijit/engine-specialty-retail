import type {
  BarFigure,
  BarFigureId,
  RetailProgramDefinition,
} from "@handijitcom/engine-specialty-retail";

import type { Route } from "./routes";

type Figure = {
  readonly kind: "count" | "money";
  readonly open: Route;
  /** Above none it waits for someone. */
  readonly isWarning?: boolean;
};

/** What each figure of the bottom bar is, and the list it opens: the figure is that list's own total. */
const figuresOf = ({
  menu,
}: Pick<RetailProgramDefinition, "menu">): Readonly<
  Record<BarFigureId, Figure>
> => ({
  "sold-today": { kind: "money", open: { view: "till", tab: "sales-today" } },
  cash: {
    kind: "money",
    open: { view: "till", tab: "accounts", kind: "cash" },
  },
  bank: {
    kind: "money",
    open: { view: "till", tab: "accounts", kind: "bank" },
  },
  receivable: { kind: "money", open: { view: "people", tab: "debtors" } },
  institutions: { kind: "money", open: { view: "institutions" } },
  payable: {
    kind: "money",
    // Where goods are not received by papers the wholesalers stand among the people.
    open: menu.includes("receiving")
      ? { view: "suppliers" }
      : { view: "people", tab: "suppliers" },
  },
  critical: {
    kind: "count",
    open: { view: "products", tab: "critical" },
    isWarning: true,
  },
  expiring: {
    kind: "count",
    open: { view: "products", tab: "expiring" },
    isWarning: true,
  },
});

/** What `ProgramFrame` asks the figures with. */
type Run = <Result>(channel: string, input?: unknown) => Promise<Result>;

/** The figures as the program's data process reads them; money in kuruş. */
const readBar = (run: Run): Promise<Readonly<Record<string, number | null>>> =>
  run("dashboard.bar");

/** One figure: its name, whether it counts or is money, and the list it opens. */
type BarItem = {
  readonly id: string;
  readonly label: string;
  readonly kind: "count" | "money";
  readonly open: Route;
  /** Above none it waits for someone. */
  readonly isWarning?: boolean;
};

type Bar = {
  readonly items: readonly BarItem[];
  readonly read: typeof readBar;
};

/** The bottom bar of a program: its own figures, in its order and words. */
const barOf = (program: Pick<RetailProgramDefinition, "bar" | "menu">): Bar => {
  const figures = figuresOf(program);
  return {
    items: program.bar.map(({ id, label }: BarFigure) => ({
      id,
      label,
      ...figures[id],
    })),
    read: readBar,
  };
};

export { barOf };
