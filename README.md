# UPI Payment Portal v3

Express + Supabase manual-verification demo. Includes a styled customer payment page, QR, UPI app deep-link buttons, 12-digit UTR submission, admin settings for UPI ID/payee name, amount-based 15-minute links, and copy-link control.

## Deploy
1. Upload the **contents** of this folder to the root of the GitHub repository (not the ZIP file itself).
2. Render should use Build Command `npm install` and Start Command `npm start`.
3. Keep the existing Render environment variables: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (server-only Supabase secret/service-role key), `ADMIN_PASSWORD`, `SESSION_SECRET`, `UPI_ID`, `PAYEE_NAME`, and `NODE_ENV=production`.
4. In Supabase SQL Editor, create `portal_settings` using the SQL provided separately in setup instructions. The `payments` table from the earlier version is still required.

Do not expose the service-role/secret key in browser code or commit `.env` files. UTR submission is not proof of payment: verify actual funds received in your bank/UPI account before approving. This is a manual-verification starter, not a regulated payment gateway. App buttons use the generic `upi://pay` intent; actual app selection depends on the phone and installed apps. For production, use a persistent session store, CSRF protection, HTTPS, and proper operational/security review.
