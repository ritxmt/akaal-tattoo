// Akaal Tattoo backend: Express + SQLite (file: akaal.db)
const express = require('express'), Database = require('better-sqlite3');
const path = require('path'), fs = require('fs'), crypto = require('crypto');
const PORT = process.env.PORT || 3000, ADMIN = process.env.ADMIN_PASSWORD || 'change-me';
if (ADMIN === 'change-me') console.warn('WARNING: set ADMIN_PASSWORD before going live.');

const DB = new Database(path.join(__dirname, 'akaal.db'));
DB.pragma('journal_mode = WAL');
DB.exec(`
CREATE TABLE IF NOT EXISTS appointments(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT,
  style TEXT, date TEXT, description TEXT, status TEXT DEFAULT 'new', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS messages(
  id INTEGER PRIMARY KEY AUTOINCREMENT, token TEXT NOT NULL, sender TEXT NOT NULL, name TEXT, phone TEXT,
  text TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS tattoos(
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, category TEXT, price TEXT, size TEXT,
  image TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_messages_token ON messages(token);
`);

const UP = path.join(__dirname, 'public', 'uploads'); fs.mkdirSync(UP, { recursive: true });
const seedFile = path.join(__dirname, 'seed.json');
if (!DB.prepare('SELECT COUNT(*) c FROM tattoos').get().c && fs.existsSync(seedFile)) {
  const ins = DB.prepare('INSERT INTO tattoos(title,category,price,size,image) VALUES(?,?,?,?,?)');
  for (const t of JSON.parse(fs.readFileSync(seedFile, 'utf8'))) ins.run(t.title, t.category, t.price, t.size, '/uploads/' + t.file);
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '8mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const s = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const PHONE = /^[+\d][\d\s-]{7,14}$/;
const hits = new Map();
function limit(req, res, next) {           // 10 public POSTs per minute per IP
  const now = Date.now(), a = (hits.get(req.ip) || []).filter(t => now - t < 60000);
  if (a.length >= 10) return res.status(429).json({ error: 'Too many requests. Please try again in a minute.' });
  a.push(now); hits.set(req.ip, a); next();
}
function admin(req, res, next) {
  const a = Buffer.from(String(req.get('x-admin-key') || '')), b = Buffer.from(ADMIN);
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) return next();
  res.status(401).json({ error: 'Unauthorized' });
}

// ---------- public ----------
app.get('/api/tattoos', (q, r) =>
  r.json(DB.prepare('SELECT id,title,category,price,size,image FROM tattoos ORDER BY id DESC').all()));

app.post('/api/appointments', limit, (q, r) => {
  const b = q.body || {}, name = s(b.name, 100), phone = s(b.phone, 20), desc = s(b.desc, 1000);
  if (!name || !PHONE.test(phone) || !desc) return r.status(400).json({ error: 'Name, a valid phone number and a description are required.' });
  const i = DB.prepare('INSERT INTO appointments(name,phone,email,style,date,description) VALUES(?,?,?,?,?,?)')
    .run(name, phone, s(b.email, 120), s(b.style, 60), s(b.date, 10), desc);
  r.json({ ok: true, id: i.lastInsertRowid });
});

app.post('/api/chat', limit, (q, r) => {
  const b = q.body || {}, text = s(b.text, 1000);
  if (!text) return r.status(400).json({ error: 'Message is empty.' });
  let token = s(b.token, 40), name = '', phone = '';
  if (token) {
    const f = DB.prepare('SELECT name,phone FROM messages WHERE token=? LIMIT 1').get(token);
    if (f) { name = f.name; phone = f.phone; } else token = '';
  }
  if (!token) {
    name = s(b.name, 100); phone = s(b.phone, 20);
    if (!name || !PHONE.test(phone)) return r.status(400).json({ error: 'Name and a valid phone number are required.' });
    token = crypto.randomBytes(16).toString('hex');
  }
  DB.prepare('INSERT INTO messages(token,sender,name,phone,text) VALUES(?,?,?,?,?)').run(token, 'visitor', name, phone, text);
  r.json({ ok: true, token });
});
app.get('/api/chat/:token', (q, r) =>
  r.json(DB.prepare('SELECT sender,text,created_at FROM messages WHERE token=? ORDER BY id').all(s(q.params.token, 40))));

// ---------- admin (header: x-admin-key) ----------
app.get('/api/admin/appointments', admin, (q, r) =>
  r.json(DB.prepare('SELECT * FROM appointments ORDER BY id DESC').all()));
app.patch('/api/admin/appointments/:id', admin, (q, r) => {
  const st = s(q.body && q.body.status, 20);
  if (!['new', 'confirmed', 'done', 'cancelled'].includes(st)) return r.status(400).json({ error: 'Bad status' });
  DB.prepare('UPDATE appointments SET status=? WHERE id=?').run(st, q.params.id); r.json({ ok: true });
});
app.delete('/api/admin/appointments/:id', admin, (q, r) => {
  DB.prepare('DELETE FROM appointments WHERE id=?').run(q.params.id); r.json({ ok: true });
});

app.get('/api/admin/chats', admin, (q, r) => {
  const m = {};
  for (const x of DB.prepare('SELECT * FROM messages ORDER BY id').all()) {
    (m[x.token] = m[x.token] || { token: x.token, name: x.name, phone: x.phone, messages: [] })
      .messages.push({ sender: x.sender, text: x.text, created_at: x.created_at });
  }
  r.json(Object.values(m).reverse());
});
app.post('/api/admin/chats/:token/reply', admin, (q, r) => {
  const f = DB.prepare('SELECT name,phone FROM messages WHERE token=? LIMIT 1').get(q.params.token), t = s(q.body && q.body.text, 1000);
  if (!f || !t) return r.status(400).json({ error: 'Bad request' });
  DB.prepare('INSERT INTO messages(token,sender,name,phone,text) VALUES(?,?,?,?,?)').run(q.params.token, 'artist', f.name, f.phone, t);
  r.json({ ok: true });
});

app.post('/api/admin/tattoos', admin, (q, r) => {
  const b = q.body || {}, m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(b.image || '');
  if (!m || !s(b.title, 100)) return r.status(400).json({ error: 'A title and a JPG/PNG/WebP image are required.' });
  const f = crypto.randomBytes(8).toString('hex') + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]);
  fs.writeFileSync(path.join(UP, f), Buffer.from(m[2], 'base64'));
  DB.prepare('INSERT INTO tattoos(title,category,price,size,image) VALUES(?,?,?,?,?)')
    .run(s(b.title, 100), s(b.category, 40), s(b.price, 40) || 'On request', s(b.size, 40) || 'Ask us', '/uploads/' + f);
  r.json({ ok: true });
});
app.patch('/api/admin/tattoos/:id', admin, (q, r) => {
  const b = q.body || {};
  DB.prepare('UPDATE tattoos SET title=?,category=?,price=?,size=? WHERE id=?')
    .run(s(b.title, 100), s(b.category, 40), s(b.price, 40), s(b.size, 40), q.params.id);
  r.json({ ok: true });
});
app.delete('/api/admin/tattoos/:id', admin, (q, r) => {
  const t = DB.prepare('SELECT image FROM tattoos WHERE id=?').get(q.params.id);
  if (t) { fs.unlink(path.join(UP, path.basename(t.image)), () => {}); DB.prepare('DELETE FROM tattoos WHERE id=?').run(q.params.id); }
  r.json({ ok: true });
});

app.listen(PORT, () => console.log('Akaal Tattoo running on http://localhost:' + PORT));
