export function giftStockSQL(alias) {
  const column = alias ? alias + '.' : '';
  return `${column}used_at=0 AND ${column}recalled_at IS NULL
   AND (${column}expires_at IS NULL OR ${column}expires_at>unixepoch())`;
}

export const decorationTimeSQL = alias =>
  `(${alias}.expires_at>unixepoch() OR (${alias}.expires_at=0 AND COALESCE(${alias}.period_code,'')='PERMANENT'))`;

export const stockDeadlineSQL = alias =>
  `(${alias}.redeem_before IS NULL OR ${alias}.redeem_before>unixepoch())
   AND (${alias}.season_ends_at IS NULL OR ${alias}.season_ends_at>unixepoch())`;

export const decorationSpendableSQL=`status='paid' AND NOT EXISTS(SELECT 1 FROM gold_orders o WHERE o.id=gold_purchases.id AND o.state!='paid') AND NOT EXISTS(SELECT 1 FROM play_purchases pp WHERE 'play_'||pp.token_hash=gold_purchases.id AND pp.state='refunded')`;
export const decorationFundingSQL=a=>`NOT EXISTS(SELECT 1 FROM decoration_orders co JOIN decoration_order_lots cl ON cl.order_id=co.id JOIN gold_purchases ON gold_purchases.id=cl.purchase_id WHERE (co.inventory_id=${a}.id OR co.inventory_id IN (SELECT inventory_id FROM decoration_redemptions WHERE active_inventory_id=${a}.id)) AND NOT (${decorationSpendableSQL}))`;
export const activeDecorationSQL=a=>`${a}.source='decoration' AND ${a}.revoked=0 AND ${decorationTimeSQL(a)} AND ${decorationFundingSQL(a)}`;
