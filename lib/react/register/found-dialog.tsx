import { WriteButton } from "@handijitcom/app-kit/react";
import { Button, Modal, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { price as amount, quantity } from "../kit";
import type { Register } from "./cart";

/** What a typed name found, as `pos.goods.find` answers it. */
type Offer = {
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  readonly piece: {
    readonly id: string;
    readonly code: string;
    readonly gross: number | null;
  } | null;
  readonly price: number | null;
  readonly onHand: number;
};
type Found = { readonly quantity: number; readonly rows: readonly Offer[] };

const ONE = 10_000;

/** What `pos.cart.add` is given for a row; a piece is sold one by one. */
const offered = (
  found: Found,
  { piece, product }: Offer
): Readonly<Record<string, unknown>> => ({
  product,
  quantity: piece === null ? found.quantity : ONE,
  unit: piece?.id ?? null,
});

const noteOf = ({ onHand, piece, price, unit }: Offer): string =>
  [
    piece === null
      ? `Stokta ${quantity(onHand, unit)}`
      : piece.gross === null
        ? piece.code
        : `${piece.code} · ${quantity(piece.gross, "g")}`,
    price === null ? "Fiyatı girilmemiş" : amount(price),
  ].join(" · ");

/** Which of the products a typed name found is sold. */
const FoundDialog = ({
  found,
  onClose,
  register,
}: {
  readonly found: Found;
  readonly register: Register;
  readonly onClose: () => void;
}): ReactElement => (
  <Modal
    size="standard"
    isOpen
    title="Hangi ürün?"
    onClose={onClose}
    footer={
      <Button type="button" variant={UIVariant.SECONDARY} onClick={onClose}>
        Vazgeç
      </Button>
    }
  >
    <ul className="retail-held">
      {found.rows.map((offer) => (
        <li key={offer.piece?.id ?? offer.product} className="retail-held__row">
          <div>
            <strong>{offer.name}</strong>
            <span className="retail-note">{noteOf(offer)}</span>
          </div>
          <WriteButton
            type="button"
            size={UISize.SMALL}
            aria-label={`Satışa ekle: ${offer.name}${offer.piece === null ? "" : `, ${offer.piece.code}`}`}
            onClick={() =>
              void register
                .act("pos.cart.add", ({ id }) => ({
                  cart: id,
                  ...offered(found, offer),
                }))
                .then((cart) => {
                  if (cart !== null) onClose();
                })
            }
          >
            Satışa ekle
          </WriteButton>
        </li>
      ))}
    </ul>
  </Modal>
);

export type { Found };
export { FoundDialog, offered };
