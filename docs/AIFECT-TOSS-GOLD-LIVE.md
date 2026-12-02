# AIFECT Gold card payments through Toss Payments

This is a separate one-time Gold provider, not a conversion of either TEST preview.
Dark-deploy with the off switch unset. Keep NICEPAY, Premium, app purchases, and
existing review sessions untouched. No schema change is needed.

## Before activating

- In the Toss developer dashboard, select AIFECT Gold MID `aifect8u3v` and API individual integration (not widget or recurring billing). Set `TOSS_GOLD_MID` and secure-write matching `TOSS_GOLD_CLIENT_KEY` (live_ck) and `TOSS_GOLD_SECRET_KEY` (live_sk). Never email, message, log, or commit keys.
- Verify the signed card fees with the actual AIFECT Gold contract and AIFECT creator accounting policy. Set `TOSS_GOLD_FEE_BP` to the verified basis-point value used for creator settlement, including applicable fee VAT as appropriate. The merchant admin showed 3.4% excluding VAT and won-level truncation on Dec 2 (gross nominal 374 BP). Toss Gold rounds the configured fee down, never adding it to the customer charge. Reconcile with the actual settlement exports; if fees vary, establish correct accounting before enabling.
- Set `TOSS_GOLD_CARD_COMPANIES` to comma-separated, provider-approved card codes. Do not include an issuer still in review. Verified Dec 2 list: `11,21,31,41,61,71,91,33`; confirm again at launch. Direct card flows are intentionally one issuer and single installment to avoid unrelated easy-pay products.
- Store the live Toss **security key** for this exact MID as `TOSS_GOLD_WEBHOOK_SECURITY_KEY`; this is separate from the API secret key. The worker verifies Toss HMAC signatures over the original body and delivery timestamp (five-minute tolerance), then reconciles using authenticated payment lookup.
- Register `https://aifect.co.kr/api/gold/toss/webhook` for PAYMENT_STATUS_CHANGED for this exact MID in the Toss dashboard. The callback URL contains no credentials. An authenticated event records nothing on its own; the worker must perform authenticated matching lookup. Do not activate if webhook registration and delivery cannot be verified.
- Only after the launch checklist, set `TOSS_GOLD_ENABLED=true`. Unsetting the flag blocks new Toss orders; any pre-existing enabled NICEPAY path remains selectable and is never silently chosen on an explicitly Toss order. Keep lookup credentials and webhook configured for transactions/refunds already initiated. An existing completed order is never re-approved. An in-flight approval may still be reconciled after rollback.

## Verify without production charges

1. Run repository release checks and unit/worker fixtures. Never request a real charge or write synthetic production Gold. Test only on an isolated database and mocked or provider-approved sandbox.
2. Exercise PC and mobile browser Gold dialog, separate review account TEST-only path, order return CSP (no referrer), success, network interruption and retry, cancellation, and exact display of server price, goods and approved issuers. The approved live Toss card window may be checked without submitting a payment.
3. Confirm the selected Toss contract supports direct card requests with single installment, server payment confirmation and order-ID lookup; verify production webhook URL registration separately. Check pending-order recovery scheduled worker is active or secure a dedicated reconciliation plan before enabling.
4. Admin performs applicable refunds in the Toss Payments dashboard. Verify the recorded ledger refund via authenticated webhook or user's order refresh. Unused fully refunded lots are removed; partially refunded or already-spent lots are frozen for operator review. Do not send a second/fallback charge for an unresolved first one.

References: [Core payment API](https://docs.tosspayments.com/reference), [direct card SDK](https://docs.tosspayments.com/sdk/v2/js/payment-direct), [card participant codes](https://docs.tosspayments.com/codes/org-codes).
