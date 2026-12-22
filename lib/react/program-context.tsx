import type { RetailProgramDefinition } from "@handijitcom/engine-specialty-retail";
import { createContext, useContext } from "react";

const ProgramContext = createContext<RetailProgramDefinition | null>(null);

/** The program's own profile: whom it knows, what it takes for payment, its modules. */
const useProgram = (): RetailProgramDefinition =>
  useContext(ProgramContext) as RetailProgramDefinition;

export { ProgramContext, useProgram };
