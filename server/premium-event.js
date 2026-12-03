// Signup completion and the cutoff use Unix seconds. The entire last KST second is included.
export const eventEnd = Date.parse('2027-01-01T00:00:00+09:00') / 1000;

// All queries using these expressions alias the server-owned users row as u.
// Eligibility remains available to administrators after the promotion ends.
export const eventUntilSQL = `CASE WHEN u.account_type='human' AND u.provider!='deleted' AND u.created<${eventEnd} THEN ${eventEnd} ELSE 0 END`;
export const premiumPassPaidLotSQL = `gold_purchases.status='paid' AND gold_purchases.channel IN ('toss_payments','nicepay') AND gold_purchases.price_krw>0
 AND NOT EXISTS(SELECT 1 FROM gold_orders go WHERE go.id=gold_purchases.id AND go.state!='paid')
 AND NOT EXISTS(SELECT 1 FROM play_purchases pay WHERE 'play_'||pay.token_hash=gold_purchases.id AND pay.state='refunded')`;
export const premiumPassFundingSQL = alias => `(SELECT COALESCE(SUM(gl.gold),0) FROM premium_gold_pass_lots gl
 JOIN gold_purchases ON gold_purchases.id=gl.purchase_id
 WHERE gl.pass_id=${alias}.id AND (${premiumPassPaidLotSQL}))=${alias}.gold`;
export const passUntilSQL = `COALESCE((SELECT MAX(gp.ends_at) FROM premium_gold_passes gp
 WHERE gp.user_id=u.id AND gp.starts_at<=unixepoch() AND gp.ends_at>unixepoch() AND ${premiumPassFundingSQL('gp')}),0)`;
export const otherUntilSQL = `MAX(u.premium_until,u.apple_premium_until,${passUntilSQL})`;
export const effectiveUntilSQL = `MAX(${otherUntilSQL},${eventUntilSQL})`;

export function resolvePremiumUntil(user, at) {
 const eventUntil = user.event_premium_until > at ? user.event_premium_until : 0;
 return Math.max(user.premium_until, user.apple_premium_until || 0, user.gold_pass_until || 0, eventUntil);
}
