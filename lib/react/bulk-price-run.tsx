import { sayError, useEngine } from "@handijitcom/app-kit/program-react";
import { useReadOnly } from "@handijitcom/app-kit/react";
import { formatNumber, toast } from "@handijitcom/ui";
import type { FC, ReactNode } from "react";
import {
  createContext,
  useCallback,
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

type Call = <T>(channel: string, input?: unknown) => Promise<T>;

/** One for the whole program: each tab reads it, none has its own. */
type Shared = Pick<BulkPriceRun, "isStopped" | "round" | "run"> & {
  /** Writes what is asked until it is finished; one at a time. */
  readonly write: (call: Call, channel: string, input: unknown) => void;
  /** Goes on, once, with what a closed program left half done. */
  readonly look: (call: Call) => void;
};

const CONTINUE = "pricing.bulkChange.continue";

const RunContext = createContext<Shared | null>(null);
const useShared = (): Shared => useContext(RunContext) as Shared;

/** The bulk price change under way, wherever the user is. */
const useBulkPriceRun = (): BulkPriceRun => {
  const { call } = useEngine();
  const { isStopped, round, run, write } = useShared();
  return useMemo(
    () => ({
      run,
      isStopped,
      round,
      start: (input) => write(call, "pricing.bulkChange", input),
      resume: () => write(call, CONTINUE, {}),
    }),
    [call, isStopped, round, run, write]
  );
};

/**
 * Writes a bulk price change slice by slice above the program's tabs: the user sees how far it is
 * from any of them and may leave the page or close its tab.
 */
const BulkPriceRunProvider: FC<{ readonly children: ReactNode }> = ({
  children,
}) => {
  const [run, setRun] = useState<PriceRun | null>(null);
  const [isStopped, setStopped] = useState(false);
  const [round, setRound] = useState(0);
  const isRunning = useRef(false);
  const isLookedFor = useRef(false);

  const write = useCallback<Shared["write"]>((call, asked, given) => {
    const go = async (channel: string, input: unknown): Promise<void> => {
      if (isRunning.current) return;
      isRunning.current = true;
      setStopped(false);
      try {
        let now = await call<PriceRun>(channel, input);
        while (!now.isFinished) {
          setRun(now);
          now = await call<PriceRun>(CONTINUE, {});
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
                  onClick: () => void go("pricing.bulkChange.undo", { id }),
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
    void go(asked, given);
  }, []);
  const look = useCallback<Shared["look"]>(
    (call) => {
      if (isLookedFor.current) return;
      isLookedFor.current = true;
      void call<PriceRun | null>("pricing.bulkChange.current", {}).then(
        (left) => {
          if (left === null) return;
          setRun(left);
          write(call, CONTINUE, {});
        },
        // The program's data did not open: its own screen says so.
        () => undefined
      );
    },
    [write]
  );

  const value = useMemo(
    () => ({ run, isStopped, round, write, look }),
    [isStopped, look, round, run, write]
  );
  return <RunContext.Provider value={value}>{children}</RunContext.Provider>;
};

/** Stands in each tab, where the program's data is reached: the first one looks for all. */
const BulkPriceRunStart: FC = () => {
  const { call } = useEngine();
  const isReadOnly = useReadOnly() !== null;
  const { look } = useShared();
  useEffect(() => {
    if (!isReadOnly) look(call);
  }, [call, isReadOnly, look]);
  return null;
};

export { BulkPriceRunProvider, BulkPriceRunStart, useBulkPriceRun };
