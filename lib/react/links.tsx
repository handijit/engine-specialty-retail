import { Reference, useOpen } from "@handijitcom/app-kit/react";
import type { ReactElement } from "react";

import type { Route } from "./routes";

/** The records a list names beside its own: each has a page. */
type Linked = "institution" | "person" | "product" | "supplier";

/** A name in a list that leads to its record's page; a dash where there is none. */
const Link = ({
  id,
  text,
  view,
}: {
  readonly view: Linked;
  readonly id: string | null;
  readonly text: string | null;
}): ReactElement => {
  const open = useOpen<Route>();
  return <Reference text={text ?? "–"} onOpen={open(view, id)} />;
};

export { Link };
