# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package follows
[Semantic Versioning](https://semver.org/).

## [1.1.1] - 2027-01-02

### Changed

- Needs app-kit 8.40.1, ui 4.36.3, domain-treasury 3.21.2 and domain-commercial-document 2.32.2.

### Fixed

- A long name, description or list of products takes a second line in every list and record with amounts: products,
  labels, goods received, purchase terms, orders, sales, repairs, prescriptions, people, suppliers, institutions, counts,
  an account's movements and the card payments still to come. At 1280 pixels the amounts beside it stay in the window.

## [1.1.0] - 2026-12-31

What somebody who knows no computers gets wrong, on every screen: it is asked about, said, or put right in its place.

### Added

- Open records stand in tabs, each as it was left (its search, filter and what is typed), named by its record and its
  person; the bottom bar shows the figures of `bar` under every screen, and each opens its list as it is counted.
- `dashboard.bar` and the program's `bar`: the bottom bar's figures (sales of the day, till, bank, what is owed both ways,
  low stock, expiring), each the total of the list it opens. "Bugünkü satışlar" on Kasa lists the day's sales and returns.
- The engine asks before it writes something unusual and takes "Evet" as the answer (`details.accept`, sent back as `accept`):
  a price of the day a tenth off the last one or a sale price under the purchase price, scrap over 1.000 g, a loss over
  25 %, more money than the gold is worth, a gold count far from what is held, a prescription's shares far from its
  medicines, an approval number used before or without a digit, a controlled medicine written as Normal, medicines the
  shelf does not have, boxes past their day, more kept for a patient than there is, a month billed before it is over.
- "Son gün sonunu geri al" on "Gün sonları" (`treasury.day.reopen`): the last day's end is taken back with its differences
  and its gold count, and the day goes on, with the sales made since in it.
- Taken back in their place: a finished count, an approval or a refusal of a prescription, an institution's month before
  and after its invoice (once that is cancelled), a deduction, an İTS notice said to be done, medicines lent and closed,
  a payment on the person's own page. The stock of a product is corrected on its card.
- A prescription cancelled after its till closed asks how the money goes back: as it was paid, in cash or by transfer.
- Medicines with a data matrix are lent, thrown away and sent back by their box.
- Suppliers and patients are added where they are picked.
- The company's bank accounts (Ayarlar › Firma, engine-kit 2.30) are printed on what asks for money, as the repair slip does; the IBAN of a bank account is offered there.
- A new card with the name and number of one already there is a question (`same_person`), not a second card.
- Every output names its file: whose it is, what it is, and which one or which days (doc-template 1.9).
- A debt is written on somebody by hand ("Borç yaz"), with a day and a due day if there is one; it is corrected and taken
  back from the statement, and what was paid of it stays theirs.
- One discount for the whole of a sale, an amount or a percent ("İskonto uygula"), told apart on the paper.

### Changed

- A statement shows the newest movement first on the screen; the paper and the Excel file go on from the oldest.
- Bugün says how much of the debts is late.
- Account statements open with every movement, the newest state at the end; a period is chosen by whoever wants one.
- A price rule, a sales restriction and a depot no longer ask for a code; an unwritten one is numbered.
- A new repair asks for the stone, its state and the estimated fee on the form itself, not under more.
- The tabs of a record's page are in the route: going back returns to the tab that was open.
- A sale's slip, an invoice and a delivery slip tell their own total, what was paid for it and what is left; the
  customer's older debts are on the account statement only. A slip given before prints again as it was.
- A reason is asked for a cancellation, never demanded.
- A till that would go below nothing, more collected than is owed and a count 1.000 or more off are questions, answered
  by pressing again; the till's text says what it holds. Money is not written for a day that has not come.
- "Tediye makbuzu" is "Ödeme makbuzu", "Mutabakat mektubu" is asked for as "Hesabı onaylatma yazısı", and what a milyem
  is stands under its box.
- An invoice has no VAT column: VAT is in the totals only.
- Goods sold by the piece take no half: 3,5 is refused, not rounded.
- "Fatura kes" on a sale is "Fatura hazırla": the invoice is issued on its own page.
- An invoice of a sale on account says what is still owed of it, and an invoice of gold its grams and its labour, as the
  slip does.
- A doctor and an e-prescription number are asked for a controlled medicine.
- The day's end asks nothing of coins and scrap the shop has none of, and "Gün sonları" names what gold was off.
- "Önceki günü kopyala" fills only the prices that are empty, and says when there are none.
- The question window is app-kit 8.31's: "Düzelt" is the main button and goes back to the field, "Evet, yine de" writes.
- An invoice is named on the line of what it was cut for, "Satış … · Fatura …"; it has a line of its own only when the sale was paid at the till.
- The package is larger, the data process 162 kB and the screens 156 kB gzip: the questions, records taken back in their
  place, debts by hand, the tabs and the bottom bar are what it grew by.
- app-kit 8.38 (react 19.2), report 1.9, ui 4.35, engine-kit 2.33, electron 2.9, doc-template 1.9, domain-party 1.28,
  domain-treasury 3.21, domain-commercial-document 2.32.
- Lists tell the job, the money and the phone without opening the record; a long note wraps in its cell.
- Every page opens on the first of its tabs. Ürünler begins with "Tümü".
- What is handed back in cash and the till does not hold is asked about on every path; a record written by mistake is taken
  back without a question, for no money changed hands.
- A statement has a row for each thing sold, paid and given back, in the words of what it was.

### Fixed

- A guided tour shows every step also when its page was left open on another tab; the step was skipped.
- The merge window no longer waits over the card after the record that looks the same was opened from it.
- A month of prescriptions with only visit fees, nothing of it the institution's to pay, is billed instead of ending in a
  database error.
- A long customer name on the 80 mm receipt breaks inside the paper; it ran off it and was cut (domain-pos 1.3.2).
- A chosen product is replaced when its box is pressed again and a code is read; the code was added to its name (ui 4.34.3).
- A code read while the keyboard is in a choice of the screen (the customer, how it is paid) is taken by the screen, once,
  and the choice keeps what it held (devices 1.2).
- Long names on the 80 mm slips of a repair, a deposit and a prescription break inside the paper; they ran off it.
- "Son tutar" on "Kişiler" is seen without scrolling sideways at 1280 px: what was bought stands after the figures.
- A count of medicines with a data matrix could not be closed: a box counted by its number was looked for without its batch.
- A cancelled prescription was still shown as "Tamamlandı".
- "Vazgeç" beside a held sale deleted it without a word.
- A visit fee held back by one month was taken off another month's debt.
- The slip of a gold purchase rounded half grams.
- A piece that comes back goes to the shelf it was sold from.
- "Hesabı kapalı" stood beside a debt of gold.
- The warning over a discount or a payment stayed after what it was about was put right.
- The goods received, the count and the list sent back have a box only for what is filled in.

## [1.0.13] - 2026-12-28

### Fixed

- What still waits for a person follows their card: an invoice's or an order's draft takes the new name, address, tax
  number, e-mail and phone, and a slip put aside the new name, in the step that saves the card. It kept the old ones, and could
  be issued to them.
- The same as two cards are made one: a draft of the card that went was still made out to a card that is no more. Taken
  back, each has their own again, also when the card that stayed was renamed meanwhile. What was issued or finished says
  what it said, and what is written otherwise by hand stays.
- A purchase begun from an order of before says the supplier's card as it is that day.
- A file of an earlier version is put right once, as it is opened: only what the journal proves was the card's own.

## [1.0.12] - 2026-12-28

### Fixed

- The tabs of "Fiyatlar" stay in their place while the day's prices are read: the line under the heading says "Fiyatlar
  okunuyor" in the meantime, and "Fiyatlar okunamadı" when they could not be. It was missing since 1.0.9.

## [1.0.11] - 2026-12-27

### Fixed

- "Ödenecek toplam" of "Hurda alım" says "Hesaplanıyor" while the gold is valued and "–" when its worth is not known; it was
  0,00 TL.
- Goods whose purchase price nobody has given say "–" in the order suggestion, on an order, at a receipt and on a return
  list, on the screen and on paper; they were 0,00 TL, as goods given free still are. The totals are of the known prices
  and say how many have none ("1 ürünün fiyatı yok").
- A product added to a draft order takes its cost without VAT; it took the card's price with its VAT.
- A line of a supplier's list without a price takes the card's price once its product is chosen.

## [1.0.10] - 2026-12-27

### Fixed

- Labels that could not be printed say why ("Etiket basılamadı. Yazıcının açık ve bağlı olduğunu kontrol edip yeniden
  deneyin."), in the label queue, on a card and for "Kullanım etiketi"; it was "İşlem yapılamadı".
- A scale whose port could not be opened says so, in place of the same words.
- "Çekmeceyi aç" in Ayarlar waits for the printer's port number and says that it is missing.

## [1.0.9] - 2026-12-27

### Fixed

- An import taken back ("Geri al") no longer removes a supplier, a customer or an employee the shop has used since: a person
  named by an order, a receipt, an invoice, a return list, a repair or a prescription stays, with the reason "Sil" gives.
  An invoice whose buyer was removed that way opens again, with the buyer's name.
- What names a person, a product or an employee is found by an index, for every row of an import taken back; every document,
  prescription, receipt and count of the shop was read for each. A file is given the missing indexes the first time this
  version opens it (the engine's third schema step); no record changes.
- A product can be removed once the draft order that listed it was removed: the draft's own lines held it.
- "Hurda alım" waits for the value of the gold instead of saying it was not read, and a value that was not read has a
  "Yeniden dene", there, in "Ödeme al" and in "Ödeme yap".
- Gold given for a sale leaves its amount empty until it is valued: the amount of the grams typed before stood there, or the
  whole sale's. Another way to pay chosen instead takes what is left.
- "Ödeme al" shows that it is reading the ways to pay; it was an empty box.
- "Günün fiyatı" does not say that a day has no price while the day is read, and "Önceki günü kopyala" waits for it.
- "İade al" says "Satış bulunamadı." for a sale that is not there, and "Hesaplanıyor" while the quantities just typed are
  valued. An exchange does the same at the register; when it could not be read it can be tried again or given up.
- "Mal kabul başlat" for an order shows that the order is read, instead of an order without a number and a supplier.
- "Ürün ekle" in a receipt forgets the lot and the date typed for the product chosen before.
- "Toplu fiyat değiştir": the sentence over the new prices keeps the card's padding.

## [1.0.8] - 2026-12-27

### Fixed

- What works with a list waits for it. "Siparişi oluştur" comes with the suggestion that was asked for, "Fiyatları
  değiştir" waits for the prices of the rate just typed, and "Yeni buzdolabı" for the coolers: written before they were
  read, the new one took the place of all of them.
- "Kullanım etiketi" no longer shows, or lets be saved, the usage of the medicine before while the chosen one's is read.
- "Günün fiyatı" shows no price of the day before under the day just chosen, where a cell typed over would write it.
- "Gider yaz", "Sıcaklık gir", "Tahsil et" and "Ödeme yap" open once the accounts, the coolers and what is owed are known.
- "Hurda alım" goes on to the payment, and gold given for a sale pays for it, with the value of the grams on the screen: for a
  moment it was the value of the grams typed before. The payment waits for the ways to pay and for whether an identity is asked.
- "İade al" shows only the chosen sale's lines and waits for what they are worth; an exchange is paid with the worth of the
  products on the screen. A receipt of an order waits for the order, a product added to one by hand for how it is tracked.
- The page of a supplier order that was called off opens. Its lines were refused, so the page never came; nothing of it
  is shown as on its way.
- An employee's account of a past month stays as it was when a later change is made (`@handijitcom/domain-employee` 1.8).

### Changed

- The forms take `reads` (app-kit 8.27): until what they are written from has arrived the save says "Bilgiler okunuyor.",
  and a read that failed says why with "Yeniden dene".
- Requires `@handijitcom/app-kit` 8.27.0, `@handijitcom/domain-employee` 1.8.1 and `@handijitcom/domain-treasury` 3.18.3.

## [1.0.7] - 2026-12-27

### Fixed

- "Mal kabul" for an order compares what came with what the order still waits for. With two open receipts of one order the
  second showed the old quantity as right and was then refused; now the difference is on the screen before "Kesinleştir",
  the dialog names it ("Süt: siparişte 4 kaldı, 12 geldi") and what is over is written as a line of its own.
- The invoices' and the orders' filters read the page's rows, not every document: with 60,000 invoices "Durum" and
  "e-Belgesi girilmemiş", with 6,250 orders "Durum" answer within 300 ms.
- "Sipariş önerisi" reads what is on the way at once, not order by order, and a list of goods asks for each group's VAT
  once, not for each of its goods. The suggestion is the same.
- "Saymaya başla", "Siparişi oluştur" and "İadeyi kaydet" (to a supplier) say they are at work until the answer.

### Changed

- Requires `@handijitcom/domain-commercial-document` 2.27.0, `@handijitcom/report` 1.8.3,
  `@handijitcom/engine-kit` 2.28.1 and `@handijitcom/electron` 2.8.1.

## [1.0.6] - 2026-12-26

### Fixed

- A button that writes, prints or saves a file by the press alone says it is at work until the answer and takes no second
  press: the steps and menus of the record pages, the rows' "Sil", "Çıkar" and "Geri al", the labels, the statement's
  print and Excel, a day pressed in "Gün sonları", "Beklet", "Devam et" and "Satışa ekle" at the till. The till's quick
  presses (the quantity, the quick keys) are taken one after another as before.
- "Kontrole tabi ilaç defteri" reads the movements of the controlled medicines alone, not every movement of the shop: with
  2.5 million movements its plain list took over a second. Its rows are the same.

### Changed

- Requires `@handijitcom/app-kit` 8.25.2, `@handijitcom/ui` 4.26.1 and `@handijitcom/domain-commercial-document` 2.26.1.

## [1.0.5] - 2026-12-26

### Fixed

- "Hurda alım": a gold added and left empty is no unsaved change, so leaving the page asks nothing; an amount typed under
  "Ödenecek" is one.

### Changed

- Requires `@handijitcom/domain-treasury` 3.18.2 (the gold till's count is named in grams, the statement and the cash
  flow read faster) and `@handijitcom/report` 1.8.2 (grouped reports open faster).

## [1.0.4] - 2026-12-26

### Changed

- "Gün sonu" is one screen: the tills one under another, "Sarrafiye ve hurda" below them, the Z report, a reason only where
  something differs, and one button. The notes and coins are opened beside a till's total when wanted. Requires
  `@handijitcom/domain-treasury` 3.18.

## [1.0.3] - 2026-12-26

### Changed

- "Hurda alım" is one screen: the gold with its weight and worth, the total at the foot, and whom it is bought from
  and who serves, both of which may stay empty. "Ödemeye geç" opens the payment at once; above the threshold the
  seller's identity is asked there, as before.

## [1.0.2] - 2026-12-26

### Added

- `RETAIL_SCHEMA_V2_SQL`, the second migration step: `retail_claim_answer` keeps each answer to a prescription on its
  own day, `retail_controlled_mark` from which day a medicine is a controlled one. A file of an earlier version takes
  both when it is opened, with what it knows of its past.
- "Kontrole tabi: şu günden geçerli" on the card of a medicine: today unless another day is written, never a later one.

### Changed

- "Tamir ve emanet durumu" and "Bekleyen İTS bildirimleri" say how things stand now and ask for no day. The first opens
  on what waits to be handed over; what was handed over or cancelled in the last year is behind its status filter.
- "Kaydedilen ve reddedilen reçeteler" lists answers by the day they were given and always asks for a period.
- "İndirimler ve sınır aşımları" always asks for a period, like the other reports of the sales: without one it read
  every sale there ever was.
- A search reads the prescriptions from an index of their own (`retail_claim_search_idx`, in the same step), so Ctrl+K
  stays quick in a pharmacy with a hundred thousand of them.
- Requires @handijitcom/app-kit ^8.25.0: a statement of account opens with the balance brought forward.

### Fixed

- A prescription cancelled on a later day no longer leaves the day it was approved or refused: it is taken off on the
  day of the cancellation.
- Changing the controlled mark of a medicine no longer rewrites the lines the register already had.
- An invoice cancelled on a later day stays in the customer's statement on its own day, with the cancellation on its.

## [1.0.1] - 2026-12-26

### Fixed

- Ctrl+N opens what a list's button opens where its name does not begin with "Yeni" too: "İade al", "Sayım başlat",
  "Mal kabul başlat", "Gider yaz", "Sıcaklık gir" and the first product of an empty shop. Requires
  @handijitcom/app-kit ^8.23.1.

## [1.0.0] - 2026-12-25

First release: the whole Market, Kuyumcu and Eczane programs.

### Added

- The engine's frame: its entries, the settings table, the shared operations (settings, first
  start, search, transfer, sample, reports, outputs), the program shell and the host.
- Products and barcodes, prices and their history, stock, use-by dates, counts, labels, devices,
  order suggestions and goods receipts, with their screens, outputs and reports.
- The till: sales in any mix of payments, what is held, returns and exchanges, limits that ask for a
  reason, campaigns and restrictions, the customer's screen, the scale; tills and accounts, the
  day's end with several currencies and gold; debts, receipts, invoices with their e-document files,
  the statement and the reconciliation letter.
- The jeweller's half: pieces with fine gold and labour, scrap bought and taken as payment, the
  special VAT base, repairs and keepsakes, the identity rule and its records. A piece is handed over with or
  without "Hazır"; a difference in its weight is said while it is weighed.
- The pharmacy's half: prescriptions and their months, İTS notices, reports and refills that are
  reminded of, controlled medicines, what is kept for a patient, the coolers' log.
- Ayarlar › Belge seçenekleri: the logo, the phone, a note, and the signature boxes where nobody outside the
  shop signs. A paper is kept as it was issued; a look at it keeps nothing.
- A sale, a return, a prescription, a receipt, a search and Bugün read no growing table whole.
- A receipt for an order owes and takes in what came: what did not come is still awaited on the order.
- Goods past their use-by day, and a medicine past its day, are sold and lent to nobody and get no discount
  label, in a basket that waited over the night too; past the recommended day the cashier is told. A product
  followed by its lots is asked which of the two days its package has; an older card that does not say is
  sold with a notice past its day and asked the next time it is saved.
- An invoice made by mistake is cancelled on its page and stays in the list; the sale, its payment and its goods do not
  change and it is issued anew, to somebody else if need be. An institution's month is invoiced again from its page.
- A return and a repair's intake are one screen each; a return's reason may be left out.
- A value typed by hand is changed in its cell in every list; a column that is worked out, printed or changed on the
  record's page is read only, and a name in a list leads to its page. A row that leaves its tab by what was written in it
  (a person's "Çalışıyor" unticked) stays in its place until another tab is opened.
- A past day's report does not change: a sale, a purchase, a loss or a debt undone on a later day stays on its own day and
  is taken off on that one, in the sales', the payments', the stock's and the debtors' reports alike; undone the same
  day it is in none. Hareketsiz ürünler, Has stok and Borçlular always show today.
- Help topics and guided tours of the shared tasks; a sample shop with a till's history.
- A bulk price change is written a slice at a time: it shows how far it is, leaves the other screens
  free, is finished after the program was cut off and is taken back the same way.
- A return takes what was on account off on its own day, as its own line ("İade") in the statement: the rest of
  the debt stays as old as the sale. Needs domain-party ^1.23.2.
- The day end's paper says a difference in words ("Eksik 5,00 TL") and its reports have what is missing and
  what is over in a column each: no till shows negative money.
- The past day ends name what every till lacked or had over, each in its own unit; a second till of one
  currency is counted at the day's end too.
- The repair and the held medicine slips say that they are no fiscal document, as the sale, return and scrap
  slips do.
- Merging two cards says what goes over (sales, account movements, papers, the balance) and that it cannot
  be taken back.
- Every backup carries the attachments of the records; closing the program takes one.
- The day's reminders are written when the program opens and with the sample; Bugün lists them after.
- Every field a record keeps is asked by a window: the e-Fatura mark, the district, the note and the
  openings in every currency of a person; the künye and origin of a batch; how many of a waiting
  label; an accepted piece, a draft invoice and a draft order are put right on their pages.
- Shelf and discount labels carry the batch's künye, and say the whole price at every size.
- Whoever opens another page while a record is being written stays there, and a refusal that comes later is
  said in a notice.
- A code another record has (a piece, a price rule, a restriction) is refused in a sentence at its field.
- The sample loads beside a till the shop opened itself; a sample script is told whether the till is new
  (`isTillNew`). Clearing it never refuses: a sample record the shop's own work stands on (a product sold, a
  customer who paid, a sale taken back) stays whole with its stock, money and debt, and the rest goes.
- A sector's ready lists (`sector.setup`): written once into a new file, before the first start asks for a
  sample, and the file's own from then on. `createSectorWriter` with `daysFrom`, `ean13`, `fixed4` and `kurus`
  is what a program's ready lists and sample write with.
- No product asks for its VAT: it takes its group's rate, else the company's (Ayarlar › Firma › "KDV oranı",
  `defineRetailProgram`'s `vatRate`, %20 unless the program says another). The product's form says the rate the
  chosen group gives; one of its own is under "Diğer bilgiler". A sold or bought line keeps the rate it was
  written with.
- A supplier's taxes beside VAT are named on the receiving, its slip and the export, and are part of the cost.
- An open list or product shows the new prices when a bulk price change ends or is taken back.
- The papers say only what is so: a prescription not priced yet has no amounts, a month's summary closes to
  the kuruş, an empty table says it is empty, the privacy notice waits for the shop's address, and a scrap
  slip or an invoice is printed from no other record.
- Goods sold without VAT carry why ("KDV'siz satış nedeni", GİB's codes, on the product or its group): the invoice
  and its file take it, and without one no invoice is made; the program supposes none.
- No line asks for its VAT: it is the card's. At the end of a goods receipt the VAT is by rate, one rate for the
  lines without a card, with the exemption and the withholding; a rate or an amount is put as the supplier's
  invoice has it, and the total and what we owe follow. An open receipt written by hand adds up with the
  goods read and not priced yet.
- Gold sold under its bullion's worth asks for its VAT base at the payment, not on the line.
- A statement names the shop's own movements in words ("Hastadan alınan muayene payı", "Has borç"), and a
  supplier's says "Ödenen" and "Alacak". A pharmacy month's invoice shows the exam fees taken off it.
- A person or a supplier written twice becomes one, and "Birleştirmeyi geri al" makes them two again until something new
  is written for the one that stayed.
- Requires @handijitcom/engine-kit ^2.27.0, @handijitcom/app-kit ^8.22.4, @handijitcom/ui ^4.25.0,
  @handijitcom/electron ^2.7.0, @handijitcom/print ^1.6.0, @handijitcom/document-theme ^1.8.1,
  @handijitcom/doc-template ^1.8.0, @handijitcom/data ^2.19.0, @handijitcom/report ^1.8.0,
  @handijitcom/tr-codes ^1.5.0, @handijitcom/devices ^1.1.0, @handijitcom/domain-commercial-document ^2.25.0,
  @handijitcom/domain-party ^1.23.2, @handijitcom/domain-attachment ^2.0.0, @handijitcom/domain-product ^4.0.1, @handijitcom/domain-stock ^2.8.1
  and @handijitcom/domain-treasury ^3.16.0.
