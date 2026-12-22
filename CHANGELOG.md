# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package follows
[Semantic Versioning](https://semver.org/). Nothing is published before 1.0.0.

## [Unreleased]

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
  special VAT base, repairs and keepsakes, the identity rule and its records.
- The pharmacy's half: prescriptions and their months, İTS notices, reports and refills that are
  reminded of, controlled medicines, what is kept for a patient, the coolers' log.
- Help topics and guided tours of the shared tasks; a sample shop with a till's history.
- A bulk price change is written a slice at a time: it shows how far it is, leaves the other screens
  free, is finished after the program was cut off and is taken back the same way.
- Every backup carries the attachments of the records; closing the program takes one.
- Requires @handijitcom/engine-kit ^2.14.0, @handijitcom/app-kit ^8.5.0, @handijitcom/ui ^4.19.2,
  @handijitcom/data ^2.14.0, @handijitcom/tr-codes ^1.4.0, @handijitcom/domain-product ^3.5.0,
  @handijitcom/domain-treasury ^3.9.0, @handijitcom/domain-party ^1.12.0, @handijitcom/report ^1.6.4
  and @handijitcom/devices ^1.1.0.
