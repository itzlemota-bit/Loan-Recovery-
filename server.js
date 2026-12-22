const express = require('express');
const session = require('express-session');
const rateLimit = require('express-rate-limit');
const QRCode = require('qrcode');
const { createClient } = require('@supabase/supabase-js');
const crypto = require('crypto');
const path = require('path');

const required = ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','ADMIN_PASSWORD','UPI_ID','PAYEE_NAME'];
for (const key of required) if (!process.env[key]) {
  console.error(`Missing environment variable: ${key}`); process.exit(1);
}
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});
const app = express();
app.set('trust proxy', 1);
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use(express.json({ limit: '20kb' }));
app.use(session({
  name: 'upi_admin',
  secret: process.env.SESSION_SECRET || crypto.randomBytes(48).toString('hex'),
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 8*60*60*1000 }
}));
app.use('/static', express.static(path.join(__dirname, 'public')));
app.use(rateLimit({ windowMs: 60*1000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false }));

const siteName = process.env.SITE_NAME || 'Pay Portal';
const money = n => Number(n).toFixed(2);
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const layout = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><link rel="stylesheet" href="/static/style.css"></head><body><main class="wrap">${body}<footer>${escapeHtml(siteName)}</footer></main></body></html>`;
const adminOnly = (req,res,next) => req.session.admin ? next() : res.redirect('/admin');

app.get('/', (req,res) => res.redirect('/admin'));
app.get('/admin', (req,res) => {
  if (req.session.admin) return res.redirect('/admin/dashboard');
  res.send(layout('Admin login', `<section class="panel auth"><div class="brand">UPI PAY</div><h1>Admin login</h1><p>Sign in to manage payment links.</p><form method="post" action="/admin/login"><label>Admin password</label><input type="password" name="password" required autocomplete="current-password"><button>Login</button></form></section>`));
});
app.post('/admin/login', (req,res) => {
  const a = Buffer.from(String(req.body.password || ''));
  const b = Buffer.from(process.env.ADMIN_PASSWORD);
  if (a.length === b.length && crypto.timingSafeEqual(a,b)) { req.session.admin = true; return res.redirect('/admin/dashboard'); }
  res.status(401).send(layout('Login failed','<section class="panel"><h1>Incorrect password</h1><a href="/admin">Try again</a></section>'));
});
app.post('/admin/logout', adminOnly, (req,res) => req.session.destroy(() => res.redirect('/admin')));

app.get('/admin/dashboard', adminOnly, async (req,res) => {
  const { data, error } = await supabase.from('payments').select('*').order('created_at',{ascending:false}).limit(100);
  if (error) return res.status(500).send(layout('Error', `<section class="panel"><h1>Database error</h1><p>${escapeHtml(error.message)}</p></section>`));
  const rows = (data || []).map(p => `<tr><td>${escapeHtml(p.amount)}</td><td><code>${escapeHtml(p.token.slice(0,10))}…</code></td><td>${escapeHtml((p.utr||'—').trim())}</td><td><span class="status ${escapeHtml(p.status)}">${escapeHtml(p.status)}</span></td><td>${new Date(p.expires_at).toLocaleString()}</td><td>${p.status==='pending' && p.utr ? `<form class="inline" method="post" action="/admin/payments/${p.id}/approve"><button class="small">Approve</button></form><form class="inline" method="post" action="/admin/payments/${p.id}/reject"><button class="small danger">Reject</button></form>` : '—'}</td></tr>`).join('');
  res.send(layout('Admin dashboard', `<header class="top"><div><div class="brand">UPI PAY</div><h1>Dashboard</h1><p>Create and review payment links.</p></div><form method="post" action="/admin/logout"><button class="outline">Logout</button></form></header><section class="panel"><h2>Create payment link</h2><form method="post" action="/admin/payments" class="create"><label>Amount (INR)</label><input type="number" name="amount" min="1" max="1000000" step="0.01" placeholder="e.g. 499" required><button>Create 15-minute link</button></form></section><section class="panel"><h2>Recent payments</h2><div class="tablewrap"><table><thead><tr><th>Amount</th><th>Link ID</th><th>UTR</th><th>Status</th><th>Expires</th><th>Review</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No payments yet.</td></tr>'}</tbody></table></div></section>`));
});
app.post('/admin/payments', adminOnly, async (req,res) => {
  const amount = Number(req.body.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) return res.status(400).send('Invalid amount');
  const token = crypto.randomBytes(24).toString('hex');
  const expires_at = new Date(Date.now()+15*60*1000).toISOString();
  const { error } = await supabase.from('payments').insert({ token, amount: money(amount), upi_id: process.env.UPI_ID, payee_name: process.env.PAYEE_NAME, expires_at });
  if (error) return res.status(500).send(layout('Error',`<section class="panel"><h1>Could not create link</h1><p>${escapeHtml(error.message)}</p><a href="/admin/dashboard">Back</a></section>`));
  const url = `${req.protocol}://${req.get('host')}/pay/${token}`;
  res.send(layout('Payment link created', `<section class="panel"><div class="brand">LINK CREATED</div><h1>Payment link ready</h1><p>This link expires in 15 minutes.</p><div class="linkbox">${escapeHtml(url)}</div><button type="button" onclick="navigator.clipboard.writeText(${JSON.stringify(url)}).then(()=>this.textContent='Copied!')">Copy link</button><p><a href="/admin/dashboard">Back to dashboard</a></p></section>`));
});
async function review(req,res,status) {
  const { data, error } = await supabase.from('payments').select('id,status,utr,expires_at').eq('id',req.params.id).single();
  if (error || !data || data.status !== 'pending' || !data.utr || new Date(data.expires_at) < new Date()) return res.status(400).redirect('/admin/dashboard');
  await supabase.from('payments').update({status,reviewed_at:new Date().toISOString()}).eq('id',data.id).eq('status','pending');
  res.redirect('/admin/dashboard');
}
app.post('/admin/payments/:id/approve', adminOnly, (req,res)=>review(req,res,'approved'));
app.post('/admin/payments/:id/reject', adminOnly, (req,res)=>review(req,res,'rejected'));

