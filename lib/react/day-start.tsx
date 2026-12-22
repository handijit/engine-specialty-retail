import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { useReadOnly } from "@handijitcom/app-kit/react";
import type { FC, ReactNode } from "react";
import { createContext, useContext } from "react";

const DayStartContext = createContext(false);

/** Whether the day's reminders are written: a list of them read before is short of today's. */
const useDayStarted = (): boolean => useContext(DayStartContext);

/**
 * Writes the day's reminders once at the program's opening; the scheduler does it again each
 * morning, for a program left open overnight. No screen waits for it but the list of them.
 */
const DayStart: FC<{ readonly children: ReactNode }> = ({ children }) => {
  const { call, has } = useEngine();
  const isSkipped = useReadOnly() !== null || !has("messaging");
  const load = useLoad(
    () =>
      isSkipped
        ? Promise.resolve({})
        : call<object>("messaging.reminders.scan", {}),
    [isSkipped]
  );
  return (
    <DayStartContext.Provider value={load.data !== null || load.error !== null}>
      {children}
    </DayStartContext.Provider>
  );
};

export { DayStart, useDayStarted };
