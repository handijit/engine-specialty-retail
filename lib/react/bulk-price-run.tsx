import { sayError, useEngine } from "@handijitcom/app-kit/program-react";
import { useReadOnly } from "@handijitcom/app-kit/react";
import { formatNumber, toast } from "@handijitcom/ui";
import type { FC, ReactNode } from "react";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

/** A bulk price change as the engine answers it after each slice. */
type PriceRun = {
  readonly id: string;
  readonly done: number;
  readonly total: number;
  readonly isUndo: boolean;
  readonly isFinished: boolean;
};

type BulkPriceRun = {
  /** The change being written; null when none is. */
  readonly run: PriceRun | null;
  /** It stopped on an error: `resume` goes on with it. */
  readonly isStopped: boolean;
  /** Counts the changes finished and taken back: what a screen reads its prices again by. */
  readonly round: number;
  readonly start: (input: unknown) => void;
  readonly resume: () => void;
};

type Asked = { readonly channel: string; readonly input: unknown };
/** A new object each time: asked again, it runs again. */
const resuming = (): Asked => ({
  channel: "pricing.bulkChange.continue",
  input: {},
});

const RunContext = createContext<BulkPriceRun | null>(null);

/** The bulk price change under way, wherever the user is. */
const useBulkPriceRun = (): BulkPriceRun =>
  useContext(RunContext) as BulkPriceRun;

/**
 * Writes a bulk price change slice by slice above the screens: the user sees how far it is, may
 * leave the page, and one that a closed program left half done is finished at the next start.
 */
const BulkPriceRunProvider: FC<{ readonly children: ReactNode }> = ({
  children,
}) => {
  const { call } = useEngine();
  const isReadOnly = useReadOnly() !== null;
  const [asked, setAsked] = useState<Asked | null>(null);
  const [run, setRun] = useState<PriceRun | null>(null);
  const [isStopped, setStopped] = useState(false);
  const [round, setRound] = useState(0);
  const isRunning = useRef(false);
  const taken = useRef<Asked | null>(null);
  const isLookedFor = useRef(false);

  useEffect(() => {
    // Each request is written once, whatever draws the provider again.
    if (asked === null || asked === taken.current || isRunning.current) return;
    taken.current = asked;
    const write = async (): Promise<void> => {
      isRunning.current = true;
      setStopped(false);
      try {
        let now = await call<PriceRun>(asked.channel, asked.input);
        while (!now.isFinished) {
          setRun(now);
          now = await call<PriceRun>("pricing.bulkChange.continue", {});
        }
        const { id, isUndo, total } = now;
        setRun(null);
        setRound((value) => value + 1);
        toast.success(
          `${formatNumber(total)} ürünün fiyatı ${isUndo ? "geri alındı" : "değişti"}.`,
          isUndo
            ? {}
            : {
                action: {
                  label: "Geri al",
                  onClick: () =>
                    setAsked({
                      channel: "pricing.bulkChange.undo",
                      input: { id },
                    }),
                },
              }
        );
      } catch (error) {
        setStopped(true);
        toast.error(sayError(error));
      } finally {
        isRunning.current = false;
      }
    };
    void write();
  }, [asked, call]);

  useEffect(() => {
    if (isReadOnly || isLookedFor.current) return;
    isLookedFor.current = true;
    void call<PriceRun | null>("pricing.bulkChange.current", {}).then(
      (left) => {
        if (left === null) return;
        setRun(left);
        setAsked(resuming());
      },
      // The program's data did not open: its own screen says so.
      () => undefined
    );
  }, [call, isReadOnly]);

  const value = useMemo(
    () => ({
      run,
      isStopped,
      round,
      start: (input: unknown) =>
        setAsked({ channel: "pricing.bulkChange", input }),
      resume: () => setAsked(resuming()),
    }),
    [isStopped, round, run]
  );
  return <RunContext.Provider value={value}>{children}</RunContext.Provider>;
};

export { BulkPriceRunProvider, useBulkPriceRun };
