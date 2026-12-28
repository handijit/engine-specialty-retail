import { formatDay } from "@handijitcom/app-kit";
import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ChargeDialog,
  useAcceptQuestion,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import type { AcceptedAnswers, Charge } from "@handijitcom/app-kit/react";
import {
  FormGrid,
  FormGridItem,
  formatMoney,
  ReadOnlyValue,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

type HandDebtDialogProps = {
  /** Whose debt it is: what `party.charge` knows them by, and the name in the title. */
  readonly owner: Readonly<Record<string, string>>;
  readonly name: string;
  /** The debt opened from the statement; left out, a new one is written. */
  readonly debt?: string | undefined;
  readonly onClose: () => void;
  readonly onDone: () => void;
};

/**
 * "Borç yaz": a debt that comes from no work and no invoice. One opened from the statement is shown,
 * corrected or deleted; each of the three is taken back from its message.
 */
const HandDebtDialog = ({
  debt,
  name,
  onClose,
  onDone,
  owner,
}: HandDebtDialogProps): ReactElement => {
  const { call } = useEngine();
  const ask = useAcceptQuestion();
  const [isCorrected, setCorrected] = useState(false);
  const load = useLoad(
    () =>
      debt === undefined
        ? Promise.resolve(null)
        : call<Charge | null>("party.charge.get", { debt }),
    [debt]
  );
  /** Asks what is to be asked and says what was done; gone back to correct it, nothing is written. */
  const write = async <T,>(
    said: string,
    run: (yes: AcceptedAnswers) => Promise<T>,
    back?: (written: T) => (yes: AcceptedAnswers) => Promise<unknown>
  ): Promise<void> => {
    const written = await ask(run);
    if (written === null) return;
    toast.success(
      said,
      back === undefined
        ? {}
        : {
            action: {
              label: "Geri al",
              onClick: () =>
                void write("Geri alındı.", back(written)).catch(
                  (error: unknown) => toast.error(sayError(error))
                ),
            },
          }
    );
    onDone();
  };
  /** What it was, written again. */
  const again =
    (id: string) =>
    ({ amount, date, description }: Charge) =>
    (yes: AcceptedAnswers): Promise<unknown> =>
      call("party.charge.change", {
        debt: id,
        amount,
        date,
        description,
        ...yes,
      });
  if (debt === undefined)
    return (
      <ChargeDialog
        party={name}
        onClose={onClose}
        onSave={(charge) =>
          write(
            `${formatMoney(charge.amount)} borç yazıldı.`,
            (yes) =>
              call<{ id: string }>("party.charge", {
                ...owner,
                ...charge,
                ...yes,
              }),
            ({ id }) =>
              (yes) =>
                call("party.charge.reverse", { debt: id, ...yes })
          )
        }
        testId="charge-dialog"
      />
    );
  if (isCorrected && load.data !== null)
    return (
      <ChargeDialog
        party={name}
        value={load.data}
        onClose={onClose}
        onSave={(charge) =>
          write(
            "Borç düzeltildi.",
            (yes) =>
              call<Charge>("party.charge.change", { debt, ...charge, ...yes }),
            again(debt)
          )
        }
        testId="charge-dialog"
      />
    );
  const found = load.data;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Borç · ${name}`}
      cancelLabel="Kapat"
      submitLabel="Düzelt"
      isSubmitDisabled={found === null}
      onSubmit={() => setCorrected(true)}
      reads={[load]}
      footerNote={
        found === null ? undefined : (
          <WriteButton
            type="button"
            variant={UIVariant.DANGER}
            onClick={() =>
              write(
                "Borç silindi.",
                (yes) => call<Charge>("party.charge.reverse", { debt, ...yes }),
                again(debt)
              ).catch((error: unknown) => {
                toast.error(sayError(error));
              })
            }
          >
            Sil
          </WriteButton>
        )
      }
      size="compact"
      testId="hand-debt"
    >
      {found === null ? (
        <p>
          {load.isLoading
            ? "Açılıyor"
            : "Bu borç silinmiş; dökümde iki satırı durur."}
        </p>
      ) : (
        <FormGrid>
          <FormGridItem span={6}>
            <ReadOnlyValue label="Tutar" value={formatMoney(found.amount)} />
          </FormGridItem>
          <FormGridItem span={6}>
            <ReadOnlyValue label="Tarih" value={formatDay(found.date)} />
          </FormGridItem>
          {found.description === "" ? null : (
            <FormGridItem span={12}>
              <ReadOnlyValue label="Açıklama" value={found.description} />
            </FormGridItem>
          )}
        </FormGrid>
      )}
    </WriteFormDialog>
  );
};

export { HandDebtDialog };
