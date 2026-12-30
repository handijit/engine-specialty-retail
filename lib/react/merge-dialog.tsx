import {
  useEngine,
  useLoad,
  useTakenBack,
} from "@handijitcom/app-kit/program-react";
import { DuplicateNotice, useNavigation } from "@handijitcom/app-kit/react";
import {
  Alert,
  ConfirmDialog,
  FormGridItem,
  formatPhone,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "./action-dialog";
import { moneyOf, RecordPicker, useRun } from "./kit";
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

/** What the card that closes hands over (`party.duplicates.weigh`). */
type Weight = {
  readonly id: string;
  readonly name: string;
  readonly sales: number;
  readonly movements: number;
  readonly papers: number;
  readonly balances: readonly {
    readonly currency: string;
    readonly balance: number;
  }[];
};

/** "Ayşe Kara kapanır; 3 satış, 5 borç ve ödeme hareketi ve 2 belge bu kayda geçer. Bakiyesi: …" */
const handedOver = ({
  balances,
  movements,
  name,
  papers,
  sales,
}: Weight): string => {
  const owed = balances.map(({ balance, currency }) =>
    balance > 0
      ? `${moneyOf(balance, currency)} borçlu`
      : `${moneyOf(-balance, currency)} alacaklı`
  );
  return `${name} kapanır; ${String(sales)} satış, ${String(movements)} borç ve ödeme hareketi ve ${String(papers)} belge bu kayda geçer. Bakiyesi: ${owed.length === 0 ? "yok" : owed.join(", ")}.`;
};

/** The message of the last merge: its "Geri al" goes once the merge is taken back, wherever from. */
let offered: number | null = null;

/** Takes a merge back: the card that closed opens again with what was its own. */
const useUnmerge = (
  onDone: () => void
): ((merge: string | null) => Promise<void>) => {
  const { run } = useRun();
  const takenBack = useTakenBack();
  return async (merge) => {
    const back = await run<Card>("party.duplicates.unmerge", { merge });
    if (back === undefined) return;
    if (offered !== null) toast.dismiss(offered);
    offered = null;
    toast.success(`Birleştirme geri alındı, ${back.name} yeniden açıldı.`);
    onDone();
    takenBack();
  };
};

/** "Birleştirmeyi geri al" of a card's ⋯ menu, there while another card is merged into it. */
const useMergeBack = (
  id: string,
  round: number,
  onDone: () => void
): {
  readonly actions: readonly {
    readonly id: string;
    readonly label: string;
    readonly isWrite: boolean;
    readonly onSelect: () => void;
  }[];
  readonly dialog: ReactElement | null;
} => {
  const { call } = useEngine();
  const unmerge = useUnmerge(onDone);
  const [isAsked, setAsked] = useState(false);
  const { data: merged } = useLoad(
    () =>
      call<{ readonly id: string; readonly name: string } | null>(
        "party.duplicates.merged",
        { contact: id }
      ),
    [id, round]
  );
  if (merged === null) return { actions: [], dialog: null };
  return {
    actions: [
      {
        id: "unmerge",
        label: "Birleştirmeyi geri al",
        isWrite: true,
        onSelect: () => setAsked(true),
      },
    ],
    dialog: (
      <ConfirmDialog
        isOpen={isAsked}
        title="Birleştirme geri alınsın mı?"
        description={`${merged.name} yeniden açılır; kendi satışları, belgeleri ve borcu ona döner.`}
        confirmLabel="Birleştirmeyi geri al"
        onClose={() => setAsked(false)}
        onConfirm={async () => {
          await unmerge(merged.id);
          setAsked(false);
        }}
      />
    ),
  };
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
  const unmerge = useUnmerge(onMerged);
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
  const weight = useLoad(
    async () =>
      other === null
        ? null
        : call<Weight>("party.duplicates.weigh", { contact: other }),
    [other]
  );
  // The figures of the card chosen before are not this one's.
  const weighed = weight.data?.id === other ? weight.data : null;
  return (
    <ActionDialog
      testId="merge-dialog"
      title={`Birleştir · ${person.name}`}
      description="Seçilen kaydın satışları, borcu ve belgeleri bu kayda geçer; o kayıt kapanır."
      submitLabel="Birleştir"
      isDirty={other !== null}
      reads={[weight]}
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
        offered = toast.success("İki kayıt birleştirildi.", {
          action: { label: "Geri al", onClick: () => void unmerge(other) },
        });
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
                onClose();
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
          <FormGridItem span={12}>
            <Alert tone="warning">
              {weighed === null ? "" : `${handedOver(weighed)} `}
              Yanlış kaydı seçtiyseniz, bu kayda yeni bir işlem yazılana kadar
              “Birleştirmeyi geri al” ile dönersiniz.
            </Alert>
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

export { MergeDialog, useMergeBack };
