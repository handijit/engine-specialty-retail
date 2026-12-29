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

/** The notice of each debt's last change: only the last one can be taken back. */
const notices = new Map<string, number>();

const isSame = (one: Charge | null, other: Charge | null): boolean =>
  one?.amount === other?.amount &&
  one?.date === other?.date &&
  one?.description === other?.description;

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
  const read = (id: string): Promise<Charge | null> =>
    call<Charge | null>("party.charge.get", { debt: id });
  const load = useLoad(
    () => (debt === undefined ? Promise.resolve(null) : read(debt)),
    [debt]
  );
  /**
   * Asks what is to be asked and says what was done; gone back to correct it, nothing is written.
   * "Geri al" is of the debt as this left it: the notice of an earlier change closes, and pressed
   * after another change (on another computer) it says so and writes nothing.
   */
  const write = async <T,>(
    said: string,
    run: (yes: AcceptedAnswers) => Promise<T>,
    idOf: (written: T) => string,
    back?: (written: T) => (yes: AcceptedAnswers) => Promise<unknown>
  ): Promise<void> => {
    // Kept in an answer of its own: a deleted debt written again answers null, as going back does.
    const answer = await ask(async (yes) => ({ written: await run(yes) }));
    if (answer === null) return;
    const { written } = answer;
    const id = idOf(written);
    const earlier = notices.get(id);
    if (earlier !== undefined) toast.dismiss(earlier);
    notices.delete(id);
    if (back === undefined) toast.success(said);
    else {
      const left = await read(id);
      const undo = async (): Promise<void> => {
        if (isSame(await read(id), left))
          await write("Geri alındı.", back(written), () => id);
        else toast.warning("Bu borç sonradan değişti; geri alınmadı.");
      };
      notices.set(
        id,
        toast.success(said, {
          action: {
            label: "Geri al",
            onClick: () =>
              void undo().catch((error: unknown) =>
                toast.error(sayError(error))
              ),
          },
        })
      );
    }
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
            ({ id }) => id,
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
            () => debt,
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
                () => debt,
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
