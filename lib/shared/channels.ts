import {
  ENGINE_KIT_INTERNAL_CHANNELS,
  ENGINE_KIT_OPERATIONS,
  engineChannels,
} from "@handijitcom/engine-kit";
import type { ChannelAccess } from "@handijitcom/engine-kit";

import { RECORDS, SERVICE_RECORDS } from "./records";

/** The outputs main asks the data process for, never a page. */
const RETAIL_OUTPUT_CHANNELS = Object.freeze([
  "outputs.render",
  "outputs.merge",
  "outputs.excel",
] as const);

/** The hand-written operations (engine document section 5.2), each with its access. */
const RETAIL_OPERATIONS: Readonly<Record<string, ChannelAccess>> =
  Object.freeze({
    "core.undo": "write",
    "core.undo.peek": "read",
    "core.limit.check": "read",
    "catalog.scan.resolve": "read",
    "catalog.product.quickCreate": "write",
    "catalog.product.barcodes": "read",
    "catalog.product.addBarcode": "write",
    "catalog.product.removeBarcode": "write",
    "catalog.equivalents": "read",
    "pricing.quote": "read",
    "pricing.daily.list": "read",
    "pricing.daily.save": "write",
    "pricing.daily.copyPrevious": "write",
    "pricing.rate.current": "read",
    "pricing.rate.pin": "write",
    "pricing.suggest": "read",
    "pricing.setPrices": "write",
    "pricing.bulkChange.preview": "read",
    "pricing.bulkChange": "write",
    "pricing.officialList.import": "write",
    "pricing.history": "read",
    "stock.item.view": "read",
    "stock.item.movements": "read",
    "stock.enter": "write",
    "stock.reasons": "read",
    "stock.scrap": "write",
    "stock.transfer": "write",
    "stock.movement.reverse": "write",
    "stock.item-debt.close": "write",
    "count.session.open": "write",
    "count.session.status": "write",
    "count.entry.add": "write",
    "count.entry.set": "write",
    "count.entry.remove": "write",
    "count.entry.import": "write",
    "count.entry.last": "read",
    "count.session.diff": "read",
    "count.session.approve": "write",
    "count.priceCheck": "read",
    "purchase.receiving.start": "write",
    "purchase.receiving.compare": "read",
    "purchase.receiving.scans": "read",
    "purchase.receiving.scan": "write",
    "purchase.receiving.unscan": "write",
    "purchase.receiving.fill": "write",
    "purchase.receiving.mapItem": "write",
    "purchase.receiving.line": "write",
    "purchase.receiving.check": "write",
    "purchase.receiving.post": "write",
    "purchase.receiving.cancel": "write",
    "purchase.netCost": "read",
    "purchase.return.create": "write",
    "purchase.return.cancel": "write",
    "labels.enqueue": "write",
    "labels.print": "write",
    "labels.clear": "write",
    "labels.scale.export": "read",
    "dashboard.report.list": "read",
    "dashboard.report.get": "read",
    "dashboard.report.page": "read",
  });

/** The engine's channels: the records', the shared operations and its own. */
const RETAIL_CHANNELS = engineChannels({
  records: [...RECORDS, ...SERVICE_RECORDS],
  operations: { ...ENGINE_KIT_OPERATIONS, ...RETAIL_OPERATIONS },
  internal: [...ENGINE_KIT_INTERNAL_CHANNELS, ...RETAIL_OUTPUT_CHANNELS],
});

export { RETAIL_CHANNELS, RETAIL_OPERATIONS, RETAIL_OUTPUT_CHANNELS };
