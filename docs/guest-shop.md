# ProHouse Wolli Creek guest shop

- Guest: /G015262/shop/
- Admin: /operations/shop/ (existing rental portal owner login)
- Uses separate shop_services, shop_orders and shop_mail tables in LONGSTAY_DB, created on first shop request. No existing rental rows are edited.
- Existing RESEND_API_KEY and verified no-reply@prohouse.com.au sender are required. hi@prohouse.com.au always receives pending PayID acknowledgements and paid confirmations. Guest emails are optional after payment confirmation. The paid receipt can be emailed (up to three distinct addresses per order) or downloaded as a PDF. Both include the accepted refund policy version. Outbox retries every five minutes.
- Configure Cloudflare Worker secret STRIPE_SECRET_KEY (Stripe secret API key, never public) and SHOP_STRIPE_WEBHOOK_SECRET (the endpoint signing secret).
- Configure Stripe webhook destination https://www.prohouse.com.au/api/shop/stripe/webhook for checkout.session.completed and checkout.session.async_payment_succeeded. Stripe card checkouts remain disabled until both secrets are configured. Non-production origins only support Stripe test keys.
- Before live use, verify the four starter prices, confirm PayID ownership, email sender, and run a Stripe test-mode payment plus a PayID order/verification test. Do not use a live key for preview testing.
- PayID requires manual cleared-funds verification. The $3 discount per service unit or set is calculated on the server in integer cents, capped at the unit price less one cent.
- Payment does not confirm service timing; availability needs arranging. PayID guests may bookmark the order page and check payment status after bank funds clear.
- Test: node --test test/guest-shop.test.mjs (Node 24, SQLite-backed D1 mock). Tests do not transact or email real guests.
