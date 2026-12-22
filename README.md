# UPI Payment Portal

A small Express app with Supabase storage, a 15-minute payment link, UPI QR generation, 12-digit UTR submission, and manual admin approval.

## Required environment variables
Copy `.env.example` values into your host's environment settings. Do not commit `.env` or expose `SUPABASE_SERVICE_ROLE_KEY` in browser code.

- `SUPABASE_URL`: Supabase Project URL
- `SUPABASE_SERVICE_ROLE_KEY`: server-only service role/secret key
- `ADMIN_PASSWORD`: strong admin password
- `SESSION_SECRET`: long random secret
- `UPI_ID`: Indian UPI ID
- `PAYEE_NAME`: UPI payee name
- `NODE_ENV=production`

## Supabase
The `payments` table must exist with columns: `id`, `token`, `amount`, `upi_id`, `payee_name`, `utr`, `status`, `expires_at`, `created_at`, `submitted_at`, `reviewed_at`. The SQL previously run in the setup conversation creates this table. Keep RLS enabled; this app accesses it only from the server using the service-role key.

## Run locally
`npm install` then configure environment variables and run `npm start`.

## Important
UTR submission is not proof of payment. Admin must verify the actual credit in the UPI/bank account before approving. This is a manual-verification starter, not a regulated payment gateway. Session storage is in-memory and is suitable only for a small demo; use a persistent session store before production. Add HTTPS and a persistent session store before accepting real customer payments.
