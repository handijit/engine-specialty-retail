import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { DuplicateNotice, useNavigation } from "@handijitcom/app-kit/react";
import { FormGridItem, formatPhone, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "./action-dialog";
import { RecordPicker } from "./kit";
import { personPage, useKinds } from "./people";
import type { Route } from "./routes";

type Card = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly kind: string;
  readonly phone: string | null;
  readonly tax_number: string | null;
};

/** Birleştir: the same person written twice becomes one, their accounts and papers together. */
const MergeDialog = ({
  onClose,
  onMerged,
  person,
}: {
  readonly person: Card;
  readonly onClose: () => void;
  readonly onMerged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const { customers, suppliers } = useKinds();
  const [other, setOther] = useState<string | null>(null);
  const found = useLoad(
    () =>
      call<readonly Card[]>("party.duplicates.find", {
        name: person.name,
        ...(person.phone === null ? {} : { phone: person.phone }),
        ...(person.tax_number === null ? {} : { taxNumber: person.tax_number }),
        exclude: person.id,
      }),
    [person.id]
  );
  return (
    <ActionDialog
      testId="merge-dialog"
      title={`Birleştir · ${person.name}`}
      description="Seçilen kaydın hesabı ve belgeleri bu kayda geçer; o kayıt kapanır."
      submitLabel="Birleştir"
      isDirty={other !== null}
      fields={["merge"]}
      onClose={onClose}
      check={(): Readonly<Record<string, string>> =>
        other === null ? { merge: "Birleştirilecek kaydı seçin." } : {}
      }
      onSubmit={async () => {
        const { version } = await call<Card>(
          "party.contact:get",
          other as string
        );
        await call("party.duplicates.merge", {
          keep: person.id,
          merge: other,
          version,
        });
        toast.success("İki kayıt birleştirildi.");
        onMerged();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <DuplicateNotice
              title="Aynı kişi olabilecek kayıtlar"
              candidates={(found.data ?? []).map(({ id, name, phone }) => ({
                id,
                label: name,
                detail: phone === null ? "Telefonu yok" : formatPhone(phone),
              }))}
              onOpen={(id) => {
                const { kind } = (found.data ?? []).find(
                  (card) => card.id === id
                ) as Card;
                navigation.navigate(personPage(id, kind, suppliers));
              }}
              onUse={setOther}
            />
          </FormGridItem>
          <FormGridItem span={12}>
            <RecordPicker
              label="Birleştirilecek kayıt"
              channel="party.contact"
              filters={{ kind: [...customers, ...suppliers] }}
              value={other}
              onChange={setOther}
              isRequired
              error={problem("merge")}
              searchPlaceholder="Ad ya da telefon"
              emptyMessage="Bu adla kayıt yok."
            />
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

export { MergeDialog };
