require('dotenv').config();
const path = require('path');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const db = require('./db/database');
const { requireAuth } = require('./middleware/auth');
const { getPurchasesStats } = require('./services/googleSheets');

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use('/static', express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: false }));

app.use(
  session({
    secret: process.env.SESSION_SECRET || 'dev-secret',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 1000 * 60 * 60 * 24 * 7 }
  })
);

function normalizePhone(value) {
  const digits = value.replace(/\D/g, '');
  if (digits.length === 11 && digits[0] === '8') {
    return `+7${digits.slice(1)}`;
  }
  if (digits.length === 11 && digits[0] === '7') {
    return `+${digits}`;
  }
  return value;
}

function validateRegistration({ phone, email, password, confirmPassword, marketplaces }) {
  const phoneRegex = /^\+7\d{10}$/;
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (!phoneRegex.test(phone)) return 'Введите корректный российский номер в формате +7XXXXXXXXXX.';
  if (!emailRegex.test(email)) return 'Введите корректный e-mail.';
  if (password.length < 6) return 'Минимальная длина пароля — 6 символов.';
  if (password !== confirmPassword) return 'Пароли не совпадают.';
  if (!marketplaces.length) return 'Выберите хотя бы один тип выкупов: Ozon или Wildberries.';

  return null;
}

app.get('/', (req, res) => {
  if (req.session.user) {
    return res.redirect('/cabinet');
  }
  return res.redirect('/register');
});

app.get('/register', (req, res) => {
  res.render('register', { error: null, values: {} });
});

app.post('/register', async (req, res) => {
  const phone = normalizePhone((req.body.phone || '').trim());
  const email = (req.body.email || '').trim().toLowerCase();
  const password = req.body.password || '';
  const confirmPassword = req.body.confirmPassword || '';
  const marketplaces = Array.isArray(req.body.marketplaces)
    ? req.body.marketplaces
    : req.body.marketplaces
      ? [req.body.marketplaces]
      : [];

  const error = validateRegistration({ phone, email, password, confirmPassword, marketplaces });
  if (error) {
    return res.status(400).render('register', {
      error,
      values: { phone, email, marketplaces }
    });
  }

  const existing = db
    .prepare('SELECT id FROM users WHERE phone = ? OR email = ?')
    .get(phone, email);

  if (existing) {
    return res.status(409).render('register', {
      error: 'Пользователь с таким номером телефона или email уже существует.',
      values: { phone, email, marketplaces }
    });
  }

  const passwordHash = await bcrypt.hash(password, 10);

  const insert = db.prepare(
    'INSERT INTO users (phone, email, password_hash, marketplaces) VALUES (?, ?, ?, ?)'
  );
  const result = insert.run(phone, email, passwordHash, JSON.stringify(marketplaces));

  req.session.user = {
    id: result.lastInsertRowid,
    phone,
    email,
    marketplaces
  };

  return res.redirect('/cabinet');
});

app.get('/login', (req, res) => {
  res.render('login', { error: null });
});

app.post('/login', async (req, res) => {
  const email = (req.body.email || '').trim().toLowerCase();
  const password = req.body.password || '';

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user) {
    return res.status(401).render('login', { error: 'Неверные учетные данные.' });
  }

  const isValid = await bcrypt.compare(password, user.password_hash);
  if (!isValid) {
    return res.status(401).render('login', { error: 'Неверные учетные данные.' });
  }

  req.session.user = {
    id: user.id,
    phone: user.phone,
    email: user.email,
    marketplaces: JSON.parse(user.marketplaces)
  };

  return res.redirect('/cabinet');
});

app.post('/logout', requireAuth, (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

app.get('/cabinet', requireAuth, async (req, res) => {
  const activeTab = req.query.tab === 'stats' ? 'stats' : 'home';
  let stats = { warning: null, rows: [] };

  if (activeTab === 'stats') {
    stats = await getPurchasesStats(req.session.user);
  }

  return res.render('cabinet', {
    user: req.session.user,
    activeTab,
    stats
  });
});

app.listen(PORT, () => {
  console.log(`Server started: http://localhost:${PORT}`);
});
