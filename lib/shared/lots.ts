/**
 * The batches in stock with how much of each (`lot`, `quantity` in Qty4), as SQL: what the
 * balances hold, and the boxes in stock of a product followed box by box, whose movements are kept
 * by their number. It starts from what is in stock, so that the years of batches sold out cost
 * nothing.
 */
const LOTS_IN_STOCK_SQL = `(SELECT lot, SUM(quantity) AS quantity FROM (
    SELECT b.lot_key AS lot, b.quantity AS quantity FROM stock_balance b
      JOIN stock_warehouse w ON w.id = b.warehouse_id AND w.kind <> 'virtual' WHERE b.lot_key <> ''
    UNION ALL SELECT n.lot_id, 10000 FROM stock_warehouse w
      CROSS JOIN stock_serial_state s ON s.warehouse_id = w.id AND s.status = 'in_stock'
      CROSS JOIN stock_serial n ON n.id = s.serial_id WHERE n.lot_id IS NOT NULL)
  GROUP BY lot HAVING SUM(quantity) > 0)`;

export { LOTS_IN_STOCK_SQL };
