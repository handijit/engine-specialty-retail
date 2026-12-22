import { useEffect, useState } from "react";

/** A typed text once the typing stops: a list is not searched at every key. */
const useSettled = (value: string, delay = 200): string => {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
};

export { useSettled };
