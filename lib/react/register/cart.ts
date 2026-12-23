import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import type { Cart, CartLine, CartSummary } from "@handijitcom/domain-pos";
import { toast } from "@handijitcom/ui";
import { useRef, useState } from "react";

/** A sale's line as `pos.*` answers it, with the gold in it. */
type RegisterLine = CartLine & {
  readonly product: string;
  readonly detail: string | null;
  /** Its usage is written on a label. */
  readonly isMedicine: boolean;
  readonly gold: {
    readonly bullionTotal: number;
    readonly fineTotal: number;
    readonly vatBase?: number;
  } | null;
};
/** The open sale, with what the law and the shop's rules ask of it. */
type RegisterCart = Omit<Cart, "lines"> & {
  readonly lines: readonly RegisterLine[];
  readonly notices: readonly string[];
  readonly requiredFields: readonly string[];
  /** The gold lines sold under their bullion's worth: their VAT base is written by hand. */
  readonly vatBaseLines: readonly string[];
  readonly account: {
    readonly balance: number;
    readonly overdue: number;
  } | null;
};

type Register = {
  readonly cart: RegisterCart | null;
  readonly isLoading: boolean;
  readonly error: string | null;
  readonly reload: () => void;
  /**
   * Changes the sale. Changes wait for each other, so each is made on the sale the one before
   * left; a refusal is thrown. An input of null asks for nothing.
   */
  readonly change: (
    channel: string,
    input: (cart: RegisterCart) => Readonly<Record<string, unknown>> | null
  ) => Promise<RegisterCart | null>;
  /** The same from a button: a refusal is said in a message. */
  readonly act: Register["change"];
  /** Opens the next sale, after one was finished. */
  readonly next: () => void;
};

/** The sale on the register, as the engine keeps it. */
const useRegister = (): Register => {
  const { call } = useEngine();
  const [cart, setCart] = useState<RegisterCart | null>(null);
  const current = useRef<RegisterCart | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const put = (next: RegisterCart): RegisterCart => {
    current.current = next;
    setCart(next);
    return next;
  };
  const load = useLoad(
    () => call<RegisterCart>("pos.cart.current").then(put),
    []
  );
  const change: Register["change"] = (channel, input) => {
    const asked = queue.current.then(async () => {
      const asks = input(current.current as RegisterCart);
      if (asks === null) return null;
      const answer = await call<RegisterCart | null>(channel, asks);
      return answer === null ? null : put(answer);
    });
    queue.current = asked.catch(() => undefined);
    return asked;
  };
  return {
    cart,
    isLoading: load.isLoading && cart === null,
    error: load.error,
    reload: load.reload,
    change,
    act: async (channel, input) => {
      try {
        return await change(channel, input);
      } catch (error) {
        toast.error(sayError(error));
        return null;
      }
    },
    next: () => load.reload(),
  };
};

export type { CartSummary, Register, RegisterCart, RegisterLine };
export { useRegister };
