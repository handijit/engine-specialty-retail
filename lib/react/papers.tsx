import type { ProgramBridge } from "@handijitcom/app-kit";
import { ContentCard } from "@handijitcom/app-kit/react";
import { createAttachmentClient } from "@handijitcom/domain-attachment";
import type { AttachmentDocument } from "@handijitcom/domain-attachment";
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

/** The polymorphic type an identity document's photo is kept under, by its payment's request. */
const ID_PAPERS = "retail.id_check";

type PapersProps = {
  /** The record's polymorphic type ("stock.unit"). */
  readonly type: string;
  readonly id: string;
  readonly title: string;
  readonly onChange?: (papers: readonly AttachmentDocument[]) => void;
};

/** The photos and papers of a record, inside a page or a dialog. */
const PapersPanel = ({
  id,
  onChange,
  title,
  type,
}: PapersProps): ReactElement => {
  const api = usePapers();
  return (
    <AttachmentPanel
      api={api}
      entity={{ type, id }}
      title={title}
      hasOpenButton
      isAddPrimary={false}
      // Photos and drawings: no paper with only a number and days to watch.
      canAddWithoutFile={false}
      {...(onChange === undefined ? {} : { onChange })}
    />
  );
};

/** The same in a card of its own. */
const PapersCard = (props: PapersProps): ReactElement => (
  <ContentCard>
    <PapersPanel {...props} />
  </ContentCard>
);

/** Takes away the papers of something that was given up. */
const useDiscardPapers = (): ((type: string, id: string) => Promise<void>) => {
  const api = usePapers();
  return async (type, id) => {
    for (const { id: paper, version } of await api.list({ type, id }))
      await api.remove({ documentId: paper, version });
  };
};

export { ID_PAPERS, PapersCard, PapersPanel, useDiscardPapers, usePapers };
