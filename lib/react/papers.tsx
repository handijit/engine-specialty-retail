import type { ProgramBridge } from "@handijitcom/app-kit";
import { ContentCard } from "@handijitcom/app-kit/react";
import { createAttachmentClient } from "@handijitcom/domain-attachment";
import { AttachmentPanel } from "@handijitcom/domain-attachment/react";
import { ATTACHMENTS_CHANNEL } from "@handijitcom/engine-specialty-retail";
import type { ReactElement } from "react";
import { useMemo } from "react";

import { useBridge } from "./devices";

/** The page's half of the photos and papers; main keeps the files. */
const clientOf = ({ invoke }: ProgramBridge) =>
  createAttachmentClient((method, args) =>
    invoke(ATTACHMENTS_CHANNEL, { method, args })
  );
const usePapers = (): ReturnType<typeof clientOf> => {
  const bridge = useBridge();
  return useMemo(() => clientOf(bridge), [bridge]);
};

/** The photos and papers of a record. */
const PapersCard = ({
  id,
  title,
  type,
}: {
  /** The record's polymorphic type ("stock.unit"). */
  readonly type: string;
  readonly id: string;
  readonly title: string;
}): ReactElement => {
  const api = usePapers();
  return (
    <ContentCard>
      <AttachmentPanel
        api={api}
        entity={{ type, id }}
        title={title}
        hasOpenButton
        isAddPrimary={false}
      />
    </ContentCard>
  );
};

export { PapersCard, usePapers };
