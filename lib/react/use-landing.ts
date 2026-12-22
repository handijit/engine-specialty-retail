import { sayError } from "@handijitcom/app-kit/program-react";
import { toast } from "@handijitcom/ui";
import { useEffect, useMemo, useRef } from "react";

/**
 * How a page ends a job that took a moment. Whoever opened another page meanwhile stays there:
 * `land` moves on only from this page, and `refused` says in a notice what the page no longer can.
 */
const useLanding = (): {
  readonly land: (go: () => void) => void;
  readonly refused: (error: unknown) => void;
} => {
  const isOnScreen = useRef(false);
  useEffect(() => {
    isOnScreen.current = true;
    return () => {
      isOnScreen.current = false;
    };
  }, []);
  return useMemo(
    () => ({
      land: (go) => {
        if (isOnScreen.current) go();
      },
      refused: (error) => {
        if (!isOnScreen.current) toast.error(sayError(error));
      },
    }),
    []
  );
};

export { useLanding };
