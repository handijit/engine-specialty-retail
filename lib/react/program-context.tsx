import type { RetailProgramDefinition } from "@handijitcom/engine-specialty-retail";
import { createContext, useContext } from "react";

const ProgramContext = createContext<RetailProgramDefinition | null>(null);

/** The program's own profile: whom it knows, what it takes for payment, its modules. */
const useProgram = (): RetailProgramDefinition =>
  useContext(ProgramContext) as RetailProgramDefinition;

/** What of the three trades the program has, where a page differs between them. */
const useSector = (): {
  /** Gold is kept, priced and owed by its fine weight. */
  readonly hasGold: boolean;
  /** Institutions pay for prescriptions. */
  readonly hasClaims: boolean;
  /** Goods are sold loose, by a scale's label or a quick key. */
  readonly isLoose: boolean;
} => {
  const { currencies, isLoose, isModuleOn } = useProgram();
  return {
    hasGold: currencies.includes("HAS-G"),
    hasClaims: isModuleOn("claims"),
    isLoose,
  };
};

export { ProgramContext, useProgram, useSector };