app.get('/pay/:token', async (req,res) => {
  const { data:p, error } = await supabase.from('payments').select('*').eq('token',req.params.token).maybeSingle();
  if (error || !p) return res.status(404).send(layout('Not found','<section class="panel"><h1>Payment link not found</h1></section>'));
  if (new Date(p.expires_at) < new Date() && p.status === 'pending') {
    await supabase.from('payments').update({status:'expired'}).eq('id',p.id).eq('status','pending');
    p.status='expired';
  }
  if (p.status !== 'pending') return res.send(layout('Payment status',`<section class="panel center"><div class="brand">UPI PAY</div><h1>${p.status==='approved'?'Payment Successful':p.status==='rejected'?'Payment Rejected':'Link Expired'}</h1><p>${p.status==='approved'?'Your payment has been verified by admin.':'Please contact the merchant for help.'}</p></section>`));
  const upi = `upi://pay?pa=${encodeURIComponent(p.upi_id)}&pn=${encodeURIComponent(p.payee_name)}&am=${encodeURIComponent(money(p.amount))}&cu=INR&tn=${encodeURIComponent('Payment '+p.token.slice(0,8))}`;
  const qr = await QRCode.toDataURL(upi,{width:280,margin:1});
  res.send(layout('Complete payment', `<section class="panel center"><div class="brand">UPI PAY</div><h1>Complete your payment</h1><div class="amount">₹${money(p.amount)}</div><p>Pay to ${escapeHtml(p.payee_name)}</p><img class="qr" src="${qr}" alt="UPI QR code"><p class="muted">UPI ID: ${escapeHtml(p.upi_id)}</p><a class="button" href="${upi}">Open UPI app</a><div class="timer" id="timer" data-expiry="${new Date(p.expires_at).getTime()}"></div><hr><form method="post" action="/pay/${encodeURIComponent(p.token)}/submit"><label for="utr">12-digit UTR / reference number</label><input id="utr" name="utr" inputmode="numeric" pattern="[0-9]{12}" minlength="12" maxlength="12" placeholder="Enter 12 digits" required><button>Submit UTR</button></form><p class="hint">Submit only after completing the payment. Payment is confirmed after admin verification.</p></section><script src="/static/pay.js"></script>`));
});
app.post('/pay/:token/submit', rateLimit({windowMs:15*60*1000,limit:5,standardHeaders:'draft-8',legacyHeaders:false}), async (req,res) => {
  const utr = String(req.body.utr || '');
  if (!/^[0-9]{12}$/.test(utr)) return res.status(400).send(layout('Invalid UTR','<section class="panel"><h1>Enter exactly 12 digits.</h1><a href="javascript:history.back()">Go back</a></section>'));
  const { data:p } = await supabase.from('payments').select('id,status,expires_at').eq('token',req.params.token).maybeSingle();
  if (!p || p.status !== 'pending' || new Date(p.expires_at) < new Date()) return res.status(400).send(layout('Expired','<section class="panel"><h1>This payment link is no longer active.</h1></section>'));
  const { error } = await supabase.from('payments').update({utr,submitted_at:new Date().toISOString()}).eq('id',p.id).eq('status','pending').is('utr',null);
  if (error) return res.status(409).send(layout('UTR issue','<section class="panel"><h1>Could not submit UTR</h1><p>Please check the number or contact the merchant.</p></section>'));
  res.send(layout('Submitted',`<section class="panel center"><div class="brand">UPI PAY</div><h1>UTR submitted</h1><p>Your payment is waiting for admin verification.</p><div class="status pending">Pending</div><p class="muted">This page will update automatically after review.</p><a href="/pay/${encodeURIComponent(req.params.token)}">Check status</a></section><script>setTimeout(()=>location.reload(),10000)</script>`));
});

const port = process.env.PORT || 3000;
app.listen(port,()=>console.log(`UPI portal listening on ${port}`));