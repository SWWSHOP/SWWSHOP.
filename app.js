/* =========================================================
   SWWSHOP 4.1 — PDF ВЫПИСКИ (с поддержкой кириллицы)
   ========================================================= */

/* Защита: если CDN (Firebase) не загрузился — показываем сообщение вместо поломанной страницы */
if (typeof firebase === 'undefined') {
  document.addEventListener('DOMContentLoaded', function () {
    var app = document.getElementById('app');
    if (app) app.innerHTML = '<div class="empty-state"><div class="icon">📡</div><h3>Не удалось загрузить сервис</h3><p>Проверьте интернет или отключите VPN и откройте заново</p></div>';
    var pre = document.getElementById('preloader');
    if (pre) pre.style.display = 'none';
  });
  throw new Error('firebase not loaded');
}

const CONFIG = {
  // Токен бота НЕ хранится в коде. Он лежит в БД (secrets/botToken) и доступен только админу после входа в «Консоли».
  // Если используете воркер (необязательно), вставьте сюда его URL.
  TG_PROXY: '',
  CHAT_ID: '5993502384',
  ADMIN_TELEGRAM_ID: 5993502384,
  BOT_USERNAME: 'SWWSHOPBOT',
  APP_NAME: 'SHOP',
  SUPPORT_USERNAME: '@bmqna',
  BASE_USERS_COUNT: 79,
  DEFAULT_CASHBACK: 10,
  MAX_COIN_PERCENT: 20,

  REFERRAL: {
    NEW_USER_DISCOUNT: 5,
    REFERRER_REWARD: 10,
    MIN_REFERRAL_SUM: 1000,
    MIN_REFERRAL_ORDERS: 3
  },

  CASES: {
    COUPON_COOLDOWN_MS: 3 * 24 * 60 * 60 * 1000,
    COIN_COOLDOWN_MS:   7 * 24 * 60 * 60 * 1000,
    // Цена покупки кейса за монеты SWWCOIN (1 монета = 1 ₽)
    COUPON_PRICE: 50,
    COIN_PRICE: 25,
    // Через сколько сгорает промокод, выпавший из кейса
    PROMO_TTL_MS: 30 * 24 * 60 * 60 * 1000,
    // Кейс с кешбеком: раз в 7 дней, купить нельзя, бонус действует 24 часа
    CASHBACK_COOLDOWN_MS: 7 * 24 * 60 * 60 * 1000,
    CASHBACK_TTL_MS: 24 * 60 * 60 * 1000
  },

  // Канал для обязательной подписки перед открытием кейса.
  // ID: числовой id канала вида '-1001234567890' (бот должен быть АДМИНОМ канала).
  CHANNEL: {
    LINK: 'https://t.me/+jatUvfYBJPBjZjIy',
    ID: '-1003832457060'
  },

  FIREBASE: {
    apiKey: "AIzaSyDEMDoBe8qtBcKUzmPlOLStCwn21_x5SBQ",
    authDomain: "swwshop.firebaseapp.com",
    databaseURL: "https://swwshop-default-rtdb.firebaseio.com",
    projectId: "swwshop",
    storageBucket: "swwshop.firebasestorage.app",
    messagingSenderId: "698268675105",
    appId: "1:698268675105:web:15814d169ee2e74c8e4760"
  }
};

firebase.initializeApp(CONFIG.FIREBASE);
const db = firebase.database();

const TG_PROXY = (CONFIG.TG_PROXY || '').replace(/\/$/, '');
// Флаг-заглушка: существующие проверки !BOT_TOKEN.startsWith('__') продолжают работать
let BOT_TOKEN = TG_PROXY ? 'proxy' : '__no_proxy__';
const CHAT_ID = CONFIG.CHAT_ID;
const ADMIN_TELEGRAM_ID = CONFIG.ADMIN_TELEGRAM_ID;
const BASE_USERS_COUNT = CONFIG.BASE_USERS_COUNT;

let user = null;
let isAdmin = false;
let data = { liquids: [], pouches: [], coils: [], devices: [], other: [] };
let orders = [];
let promos = {};
let users = {};
let userOrders = [];
let cart = JSON.parse(localStorage.getItem('sww_cart') || '[]');
let appliedDiscount = null;
let useDiscountInOrder = true;
let useBalanceInOrder = false;
let currentPage = 'catalog';
let currentCategory = '';
let currentGroup = '';   // открытый подраздел внутри категории ('' = корень)
let initialized = false;
let submittingOrder = false;

let caseOpening = { coupon: false, coin: false, cashback: false };
let caseBonus = { coupon: 0, coin: 0 };
let caseLastOpen = {
  coupon: parseInt(localStorage.getItem('sww_case_coupon_last') || '0'),
  coin: parseInt(localStorage.getItem('sww_case_coin_last') || '0')
};

// Бонус кейса с кешбеком: { percent, openedAt, expiresAt } (хранится на сервере)
let cashbackBoost = null;
let cashbackX2 = false;   // админ включил «X2 кешбек» для всех

const boostActive = () => !!(cashbackBoost && cashbackBoost.expiresAt > Date.now() && cashbackBoost.percent > 0);
const boostPercent = () => boostActive() ? Number(cashbackBoost.percent) : 0;
// Итоговый процент кешбека: базовый + бонус из кейса, затем X2
const effCashback = base => (Number(base) + boostPercent()) * (cashbackX2 ? 2 : 1);
const fmtPct = v => String(Math.round(v * 10) / 10);

/* =========================================================
   ПРЕЛОАДЕР
   ========================================================= */
(function initPreloader() {
  const canvas = document.getElementById('preloaderCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let width = window.innerWidth;
  let height = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize);

  const COLORS = ['#3b82f6', '#60a5fa', '#93c5fd', '#bfdbfe', '#2563eb', '#1d4ed8', '#ffffff'];

  function getSPoints(count, cx, cy, radius) {
    const points = [];
    const R = radius;
    const totalTop = Math.floor(count * 0.35);
    const totalBottom = Math.floor(count * 0.35);
    const totalMid = count - totalTop - totalBottom;
    for (let i = 0; i < totalTop; i++) {
      const t = i / totalTop;
      const angle = Math.PI * (1.15 - t * 1.35);
      const r = R * (0.75 + Math.sin(t * Math.PI) * 0.15);
      const x = cx + Math.cos(angle) * r * 0.9;
      const y = cy - R * 0.55 + Math.sin(angle) * R * 0.45;
      points.push({ x: x + (Math.random() - 0.5) * 3, y: y + (Math.random() - 0.5) * 3 });
    }
    for (let i = 0; i < totalBottom; i++) {
      const t = i / totalBottom;
      const angle = Math.PI * (-0.15 + t * 1.35);
      const r = R * (0.75 + Math.sin(t * Math.PI) * 0.15);
      const x = cx + Math.cos(angle) * r * 0.9;
      const y = cy + R * 0.55 + Math.sin(angle) * R * 0.45;
      points.push({ x: x + (Math.random() - 0.5) * 3, y: y + (Math.random() - 0.5) * 3 });
    }
    for (let i = 0; i < totalMid; i++) {
      const t = i / totalMid;
      const angle = Math.PI * (0.55 + t * 0.9);
      const x = cx + Math.cos(angle) * R * 0.6;
      const y = cy - R * 0.15 + t * R * 0.55;
      points.push({ x: x + (Math.random() - 0.5) * 3, y: y + (Math.random() - 0.5) * 3 });
    }
    return points;
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  const cx = width / 2;
  const cy = height / 2 + 10;
  const radius = Math.min(width, height) * 0.19;
  const S_POINTS = shuffle(getSPoints(240, cx, cy, radius));

  // Частицы не летят через экран: они плавно проявляются рядом с буквой S,
  // держатся на месте, затем растворяются и снова проявляются. Следов и линий нет.
  class Particle {
    constructor(target) {
      this.target = target;
      this.size = 1.2 + Math.random() * 2.5;
      this.color = COLORS[Math.floor(Math.random() * COLORS.length)];
      this.alpha = 0.3 + Math.random() * 0.6;
      this.pulsePhase = Math.random() * Math.PI * 2;
      this.pulseSpeed = 0.02 + Math.random() * 0.04;
      this.isStar = Math.random() < 0.15;
      this.orbitSpeed = 0.5 + Math.random() * 1.5;
      this.orbitPhase = Math.random() * Math.PI * 2;
      this.offsetX = (Math.random() - 0.5) * 2;
      this.offsetY = (Math.random() - 0.5) * 2;
      this.stopped = false;
      this.fade = 0;
      this.x = target.x; this.y = target.y;
      this.state = 'wait';
      this.t = 0;
      this.delay = Math.random() * 120;
    }
    tx() { return this.target.x + this.offsetX * 2; }
    ty() { return this.target.y + this.offsetY * 2; }
    spawn() {
      const a = Math.random() * Math.PI * 2;
      const d = 30 + Math.random() * 80;
      this.sx = this.tx() + Math.cos(a) * d;
      this.sy = this.ty() + Math.sin(a) * d;
      this.x = this.sx; this.y = this.sy;
      this.inDur = 70 + Math.random() * 50;
      this.holdDur = 240 + Math.random() * 420;
      this.state = 'in';
      this.t = 0;
      this.fade = 0;
    }
    startOut(dx, dy, dur) {
      this.ox = this.x; this.oy = this.y;
      this.dx = dx; this.dy = dy;
      this.outDur = dur;
      this.state = 'out';
      this.t = 0;
    }
    update(time) {
      this.pulsePhase += this.pulseSpeed;
      this.t++;
      if (this.state === 'wait') {
        this.fade = 0;
        if (this.t > this.delay) this.spawn();
      } else if (this.state === 'in') {
        const p = Math.min(1, this.t / this.inDur);
        const e = 1 - Math.pow(1 - p, 3);
        this.x = this.sx + (this.tx() - this.sx) * e;
        this.y = this.sy + (this.ty() - this.sy) * e;
        this.fade = e;
        if (p >= 1) { this.state = 'hold'; this.t = 0; }
      } else if (this.state === 'hold') {
        const ang = time * 0.001 * this.orbitSpeed + this.orbitPhase;
        this.x = this.tx() + Math.cos(ang) * 1.5;
        this.y = this.ty() + Math.sin(ang) * 1.5;
        this.fade = 1;
        if (this.t > this.holdDur && !this.stopped) {
          this.startOut((Math.random() - 0.5) * 50, (Math.random() - 0.5) * 50, 60 + Math.random() * 40);
        }
      } else if (this.state === 'out') {
        const p = Math.min(1, this.t / this.outDur);
        this.x = this.ox + this.dx * p;
        this.y = this.oy + this.dy * p;
        this.fade = 1 - p;
        if (p >= 1) {
          if (this.stopped) { this.state = 'dead'; this.fade = 0; }
          else this.spawn();
        }
      }
    }
    draw() {
      if (this.fade <= 0.01) return;
      const pulse = 0.75 + Math.sin(this.pulsePhase) * 0.25;
      const drawSize = this.size * pulse;
      const a = this.alpha * this.fade;
      ctx.globalAlpha = a * pulse;
      ctx.fillStyle = this.color;
      ctx.beginPath();
      ctx.arc(this.x, this.y, drawSize, 0, Math.PI * 2);
      ctx.fill();
      const glowSize = this.isStar ? this.size * 4 : this.size * 2.5;
      const glow = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, glowSize);
      glow.addColorStop(0, this.color);
      glow.addColorStop(1, 'transparent');
      ctx.globalAlpha = a * 0.4;
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(this.x, this.y, glowSize, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  const particles = [];
  const TOTAL = 240;
  for (let i = 0; i < TOTAL; i++) {
    particles.push(new Particle(S_POINTS[i % S_POINTS.length]));
  }

  let rafId;
  let running = true;
  let startTime = performance.now();

  function animate(now) {
    if (!running) return;
    // Полная очистка кадра: никаких шлейфов от предыдущих кадров
    ctx.clearRect(0, 0, width, height);
    const centerGlow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 2.5);
    const time = (now - startTime) / 1000;
    const glowIntensity = 0.04 + Math.sin(time * 1.5) * 0.02;
    centerGlow.addColorStop(0, `rgba(59, 130, 246, ${glowIntensity})`);
    centerGlow.addColorStop(1, 'transparent');
    ctx.fillStyle = centerGlow;
    ctx.fillRect(0, 0, width, height);
    for (let i = 0; i < particles.length; i++) {
      particles[i].update(now);
      particles[i].draw();
    }
    rafId = requestAnimationFrame(animate);
  }
  rafId = requestAnimationFrame(animate);

  window.__stopPreloader = function stopPreloader() {
    const preloader = document.getElementById('preloader');
    if (!preloader || preloader.classList.contains('hide')) return;
    // Частицы мягко расходятся от центра и растворяются, без разлёта полосами
    particles.forEach(p => {
      p.stopped = true;
      if (p.state === 'dead') return;
      const dx = p.x - cx, dy = p.y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const push = 40 + Math.random() * 50;
      p.startOut((dx / dist) * push, (dy / dist) * push, 30 + Math.random() * 20);
    });
    setTimeout(() => {
      preloader.classList.add('hide');
      setTimeout(() => {
        running = false;
        if (rafId) cancelAnimationFrame(rafId);
        preloader.style.display = 'none';
      }, 1200);
    }, 500);
  };
})();

/* =========================================================
   ID / START_PARAM
   ========================================================= */
function getUserId() {
  const tgU = window.Telegram?.WebApp?.initDataUnsafe?.user;
  if (tgU) return 'tg_' + tgU.id;
  let id = localStorage.getItem('sww_uid');
  if (!id) { id = 'web_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8); localStorage.setItem('sww_uid', id); }
  return id;
}

function generateShortId(uid) {
  if (uid === 'tg_' + ADMIN_TELEGRAM_ID) return 'SWWSHOP-OWNER';
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = ((hash << 5) - hash) + uid.charCodeAt(i);
    hash = hash & hash;
  }
  const base = Math.abs(hash).toString(36).toUpperCase();
  const padded = (base + '00000000').slice(0, 8);
  return 'SWW-' + padded.slice(0, 4) + '-' + padded.slice(4, 8);
}

async function getUniqueShortId() {
  const counterRef = db.ref('meta/shortIdCounter');
  const result = await counterRef.transaction(current => (current || 0) + 1);
  if (!result.committed) throw new Error('Не удалось получить ID');
  const num = result.snapshot.val();
  const base = num.toString(36).toUpperCase().padStart(8, '0');
  return 'SWW-' + base.slice(0, 4) + '-' + base.slice(4, 8);
}

async function waitForStartParam(maxWaitMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    const tg = window.Telegram?.WebApp;
    if (tg) {
      try { tg.ready(); tg.expand(); } catch (_) {}
      const sp = tg.initDataUnsafe?.start_param;
      if (sp && sp.startsWith('ref_')) return sp;
    }
    await new Promise(r => setTimeout(r, 100));
  }
  return '';
}

/* =========================================================
   РЕФЕРАЛКА
   ========================================================= */
async function getOrCreateReferralCode(uid) {
  const snap = await db.ref('users/' + uid + '/referralCode').once('value');
  const existing = snap.val();
  if (existing) return existing;
  const code = Math.random().toString(36).slice(2, 8).toUpperCase();
  await db.ref('users/' + uid + '/referralCode').set(code);
  return code;
}

function getReferralLink() {
  if (!user?.referralCode) return '';
  return `https://t.me/${CONFIG.BOT_USERNAME}/${CONFIG.APP_NAME}?startapp=ref_${user.referralCode}`;
}

async function handleReferral(startParam, uid, existingUserData) {
  if (!startParam || !startParam.startsWith('ref_')) return false;
  const refCode = startParam.replace('ref_', '').toUpperCase();
  if (existingUserData?.referredBy) return false;
  const snap = await db.ref('users').orderByChild('referralCode').equalTo(refCode).once('value');
  const found = snap.val();
  if (!found) return false;
  const referrerUid = Object.keys(found)[0];
  if (referrerUid === uid) return false;
  await db.ref('users/' + uid).update({ referredBy: referrerUid, referredAt: Date.now() });
  await db.ref('users/' + referrerUid + '/referrals/' + uid).set({
    joinedAt: Date.now(),
    firstName: user.firstName || 'Пользователь',
    username: user.username || '',
    telegramId: user.telegramId || null,
    totalOrders: 0, totalSum: 0
  });
  const refTgId = found[referrerUid].telegramId;
  if (refTgId && BOT_TOKEN && !BOT_TOKEN.startsWith('__')) {
    fetch(`${tgBase()}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: refTgId,
        text: `🎉 По вашей ссылке зарегистрировался новый пользователь!\n\n👤 ${user.firstName}${user.username ? ' @' + user.username : ''}`
      })
    }).catch(() => {});
  }
  user.referredBy = referrerUid;
  toast('🎉 Вы пришли по реферальной ссылке!', '🎁');
  return true;
}

async function checkReferralRewards(uid) {
  const refSnap = await db.ref('users/' + uid + '/referrals').once('value');
  const refs = refSnap.val();
  if (!refs) return;
  for (const refUid of Object.keys(refs)) {
    const ordersSnap = await db.ref('orders').orderByChild('userId').equalTo(refUid).once('value');
    const ordersVal = ordersSnap.val() || {};
    const list = Object.values(ordersVal);
    const completed = list.filter(o => o.status === 'completed');
    if (completed.length >= CONFIG.REFERRAL.MIN_REFERRAL_ORDERS) {
      const totalSum = completed.reduce((s, o) => s + (o.totalPrice || o.total || 0), 0);
      if (totalSum >= CONFIG.REFERRAL.MIN_REFERRAL_SUM) {
        const rewardSnap = await db.ref('users/' + uid + '/referrals/' + refUid + '/rewardPaid').once('value');
        if (!rewardSnap.val()) await giveReferrerReward(uid, refUid, totalSum);
      }
    }
    await db.ref('users/' + uid + '/referrals/' + refUid).update({
      totalOrders: list.length,
      totalSum: list.reduce((s, o) => s + (o.totalPrice || o.total || 0), 0),
      lastUpdated: Date.now()
    });
  }
}

async function giveReferrerReward(referrerUid, referralUid, referralSum) {
  const thousands = Math.floor(referralSum / CONFIG.REFERRAL.MIN_REFERRAL_SUM);
  const rewardPercent = thousands * CONFIG.REFERRAL.REFERRER_REWARD;
  if (rewardPercent <= 0) return;
  const code = 'REF-' + Math.random().toString(36).slice(2, 6).toUpperCase();
  await db.ref('promos/' + code).set({
    discount: rewardPercent, used: false, created: Date.now(),
    type: 'referral', userId: referrerUid, uses: 0, maxUses: 1
  });
  await db.ref('users/' + referrerUid + '/referrals/' + referralUid + '/rewardPaid').set({
    paid: true, code, percent: rewardPercent, sum: referralSum, paidAt: Date.now()
  });
  const tgSnap = await db.ref('users/' + referrerUid + '/telegramId').once('value');
  const tgId = tgSnap.val();
  if (tgId && BOT_TOKEN && !BOT_TOKEN.startsWith('__')) {
    fetch(`${tgBase()}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: tgId,
        text: `🎁 <b>Реферальная награда!</b>\n\nВаш реферал сделал заказов на <b>${referralSum}₽</b>\nВам начислена скидка <b>${rewardPercent}%</b>\n\nПромокод: <code>${code}</code>`,
        parse_mode: 'HTML'
      })
    }).catch(() => {});
  }
}

async function getUserReferralStats() {
  const snap = await db.ref('users/' + user.id + '/referrals').once('value');
  const refs = snap.val() || {};
  const list = Object.values(refs);
  return {
    totalReferrals: list.length,
    totalOrders: list.reduce((s, r) => s + (r.totalOrders || 0), 0),
    totalSum: list.reduce((s, r) => s + (r.totalSum || 0), 0),
    activeReferrals: list.filter(r => (r.totalOrders || 0) >= CONFIG.REFERRAL.MIN_REFERRAL_ORDERS).length
  };
}

/* =========================================================
   ИНИЦИАЛИЗАЦИЯ
   ========================================================= */
async function initUser() {
  const uid = getUserId();
  const tgU = window.Telegram?.WebApp?.initDataUnsafe?.user;
  const adminLoggedOut = localStorage.getItem('sww_admin_logged_out') === 'true';
  const isOwnerByTg = tgU && tgU.id === ADMIN_TELEGRAM_ID;
  const isOwnerByWeb = localStorage.getItem('sww_admin') === 'true';
  isAdmin = !adminLoggedOut && (isOwnerByTg || isOwnerByWeb);

  if (tgU) {
    user = {
      id: uid, telegramId: tgU.id,
      firstName: tgU.first_name || 'Пользователь',
      lastName: tgU.last_name || '',
      username: tgU.username || '',
      photoUrl: tgU.photo_url || '',
      isAdmin
    };
    try { window.Telegram.WebApp.ready(); window.Telegram.WebApp.expand(); } catch (_) {}
  } else {
    user = { id: uid, telegramId: null, firstName: 'Гость', lastName: '', username: '', photoUrl: '', isAdmin };
  }

  const startParam = await waitForStartParam(3000);
  const snap = await db.ref('users/' + uid).once('value');
  const u = snap.val();

  if (uid === 'tg_' + ADMIN_TELEGRAM_ID) user.shortId = 'SWWSHOP-OWNER';
  else if (u?.shortId && u.shortId.startsWith('SWW-')) user.shortId = u.shortId;
  else {
    try { user.shortId = await getUniqueShortId(); }
    catch (e) { user.shortId = generateShortId(uid); }
  }

  user.referralCode = u?.referralCode || await getOrCreateReferralCode(uid);
  user.referredBy = u?.referredBy || null;
  user.balance = u?.balance || 0;

  if (startParam.startsWith('ref_')) await handleReferral(startParam, uid, u);

  if (u) {
    user.savedDiscount = u.savedDiscount || null;
    user.firstSeen = u.firstSeen;
    user.phone = u.phone || '';
    user.contactUsername = u.contactUsername || '';
    if (!user.photoUrl && u.photoUrl) user.photoUrl = u.photoUrl;
    if (u.referredBy) user.referredBy = u.referredBy;
    if (typeof u.balance === 'number') user.balance = u.balance;
  } else {
    user.phone = ''; user.contactUsername = ''; user.balance = 0;
  }

  await db.ref('users/' + uid).update({
    id: uid, shortId: user.shortId, referralCode: user.referralCode,
    firstName: user.firstName, lastName: user.lastName, username: user.username,
    telegramId: user.telegramId, photoUrl: user.photoUrl || null,
    balance: user.balance, isAdmin, botReady: true,
    lastSeen: Date.now(),
    firstSeen: u?.firstSeen || Date.now()
  });

  db.ref('users/' + uid + '/cashbackBoost').on('value', s => {
    cashbackBoost = s.val() || null;
    renderBoostBar();
    if (currentPage === 'cases') updateCaseTimers();
    refreshCashbackUi();
  });

  db.ref('users/' + uid + '/bonusCases').on('value', s => {
    const v = s.val() || {};
    caseBonus = { coupon: v.coupon || 0, coin: v.coin || 0 };
    if (currentPage === 'cases') updateCaseTimers();
  });

  db.ref('users/' + uid + '/balance').on('value', s => {
    const bal = s.val() || 0;
    user.balance = bal;
    updateBalanceUI();
    if (currentPage === 'order') renderOrder();
  });

  db.ref('meta/settings/cashback').on('value', s => {
    const v = s.val();
    if (typeof v === 'number') {
      CONFIG.DEFAULT_CASHBACK = v;
      if (currentPage === 'catalog' || currentPage === 'order') render();
    }
  });

  db.ref('meta/settings/maxCoinPercent').on('value', s => {
    const v = s.val();
    if (typeof v === 'number') {
      CONFIG.MAX_COIN_PERCENT = v;
      if (currentPage === 'order') renderOrder();
    }
  });

  try { await checkReferralRewards(uid); } catch (_) {}
  await applySavedPromo();
  loadUserOrders();

  if (isAdmin) setTimeout(() => toast('👑 Вы вошли как администратор', '👑'), 800);
}

function updateBalanceUI() {
  const el = document.getElementById('headerBalance');
  if (el) el.textContent = (user?.balance || 0).toLocaleString('ru-RU');
}

// Промокод сгорел, если у него есть срок и он вышел
function promoExpired(p) { return !!(p && p.expiresAt && Date.now() > p.expiresAt); }
function promoLeftText(p) {
  if (!p || !p.expiresAt) return '';
  const left = p.expiresAt - Date.now();
  if (left <= 0) return 'сгорел';
  const d = Math.floor(left / 86400000), h = Math.floor(left % 86400000 / 3600000), m = Math.floor(left % 3600000 / 60000);
  return 'сгорит через ' + (d ? `${d} д ${h} ч` : h ? `${h} ч ${m} мин` : `${m} мин`);
}

let discountOptions = [];
let chosenDiscountCode = localStorage.getItem('sww_disc_choice') || null;

async function applySavedPromo() {
  const uid = getUserId();
  const ordersSnap = await db.ref('orders').orderByChild('userId').equalTo(uid).once('value');
  const ordersVal = ordersSnap.val() || {};
  const hasOrders = Object.values(ordersVal).some(o => o.status === 'completed' || o.status === 'pending');

  const opts = [];
  if (!hasOrders && !isAdmin) {
    opts.push({ code: 'FIRST-' + CONFIG.REFERRAL.NEW_USER_DISCOUNT, discount: CONFIG.REFERRAL.NEW_USER_DISCOUNT, type: 'first_order' });
  }
  Object.entries(promos || {}).forEach(([code, p]) => {
    if (p.used) return;
    if (promoExpired(p)) return;
    if (p.userId === uid || (!p.userId && !p.usedBy)) opts.push({ code, discount: p.discount, type: p.type || 'promo' });
  });
  opts.sort((x, y) => y.discount - x.discount);
  // «Новичок» нельзя отключить, только если это единственная скидка
  opts.forEach(o => { o.locked = opts.length === 1 && o.type === 'first_order'; });
  discountOptions = opts;

  if (!opts.length) { appliedDiscount = null; useDiscountInOrder = false; return; }
  const pick = opts.find(o => o.code === chosenDiscountCode) || opts[0];
  appliedDiscount = { ...pick };
  if (pick.locked && !useBalanceInOrder) useDiscountInOrder = true;
  if (pick.type !== 'first_order') db.ref('users/' + uid + '/savedDiscount').set(appliedDiscount);
}

// Пользователь сам выбирает, какую скидку применить
function chooseDiscount(code) {
  const o = discountOptions.find(x => x.code === code);
  if (!o) return;
  chosenDiscountCode = code;
  try { localStorage.setItem('sww_disc_choice', code); } catch (_) {}
  appliedDiscount = { ...o };
  useDiscountInOrder = true;
  useBalanceInOrder = false;
  renderOrder();
}

function loadUserOrders() {
  const uid = getUserId();
  db.ref('orders').orderByChild('userId').equalTo(uid).on('value', s => {
    const val = s.val();
    userOrders = val ? Object.values(val) : [];
    if (currentPage === 'profile') renderProfile();
    if (currentPage === 'order') renderOrder();
  });
  if (isAdmin) {
    db.ref('orders').on('value', s => {
      const val = s.val();
      orders = val ? Object.values(val) : [];
    });
  }
}

function getUserStats() {
  return {
    totalOrders: userOrders.length,
    totalSum: userOrders.reduce((s, o) => s + (o.totalPrice || o.total || 0), 0),
    maxOrder: userOrders.reduce((m, o) => Math.max(m, o.totalPrice || o.total || 0), 0)
  };
}

const LINE_CATS = ['liquids', 'pouches', 'devices'];
const SIMPLE_CATS = ['coils', 'other'];

function formatMg(mg) {
  const t = String(mg || '').trim();
  if (!t) return '';
  return /мг|mg/i.test(t) ? t : t + ' мг';
}

function formatOhm(v) {
  const t = String(v || '').trim();
  if (!t) return '';
  return /ом|ohm|Ω/i.test(t) ? t : t + ' Ом';
}
function formatWatt(v) {
  const t = String(v || '').trim();
  if (!t) return '';
  return /вт|w$/i.test(t) ? t : t + ' Вт';
}
// Короткая характеристика: мг (для всего, кроме испарителей) или Ом / Вт (испарители)
function specParts(item, cat) {
  if (!item) return [];
  if (cat === 'coils') return [formatOhm(item.ohm), formatWatt(item.watt)].filter(Boolean);
  return [formatMg(item.mg)].filter(Boolean);
}
const specText = (item, cat) => specParts(item, cat).join(' · ');
const escAttr = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// Поля характеристик в форме товара: мг или Ом/Вт зависят от категории
function specFieldsHtml(cat, item, prefix) {
  const it = item || {};
  return `
    <div id="${prefix}MgBox" style="display:${cat === 'coils' ? 'none' : 'block'};">
      <div class="field"><label>Крепость, мг (необязательно)</label><input type="text" id="${prefix}Mg" value="${escAttr(it.mg)}" placeholder="20" /></div>
    </div>
    <div id="${prefix}CoilBox" style="display:${cat === 'coils' ? 'block' : 'none'};">
      <div class="field"><label>Сопротивление, Ом (необязательно)</label><input type="text" id="${prefix}Ohm" value="${escAttr(it.ohm)}" placeholder="0.6" /></div>
      <div class="field"><label>Мощность, Вт (необязательно)</label><input type="text" id="${prefix}Watt" value="${escAttr(it.watt)}" placeholder="30" /></div>
    </div>`;
}
function specCatChanged(prefix) {
  const cat = document.getElementById(prefix === 'addItem' ? 'addItemCategory' : '')?.value;
  const mg = document.getElementById(prefix + 'MgBox'), coil = document.getElementById(prefix + 'CoilBox');
  if (mg) mg.style.display = cat === 'coils' ? 'none' : 'block';
  if (coil) coil.style.display = cat === 'coils' ? 'block' : 'none';
}
function readSpecs(prefix, cat) {
  const v = id => (document.getElementById(prefix + id)?.value || '').trim();
  return cat === 'coils' ? { ohm: v('Ohm'), watt: v('Watt'), mg: '' } : { mg: v('Mg'), ohm: '', watt: '' };
}

const CAT_PREFIX = { liquids: 'Жидкость', pouches: 'Шайбы', devices: 'Одноразка', coils: 'Испарители', other: '' };
const catFull = (cat, name) => ((CAT_PREFIX[cat] || '') + ' ' + name).trim();
const NEW_NOUN = { liquids: 'Новая жидкость', pouches: 'Новые шайбы', devices: 'Новая одноразка', coils: 'Новый испаритель', other: 'Новый товар' };

function notifyCheckbox() {
  return `<label style="display:flex;align-items:center;gap:8px;margin:4px 0 14px;font-size:13px;cursor:pointer;"><input type="checkbox" id="notifyBot" checked style="width:18px;height:18px;" /> 📢 Уведомить покупателей в боте</label>`;
}

function wantNotify() {
  const el = document.getElementById('notifyBot');
  return !el || el.checked;
}

// Рассылка о пополнении. Количество в тексте НЕ указывается.
async function notifyRestock(text) {
  if (!BOT_TOKEN || BOT_TOKEN.startsWith('__')) return;
  const targets = Object.values(users || {}).filter(u => u && u.telegramId);
  let sent = 0;
  for (let i = 0; i < targets.length; i++) {
    try {
      await fetch(`${tgBase()}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: targets[i].telegramId, text })
      });
      sent++;
    } catch (e) {}
    if (i % 25 === 24) await new Promise(r => setTimeout(r, 1100));
  }
  toast(`📢 Уведомление отправлено: ${sent}`, '📢');
}

function normalizeAssortment() {
  ['liquids', 'pouches', 'coils', 'devices', 'other'].forEach(c => {
    if (!data[c]) data[c] = [];
    else if (!Array.isArray(data[c])) data[c] = Object.values(data[c]);
  });
  LINE_CATS.forEach(c => {
    data[c] = data[c].map(line => {
      if (!line) return line;
      // Старый формат (устройство без вкусов) -> линейка с одним вкусом
      if (c === 'devices' && !line.flavors && line.quantity != null) {
        const q = Number(line.quantity) || 0;
        return {
          name: line.name, price: line.price, cashback: line.cashback,
          flavors: [{ id: line.id || ('f_' + Math.random().toString(36).slice(2, 8)), name: 'Стандарт', quantity: q, inStock: q > 0 }]
        };
      }
      if (!line.flavors) line.flavors = [];
      else if (!Array.isArray(line.flavors)) line.flavors = Object.values(line.flavors);
      return line;
    });
  });
}

function syncCartWithData() {
  let changed = false;
  cart = cart.filter(c => {
    if (!LINE_CATS.includes(c.category)) return true;
    const lines = data[c.category] || [];
    for (let li = 0; li < lines.length; li++) {
      const fi = (lines[li]?.flavors || []).findIndex(f => f.id === c.id);
      if (fi >= 0) {
        if (c.type !== 'flavor' || c.lineIndex !== li || c.flavorIndex !== fi) {
          c.type = 'flavor'; c.lineIndex = li; c.flavorIndex = fi; delete c.index;
          changed = true;
        }
        return true;
      }
    }
    changed = true;
    return false;
  });
  if (changed) saveCart();
}

function pluralFlavors(n) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'вкус';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'вкуса';
  return 'вкусов';
}

function loadAssortment() {
  return new Promise((resolve, reject) => {
    let first = true;
    db.ref('assortment').on('value', s => {
      const v = s.val();
      data = v || { liquids: [], pouches: [], coils: [], devices: [], other: [] };
      normalizeAssortment();
      syncCartWithData();
      if (first) { first = false; resolve(); return; }
      if (initialized && currentPage === 'catalog') {
        // Если открыта категория/подраздел — обновляем её на месте, а не выкидываем в корень каталога
        if (document.getElementById('productsList')) {
          if (currentGroup && !groupsOf(currentCategory).some(g => g.name === currentGroup)) currentGroup = '';
          renderProductsInPlace();
        } else renderCatalog();
      }
    }, err => {
      console.error('assortment error', err);
      if (first) { first = false; reject(err); }
    });
  });
}

function loadPromos() {
  db.ref('promos').on('value', s => {
    promos = s.val() || {};
    applySavedPromo().then(() => {
      if (currentPage === 'order') renderOrder();
    });
  });
}

function loadUsers() {
  db.ref('users').on('value', s => { users = s.val() || {}; });
}

/* =========================================================
   УТИЛИТЫ
   ========================================================= */
function getCashback(item) {
  if (item?.cashback != null) return Number(item.cashback);
  return CONFIG.DEFAULT_CASHBACK;
}

function openOverlay(id) {
  const el = document.getElementById(id);
  if (el) { el.classList.add('open'); document.body.style.overflow = 'hidden'; }
}
function closeOverlay(id) {
  const el = document.getElementById(id);
  if (el) { el.classList.remove('open'); document.body.style.overflow = ''; }
}
document.querySelectorAll('.overlay').forEach(o => {
  o.addEventListener('click', e => { if (e.target === o) closeOverlay(o.id); });
});

function toast(text, icon = '✅') {
  const t = document.getElementById('toast');
  document.getElementById('toastIcon').textContent = icon;
  document.getElementById('toastText').textContent = text;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 2200);
}

function copyText(text) {
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast('📋 Скопировано', '📋'));
}

function openSupport() {
  const tg = window.Telegram?.WebApp;
  const url = 'https://t.me/' + CONFIG.SUPPORT_USERNAME.replace('@', '');
  if (tg?.openTelegramLink) tg.openTelegramLink(url);
  else window.open(url, '_blank');
}

function openSupportWithOrder(orderId) {
  const tg = window.Telegram?.WebApp;
  const text = `Привет, мой заказ #${orderId}`;
  const url = 'https://t.me/' + CONFIG.SUPPORT_USERNAME.replace('@', '') + '?text=' + encodeURIComponent(text);
  if (tg?.openTelegramLink) tg.openTelegramLink(url);
  else window.open(url, '_blank');
}

function toggleTheme() {
  const next = document.body.classList.contains('light') ? 'dark' : 'light';
  document.body.classList.remove('light', 'dark');
  document.body.classList.add(next);
  localStorage.setItem('sww_theme', next);
  toast(next === 'light' ? '☀️ Светлая' : '🌙 Тёмная', '🎨');
}

function applyWinter(on) {
  document.body.classList.toggle('winter', !!on);
  if (on) createSnow(); else removeSnow();
}

// Включает/выключает зиму для ВСЕХ пользователей (флаг хранится в Firebase)
async function toggleWinter() {
  if (!user || !user.isAdmin) return;
  const on = !document.body.classList.contains('winter');
  try {
    await db.ref('meta/settings/winter').set(on);
    toast(on ? '❄️ Зима включена для всех' : '☀️ Зима выключена для всех', '❄️');
  } catch (e) {
    toast('❌ Нет прав: войдите админом в «Консоли» и проверьте правила Firebase', '❌');
  }
}

// Подписка на изменения в реальном времени
function listenWinter() {
  db.ref('meta/settings/winter').on('value', snap => applyWinter(snap.val() === true));
  db.ref('meta/settings/cashbackX2').on('value', snap => {
    cashbackX2 = snap.val() === true;
    renderBoostBar();
    refreshCashbackUi();
    if (document.getElementById('adminOverlay')?.classList.contains('open')) { try { renderAdmin(); } catch (_) {} }
  });
}

function createSnow() {
  removeSnow();
  for (let i = 0; i < 30; i++) {
    const f = document.createElement('div');
    f.className = 'snowflake';
    f.textContent = ['❄', '❅', '❆', '•'][Math.floor(Math.random() * 4)];
    f.style.left = Math.random() * 100 + '%';
    f.style.animationDuration = (5 + Math.random() * 8) + 's';
    f.style.animationDelay = Math.random() * 5 + 's';
    f.style.fontSize = (10 + Math.random() * 14) + 'px';
    document.body.appendChild(f);
  }
}
function removeSnow() {
  document.querySelectorAll('.snowflake').forEach(f => f.remove());
}

/* =========================================================
   НАВИГАЦИЯ
   ========================================================= */
function navigate(page) {
  currentPage = page;
  document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.page === page));
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function render() {
  if (!user || !initialized) return;
  updateBalanceUI();
  if (currentPage === 'catalog') renderCatalog();
  else if (currentPage === 'order') renderOrder();
  else if (currentPage === 'cases') renderCases();
  else if (currentPage === 'profile') renderProfile();
  updateCartBadge();
}

/* =========================================================
   КАТАЛОГ
   ========================================================= */
function renderCatalog() {
  const cats = [
    { id: 'liquids', name: 'Жидкости', desc: 'Для pod-систем и вейпов', icon: 'drop' },
    { id: 'pouches', name: 'Шайбы', desc: 'Никотиновые паучи', icon: 'cube' },
    { id: 'coils', name: 'Испарители', desc: 'Сменные койлы', icon: 'flame' },
    { id: 'devices', name: 'Одноразки', desc: 'Одноразовые электронные сигареты', icon: 'device' },
    { id: 'other', name: 'Прочее', desc: 'Никобустеры и другое', icon: 'dots' }
  ];
  document.getElementById('app').innerHTML = `
    <section class="hero">
      <div class="hero-badge"><span class="dot"></span> Каталог</div>
      <h1>Добро пожаловать в<br><span class="grad">SWWSHOP</span></h1>
      <p>Премиальные жидкости, шайбы и одноразки</p>
    </section>
    <section class="section">
      <div class="section-title">Категории</div>
      ${cats.map(c => renderCatCard(c)).join('')}
      <div class="cat-card faq-card" onclick="openFaq()">
        <div class="cat-left">
          <div class="cat-icon faq-icon">❓</div>
          <div class="cat-info">
            <div class="cat-name">FAQ</div>
            <div class="cat-desc">Как заказать, как найти товар и что можно на сайте</div>
          </div>
        </div>
        <div class="cat-right">
          <svg class="cat-arrow" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
        </div>
      </div>
      ${isAdmin ? `
        <div style="margin-top:16px;padding:16px;background:var(--card);border:2px dashed var(--warning);border-radius:18px;">
          <div style="font-size:14px;font-weight:700;color:var(--warning);margin-bottom:10px;">👑 Быстрые действия админа</div>
          <button class="admin-action-btn btn-green" onclick="openAddLineModal()">➕ Добавить линейку (жидкости/шайбы/одноразки)</button>
          <button class="admin-action-btn btn-cyan" onclick="openAddItemModal('coils')">➕ Добавить испаритель</button>
          <button class="admin-action-btn btn-orange" onclick="openAddItemModal('other')">➕ Добавить в «Прочее»</button>
        </div>
      ` : ''}
    </section>
  `;
}

function renderCatCard(cat) {
  const count = (data[cat.id] || []).length;
  const icons = {
    drop: '<path d="M12 2L4 14a8 8 0 1 0 16 0z" stroke-linejoin="round"/>',
    cube: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.27 6.96L12 12.01l8.73-5.05M12 22.08V12"/>',
    flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    device: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/>',
    dots: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>'
  };
  return `
    <div class="cat-card" onclick="openCategory('${cat.id}')">
      <div class="cat-left">
        <div class="cat-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icons[cat.icon]}</svg>
        </div>
        <div class="cat-info">
          <div class="cat-name">${cat.name}</div>
          <div class="cat-desc">${cat.desc}</div>
        </div>
      </div>
      <div class="cat-right">
        <span class="cat-count">${count}</span>
        <svg class="cat-arrow" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
      </div>
    </div>
  `;
}

/* ---------- Подразделы (бренды/серии внутри категории) ---------- */
const grpArg = g => `decodeURIComponent('${encodeURIComponent(g || '')}')`;
const itemGroup = it => String((it && it.group) || '').trim();
function groupsOf(catId) {
  const m = new Map();
  (data[catId] || []).forEach(it => {
    const g = itemGroup(it); if (!g) return;
    const o = m.get(g) || { name: g, count: 0, inStock: 0 };
    o.count++;
    const has = LINE_CATS.includes(catId) ? (it.flavors || []).some(f => (f.quantity || 0) > 0) : (it.quantity || 0) > 0;
    if (has) o.inStock++;
    m.set(g, o);
  });
  return [...m.values()];
}
// Поле «Подраздел» в формах + кнопки уже существующих подразделов
function groupFieldHtml(catId, cur, prefix) {
  return `
    <div class="field">
      <label>Подраздел (необязательно)</label>
      <input type="text" id="${prefix}Group" value="${escAttr(cur)}" placeholder="Например: Боке" autocomplete="off" />
      <div id="${prefix}GroupChips" class="group-chips">${groupChipsHtml(catId, prefix)}</div>
    </div>`;
}
function groupChipsHtml(catId, prefix) {
  const gs = groupsOf(catId);
  if (!gs.length) return '<span style="font-size:11px;color:var(--text-dim);">Подразделов пока нет: впишите название, и он создастся</span>';
  return gs.map(g => `<button type="button" class="group-chip" onclick="document.getElementById('${prefix}Group').value=${grpArg(g.name)}">📁 ${advEsc(g.name)}</button>`).join('');
}
function refreshGroupChips(selId, prefix) {
  const cat = document.getElementById(selId)?.value;
  const box = document.getElementById(prefix + 'GroupChips');
  if (cat && box) box.innerHTML = groupChipsHtml(cat, prefix);
}
const readGroup = prefix => (document.getElementById(prefix + 'Group')?.value || '').trim().slice(0, 40);
const defaultGroupFor = catId => (currentPage === 'catalog' && currentCategory === catId && currentGroup && document.getElementById('productsList')) ? currentGroup : '';

async function adminRenameGroup(catId, oldName) {
  if (!isAdmin) return;
  const nn = (prompt('Новое название подраздела (пусто = убрать подраздел, товары останутся в категории)', oldName) ?? null);
  if (nn === null) return;
  const name = nn.trim().slice(0, 40);
  (data[catId] || []).forEach(it => { if (itemGroup(it) === oldName) { if (name) it.group = name; else delete it.group; } });
  await db.ref('assortment').set(data);
  toast('✅ Подраздел обновлён', '📁');
  openCategory(catId, name);
}

function openCategory(catId, group) {
  currentCategory = catId;
  currentGroup = group && groupsOf(catId).some(g => g.name === group) ? group : '';
  const titles = { liquids: 'Жидкости', pouches: 'Шайбы', coils: 'Испарители', devices: 'Одноразки', other: 'Прочее' };
  const isSimple = SIMPLE_CATS.includes(catId);
  document.getElementById('app').innerHTML = `
    <button class="back-btn" onclick="${currentGroup ? `openCategory('${catId}')` : `navigate('catalog')`}">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
      Назад${currentGroup ? ' · ' + titles[catId] : ''}
    </button>
    <h1 style="font-size:22px;font-weight:800;margin-bottom:${currentGroup ? 4 : 16}px;">${currentGroup ? '📁 ' + advEsc(currentGroup) : titles[catId]}</h1>
    ${currentGroup ? `<div style="font-size:12px;color:var(--text-dim);margin-bottom:14px;">${titles[catId]}${isAdmin ? ` · <a href="#" style="color:var(--warning);" onclick="adminRenameGroup('${catId}', ${grpArg(currentGroup)});return false;">✏️ переименовать</a>` : ''}</div>` : ''}
    <input type="text" class="search-input" placeholder="🔍 Поиск..." oninput="filterProducts(this.value)" />
    ${isAdmin ? `
      <button class="admin-action-btn ${isSimple ? 'btn-cyan' : 'btn-green'}" 
              onclick="${isSimple ? `openAddItemModal('${catId}')` : `openAddLineModal('${catId}')`}"
              style="margin-bottom:14px;">
        ➕ Добавить ${isSimple ? 'товар' : 'линейку'}
      </button>
    ` : ''}
    <div id="productsList">${renderProducts(catId)}</div>
  `;
}

function renderProducts(catId, query) {
  const items = data[catId] || [];
  if (!items.length) return '<div class="empty-state"><div class="icon">📦</div><h3>Товаров пока нет</h3></div>';

  const q = (query || '').toLowerCase().trim();
  const inGroup = currentCategory === catId ? currentGroup : '';
  const all = items.map((item, i) => ({ item, i })).filter(({ item }) => item);
  // Внутри подраздела — только его товары; в корне без поиска — папки + товары без подраздела
  let list = all.filter(({ item }) => (!q || (item.name || '').toLowerCase().includes(q)) &&
    (inGroup ? itemGroup(item) === inGroup : (q || !itemGroup(item))));
  const folders = (!inGroup && !q) ? groupsOf(catId) : [];

  if (!list.length && !folders.length) return '<div class="empty-state"><div class="icon">🔍</div><h3>Ничего не найдено</h3></div>';

  const isLine = LINE_CATS.includes(catId);
  const folderHtml = folders.map(g => `
    <div class="group-card" onclick="openCategory('${catId}', ${grpArg(g.name)})">
      <div class="group-ico">📁</div>
      <div class="group-info">
        <div class="group-name">${advEsc(g.name)}</div>
        <div class="group-sub">${g.count} ${isLine ? 'линеек' : 'товаров'} · ${g.inStock ? `<span style="color:var(--success);">в наличии ${g.inStock}</span>` : '<span style="color:var(--danger);">нет в наличии</span>'}</div>
      </div>
      <span class="menu-arrow">›</span>
    </div>`).join('');
  return `<div class="product-grid">${folderHtml}${list.map(({ item, i }) =>
    isLine ? renderSquareLine(item, i, catId) : renderSquareProduct(item, i, catId)
  ).join('')}</div>`;
}

function renderSquareLine(line, i, catId) {
  const flavors = line.flavors || [];
  const inStockCount = flavors.filter(f => (f.quantity || 0) > 0).length;
  const totalQty = flavors.reduce((s, f) => s + (f.quantity || 0), 0);
  const hasStock = inStockCount > 0;
  const cb = fmtPct(effCashback(getCashback(line)));
  const statusClass = hasStock ? 'status-in-stock' : 'status-out-stock';
  const statusText = hasStock ? 'В наличии' : 'Нет в наличии';

  return `
    <div class="product-square line-square ${hasStock ? '' : 'out-of-stock'} ${isAdmin ? 'has-admin' : ''}"
         onclick="openLine('${catId}', ${i})">
      <div class="product-square-top">
        <div class="product-square-name">${line.name}</div>
        <div class="product-square-price">${line.price} ₽</div>
      </div>
      <div class="product-square-bottom">
        <span class="product-square-cashback">🪙 Кешбек ${cb}%</span>
        <span class="product-square-status ${statusClass}">${statusText}</span>
        <div class="line-meta">${[line.mg ? '💧 ' + formatMg(line.mg) : '', isAdmin ? `${flavors.length} ${pluralFlavors(flavors.length)} · ${totalQty} шт` : ''].filter(Boolean).join(' · ')}</div>
      </div>
      ${isAdmin ? `
        <div style="display:flex;gap:4px;margin-top:6px;position:relative;z-index:1;">
          <button class="admin-action-btn btn-orange" style="margin-top:0;padding:6px;font-size:11px;flex:1;"
                  onclick="event.stopPropagation();openEditLineModal('${catId}', ${i})">✏️</button>
          <button class="admin-action-btn btn-red" style="margin-top:0;padding:6px;font-size:11px;flex:1;"
                  onclick="event.stopPropagation();adminDeleteLine('${catId}', ${i})">🗑️</button>
        </div>
      ` : ''}
    </div>
  `;
}

function renderSquareProduct(item, i, catId) {
  const qty = item.quantity || 0;
  const inCart = cart.some(c => c.id === item.id);
  const canAdd = qty > 0 && !inCart;
  const cb = fmtPct(effCashback(getCashback(item)));
  let statusClass = 'status-in-stock', statusText = 'В наличии';
  if (inCart) { statusClass = 'status-in-cart'; statusText = '✓ В корзине'; }
  else if (qty === 0) { statusClass = 'status-out-stock'; statusText = 'Нет'; }

  return `
    <div class="product-square ${inCart ? 'in-cart' : ''} ${qty === 0 ? 'out-of-stock' : ''} ${specText(item, catId) ? 'has-admin' : ''}">
      <div class="product-square-top">
        <div class="product-square-name">${item.name}</div>
        <div class="product-square-price">${item.price} ₽</div>
      </div>
      <div class="product-square-bottom">
        <span class="product-square-cashback">🪙 Кешбек ${cb}%</span>
        <span class="product-square-status ${statusClass}">${statusText}</span>
        ${specText(item, catId) ? `<div class="line-meta">${catId === 'coils' ? '🔥' : '💧'} ${specText(item, catId)}</div>` : ''}
        <button class="btn-add-cart ${inCart ? 'in-cart' : ''}" ${canAdd ? '' : 'disabled'}
                onclick="event.stopPropagation();${canAdd ? `addToCartSimple('${catId}', ${i})` : ''}">
          ${inCart ? '✓ В корзине' : (qty > 0 ? '🛒 Добавить' : 'Нет')}
        </button>
      </div>
      ${isAdmin ? `
        <div style="display:flex;gap:4px;margin-top:6px;position:relative;z-index:1;">
          <button class="admin-action-btn btn-orange" style="margin-top:0;padding:6px;font-size:11px;flex:1;" 
                  onclick="event.stopPropagation();openEditItemModal('${catId}', ${i})">✏️</button>
          <button class="admin-action-btn btn-red" style="margin-top:0;padding:6px;font-size:11px;flex:1;" 
                  onclick="event.stopPropagation();adminDeleteItem('${catId}', ${i})">🗑️</button>
        </div>
      ` : ''}
    </div>
  `;
}

function filterProducts(query) {
  const container = document.getElementById('productsList');
  if (container) container.innerHTML = renderProducts(currentCategory, query);
}

function openLine(catId, index) {
  currentCategory = catId;
  const line = data[catId][index];
  if (!line) { navigate('catalog'); return; }
  if (!line.flavors) line.flavors = [];
  const cb = fmtPct(effCashback(getCashback(line)));

  document.getElementById('app').innerHTML = `
    <button class="back-btn" onclick="openCategory('${catId}', ${grpArg(itemGroup(line))})">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
      Назад${itemGroup(line) ? ' · ' + advEsc(itemGroup(line)) : ''}
    </button>
    <h1 style="font-size:22px;font-weight:800;margin-bottom:6px;">${line.name}</h1>
    <p style="color:var(--accent);font-weight:700;font-size:18px;margin-bottom:6px;">${line.price} ₽</p>
    <div style="margin-bottom:20px;display:flex;gap:6px;flex-wrap:wrap;">
      <span class="product-square-cashback">🪙 Кешбек ${cb}%</span>
      ${line.mg ? `<span class="product-square-cashback">💧 ${formatMg(line.mg)}</span>` : ''}
    </div>

    ${isAdmin ? `
      <div style="display:flex;gap:6px;margin-bottom:14px;">
        <button class="admin-action-btn btn-orange" style="margin-top:0;flex:1;" 
                onclick="openEditLineModal('${catId}', ${index})">✏️ Изменить линейку</button>
        <button class="admin-action-btn btn-red" style="margin-top:0;flex:1;" 
                onclick="adminDeleteLine('${catId}', ${index})">🗑️ Удалить</button>
      </div>
    ` : ''}

    <div class="section-title" style="display:flex;justify-content:space-between;align-items:center;">
      <span>Выберите вкус (${line.flavors.length})</span>
      ${isAdmin ? `
        <button class="admin-action-btn btn-green" style="margin-top:0;width:auto;padding:6px 12px;font-size:12px;" 
                onclick="openAddFlavorModal('${catId}', ${index})">➕ Вкус</button>
      ` : ''}
    </div>

    ${line.flavors
      .map((f, fi) => ({ f, fi }))
      .sort((a, b) => ((b.f.quantity || 0) > 0) - ((a.f.quantity || 0) > 0))
      .map(({ f, fi }) => {
      const qty = f.quantity || 0;
      const ci = cart.findIndex(c => c.id === f.id);
      const inCart = ci >= 0;
      const cq = inCart ? (cart[ci].qty || 1) : 0;
      const canAdd = qty > 0 && !inCart;
      let sc = 'status-in-stock', st = 'В наличии';
      if (qty === 0) { sc = 'status-out-stock'; st = 'Нет'; }

      return `
        <div class="flavor-row" style="flex-wrap:wrap;">
          <span class="flavor-name">${f.name}</span>
          <div class="flavor-actions">
            ${isAdmin ? `<span style="font-size:11px;color:var(--warning);font-weight:700;">${qty} шт</span>` : ''}
            ${inCart ? `
              <button class="qty-btn" onclick="lineCartChange('${catId}', ${index}, '${f.id}', -1)">−</button>
              <span style="min-width:22px;text-align:center;font-weight:700;">${cq}</span>
              <button class="qty-btn" ${cq >= qty ? 'disabled' : ''} onclick="lineCartChange('${catId}', ${index}, '${f.id}', 1)">+</button>
            ` : `
              <span class="product-square-status ${sc}">${st}</span>
              <button class="btn-add-cart" style="width:auto;padding:6px 12px;"
                      ${canAdd ? '' : 'disabled'}
                      onclick="${canAdd ? `addToCartFlavor('${catId}', ${index}, ${fi})` : ''}">
                ${qty > 0 ? '🛒' : '—'}
              </button>
            `}
          </div>
          ${isAdmin ? `
            <div style="display:flex;gap:6px;width:100%;margin-top:8px;">
              <button class="admin-action-btn btn-orange" style="margin-top:0;flex:1;padding:6px;font-size:11px;" 
                      onclick="openEditFlavorModal('${catId}', ${index}, ${fi})">✏️ Изменить</button>
              <button class="admin-action-btn btn-red" style="margin-top:0;flex:1;padding:6px;font-size:11px;" 
                      onclick="adminDeleteFlavor('${catId}', ${index}, ${fi})">🗑️ Удалить</button>
            </div>
          ` : ''}
        </div>
      `;
    }).join('')}
  `;
}

/* =========================================================
   МОДАЛКИ АДМИНА
   ========================================================= */
function openAddLineModal(catId) {
  catId = catId || 'liquids';
  document.getElementById('editProductContent').innerHTML = `
    <h3 style="font-size:16px;font-weight:700;margin-bottom:14px;">➕ Новая линейка</h3>
    <div class="field"><label>Название</label><input type="text" id="addLineName" placeholder="HQD Sweet" /></div>
    <div class="field"><label>Цена (₽)</label><input type="number" id="addLinePrice" placeholder="500" /></div>
    <div class="field"><label>Крепость, мг (необязательно)</label><input type="text" id="addLineMg" placeholder="20" /></div>
    <div class="field">
      <label>Категория</label>
      <select id="addLineCategory" onchange="refreshGroupChips('addLineCategory','addLine')">
        <option value="liquids" ${catId === 'liquids' ? 'selected' : ''}>Жидкости</option>
        <option value="pouches" ${catId === 'pouches' ? 'selected' : ''}>Шайбы</option>
        <option value="devices" ${catId === 'devices' ? 'selected' : ''}>Одноразки</option>
      </select>
    </div>
    ${groupFieldHtml(catId, defaultGroupFor(catId), 'addLine')}
    <div class="field"><label>Кешбек (%)</label><input type="number" id="addLineCashback" value="${CONFIG.DEFAULT_CASHBACK}" min="0" max="100" /></div>
    <div class="field">
      <label>Вкусы (название,кол-во — по одному на строку)</label>
      <textarea id="addLineFlavors" placeholder="Манго,3&#10;Клубника,5&#10;Арбуз,2" style="min-height:100px;"></textarea>
    </div>
    <p style="font-size:11px;color:var(--text-dim);margin-bottom:12px;">💡 Формат: <b>Манго,3</b>. Можно без количества: <b>Манго</b> → будет 1.</p>
    ${notifyCheckbox()}
    <button class="btn btn-primary btn-block" onclick="adminAddLineSubmit()">💾 Создать</button>
  `;
  openOverlay('editProductOverlay');
}

function openAddItemModal(catId) {
  catId = catId || 'coils';
  document.getElementById('editProductContent').innerHTML = `
    <h3 style="font-size:16px;font-weight:700;margin-bottom:14px;">➕ Новый товар</h3>
    <div class="field"><label>Название</label><input type="text" id="addItemName" placeholder="Никобустер 20мг / Voopoo PnP VM1" /></div>
    <div class="field"><label>Цена (₽)</label><input type="number" id="addItemPrice" placeholder="300" /></div>
    <div class="field">
      <label>Категория</label>
      <select id="addItemCategory" onchange="specCatChanged('addItem');refreshGroupChips('addItemCategory','addItem')">
        <option value="coils" ${catId === 'coils' ? 'selected' : ''}>Испарители</option>
        <option value="other" ${catId === 'other' ? 'selected' : ''}>Прочее</option>
      </select>
    </div>
    ${groupFieldHtml(catId, defaultGroupFor(catId), 'addItem')}
    ${specFieldsHtml(catId, null, 'addItem')}
    <div class="field"><label>Количество</label><input type="number" id="addItemQty" value="1" min="0" /></div>
    <div class="field"><label>Кешбек (%)</label><input type="number" id="addItemCashback" value="${CONFIG.DEFAULT_CASHBACK}" min="0" max="100" /></div>
    ${notifyCheckbox()}
    <button class="btn btn-primary btn-block" onclick="adminAddItemSubmit()">💾 Создать</button>
  `;
  openOverlay('editProductOverlay');
}

function openEditLineModal(catId, index) {
  const line = data[catId][index];
  if (!line) return;
  document.getElementById('editProductContent').innerHTML = `
    <h3 style="font-size:16px;font-weight:700;margin-bottom:14px;">✏️ Изменить линейку</h3>
    <div class="field"><label>Название</label><input type="text" id="edLineName" value="${line.name.replace(/"/g, '&quot;')}" /></div>
    <div class="field"><label>Цена (₽)</label><input type="number" id="edLinePrice" value="${line.price}" /></div>
    <div class="field"><label>Крепость, мг (необязательно)</label><input type="text" id="edLineMg" value="${String(line.mg || '').replace(/"/g, '&quot;')}" placeholder="20" /></div>
    ${groupFieldHtml(catId, itemGroup(line), 'edLine')}
    <div class="field"><label>Кешбек (%)</label><input type="number" id="edLineCashback" value="${getCashback(line)}" min="0" max="100" /></div>
    <button class="btn btn-primary btn-block" onclick="adminSaveLine('${catId}', ${index})">💾 Сохранить</button>
  `;
  openOverlay('editProductOverlay');
}

function openEditItemModal(catId, index) {
  const item = data[catId][index];
  if (!item) return;
  document.getElementById('editProductContent').innerHTML = `
    <h3 style="font-size:16px;font-weight:700;margin-bottom:14px;">✏️ Изменить товар</h3>
    <div class="field"><label>Название</label><input type="text" id="edItemName" value="${item.name.replace(/"/g, '&quot;')}" /></div>
    <div class="field"><label>Цена (₽)</label><input type="number" id="edItemPrice" value="${item.price}" /></div>
    ${groupFieldHtml(catId, itemGroup(item), 'edItem')}
    ${specFieldsHtml(catId, item, 'edItem')}
    <div class="field"><label>Количество</label><input type="number" id="edItemQty" value="${item.quantity || 0}" min="0" /></div>
    <div class="field"><label>Кешбек (%)</label><input type="number" id="edItemCashback" value="${getCashback(item)}" min="0" max="100" /></div>
    ${notifyCheckbox()}
    <button class="btn btn-primary btn-block" onclick="adminSaveItem('${catId}', ${index})">💾 Сохранить</button>
  `;
  openOverlay('editProductOverlay');
}

function openAddFlavorModal(catId, lineIndex) {
  document.getElementById('editProductContent').innerHTML = `
    <h3 style="font-size:16px;font-weight:700;margin-bottom:14px;">➕ Новый вкус</h3>
    <div class="field"><label>Название вкуса</label><input type="text" id="newFlavorName" placeholder="Манго" /></div>
    <div class="field"><label>Количество</label><input type="number" id="newFlavorQty" value="1" min="0" /></div>
    ${notifyCheckbox()}
    <button class="btn btn-primary btn-block" onclick="adminAddFlavorSubmit('${catId}', ${lineIndex})">💾 Добавить</button>
  `;
  openOverlay('editProductOverlay');
}

function openEditFlavorModal(catId, lineIndex, flavorIndex) {
  const line = data[catId][lineIndex];
  const f = line.flavors[flavorIndex];
  if (!f) return;
  document.getElementById('editProductContent').innerHTML = `
    <h3 style="font-size:16px;font-weight:700;margin-bottom:14px;">✏️ Изменить вкус</h3>
    <div class="field"><label>Название вкуса</label><input type="text" id="edFlavorName" value="${f.name.replace(/"/g, '&quot;')}" /></div>
    <div class="field"><label>Количество</label><input type="number" id="edFlavorQty" value="${f.quantity || 0}" min="0" /></div>
    <p style="font-size:11px;color:var(--text-dim);margin-bottom:6px;">Если вкус был закончился и вы вернули его в наличие, покупателям уйдёт «Снова в наличии».</p>
    ${notifyCheckbox()}
    <button class="btn btn-primary btn-block" onclick="adminSaveFlavor('${catId}', ${lineIndex}, ${flavorIndex})">💾 Сохранить</button>
  `;
  openOverlay('editProductOverlay');
}

/* =========================================================
   ДЕЙСТВИЯ АДМИНА
   ========================================================= */
async function adminAddLineSubmit() {
  const name = document.getElementById('addLineName').value.trim();
  const price = parseInt(document.getElementById('addLinePrice').value);
  const category = document.getElementById('addLineCategory').value;
  const cashback = parseInt(document.getElementById('addLineCashback').value);
  const flavorsText = document.getElementById('addLineFlavors').value.trim();
  const mg = (document.getElementById('addLineMg')?.value || '').trim();
  const notify = wantNotify();

  if (!name || !price) { toast('❌ Заполни название и цену', '❌'); return; }
  if (!flavorsText) { toast('❌ Добавь хотя бы один вкус', '❌'); return; }
  if (isNaN(cashback) || cashback < 0 || cashback > 100) { toast('❌ Кешбек 0-100', '❌'); return; }

  const flavors = flavorsText.split('\n').filter(l => l.trim()).map(l => {
    const parts = l.split(',');
    const fName = parts[0].trim();
    let fQty = 1;
    if (parts.length >= 2) {
      const raw = parts[1].trim();
      if (raw.toUpperCase() === 'YES') fQty = 1;
      else {
        const p = parseInt(raw);
        if (!isNaN(p) && p >= 0) fQty = p;
      }
    }
    return {
      id: 'f_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
      name: fName, quantity: fQty, inStock: fQty > 0
    };
  });

  if (!data[category]) data[category] = [];
  const newLine = { name, price, cashback, mg, flavors, addedAt: Date.now(), restockedAt: Date.now() };
  const grp = readGroup('addLine');
  if (grp) newLine.group = grp;
  data[category].push(newLine);
  await db.ref('assortment').set(data);
  toast(`✅ Линейка добавлена (${flavors.length} вкусов)`, '✅');
  closeOverlay('editProductOverlay');
  if (notify) {
    const names = flavors.filter(f => f.quantity > 0).map(f => f.name).join(', ');
    notifyRestock(`🆕 Пополнение!\n\n${catFull(category, name)}${mg ? ' ' + formatMg(mg) : ''}`);
  }
}

async function adminAddItemSubmit() {
  const name = document.getElementById('addItemName').value.trim();
  const price = parseInt(document.getElementById('addItemPrice').value);
  const category = document.getElementById('addItemCategory').value;
  const qty = parseInt(document.getElementById('addItemQty').value) || 0;
  const cashback = parseInt(document.getElementById('addItemCashback').value);
  const notify = wantNotify();

  if (!name || !price) { toast('❌ Заполни название и цену', '❌'); return; }
  if (isNaN(cashback) || cashback < 0 || cashback > 100) { toast('❌ Кешбек 0-100', '❌'); return; }

  if (!data[category]) data[category] = [];
  const specs = readSpecs('addItem', category);
  const newItem = {
    id: 'i_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
    name, price, cashback, quantity: qty, inStock: qty > 0, addedAt: Date.now()
  };
  if (specs.mg) newItem.mg = specs.mg;
  if (specs.ohm) newItem.ohm = specs.ohm;
  if (specs.watt) newItem.watt = specs.watt;
  const grpI = readGroup('addItem');
  if (grpI) newItem.group = grpI;
  if (qty > 0) newItem.restockedAt = Date.now();
  data[category].push(newItem);
  await db.ref('assortment').set(data);
  toast('✅ Товар добавлен', '✅');
  closeOverlay('editProductOverlay');
  const spec = specText(newItem, category);
  if (notify && qty > 0) notifyRestock(`🆕 Пополнение!\n\n${catFull(category, name)}${spec ? ' ' + spec : ''}`);
}

async function adminSaveLine(catId, index) {
  const line = data[catId][index];
  if (!line) return;
  const name = document.getElementById('edLineName').value.trim();
  const price = parseInt(document.getElementById('edLinePrice').value);
  const cb = parseInt(document.getElementById('edLineCashback').value);
  if (!name || isNaN(price) || price < 0) { toast('❌ Заполни поля', '❌'); return; }
  if (isNaN(cb) || cb < 0 || cb > 100) { toast('❌ Кешбек 0-100', '❌'); return; }
  line.name = name; line.price = price; line.cashback = cb;
  line.mg = (document.getElementById('edLineMg')?.value || '').trim();
  const grpL = readGroup('edLine');
  if (grpL) line.group = grpL; else delete line.group;
  await db.ref('assortment').set(data);
  toast('✅ Сохранено', '✅');
  closeOverlay('editProductOverlay');
  openLine(catId, index);
}

async function adminSaveItem(catId, index) {
  const item = data[catId][index];
  if (!item) return;
  const name = document.getElementById('edItemName').value.trim();
  const price = parseInt(document.getElementById('edItemPrice').value);
  const qty = parseInt(document.getElementById('edItemQty').value);
  const cb = parseInt(document.getElementById('edItemCashback').value);
  if (!name || isNaN(price) || price < 0) { toast('❌ Заполни поля', '❌'); return; }
  if (isNaN(qty) || qty < 0) { toast('❌ Кол-во неверное', '❌'); return; }
  if (isNaN(cb) || cb < 0 || cb > 100) { toast('❌ Кешбек 0-100', '❌'); return; }
  const oldQty = item.quantity || 0;
  const notify = wantNotify();
  item.name = name; item.price = price; item.quantity = qty;
  item.inStock = qty > 0; item.cashback = cb;
  const specs = readSpecs('edItem', catId);
  item.mg = specs.mg; item.ohm = specs.ohm; item.watt = specs.watt;
  const grpS = readGroup('edItem');
  if (grpS) item.group = grpS; else delete item.group;
  if (qty > oldQty) item.restockedAt = Date.now();
  await db.ref('assortment').set(data);
  toast('✅ Сохранено', '✅');
  closeOverlay('editProductOverlay');
  renderProductsInPlace();
  const spec = specText(item, catId);
  if (notify && oldQty === 0 && qty > 0) notifyRestock(`🔄 Снова в наличии!\n\n${catFull(catId, name)}${spec ? ' ' + spec : ''}`);
}

async function adminAddFlavorSubmit(catId, lineIndex) {
  const line = data[catId][lineIndex];
  if (!line) return;
  const name = document.getElementById('newFlavorName').value.trim();
  const qty = parseInt(document.getElementById('newFlavorQty').value) || 0;
  const notify = wantNotify();
  if (!name) { toast('❌ Введи название', '❌'); return; }
  if (isNaN(qty) || qty < 0) { toast('❌ Кол-во неверное', '❌'); return; }
  if (!line.flavors) line.flavors = [];
  line.flavors.push({
    id: 'f_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
    name: name, quantity: qty, inStock: qty > 0
  });
  if (qty > 0) line.restockedAt = Date.now();
  await db.ref('assortment').set(data);
  toast('✅ Вкус добавлен', '✅');
  closeOverlay('editProductOverlay');
  openLine(catId, lineIndex);
  if (notify && qty > 0) notifyRestock(`🆕 Пополнение!\n\n${catFull(catId, line.name)}${line.mg ? ' ' + formatMg(line.mg) : ''}`);
}

async function adminSaveFlavor(catId, lineIndex, flavorIndex) {
  const line = data[catId][lineIndex];
  if (!line || !line.flavors[flavorIndex]) return;
  const name = document.getElementById('edFlavorName').value.trim();
  const qty = parseInt(document.getElementById('edFlavorQty').value);
  if (!name) { toast('❌ Введи название', '❌'); return; }
  if (isNaN(qty) || qty < 0) { toast('❌ Кол-во неверное', '❌'); return; }
  const oldQty = line.flavors[flavorIndex].quantity || 0;
  const notify = wantNotify();
  line.flavors[flavorIndex].name = name;
  line.flavors[flavorIndex].quantity = qty;
  line.flavors[flavorIndex].inStock = qty > 0;
  if (qty > oldQty) line.restockedAt = Date.now();
  await db.ref('assortment').set(data);
  toast('✅ Сохранено', '✅');
  closeOverlay('editProductOverlay');
  openLine(catId, lineIndex);
  if (notify && oldQty === 0 && qty > 0) notifyRestock(`🔄 Снова в наличии!\n\n${catFull(catId, line.name)}${line.mg ? ' ' + formatMg(line.mg) : ''}`);
}

async function adminDeleteFlavor(catId, lineIndex, flavorIndex) {
  const line = data[catId][lineIndex];
  if (!line || !line.flavors[flavorIndex]) return;
  const fname = line.flavors[flavorIndex].name;
  if (!confirm(`Удалить вкус "${fname}"?`)) return;
  line.flavors.splice(flavorIndex, 1);
  await db.ref('assortment').set(data);
  toast('🗑️ Вкус удалён', '🗑️');
  openLine(catId, lineIndex);
}

async function adminDeleteLine(catId, index) {
  const line = data[catId][index];
  if (!line) return;
  if (!confirm(`Удалить линейку "${line.name}"?`)) return;
  data[catId].splice(index, 1);
  await db.ref('assortment').set(data);
  toast('🗑️ Линейка удалена', '🗑️');
  if (currentPage === 'catalog') openCategory(catId, currentGroup);
  else navigate('catalog');
}

async function adminDeleteItem(catId, index) {
  const item = data[catId][index];
  if (!item) return;
  if (!confirm(`Удалить "${item.name}"?`)) return;
  data[catId].splice(index, 1);
  await db.ref('assortment').set(data);
  toast('🗑️ Товар удалён', '🗑️');
  renderProductsInPlace();
}

/* =========================================================
   КОРЗИНА
   ========================================================= */
function addToCartSimple(catId, index) {
  const item = data[catId][index];
  if (!item || (item.quantity || 0) <= 0) { toast('❌ Нет в наличии', '❌'); return; }
  if (cart.some(c => c.id === item.id)) { toast('❌ Уже в корзине', '❌'); return; }
  cart.push({
    id: item.id, name: item.name, price: item.price, qty: 1,
    category: catId, index, type: 'simple', cashback: getCashback(item)
  });
  saveCart();
  toast('✅ Добавлено', '🛒');
  renderProductsInPlace();
}

function addToCartFlavor(catId, lineIndex, flavorIndex) {
  const line = data[catId][lineIndex];
  const flavor = line.flavors[flavorIndex];
  if (!flavor || (flavor.quantity || 0) <= 0) { toast('❌ Нет', '❌'); return; }
  if (cart.some(c => c.id === flavor.id)) { toast('❌ Уже в корзине', '❌'); return; }
  cart.push({
    id: flavor.id, name: flavor.name + ' (' + line.name + ')',
    price: line.price, qty: 1,
    category: catId, lineIndex, flavorIndex, type: 'flavor',
    cashback: getCashback(line)
  });
  saveCart();
  toast('✅ Добавлено', '🛒');
  openLine(catId, lineIndex);
}

function lineCartChange(catId, lineIndex, id, delta) {
  const ci = cart.findIndex(c => c.id === id);
  if (ci < 0) return;
  const nq = (cart[ci].qty || 1) + delta;
  const y = window.scrollY;
  if (nq < 1) {
    cart.splice(ci, 1);
  } else {
    if (nq > getStockForCartItem(cart[ci])) { toast('❌ Больше нет в наличии', '❌'); return; }
    cart[ci].qty = nq;
  }
  saveCart();
  openLine(catId, lineIndex);
  window.scrollTo(0, y);
}

function renderProductsInPlace() {
  const el = document.getElementById('productsList');
  if (el) el.innerHTML = renderProducts(currentCategory);
}

function removeFromCart(id) {
  cart = cart.filter(c => c.id !== id);
  saveCart();
  renderCart();
  if (currentPage === 'order') renderOrder();
  toast('🗑️ Удалено', '🗑️');
}

function saveCart() {
  localStorage.setItem('sww_cart', JSON.stringify(cart));
  updateCartBadge();
}

function updateCartBadge() {
  const badge = document.getElementById('cartBadge');
  if (badge) {
    const totalQty = cart.reduce((s, c) => s + (c.qty || 1), 0);
    badge.style.display = totalQty > 0 ? 'block' : 'none';
    badge.textContent = totalQty;
  }
}

function openCart() { renderCart(); openOverlay('cartOverlay'); }

// Характеристика позиции: мг (жидкости, шайбы, одноразки, прочее) или Ом/Вт (испарители).
// Берём сохранённую в заказе, иначе ищем в каталоге (с проверкой id, чтобы не перепутать после правок).
function cartSpec(c) {
  if (!c) return '';
  if (c.spec) return c.spec;
  const cat = c.category;
  if (c.type === 'flavor') {
    const line = data[cat]?.[c.lineIndex];
    if (line && (line.flavors || []).some(f => f.id === c.id)) return specText(line, cat);
    return '';
  }
  const it = data[cat]?.[c.index];
  return it && it.id === c.id ? specText(it, cat) : '';
}
// Текст (Telegram, PDF). admin=true: у испарителя без Ом пишем предупреждение
function itemLabel(c, admin) {
  const sp = cartSpec(c);
  if (sp) return `${c.name} · ${sp}`;
  if (admin && c && c.category === 'coils') return `${c.name} · ⚠️ Ом не указан`;
  return c.name;
}
// HTML: название + заметная плашка с характеристикой под ним
function itemLabelHtml(c, admin) {
  const sp = cartSpec(c);
  if (sp) return `${c.name}<span class="spec-badge">${sp}</span>`;
  if (admin && c && c.category === 'coils') return `${c.name}<span class="spec-badge warn">⚠️ Ом не указан в товаре</span>`;
  return c.name;
}

function getStockForCartItem(c) {
  if (!c) return 1;
  if (c.type === 'flavor') {
    const line = data[c.category]?.[c.lineIndex];
    return line?.flavors?.[c.flavorIndex]?.quantity || 0;
  }
  if (c.type === 'simple') return data[c.category]?.[c.index]?.quantity || 0;
  return 1;
}

function changeCartQty(index, delta) {
  const item = cart[index];
  if (!item) return;
  const maxStock = getStockForCartItem(item);
  const newQty = (item.qty || 1) + delta;
  if (newQty < 1) { toast('❌ Минимум 1', '❌'); return; }
  if (newQty > maxStock) { toast('❌ Больше нет в наличии', '❌'); return; }
  cart[index].qty = newQty;
  saveCart();
  renderCart();
  if (currentPage === 'order') renderOrder();
}

function renderCart() {
  const el = document.getElementById('cartContent');
  if (!cart.length) {
    el.innerHTML = '<div class="empty-state"><div class="icon">🛒</div><h3>Корзина пуста</h3></div>';
    return;
  }
  const subtotal = cart.reduce((s, c) => s + c.price * (c.qty || 1), 0);
  el.innerHTML = `
    ${cart.map((c, i) => {
      const max = getStockForCartItem(c);
      const q = c.qty || 1;
      return `
        <div class="cart-item">
          <div class="cart-item-info">
            <div class="cart-item-name">${itemLabelHtml(c)}</div>
            <div class="cart-item-price">${c.price} ₽ × ${q} = <b>${c.price * q} ₽</b></div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
            ${max > 1 ? `
              <button class="qty-btn" onclick="changeCartQty(${i}, -1)" ${q <= 1 ? 'disabled' : ''}>−</button>
              <span style="min-width:24px;text-align:center;font-weight:700;">${q}</span>
              <button class="qty-btn" onclick="changeCartQty(${i}, 1)" ${q >= max ? 'disabled' : ''}>+</button>
            ` : ''}
            <button class="btn btn-danger btn-sm" onclick="removeFromCart('${c.id}')">✕</button>
          </div>
        </div>
      `;
    }).join('')}
    <div class="cart-total"><span>Итого:</span><span class="val">${subtotal} ₽</span></div>
    <button class="btn btn-primary btn-block" style="margin-top:12px;"
            onclick="closeOverlay('cartOverlay');navigate('order')">Перейти к заказу →</button>
  `;
}

/* =========================================================
   ЗАКАЗ
   ========================================================= */
function renderOrder() {
  // Монеты и промокод взаимоисключающие
  if (useBalanceInOrder && useDiscountInOrder) useDiscountInOrder = false;
  const subtotal = cart.reduce((s, c) => s + c.price * (c.qty || 1), 0);
  const totalQty = cart.reduce((s, c) => s + (c.qty || 1), 0);
  const totalCashbackRate = cart.length
    ? cart.reduce((s, c) => s + effCashback(c.cashback || CONFIG.DEFAULT_CASHBACK) * c.price * (c.qty || 1), 0) / subtotal
    : effCashback(CONFIG.DEFAULT_CASHBACK);
  const MAX_COIN_PERCENT = CONFIG.MAX_COIN_PERCENT;
  const maxCoinByLimit = Math.floor(subtotal * MAX_COIN_PERCENT / 100);
  const maxCoinSpend = Math.min(user.balance || 0, maxCoinByLimit);
  const coinSpend = useBalanceInOrder ? maxCoinSpend : 0;
  const afterCoin = subtotal - coinSpend;
  let discountSum = 0;
  if (useDiscountInOrder && appliedDiscount) {
    discountSum = Math.round(afterCoin * appliedDiscount.discount / 100);
  }
  const finalTotal = afterCoin - discountSum;
  const totalCashback = Math.round(finalTotal * totalCashbackRate / 100);
  const canUseCoins = (user.balance || 0) > 0 && maxCoinByLimit > 0;

  document.getElementById('app').innerHTML = `
    <section class="hero" style="padding:16px 0;">
      <h1 style="font-size:24px;">Оформление<br><span class="grad">заказа</span></h1>
      <p>Монетами можно оплатить до ${MAX_COIN_PERCENT}% заказа</p>
    </section>

    <section class="section">
      <div class="section-title">🛒 Корзина (${totalQty} шт)</div>
      ${cart.length ? cart.map((c, i) => {
        const max = getStockForCartItem(c);
        const q = c.qty || 1;
        return `
          <div class="cart-item">
            <div class="cart-item-info">
              <div class="cart-item-name">${itemLabelHtml(c)}</div>
              <div class="cart-item-price">${c.price} ₽ × ${q} = <b>${c.price * q} ₽</b></div>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
              ${max > 1 ? `
                <button class="qty-btn" onclick="changeCartQty(${i}, -1)" ${q <= 1 ? 'disabled' : ''}>−</button>
                <span style="min-width:24px;text-align:center;font-weight:700;">${q}</span>
                <button class="qty-btn" onclick="changeCartQty(${i}, 1)" ${q >= max ? 'disabled' : ''}>+</button>
              ` : ''}
              <button class="btn btn-danger btn-sm" onclick="removeFromCart('${c.id}')">✕</button>
            </div>
          </div>
        `;
      }).join('') : '<div class="empty-state"><div class="icon">📦</div><h3>Корзина пуста</h3></div>'}
      ${cart.length ? `<div class="cart-total"><span>Подытог:</span><span class="val">${subtotal} ₽</span></div>` : ''}
    </section>

    ${cart.length && (canUseCoins || appliedDiscount) ? `
      <div class="pay-choice-note">⚖️ Выберите что-то <b>одно</b>: списать монеты <b>или</b> применить промокод</div>
    ` : ''}

    ${cart.length && canUseCoins ? `
      <section class="section">
        <div class="section-title">🪙 SWWCOIN (макс. ${MAX_COIN_PERCENT}%)</div>
        <div class="balance-toggle ${useBalanceInOrder ? 'active' : ''}" onclick="toggleBalance()">
          <div class="left">
            <span class="coin-icon" style="width:24px;height:24px;font-size:13px;">₴</span>
            <div>
              <div class="label">Списать ${maxCoinSpend} SWWCOIN = ${maxCoinSpend} ₽</div>
              <div class="sub">Доступно: ${user.balance} · Лимит: ${maxCoinByLimit} (${MAX_COIN_PERCENT}%)</div>
            </div>
          </div>
          <div class="toggle-switch ${useBalanceInOrder ? 'on gold' : ''}"></div>
        </div>
      </section>
    ` : ''}

    ${cart.length && appliedDiscount ? `
      <section class="section">
        <div class="section-title">🎫 Купон</div>
        ${discountOptions.length > 1 ? `
          <div style="font-size:12px;color:var(--text-dim);margin-bottom:8px;">У вас несколько скидок — выберите одну:</div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
            ${discountOptions.map(o => {
              const on = o.code === appliedDiscount.code;
              return `<button type="button" onclick="chooseDiscount('${o.code}')" style="padding:8px 12px;border-radius:12px;font-size:13px;font-weight:700;cursor:pointer;border:1px solid ${on ? 'var(--accent)' : 'var(--border)'};background:${on ? 'var(--accent)' : 'var(--card)'};color:${on ? '#fff' : 'inherit'};">−${o.discount}% · ${o.type === 'first_order' ? 'новичок' : o.code}</button>`;
            }).join('')}
          </div>` : ''}
        <div class="promo-toggle ${useDiscountInOrder ? 'active' : ''}" onclick="toggleDiscount()">
          <div class="left">
            <span class="icon">${appliedDiscount.locked ? '🎉' : '💎'}</span>
            <div>
              <div class="label">Скидка ${appliedDiscount.discount}%</div>
              <div class="sub">${appliedDiscount.code}</div>
            </div>
          </div>
          <div class="toggle-switch ${useDiscountInOrder ? 'on warning' : ''}"></div>
        </div>
      </section>
    ` : ''}

    ${cart.length ? `
      <section class="section">
        <div class="section-title">📋 Данные заказа</div>
        <div class="field"><label>Ваше имя *</label><input type="text" id="orderName" value="${user.firstName || ''}" /></div>
        <div class="field"><label>Телефон *</label><input type="tel" id="orderPhone" value="${user.phone || ''}" /></div>
        <div class="field"><label>Username *</label><input type="text" id="orderUsername" value="${user.contactUsername || (user.username ? '@' + user.username : '')}" /></div>
        <div class="field">
          <label>Способ оплаты *</label>
          <select id="orderPayment">
            <option value="">-- Выберите --</option>
            <option value="Наличные">Наличные</option>
            <option value="Безналичные">Безналичные</option>
            <option value="Смешанная">Смешанная</option>
          </select>
        </div>
        <div class="field"><label>Комментарий</label><textarea id="orderComment"></textarea></div>
      </section>

      <section class="section">
        <div class="section-title">💰 Итог</div>
        <div style="background:var(--bg-2);border-radius:16px;padding:14px;border:1px solid var(--border);">
          <div class="order-detail-row"><span class="lbl">Подытог:</span><span class="val">${subtotal} ₽</span></div>
          ${coinSpend > 0 ? `<div class="order-detail-row"><span class="lbl">🪙 SWWCOIN:</span><span class="val" style="color:var(--gold);">−${coinSpend} ₽</span></div>` : ''}
          ${discountSum > 0 ? `<div class="order-detail-row"><span class="lbl">Купон ${appliedDiscount.discount}%:</span><span class="val" style="color:var(--warning);">−${discountSum} ₽</span></div>` : ''}
          <div class="order-detail-row" style="border-top:2px solid var(--border);padding-top:12px;margin-top:8px;">
            <span class="lbl" style="font-weight:800;">К оплате:</span>
            <span class="val" style="font-size:18px;color:var(--accent);">${finalTotal} ₽</span>
          </div>
          <div class="order-detail-row" style="border:none;padding-top:8px;">
            <span class="lbl">🪙 Начислим кешбек:</span>
            <span class="val" style="color:var(--gold);">+${totalCashback} SWWCOIN</span>
          </div>
        </div>
        <button class="btn btn-primary btn-block" style="margin-top:14px;" id="submitOrderBtn" onclick="submitOrder()">✅ Оформить заказ</button>
      </section>
    ` : ''}
  `;
}

function toggleDiscount() {
  useDiscountInOrder = !useDiscountInOrder;
  if (useDiscountInOrder && useBalanceInOrder) { useBalanceInOrder = false; toast('Промокод вместо монет', '🎫'); }
  renderOrder();
}

function toggleBalance() {
  useBalanceInOrder = !useBalanceInOrder;
  if (useBalanceInOrder && useDiscountInOrder) { useDiscountInOrder = false; toast('Монеты вместо промокода', '🪙'); }
  renderOrder();
}

function buildClientChatUrl(typedUsername) {
  const valid = u => /^[A-Za-z0-9_]{4,32}$/.test(u || '');
  const fromTg = (user.username || '').replace(/^@/, '');
  const typed = (typedUsername || '').trim().replace(/^@/, '').replace(/^https?:\/\/t\.me\//i, '');
  if (valid(fromTg)) return 'https://t.me/' + fromTg;
  if (valid(typed)) return 'https://t.me/' + typed;
  if (user.telegramId) return 'tg://user?id=' + user.telegramId;
  return null;
}

async function submitOrder() {
  if (submittingOrder) { toast('⏳ Заказ уже создаётся', '⏳'); return; }
  if (!cart.length) { toast('❌ Корзина пуста', '❌'); return; }

  const name = document.getElementById('orderName').value.trim();
  const phone = document.getElementById('orderPhone').value.trim();
  const contactUsername = document.getElementById('orderUsername').value.trim();
  const payment = document.getElementById('orderPayment').value;
  const comment = document.getElementById('orderComment').value.trim();

  if (!name || !phone || !contactUsername || !payment) {
    toast('❌ Заполните все поля', '❌');
    return;
  }

  submittingOrder = true;
  const btn = document.getElementById('submitOrderBtn');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Оформляем...'; }

  const contact = phone + ' / ' + contactUsername;
  user.phone = phone;
  user.contactUsername = contactUsername;

  const subtotal = cart.reduce((s, c) => s + c.price * (c.qty || 1), 0);
  const MAX_COIN_PERCENT = CONFIG.MAX_COIN_PERCENT;
  const maxCoinByLimit = Math.floor(subtotal * MAX_COIN_PERCENT / 100);
  const maxCoinSpend = Math.min(user.balance || 0, maxCoinByLimit);
  const coinSpend = useBalanceInOrder ? maxCoinSpend : 0;
  const afterCoin = subtotal - coinSpend;

  // Либо монеты, либо промокод — не оба сразу
  const promoOn = !coinSpend && useDiscountInOrder && !!appliedDiscount;
  if (promoOn && appliedDiscount.code && promos[appliedDiscount.code] && promoExpired(promos[appliedDiscount.code])) {
    toast('🔥 Этот промокод сгорел', '🔥');
    submittingOrder = false;
    if (btn) { btn.disabled = false; btn.textContent = '✅ Оформить заказ'; }
    await applySavedPromo();
    renderOrder();
    return;
  }
  let discount = 0;
  if (promoOn) {
    discount = Math.round(afterCoin * appliedDiscount.discount / 100);
  }
  const finalTotal = afterCoin - discount;

  const totalCashbackRate = cart.length
    ? cart.reduce((s, c) => s + effCashback(c.cashback || CONFIG.DEFAULT_CASHBACK) * c.price * (c.qty || 1), 0) / subtotal
    : effCashback(CONFIG.DEFAULT_CASHBACK);
  const cashbackEarned = Math.round(finalTotal * totalCashbackRate / 100);

  const orderId = 'SWW-' + Date.now().toString(36).toUpperCase().slice(-6);

  const orderData = {
    id: orderId, userId: user.id, userShortId: user.shortId,
    userName: name, userPhone: phone, userUsername: contactUsername,
    userContact: contact, username: user.username, telegramId: user.telegramId,
    items: cart.map(c => ({ ...c, spec: cartSpec(c) })), subtotal, discount,
    discountCode: promoOn ? (appliedDiscount?.code || null) : null,
    coinSpent: coinSpend, totalPrice: finalTotal, cashbackEarned,
    payment, comment, status: 'pending', date: Date.now()
  };

  try {
    await db.ref('orders/' + orderId).set(orderData);
    for (const item of cart) {
      const q = item.qty || 1;
      if (item.type === 'flavor') {
        const ref = db.ref(`assortment/${item.category}/${item.lineIndex}/flavors/${item.flavorIndex}/quantity`);
        await ref.transaction(cur => Math.max(0, (cur || 0) - q));
      } else {
        const ref = db.ref(`assortment/${item.category}/${item.index}/quantity`);
        await ref.transaction(cur => Math.max(0, (cur || 0) - q));
      }
    }
    if (coinSpend > 0) {
      const balRef = db.ref('users/' + user.id + '/balance');
      await balRef.transaction(cur => Math.max(0, (cur || 0) - coinSpend));
      await db.ref('users/' + user.id + '/balanceHistory').push({
        type: 'spend', amount: -coinSpend, orderId, date: Date.now()
      });
    }
    if (promoOn && appliedDiscount?.code && !appliedDiscount.locked && promos[appliedDiscount.code]) {
      await db.ref('promos/' + appliedDiscount.code).update({
        used: true, usedBy: user.id, usedAt: Date.now(), orderId
      });
    }
    db.ref('users/' + user.id).update({ phone, contactUsername }).catch(() => {});

    let adminMsg = `🛒 НОВЫЙ ЗАКАЗ #${orderId}\n\n👤 ${name}\n📱 ${contact}\n💳 ${payment}\n🆔 ${user.shortId}\n\n📋 Товары:\n`;
    cart.forEach((it, i) => { adminMsg += `${i + 1}. ${itemLabel(it, true)} × ${it.qty || 1} — ${it.price * (it.qty || 1)}₽\n`; });
    if (coinSpend > 0) adminMsg += `\n🪙 SWWCOIN: −${coinSpend}₽`;
    if (discount > 0) adminMsg += `\n💎 Купон: −${discount}₽`;
    adminMsg += `\n💰 К оплате: ${finalTotal}₽`;
    adminMsg += `\n🪙 Кешбек: +${cashbackEarned}${cashbackX2 ? ' ⚡X2' : ''}${boostActive() ? ' (бонус кейса +' + fmtPct(boostPercent()) + '%)' : ''}`;
    if (comment) adminMsg += `\n\n💬 ${comment}`;

    if (BOT_TOKEN && !BOT_TOKEN.startsWith('__')) {
      fetch(`${tgBase()}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: CHAT_ID, text: adminMsg,
          ...(buildClientChatUrl(contactUsername)
            ? { reply_markup: { inline_keyboard: [[{ text: '💬 Написать клиенту', url: buildClientChatUrl(contactUsername) }]] } }
            : {})
        })
      }).catch(() => {});
    }
    if (user.telegramId && BOT_TOKEN && !BOT_TOKEN.startsWith('__')) {
      let userMsg = `✅ Заказ #${orderId} принят!\n\n📋 Товары:\n`;
      cart.forEach((it, i) => { userMsg += `${i + 1}. ${itemLabel(it)} × ${it.qty || 1} — ${it.price * (it.qty || 1)}₽\n`; });
      if (coinSpend > 0) userMsg += `\n🪙 SWWCOIN: −${coinSpend}₽`;
      if (discount > 0) userMsg += `\n💎 Купон: −${discount}₽`;
      userMsg += `\n💰 К оплате: ${finalTotal}₽`;
      userMsg += `\n🪙 Кешбек: +${cashbackEarned}\n\n⏳ Ожидает подтверждения`;
      fetch(`${tgBase()}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: user.telegramId, text: userMsg })
      }).catch(() => {});
    }

    cart = [];
    saveCart();
    useBalanceInOrder = false;
    toast('✅ Заказ оформлен!', '🎉');
    navigate('profile');
    setTimeout(() => openSupportWithOrder(orderId), 500);
  } catch (e) {
    console.error('ORDER ERROR:', e);
    toast('❌ Ошибка: ' + (e.message || 'попробуйте снова'), '❌');
  } finally {
    submittingOrder = false;
    const b2 = document.getElementById('submitOrderBtn');
    if (b2) { b2.disabled = false; b2.textContent = '✅ Оформить заказ'; }
  }
}

/* =========================================================
   ОТМЕНА ЗАКАЗА
   ========================================================= */
async function userCancelOrder(orderId) {
  const snap = await db.ref('orders/' + orderId).once('value');
  const order = snap.val();
  if (!order) { toast('❌ Заказ не найден', '❌'); return; }
  if (order.userId !== user.id) { toast('❌ Это не ваш заказ', '❌'); return; }
  if (order.status !== 'pending') { toast('❌ Нельзя отменить', '❌'); return; }
  if (!confirm('Отменить заказ #' + orderId + '?')) return;
  try {
    for (const it of (order.items || [])) {
      const q = it.qty || 1;
      if (it.type === 'flavor') {
        const ref = db.ref(`assortment/${it.category}/${it.lineIndex}/flavors/${it.flavorIndex}/quantity`);
        await ref.transaction(cur => (cur || 0) + q);
      } else {
        const ref = db.ref(`assortment/${it.category}/${it.index}/quantity`);
        await ref.transaction(cur => (cur || 0) + q);
      }
    }
    if (order.coinSpent > 0) {
      const balRef = db.ref('users/' + user.id + '/balance');
      await balRef.transaction(cur => (cur || 0) + order.coinSpent);
      await db.ref('users/' + user.id + '/balanceHistory').push({
        type: 'refund', amount: order.coinSpent, orderId, date: Date.now()
      });
    }
    await db.ref('orders/' + orderId).update({ status: 'cancelled', cancelledAt: Date.now(), cancelledBy: 'user' });
    toast('❌ Заказ отменён', '❌');
    renderMyOrders();
    if (currentPage === 'profile') renderProfile();
  } catch (e) { console.error(e); toast('❌ Ошибка', '❌'); }
}

/* =========================================================
   КЕЙСЫ
   ========================================================= */
const CASE_COUPON_ITEMS = [
  { label: '0%',  discount: 0,  rarity: 'common',    weight: 70 },
  { label: '5%',  discount: 5,  rarity: 'uncommon',  weight: 18 },
  { label: '10%', discount: 10, rarity: 'rare',      weight: 7 },
  { label: '15%', discount: 15, rarity: 'epic',      weight: 3.5 },
  { label: '30%', discount: 30, rarity: 'legendary', weight: 1.5 }
];
const CASE_COIN_ITEMS = [
  { label: '0',   amount: 0,   rarity: 'common',    weight: 70 },
  { label: '10',  amount: 10,  rarity: 'uncommon',  weight: 18 },
  { label: '30',  amount: 30,  rarity: 'rare',      weight: 7 },
  { label: '50',  amount: 50,  rarity: 'epic',      weight: 3.5 },
  { label: '100', amount: 100, rarity: 'legendary', weight: 1.5 }
];

const CASE_CASHBACK_ITEMS = [
  { label: '+1',  cashback: 1,  rarity: 'common',    weight: 26 },
  { label: '+2',  cashback: 2,  rarity: 'common',    weight: 21 },
  { label: '+3',  cashback: 3,  rarity: 'uncommon',  weight: 16 },
  { label: '+4',  cashback: 4,  rarity: 'uncommon',  weight: 12 },
  { label: '+5',  cashback: 5,  rarity: 'rare',      weight: 9 },
  { label: '+6',  cashback: 6,  rarity: 'rare',      weight: 6 },
  { label: '+7',  cashback: 7,  rarity: 'epic',      weight: 4 },
  { label: '+8',  cashback: 8,  rarity: 'epic',      weight: 3 },
  { label: '+9',  cashback: 9,  rarity: 'epic',      weight: 2 },
  { label: '+10', cashback: 10, rarity: 'legendary', weight: 1 }
];

function pickWeighted(items) {
  const total = items.reduce((s, it) => s + it.weight, 0);
  let r = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    r -= items[i].weight;
    if (r <= 0) return i;
  }
  return items.length - 1;
}

function formatCooldown(ms) {
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  if (d > 0) return `${d}д ${h}ч ${m}м`;
  if (h > 0) return `${h}ч ${m}м ${s}с`;
  return `${m}м ${s}с`;
}

function renderCases() {
  document.getElementById('app').innerHTML = `
    <section class="hero" style="padding:16px 0;">
      <h1 style="font-size:24px;">🎁 <span class="grad">Кейсы</span></h1>
      <p>Открывай бесплатно по таймеру или покупай за монеты</p>
    </section>
    <div class="cases-container">
      ${renderCaseCard('coupon')}
      ${renderCaseCard('coin')}
      ${renderCashbackCaseCard()}
    </div>
    ${user.isAdmin ? `<button class="admin-action-btn btn-cyan" style="margin-top:14px;" onclick="showSubOverlay(null, 'test')">👁 Показать окно подписки (тест)</button>` : ''}
  `;
  updateCaseTimers();
}

function renderCashbackCaseCard() {
  const left = cashbackLeft();
  const canOpen = user.isAdmin || left <= 0;
  return `
    <div class="case-card cashback">
      <div class="case-head">
        <div class="case-icon">💸</div>
        <div class="case-info">
          <div class="case-name">Кейс с кешбеком</div>
          <div class="case-desc">+1…10% к кешбеку на 24 часа · раз в 7 дней</div>
        </div>
      </div>
      <div class="case-strip-wrap">
        <div class="case-strip-pointer"></div>
        <div class="case-strip" id="strip-cashback">${buildStrip(CASE_CASHBACK_ITEMS, '%')}</div>
      </div>
      <button class="case-open-btn ${canOpen ? '' : 'cooling'}" id="btn-cashback" onclick="openCashbackCase()">
        ${canOpen ? '💸 Открыть кейс' : '⏳ Ждите'}
      </button>
      <div class="case-timer" id="timer-cashback"></div>
      <div class="case-result" id="result-cashback"></div>
    </div>`;
}

// Сколько мс осталось до следующего открытия кейса с кешбеком
function cashbackLeft() {
  if (!cashbackBoost || !cashbackBoost.openedAt) return 0;
  return CONFIG.CASES.CASHBACK_COOLDOWN_MS - (Date.now() - cashbackBoost.openedAt);
}

function updateCashbackCaseTimer() {
  const timerEl = document.getElementById('timer-cashback');
  const btnEl = document.getElementById('btn-cashback');
  if (!timerEl || !btnEl || caseOpening.cashback) return;
  btnEl.disabled = false;
  if (user.isAdmin) {
    timerEl.innerHTML = '<span style="color:#06ffa5;">✅ Безлимит</span>';
    btnEl.textContent = '💸 Открыть кейс'; btnEl.classList.remove('cooling');
    return;
  }
  const left = cashbackLeft();
  if (left <= 0) {
    timerEl.innerHTML = '<span style="color:#06ffa5;">✅ Можно открыть!</span>';
    btnEl.textContent = '💸 Открыть кейс'; btnEl.classList.remove('cooling');
  } else {
    timerEl.innerHTML = `⏳ Через: <span style="color:#ffb020;font-weight:700;">${formatCooldown(left)}</span>`;
    btnEl.textContent = '⏳ Ждите'; btnEl.classList.add('cooling');
  }
}

async function openCashbackCase() {
  if (caseOpening.cashback) return;
  if (!user.isAdmin && cashbackLeft() > 0) {
    toast(`⏳ Следующий кейс через ${formatCooldown(cashbackLeft())}`, '⏳');
    updateCashbackCaseTimer();
    return;
  }
  caseOpening.cashback = true;

  const sub = await checkChannelSubRetry();
  if (sub === 'unconfigured') {
    if (user.isAdmin) toast('⚠️ Укажи CONFIG.CHANNEL.ID — подписка не проверяется', '⚠️');
  } else if (sub === 'error') {
    console.warn('Проверка подписки не удалась:', lastSubError);
  } else if (sub !== true) {
    caseOpening.cashback = false;
    showSubOverlay('cashback', sub);
    return;
  }

  const winnerIndex = pickWeighted(CASE_CASHBACK_ITEMS);
  const winner = CASE_CASHBACK_ITEMS[winnerIndex];
  const CD = CONFIG.CASES.CASHBACK_COOLDOWN_MS;

  // Приз записываем сразу и атомарно: защита от двойного открытия и от закрытия приложения во время анимации
  let ok = false;
  try {
    const res = await db.ref('users/' + user.id + '/cashbackBoost').transaction(cur => {
      if (!user.isAdmin && cur && cur.openedAt && Date.now() - cur.openedAt < CD) return;   // уже открывал
      const now = Date.now();
      return { percent: winner.cashback, openedAt: now, expiresAt: now + CONFIG.CASES.CASHBACK_TTL_MS };
    });
    ok = res.committed;
  } catch (e) { ok = false; }
  if (!ok) {
    caseOpening.cashback = false;
    toast('❌ Кейс сейчас недоступен', '❌');
    updateCashbackCaseTimer();
    return;
  }

  const btn = document.getElementById('btn-cashback');
  if (btn) { btn.disabled = true; btn.textContent = '💸 Открываем...'; }
  const strip = document.getElementById('strip-cashback');
  const resultEl = document.getElementById('result-cashback');
  if (resultEl) resultEl.innerHTML = '';
  if (strip) {
    const WIN_POS = 45, itemWidth = 110;
    const centerOffset = strip.parentElement.clientWidth / 2 - itemWidth / 2;
    strip.style.transition = 'none';
    strip.style.transform = 'translateX(0)';
    strip.innerHTML = buildStrip(CASE_CASHBACK_ITEMS, '%', winnerIndex, WIN_POS);
    void strip.offsetWidth;
    const jitter = (Math.random() - 0.5) * 60;
    strip.style.transition = 'transform 5s cubic-bezier(0.15, 0.85, 0.25, 1)';
    strip.style.transform = `translateX(${-(WIN_POS * itemWidth - centerOffset) + jitter}px)`;
  }
  // Пока крутится лента, бонус в шапке не показываем (чтобы не спойлерить)
  setTimeout(() => {
    caseOpening.cashback = false;
    renderBoostBar();
    const el = document.getElementById('result-cashback');
    if (el) el.innerHTML = `
      <div style="color:var(--success);font-size:14px;">🎉 Ваш кешбек</div>
      <div style="font-size:26px;font-weight:900;color:var(--success);margin:8px 0;">+${winner.cashback}%</div>
      <div style="font-size:12px;color:var(--text-dim);">Действует 24 часа на все заказы</div>`;
    updateCashbackCaseTimer();
    refreshCashbackUi();
  }, 5200);
}

// Обновляем проценты кешбека на экране, не сбрасывая открытую категорию
function refreshCashbackUi() {
  if (!initialized) return;
  if (currentPage === 'order') renderOrder();
  else if (currentPage === 'catalog') {
    if (document.getElementById('productsList')) renderProductsInPlace();
    else if (document.querySelector('.hero')) render();
  }
}

/* ---------- Полоска «Ваш кешбек» сверху ---------- */
function fmtHMS(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const p = n => String(n).padStart(2, '0');
  return `${p(Math.floor(t / 3600))}:${p(Math.floor(t % 3600 / 60))}:${p(t % 60)}`;
}
function renderBoostBar() {
  const el = document.getElementById('boostBar');
  if (!el) return;
  const pills = [];
  if (boostActive() && !caseOpening.cashback) {
    pills.push(`<div class="boost-pill"><span class="boost-ico">💸</span><span>Ваш кешбек: <b>+${fmtPct(boostPercent())}%</b></span><span class="boost-time">осталось ${fmtHMS(cashbackBoost.expiresAt - Date.now())}</span></div>`);
  }
  if (cashbackX2) pills.push(`<div class="boost-pill x2"><span class="boost-ico">⚡</span><span><b>X2 кешбек</b> на все заказы</span></div>`);
  const html = pills.join('');
  if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; }
  el.style.display = html ? 'flex' : 'none';
}
setInterval(() => {
  if (boostActive() || cashbackX2 || (cashbackBoost && cashbackBoost.expiresAt)) {
    const was = document.getElementById('boostBar')?.dataset.h || '';
    renderBoostBar();
    // бонус только что истёк: пересчитаем отображаемые %
    if (was && !boostActive() && !cashbackX2) refreshCashbackUi();
  }
}, 1000);

function casePrice(type) {
  return type === 'coupon' ? CONFIG.CASES.COUPON_PRICE : CONFIG.CASES.COIN_PRICE;
}

function renderCaseCard(type) {
  const isCoupon = type === 'coupon';
  const lastOpen = caseLastOpen[type];
  const cooldown = isCoupon ? CONFIG.CASES.COUPON_COOLDOWN_MS : CONFIG.CASES.COIN_COOLDOWN_MS;
  const canOpen = user.isAdmin || (Date.now() - lastOpen >= cooldown);
  const stripItems = isCoupon ? buildStrip(CASE_COUPON_ITEMS, '%') : buildStrip(CASE_COIN_ITEMS, '');
  return `
    <div class="case-card ${isCoupon ? '' : 'premium'}">
      <div class="case-head">
        <div class="case-icon">${isCoupon ? '🎫' : '🪙'}</div>
        <div class="case-info">
          <div class="case-name">${isCoupon ? 'Кейс со скидками' : 'Кейс с монетами'}</div>
          <div class="case-desc">${isCoupon ? 'Купоны на скидку' : 'Монеты SWWCOIN'}</div>
        </div>
      </div>
      <div class="case-strip-wrap">
        <div class="case-strip-pointer"></div>
        <div class="case-strip" id="strip-${type}">${stripItems}</div>
      </div>
      <button class="case-open-btn ${canOpen ? '' : 'cooling'}" id="btn-${type}" onclick="openCase('${type}')">
        ${canOpen ? (isCoupon ? '🎁 Открыть кейс' : '🪙 Открыть кейс') : '⏳ Ждите'}
      </button>
      <button class="case-buy-btn" id="buy-${type}" onclick="openCase('${type}', true)">
        <span>🛒 Купить и открыть</span>
        <span class="case-buy-price"><i class="coin-icon">₴</i>${casePrice(type)}</span>
      </button>
      <div class="case-timer" id="timer-${type}"></div>
      <div class="case-result" id="result-${type}"></div>
    </div>
  `;
}

function caseIcon(it, suffix) {
  if (it.cashback != null) return it.cashback >= 9 ? '💎' : it.cashback >= 6 ? '⭐' : '🪙';
  if (suffix === '%') return it.discount === 0 ? '❌' : it.discount >= 30 ? '💎' : it.discount >= 15 ? '⭐' : '🎫';
  return it.amount === 0 ? '❌' : it.amount >= 100 ? '💎' : it.amount >= 50 ? '⭐' : '🪙';
}

// Лента визуально показывает ВСЕ призы вперемешку (не по реальным шансам).
// Реальный результат выбирается отдельно и ставится на позицию winnerPos.
function buildStrip(items, suffix, winnerIdx, winnerPos) {
  const N = 60;
  const seq = [];
  while (seq.length < N) {
    const cyc = items.map((_, i) => i);
    for (let i = cyc.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cyc[i], cyc[j]] = [cyc[j], cyc[i]];
    }
    if (seq.length && cyc[0] === seq[seq.length - 1]) cyc.push(cyc.shift());
    seq.push(...cyc);
  }
  seq.length = N;
  if (winnerIdx != null) seq[winnerPos] = winnerIdx;
  return seq.map(idx => {
    const it = items[idx];
    const label = suffix && !String(it.label).endsWith(suffix) ? `${it.label} ${suffix}` : it.label;
    return `<div class="case-item rarity-${it.rarity}">
      <div class="case-item-icon">${caseIcon(it, suffix)}</div>
      <div class="case-item-label">${label}</div>
    </div>`;
  }).join('');
}

/* ---------- Подписка на канал ---------- */
let subWatchTimer = null;
let subPendingType = null;

let lastSubError = '';

function ensureSubOverlay() {
  let ov = document.getElementById('subOverlay');
  if (ov) return ov;
  ov = document.createElement('div');
  ov.className = 'overlay';
  ov.id = 'subOverlay';
  ov.innerHTML = '<div class="modal"><div class="modal-head"><h2>📢 Подписка</h2><button class="modal-close" onclick="closeSubOverlay()">✕</button></div><div id="subContent"></div></div>';
  document.body.appendChild(ov);
  ov.addEventListener('click', e => { if (e.target === ov) closeSubOverlay(); });
  return ov;
}

async function checkChannelSub() {
  lastSubError = '';
  const chId = CONFIG.CHANNEL.ID;
  if (!chId) return 'unconfigured';
  if (!user.telegramId || !BOT_TOKEN || BOT_TOKEN.startsWith('__')) return 'error';
  try {
    const r = await fetch(`${tgBase()}/getChatMember`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chId, user_id: user.telegramId })
    });
    const j = await r.json();
    if (!j.ok) { lastSubError = j.description || 'ошибка Telegram'; return 'error'; }
    const st = j.result.status;
    if (st === 'creator' || st === 'administrator' || st === 'member') return true;
    if (st === 'restricted' && j.result.is_member) return true;
    return false;
  } catch (e) { lastSubError = 'нет связи с Telegram API'; return 'error'; }
}

// Проверка с одной повторной попыткой при ошибке сети
async function checkChannelSubRetry() {
  let r = await checkChannelSub();
  if (r === 'error') {
    await new Promise(res => setTimeout(res, 700));
    r = await checkChannelSub();
  }
  return r;
}

function openChannelLink() {
  const url = CONFIG.CHANNEL.LINK;
  const tg = window.Telegram?.WebApp;
  if (tg?.openTelegramLink) tg.openTelegramLink(url);
  else window.open(url, '_blank');
}

function showSubOverlay(type, state) {
  subPendingType = type;
  ensureSubOverlay();
  const box = document.getElementById('subContent');
  if (!box) return;
  box.innerHTML = `
    <div style="text-align:center;padding:10px 4px 4px;">
      <div style="font-size:44px;margin-bottom:8px;">📢</div>
      <div style="font-size:16px;font-weight:700;margin-bottom:6px;">Подпишитесь на канал</div>
      <div style="font-size:13px;color:var(--text-dim);margin-bottom:16px;">
        Чтобы открыть кейс, нужно быть подписанным на наш канал.
      </div>
      <button class="btn btn-primary btn-block" onclick="openChannelLink()">📢 Подписаться на канал</button>
      <button class="btn btn-block" id="subCheckBtn" style="margin-top:8px;" onclick="subCheckNow()">✅ Я подписался, проверить</button>
      <div style="font-size:11px;color:var(--text-dim);margin-top:10px;">Подписка проверяется автоматически</div>
    </div>
  `;
  openOverlay('subOverlay');
  clearInterval(subWatchTimer);
  if (!type) return; // тестовый показ окна без автопроверки
  subWatchTimer = setInterval(async () => {
    const ov = document.getElementById('subOverlay');
    if (!ov || !ov.classList.contains('open')) { clearInterval(subWatchTimer); return; }
    if ((await checkChannelSub()) === true) onSubConfirmed();
  }, 4000);
}

function closeSubOverlay() {
  clearInterval(subWatchTimer);
  subPendingType = null;
  closeOverlay('subOverlay');
}

async function subCheckNow() {
  const btn = document.getElementById('subCheckBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Проверяем...'; }
  const r = await checkChannelSubRetry();
  if (btn) { btn.disabled = false; btn.textContent = '✅ Я подписался, проверить'; }
  if (r === true) onSubConfirmed();
  else if (r === 'error' || r === 'unconfigured') {
    if (user.isAdmin) toast('⚠️ Проверка не удалась: ' + (lastSubError || 'нет ответа'), '⚠️');
    onSubConfirmed();
  } else toast('❌ Подписка не найдена', '❌');
}

function onSubConfirmed() {
  const t = subPendingType;
  closeSubOverlay();
  toast('✅ Подписка подтверждена', '✅');
  if (t === 'cashback') openCashbackCase();
  else if (t) openCase(t);
}

function updateCaseTimers() {
  updateCashbackCaseTimer();
  ['coupon', 'coin'].forEach(type => {
    const timerEl = document.getElementById(`timer-${type}`);
    const btnEl = document.getElementById(`btn-${type}`);
    const buyEl = document.getElementById(`buy-${type}`);
    if (buyEl) {
      const enough = (user.balance || 0) >= casePrice(type);
      buyEl.classList.toggle('poor', !enough);
      buyEl.disabled = !!caseOpening[type];
    }
    if (!timerEl || !btnEl) return;
    if (caseOpening[type]) return;
    const label = type === 'coupon' ? '🎁 Открыть кейс' : '🪙 Открыть кейс';
    const bonus = caseBonus[type] || 0;
    btnEl.disabled = false;
    if (user.isAdmin) {
      timerEl.innerHTML = '<span style="color:#06ffa5;">✅ Безлимит</span>';
      btnEl.textContent = label;
      btnEl.classList.remove('cooling');
      return;
    }
    const cooldown = type === 'coupon' ? CONFIG.CASES.COUPON_COOLDOWN_MS : CONFIG.CASES.COIN_COOLDOWN_MS;
    const left = cooldown - (Date.now() - caseLastOpen[type]);
    const bonusTxt = bonus > 0 ? ` · 🎟 бонусных: ${bonus}` : '';
    if (left <= 0) {
      timerEl.innerHTML = `<span style="color:#06ffa5;">✅ Можно открыть!</span>${bonusTxt}`;
      btnEl.textContent = label;
      btnEl.classList.remove('cooling');
    } else if (bonus > 0) {
      timerEl.innerHTML = `⏳ Через: <span style="color:#ffb020;font-weight:700;">${formatCooldown(left)}</span>${bonusTxt}`;
      btnEl.textContent = `🎟 Бонусный кейс (${bonus})`;
      btnEl.classList.remove('cooling');
    } else {
      timerEl.innerHTML = `⏳ Через: <span style="color:#ffb020;font-weight:700;">${formatCooldown(left)}</span>`;
      btnEl.textContent = '⏳ Ждите';
      btnEl.classList.add('cooling');
    }
  });
}

setInterval(() => { if (currentPage === 'cases') updateCaseTimers(); }, 1000);

async function openCase(type, paid) {
  if (caseOpening[type]) return;
  const isCoupon = type === 'coupon';
  const cooldown = isCoupon ? CONFIG.CASES.COUPON_COOLDOWN_MS : CONFIG.CASES.COIN_COOLDOWN_MS;
  const price = casePrice(type);
  if (paid && (user.balance || 0) < price) {
    toast(`❌ Не хватает монет: нужно ${price} 🪙, у вас ${user.balance || 0}`, '❌');
    return;
  }
  // Платное открытие не зависит от таймера и не трогает бонусные кейсы
  const onCooldown = !paid && !user.isAdmin && Date.now() - caseLastOpen[type] < cooldown;
  const useBonus = onCooldown && (caseBonus[type] || 0) > 0;
  if (onCooldown && !useBonus) {
    const left = cooldown - (Date.now() - caseLastOpen[type]);
    toast(`⏳ Следующий кейс через ${formatCooldown(left)}`, '⏳');
    updateCaseTimers();
    return;
  }
  caseOpening[type] = true;

  // Проверка подписки на канал перед каждым открытием
  const sub = await checkChannelSubRetry();
  if (sub === 'unconfigured') {
    if (user.isAdmin) toast('⚠️ Укажи CONFIG.CHANNEL.ID — подписка не проверяется', '⚠️');
  } else if (sub === 'error') {
    // Не удалось проверить (нет связи с API / бот не админ канала): кейс не блокируем
    console.warn('Проверка подписки не удалась:', lastSubError);
    if (user.isAdmin) toast('⚠️ Подписка не проверена: ' + (lastSubError || 'ошибка'), '⚠️');
  } else if (sub !== true) {
    caseOpening[type] = false;
    showSubOverlay(type, sub);
    return;
  }

  // Платный кейс: списываем монеты атомарно (баланс не уходит в минус)
  let coinsCharged = 0;
  if (paid) {
    let ok = false;
    try {
      const res = await db.ref('users/' + user.id + '/balance').transaction(cur => (cur || 0) >= price ? cur - price : undefined);
      ok = res.committed;
    } catch (e) { ok = false; }
    if (!ok) { caseOpening[type] = false; toast('❌ Не хватает монет для покупки кейса', '❌'); updateCaseTimers(); return; }
    coinsCharged = price;
    try { await db.ref('users/' + user.id + '/balanceHistory').push({ type: 'case_buy', amount: -price, caseType: type, date: Date.now() }); } catch (_) {}
  }

  // Списываем бонусное открытие
  if (useBonus) {
    let ok = false;
    try {
      const res = await db.ref('users/' + user.id + '/bonusCases/' + type).transaction(cur => (cur || 0) > 0 ? cur - 1 : undefined);
      ok = res.committed;
    } catch (e) { ok = false; }
    if (!ok) { caseOpening[type] = false; toast('❌ Не удалось использовать бонусный кейс', '❌'); updateCaseTimers(); return; }
  }

  const btn = document.getElementById(`btn-${type}`);
  if (btn) { btn.disabled = true; btn.textContent = '🎁 Открываем...'; }
  const buyBtn = document.getElementById(`buy-${type}`);
  if (buyBtn) buyBtn.disabled = true;
  const items = isCoupon ? CASE_COUPON_ITEMS : CASE_COIN_ITEMS;
  const winnerIndex = pickWeighted(items);
  const winner = items[winnerIndex];
  const strip = document.getElementById(`strip-${type}`);
  if (!strip) {
    caseOpening[type] = false;
    if (coinsCharged > 0) { try { await db.ref('users/' + user.id + '/balance').transaction(cur => (cur || 0) + coinsCharged); } catch (_) {} }
    return;
  }
  const WIN_POS = 45;
  const itemWidth = 110;
  const wrapWidth = strip.parentElement.clientWidth;
  const centerOffset = wrapWidth / 2 - itemWidth / 2;
  const resultPrev = document.getElementById(`result-${type}`);
  if (resultPrev) resultPrev.innerHTML = '';
  // Новая случайная лента при каждом открытии: все призы вперемешку
  strip.style.transition = 'none';
  strip.style.transform = 'translateX(0)';
  strip.innerHTML = buildStrip(items, isCoupon ? '%' : '', winnerIndex, WIN_POS);
  void strip.offsetWidth;
  const jitter = (Math.random() - 0.5) * 60;
  const targetX = -(WIN_POS * itemWidth - centerOffset) + jitter;
  strip.style.transition = 'transform 5s cubic-bezier(0.15, 0.85, 0.25, 1)';
  strip.style.transform = `translateX(${targetX}px)`;
  const prevLast = caseLastOpen[type];
  if (!user.isAdmin && !useBonus && !paid) {
    caseLastOpen[type] = Date.now();
    localStorage.setItem(`sww_case_${type}_last`, String(caseLastOpen[type]));
  }
  setTimeout(async () => {
    caseOpening[type] = false;
    try {
    const resultEl = document.getElementById(`result-${type}`);
    const btnEl = document.getElementById(`btn-${type}`);
    if (btnEl) { btnEl.disabled = false; }
    updateCaseTimers();
    if (isCoupon) {
      if (winner.discount > 0) {
        const code = 'CASE-' + Math.random().toString(36).slice(2, 6).toUpperCase();
        await db.ref('promos/' + code).set({
          discount: winner.discount, used: false, created: Date.now(),
          type: 'case', userId: user.id, userName: user.firstName, uses: 0, maxUses: 1,
          expiresAt: Date.now() + CONFIG.CASES.PROMO_TTL_MS
        });
        if (resultEl) resultEl.innerHTML = `
          <div style="color:var(--warning);font-size:14px;">🎉 Ваш купон</div>
          <div style="font-size:26px;font-weight:900;color:var(--warning);margin:8px 0;">${winner.discount}% скидка</div>
          <div style="font-size:12px;color:var(--text-dim);">Код: <b style="color:var(--accent);font-family:monospace;">${code}</b></div>
          <div style="font-size:11px;color:var(--text-dim);margin-top:4px;">🔥 Сгорит через 30 дней</div>
        `;
      } else {
        if (resultEl) resultEl.innerHTML = `<div style="color:#ff6b6b;font-size:15px;">😔 Пусто</div>`;
      }
    } else {
      if (winner.amount > 0) {
        const balRef = db.ref('users/' + user.id + '/balance');
        await balRef.transaction(cur => (cur || 0) + winner.amount);
        await db.ref('users/' + user.id + '/balanceHistory').push({
          type: 'case', amount: winner.amount, date: Date.now()
        });
        if (resultEl) resultEl.innerHTML = `
          <div style="color:var(--gold);font-size:14px;">🎉 Вы выиграли</div>
          <div style="font-size:26px;font-weight:900;color:var(--gold);margin:8px 0;">+${winner.amount} SWWCOIN</div>
        `;
      } else {
        if (resultEl) resultEl.innerHTML = `<div style="color:#ff6b6b;font-size:15px;">😔 Пусто</div>`;
      }
    }
    } catch (e) {
      // Приз не выдался: возвращаем попытку
      console.error('Ошибка выдачи приза:', e);
      if (coinsCharged > 0) {
        try {
          await db.ref('users/' + user.id + '/balance').transaction(cur => (cur || 0) + coinsCharged);
          await db.ref('users/' + user.id + '/balanceHistory').push({ type: 'refund', amount: coinsCharged, caseType: type, date: Date.now() });
        } catch (e2) {}
      }
      else if (useBonus) { try { await db.ref('users/' + user.id + '/bonusCases/' + type).transaction(cur => (cur || 0) + 1); } catch (e2) {} }
      else if (!user.isAdmin) { caseLastOpen[type] = prevLast; localStorage.setItem(`sww_case_${type}_last`, String(prevLast)); }
      toast('❌ Не удалось выдать приз, попробуйте ещё раз', '❌');
      updateCaseTimers();
    }
  }, 5200);
}

/* =========================================================
   ПРОФИЛЬ
   ========================================================= */
function renderProfile() {
  const stats = getUserStats();
  const activeOrders = userOrders.filter(o => o.status === 'pending').length;
  const avatar = user.photoUrl
    ? `<img src="${user.photoUrl}" onerror="this.style.display='none';this.parentElement.textContent='${(user.firstName || '?')[0].toUpperCase()}'"/>`
    : (user.firstName || '?')[0].toUpperCase();

  document.getElementById('app').innerHTML = `
    <div class="profile-header">
      <div class="profile-user">
        <div class="profile-avatar">${avatar}</div>
        <div class="profile-info">
          <h2>${user.firstName}${user.username ? ' · @' + user.username : ''}</h2>
          <div class="profile-id" onclick="copyText('${user.shortId}')">🆔 ${user.shortId}</div>
          <div class="profile-role ${user.isAdmin ? 'admin' : ''}">
            ${user.isAdmin ? '👑 АДМИНИСТРАТОР' : '🛍 ПОКУПАТЕЛЬ'}
          </div>
        </div>
      </div>
      <div class="stats-grid">
        <div class="stat-card"><div class="stat-val">${stats.totalOrders}</div><div class="stat-label">Заказов</div></div>
        <div class="stat-card"><div class="stat-val">${stats.totalSum.toLocaleString('ru-RU')} ₽</div><div class="stat-label">На сумму</div></div>
        <div class="stat-card"><div class="stat-val">${stats.maxOrder.toLocaleString('ru-RU')} ₽</div><div class="stat-label">Макс.</div></div>
      </div>
    </div>

    <div class="balance-card">
      <div class="left">
        <div class="coin-big">₴</div>
        <div>
          <div class="val">${(user.balance || 0).toLocaleString('ru-RU')}</div>
          <div class="lbl">SWWCOIN · 1 = 1 ₽</div>
        </div>
      </div>
      <button class="btn btn-gold btn-sm" onclick="navigate('cases')">Кейсы</button>
    </div>

    ${adventCardHtml()}

    <section class="section">
      <div class="section-title">📞 Контакты для заказов</div>
      <div style="display:flex;justify-content:space-between;align-items:center;background:var(--card);border:1px solid var(--border);border-radius:16px;padding:14px;margin-bottom:8px;cursor:pointer;" onclick="openContactEditor()">
        <div style="display:flex;align-items:center;gap:12px;">
          <div style="width:40px;height:40px;border-radius:12px;background:var(--bg-2);display:flex;align-items:center;justify-content:center;color:var(--accent);">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
          </div>
          <div>
            <div style="font-size:14px;font-weight:600;">Телефон</div>
            <div style="font-size:12px;color:var(--text-dim);">${user.phone || 'Не указан'}</div>
          </div>
        </div>
        <span style="font-size:12px;color:var(--accent);font-weight:600;">${user.phone ? 'Изм.' : '+'}</span>
      </div>
    </section>

    ${appliedDiscount ? `
      <div class="promo-welcomed">
        <span class="icon">${appliedDiscount.locked ? '🎉' : '💎'}</span>
        <div class="info">
          <div class="title">Скидка ${appliedDiscount.discount}%${appliedDiscount.locked ? ' (новичок)' : ''}</div>
          <div class="text">Применится в заказе</div>
        </div>
      </div>
    ` : ''}

    <section class="section">
      <div class="section-title">🎟 Промокод</div>
      <div style="display:flex;gap:8px;align-items:stretch;">
        <input type="text" id="redeemInput" placeholder="Введите промокод" autocapitalize="characters" autocomplete="off"
               style="flex:1;min-width:0;padding:12px 14px;border-radius:14px;border:1px solid var(--border);background:var(--card);color:var(--text);font-size:14px;font-family:inherit;"
               onkeydown="if(event.key==='Enter')redeemCode()" />
        <button class="btn btn-primary" style="white-space:nowrap;" onclick="redeemCode()">Активировать</button>
      </div>
      <div id="redeemResult" style="margin-top:10px;font-size:14px;text-align:center;"></div>
    </section>

    <section class="section">
      <div class="section-title">🤝 Реферальная программа</div>
      <div class="referral-card">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
          <span style="font-size:26px;">🎁</span>
          <div>
            <div style="font-size:15px;font-weight:700;">Приглашай друзей</div>
            <div style="font-size:12px;color:var(--text-dim);">
              +${CONFIG.REFERRAL.REFERRER_REWARD}% за каждые ${CONFIG.REFERRAL.MIN_REFERRAL_SUM}₽ (мин. ${CONFIG.REFERRAL.MIN_REFERRAL_ORDERS} заказа)
            </div>
          </div>
        </div>
        <div class="referral-link">${getReferralLink() || 'Недоступно'}</div>
        <button class="btn btn-primary btn-block" onclick="copyReferralLink()">📋 Скопировать</button>
        <button class="btn btn-ghost btn-block" style="margin-top:8px;" onclick="shareReferral()">📤 Поделиться</button>
        <div id="referralStats" style="margin-top:10px;"></div>
      </div>
    </section>

    <div class="menu-list">
      <button class="menu-item" onclick="openOverlay('ordersOverlay');renderMyOrders()">
        <div class="menu-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/></svg></div>
        <div class="menu-text"><div class="title">Мои заказы</div><div class="sub">${stats.totalOrders}${activeOrders > 0 ? ` · ${activeOrders} в обработке` : ''}</div></div>
        <span class="menu-arrow">›</span>
      </button>

      <button class="menu-item" onclick="openOverlay('promosOverlay');renderMyPromos()">
        <div class="menu-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-6"/><path d="M2 12h20M12 2v20"/></svg></div>
        <div class="menu-text"><div class="title">Мои скидки</div><div class="sub">${appliedDiscount ? `${appliedDiscount.discount}%` : 'Нет'}</div></div>
        <span class="menu-arrow">›</span>
      </button>

      <button class="menu-item" onclick="openCart()">
        <div class="menu-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg></div>
        <div class="menu-text"><div class="title">Корзина</div><div class="sub">${cart.reduce((s, c) => s + (c.qty || 1), 0)}</div></div>
        ${cart.length ? `<span class="menu-badge">${cart.reduce((s, c) => s + (c.qty || 1), 0)}</span>` : ''}
        <span class="menu-arrow">›</span>
      </button>

      <button class="menu-item" onclick="openSupport()">
        <div class="menu-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></div>
        <div class="menu-text"><div class="title">Поддержка</div><div class="sub">${CONFIG.SUPPORT_USERNAME}</div></div>
        <span class="menu-arrow">›</span>
      </button>

      <button class="menu-item" onclick="toggleTheme()">
        <div class="menu-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg></div>
        <div class="menu-text"><div class="title">Тема</div><div class="sub">Светлая / Тёмная</div></div>
        <span class="menu-arrow">›</span>
      </button>

      ${user.isAdmin ? `
        <button class="menu-item admin-only" onclick="openOverlay('adminOverlay');renderAdmin()">
          <div class="menu-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/><path d="M2 12l3-3 3 3-3 3zM19 12l3-3-3-3-3 3zM12 2l3 3-3 3-3-3zM12 22l3-3-3-3-3 3z"/></svg></div>
          <div class="menu-text"><div class="title">Админ-панель</div><div class="sub">Управление</div></div>
          <span class="menu-arrow">›</span>
        </button>
      ` : (window.Telegram?.WebApp?.initDataUnsafe?.user?.id === ADMIN_TELEGRAM_ID ? `
        <button class="menu-item" onclick="tryLoginAsAdmin()">
          <div class="menu-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></div>
          <div class="menu-text"><div class="title">Войти как админ</div><div class="sub">Только для владельца</div></div>
          <span class="menu-arrow">›</span>
        </button>
      ` : '')}
    </div>
    <p style="text-align:center;font-size:11px;color:var(--text-dim);margin-top:24px;">SWWSHOP © ${new Date().getFullYear()}</p>
  `;

  getUserReferralStats().then(st => {
    const el = document.getElementById('referralStats');
    if (!el) return;
    el.innerHTML = `
      <div class="ref-stats-grid">
        <div class="ref-stat"><div class="val" style="color:var(--accent);">${st.totalReferrals}</div><div class="lbl">Приглашено</div></div>
        <div class="ref-stat"><div class="val" style="color:var(--warning);">${st.activeReferrals}</div><div class="lbl">Активных</div></div>
        <div class="ref-stat"><div class="val" style="color:var(--success);">${st.totalSum.toLocaleString('ru-RU')} ₽</div><div class="lbl">Оборот</div></div>
      </div>
    `;
  }).catch(() => {});
}

function tryLoginAsAdmin() {
  const tgU = window.Telegram?.WebApp?.initDataUnsafe?.user;
  if (!(tgU && tgU.id === ADMIN_TELEGRAM_ID)) { toast('❌ Только для владельца', '❌'); return; }
  if (!confirm('Войти в админ-режим?')) return;
  localStorage.removeItem('sww_admin_logged_out');
  localStorage.setItem('sww_admin', 'true');
  location.reload();
}

/* =========================================================
   МОИ ЗАКАЗЫ
   ========================================================= */
function renderMyOrders() {
  const el = document.getElementById('ordersContent');
  if (!userOrders.length) {
    el.innerHTML = '<div class="empty-state"><div class="icon">📦</div><h3>Заказов пока нет</h3></div>';
    return;
  }
  const sorted = [...userOrders].sort((a, b) => (b.date || 0) - (a.date || 0));
  el.innerHTML = sorted.map(o => {
    const statusMap = {
      pending: { cls: 'status-pending', txt: '⏳ Ожидает' },
      completed: { cls: 'status-completed', txt: '✅ Выполнен' },
      cancelled: { cls: 'status-cancelled', txt: '❌ Отменён' }
    };
    const st = statusMap[o.status] || statusMap.pending;
    return `
      <div class="order-card" onclick="openMyOrderDetail('${o.id}')">
        <div class="order-head">
          <div>
            <div class="order-id">#${o.id}</div>
            <div class="order-date">${new Date(o.date).toLocaleString('ru-RU')}</div>
          </div>
          <span class="order-status ${st.cls}">${st.txt}</span>
        </div>
        <div class="order-items">
          ${(o.items || []).slice(0, 3).map(it => `• ${itemLabelHtml(it, isAdmin)} × ${it.qty || 1}`).join('<br>')}
          ${(o.items || []).length > 3 ? `<br>... ещё ${o.items.length - 3}` : ''}
        </div>
        <div class="order-total">${o.totalPrice || o.total || 0} ₽</div>
        ${o.status === 'pending' ? `
          <button class="btn btn-danger btn-sm" style="margin-top:10px;width:100%;" onclick="event.stopPropagation();userCancelOrder('${o.id}')">❌ Отменить заказ</button>
        ` : ''}
      </div>
    `;
  }).join('');
}

function openMyOrderDetail(orderId) {
  const order = userOrders.find(o => o.id === orderId);
  if (!order) return;
  showOrderDetail(order, false);
}

function showOrderDetail(order, isAdminView) {
  const statusMap = {
    pending: { cls: 'status-pending', txt: '⏳ Ожидает' },
    completed: { cls: 'status-completed', txt: '✅ Выполнен' },
    cancelled: { cls: 'status-cancelled', txt: '❌ Отменён' }
  };
  const st = statusMap[order.status] || statusMap.pending;
  const totalPrice = order.totalPrice || order.total || 0;

  document.getElementById('orderDetailTitle').textContent = `📦 Заказ #${order.id}`;
  document.getElementById('orderDetailContent').innerHTML = `
    <div style="text-align:center;margin-bottom:16px;">
      <span class="order-status ${st.cls}" style="font-size:13px;padding:6px 16px;">${st.txt}</span>
    </div>
    <div class="order-detail-row"><span class="lbl">Дата:</span><span class="val">${new Date(order.date).toLocaleString('ru-RU')}</span></div>
    <div class="order-detail-row"><span class="lbl">Клиент:</span><span class="val">${order.userName || '—'}</span></div>
    <div class="order-detail-row"><span class="lbl">ID:</span><span class="val" style="font-family:monospace;">${order.userShortId || '—'}</span></div>
    <div class="order-detail-row"><span class="lbl">Телефон:</span><span class="val">${order.userPhone || '—'}</span></div>
    <div class="order-detail-row"><span class="lbl">Username:</span><span class="val">${order.userUsername || '—'}</span></div>
    <div class="order-detail-row"><span class="lbl">Оплата:</span><span class="val">${order.payment || '—'}</span></div>
    ${order.comment ? `<div class="order-detail-row"><span class="lbl">Комментарий:</span><span class="val">${order.comment}</span></div>` : ''}
    <div style="margin-top:16px;">
      <div class="section-title" style="font-size:14px;">📋 Товары</div>
      ${(order.items || []).map(it => `<div class="order-detail-row"><span class="lbl">${itemLabelHtml(it, true)}</span><span class="val">× ${it.qty || 1} = ${it.price * (it.qty || 1)} ₽</span></div>`).join('')}
    </div>
    <div style="margin-top:16px;background:var(--bg-2);border-radius:14px;padding:14px;border:1px solid var(--border);">
      <div class="order-detail-row"><span class="lbl">Подытог:</span><span class="val">${order.subtotal} ₽</span></div>
      ${order.coinSpent > 0 ? `<div class="order-detail-row"><span class="lbl">🪙 SWWCOIN:</span><span class="val" style="color:var(--gold);">−${order.coinSpent}</span></div>` : ''}
      ${order.discount > 0 ? `<div class="order-detail-row"><span class="lbl">Купон:</span><span class="val" style="color:var(--warning);">−${order.discount} ₽</span></div>` : ''}
      <div class="order-detail-row" style="border-top:2px solid var(--border);padding-top:12px;margin-top:8px;">
        <span class="lbl" style="font-weight:800;">Итого:</span>
        <span class="val" style="font-size:17px;color:var(--accent);">${totalPrice} ₽</span>
      </div>
    </div>
    ${isAdminView && order.status === 'pending' ? `
      <div style="display:flex;gap:8px;margin-top:16px;">
        <button class="btn btn-success btn-block" onclick="adminCompleteOrder('${order.id}')">✅ Выполнить</button>
        <button class="btn btn-danger btn-block" onclick="adminCancelOrder('${order.id}')">❌ Отменить</button>
      </div>
    ` : ''}
    ${isAdminView && order.userId ? `<button class="btn btn-primary btn-block" style="margin-top:10px;" onclick="adminMsgUser('${order.userId}')">✉️ Написать клиенту (через бота)</button>` : ''}
  `;
  openOverlay('orderDetailOverlay');
}

function renderMyPromos() {
  const el = document.getElementById('promosContent');
  const uid = getUserId();
  const mine = Object.entries(promos).filter(([_, p]) => p.userId === uid);
  if (!mine.length) {
    el.innerHTML = '<div class="empty-state"><div class="icon">🎫</div><h3>Скидок пока нет</h3></div>';
    return;
  }
  el.innerHTML = mine.map(([code, p]) => {
    const exp = !p.used && promoExpired(p);
    const st = p.used ? ['status-cancelled', 'Использована'] : exp ? ['status-cancelled', 'Сгорела'] : ['status-completed', 'Активна'];
    const left = !p.used && p.expiresAt ? promoLeftText(p) : '';
    return `
    <div class="order-card" style="cursor:default;${exp ? 'opacity:.55;' : ''}">
      <div class="order-head">
        <div>
          <div style="font-size:15px;font-weight:800;color:var(--warning);">${p.discount}% скидка</div>
          <div style="font-size:11px;font-family:monospace;color:var(--accent);margin-top:4px;">${code}</div>
          ${left ? `<div style="font-size:11px;color:var(--text-dim);margin-top:4px;">🔥 ${left}</div>` : ''}
        </div>
        <span class="order-status ${st[0]}">${st[1]}</span>
      </div>
    </div>`;
  }).join('');
}

function openContactEditor() {
  document.getElementById('contactEditorContent').innerHTML = `
    <div class="field"><label>Номер телефона</label><input type="tel" id="editPhone" value="${user.phone || ''}" /></div>
    <div class="field"><label>Username в Telegram</label><input type="text" id="editContactUsername" value="${user.contactUsername || ''}" /></div>
    <button class="btn btn-primary btn-block" onclick="saveContacts()">💾 Сохранить</button>
  `;
  openOverlay('contactEditorOverlay');
}

async function saveContacts() {
  const phone = document.getElementById('editPhone').value.trim();
  const contactUsername = document.getElementById('editContactUsername').value.trim();
  user.phone = phone;
  user.contactUsername = contactUsername;
  await db.ref('users/' + user.id).update({ phone, contactUsername });
  toast('✅ Сохранено', '✅');
  closeOverlay('contactEditorOverlay');
  renderProfile();
}

function copyReferralLink() {
  const l = getReferralLink();
  if (!l) return;
  navigator.clipboard.writeText(l).then(() => toast('📋 Скопировано!', '📋'));
}

function shareReferral() {
  const l = getReferralLink();
  if (!l) return;
  const text = `🎁 Заходи в SWWSHOP! Скидка ${CONFIG.REFERRAL.NEW_USER_DISCOUNT}% на первый заказ:\n${l}`;
  const tg = window.Telegram?.WebApp;
  if (tg?.openTelegramLink) tg.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(l)}&text=${encodeURIComponent(text)}`);
  else window.open(`https://t.me/share/url?url=${encodeURIComponent(l)}&text=${encodeURIComponent(text)}`, '_blank');
}

/* =========================================================
   PDF ВЫПИСКИ — ТОЛЬКО СКАЧИВАНИЕ
   (с поддержкой кириллицы через встроенный шрифт Roboto)
   ========================================================= */

let pdfFontsLoaded = false;

function arrayBufferToBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function loadPdfFonts() {
  if (pdfFontsLoaded) return;
  try {
    const regularUrl = 'https://cdnjs.cloudflare.com/ajax/libs/pdfmake/0.2.7/fonts/Roboto/Roboto-Regular.ttf';
    const boldUrl = 'https://cdnjs.cloudflare.com/ajax/libs/pdfmake/0.2.7/fonts/Roboto/Roboto-Medium.ttf';

    const [regResp, boldResp] = await Promise.all([
      fetch(regularUrl),
      fetch(boldUrl)
    ]);
    const regBuf = await regResp.arrayBuffer();
    const boldBuf = await boldResp.arrayBuffer();

    const regBase64 = arrayBufferToBase64(regBuf);
    const boldBase64 = arrayBufferToBase64(boldBuf);

    const tempDoc = new window.jspdf.jsPDF();
    tempDoc.addFileToVFS('Roboto-Regular.ttf', regBase64);
    tempDoc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal');
    tempDoc.addFileToVFS('Roboto-Bold.ttf', boldBase64);
    tempDoc.addFont('Roboto-Bold.ttf', 'Roboto', 'bold');

    window.__pdfFonts = {
      regular: regBase64,
      bold: boldBase64
    };
    pdfFontsLoaded = true;
  } catch (e) {
    console.warn('Не удалось загрузить шрифты для PDF, используется fallback:', e);
    pdfFontsLoaded = true;
  }
}

function registerPdfFonts(doc) {
  if (!window.__pdfFonts) return false;
  try {
    doc.addFileToVFS('Roboto-Regular.ttf', window.__pdfFonts.regular);
    doc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal');
    doc.addFileToVFS('Roboto-Bold.ttf', window.__pdfFonts.bold);
    doc.addFont('Roboto-Bold.ttf', 'Roboto', 'bold');
    doc.setFont('Roboto', 'normal');
    return true;
  } catch (e) {
    console.warn('Ошибка регистрации шрифта:', e);
    return false;
  }
}

function filterOrdersByPeriod(period) {
  const now = new Date();
  if (period === 'month') {
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    return orders.filter(o => {
      const isCompleted = o.status === 'completed';
      const date = o.completedAt || o.date || 0;
      return isCompleted && date >= monthStart;
    });
  }
  return orders.filter(o => o.status === 'completed');
}

async function downloadPDFStatement(period) {
  try {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      toast('❌ PDF-библиотека не загружена', '❌');
      return;
    }

    toast('⏳ Формирую PDF...', '📄');

    await loadPdfFonts();

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const hasCustomFont = registerPdfFonts(doc);
    const FONT = hasCustomFont ? 'Roboto' : 'helvetica';

    const filtered = filterOrdersByPeriod(period);
    const now = new Date();

    const title = period === 'month'
      ? `Отчёт за ${now.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })}`
      : 'Отчёт за всё время';

    doc.setFont(FONT, 'bold');
    doc.setFontSize(18);
    doc.setTextColor(30, 30, 30);
    doc.text('SWWSHOP — ' + title, 14, 15);

    doc.setFont(FONT, 'normal');
    doc.setFontSize(10);
    doc.setTextColor(120, 120, 120);
    doc.text('Сформировано: ' + new Date().toLocaleString('ru-RU'), 14, 22);

    const totalRevenue = filtered.reduce((s, o) => s + (o.totalPrice || o.total || 0), 0);
    const totalItems = filtered.reduce((s, o) => s + (o.items || []).reduce((a, it) => a + (it.qty || 1), 0), 0);
    const totalDiscount = filtered.reduce((s, o) => s + (o.discount || 0), 0);
    const totalCoins = filtered.reduce((s, o) => s + (o.coinSpent || 0), 0);
    const totalCashback = filtered.reduce((s, o) => s + (o.cashbackEarned || 0), 0);

    const rows = filtered.map((o, i) => {
      const itemsText = (o.items || []).map(it => `${itemLabel(it, true)} x${it.qty || 1}`).join('; ');
      return [
        (i + 1).toString(),
        '#' + (o.id || ''),
        new Date(o.completedAt || o.date).toLocaleString('ru-RU', {
          day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit'
        }),
        o.userName || '—',
        o.userShortId || '—',
        (o.userPhone || o.userContact || '—').substring(0, 30),
        itemsText.substring(0, 80) + (itemsText.length > 80 ? '...' : ''),
        (o.subtotal || 0) + ' RUB',
        (o.discount || 0) > 0 ? '-' + o.discount + ' RUB' : '—',
        (o.coinSpent || 0) > 0 ? '-' + o.coinSpent + ' RUB' : '—',
        (o.totalPrice || o.total || 0) + ' RUB',
        (o.cashbackEarned || 0) > 0 ? '+' + o.cashbackEarned : '—'
      ];
    });

    const head = [[
      '№', 'Заказ', 'Дата', 'Клиент', 'Short ID', 'Контакт',
      'Товары', 'Подытог', 'Скидка', 'Монеты', 'Итого', 'Кешбэк'
    ]];

    doc.autoTable({
      head,
      body: rows.length ? rows : [['—', '—', '—', '—', '—', '—', 'Нет заказов за период', '—', '—', '—', '—', '—']],
      startY: 28,
      styles: {
        font: FONT,
        fontSize: 7,
        cellPadding: 1.5,
        overflow: 'linebreak',
        textColor: [30, 30, 30]
      },
      headStyles: {
        font: FONT,
        fontStyle: 'bold',
        fillColor: [0, 212, 255],
        textColor: [255, 255, 255],
        fontSize: 7
      },
      alternateRowStyles: { fillColor: [245, 247, 250] },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center' },
        1: { cellWidth: 20 },
        2: { cellWidth: 22 },
        3: { cellWidth: 25 },
        4: { cellWidth: 22 },
        5: { cellWidth: 28 },
        6: { cellWidth: 45 },
        7: { cellWidth: 18, halign: 'right' },
        8: { cellWidth: 16, halign: 'right' },
        9: { cellWidth: 18, halign: 'right' },
        10: { cellWidth: 20, halign: 'right', fontStyle: 'bold' },
        11: { cellWidth: 16, halign: 'right' }
      },
      didParseCell: function(data) {
        if (hasCustomFont) {
          data.cell.styles.font = FONT;
        }
      }
    });

    const finalY = (doc.lastAutoTable?.finalY || 28) + 8;

    doc.setFont(FONT, 'bold');
    doc.setFontSize(11);
    doc.setTextColor(30, 30, 30);
    doc.text('ИТОГО:', 14, finalY);

    doc.setFont(FONT, 'normal');
    doc.setFontSize(10);
    doc.setTextColor(80, 80, 80);
    doc.text(`Заказов: ${filtered.length}`, 14, finalY + 6);
    doc.text(`Товаров продано: ${totalItems} шт`, 14, finalY + 11);
    doc.text(`Общая сумма скидок: ${totalDiscount} RUB`, 14, finalY + 16);
    doc.text(`Списано монетами: ${totalCoins}`, 14, finalY + 21);
    doc.text(`Начислено кешбэка: ${totalCashback}`, 14, finalY + 26);

    doc.setFont(FONT, 'bold');
    doc.setFontSize(13);
    doc.setTextColor(6, 165, 90);
    doc.text(`ВЫРУЧКА: ${totalRevenue.toLocaleString('ru-RU')} RUB`, 14, finalY + 34);

    const pageHeight = doc.internal.pageSize.getHeight();
    doc.setFont(FONT, 'normal');
    doc.setFontSize(8);
    doc.setTextColor(150, 150, 150);
    doc.text('SWWSHOP (c) ' + new Date().getFullYear(), 14, pageHeight - 5);

    const blob = doc.output('blob');
    const filename = period === 'month'
      ? `SWWSHOP_отчёт_${now.getFullYear()}_${String(now.getMonth() + 1).padStart(2, '0')}.pdf`
      : `SWWSHOP_отчёт_всё_время_${now.getFullYear()}.pdf`;

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    toast('✅ PDF сохранён: ' + filename, '📄');
  } catch (e) {
    console.error('PDF error:', e);
    toast('❌ Ошибка: ' + e.message, '❌');
  }
}

/* =========================================================
   АДМИН-ПАНЕЛЬ
   ========================================================= */
function renderAdmin() {
  const el = document.getElementById('adminContent');
  const all = orders.length ? orders : [];
  const revenue = all.filter(o => o.status === 'completed').reduce((s, o) => s + (o.totalPrice || o.total || 0), 0);
  const pending = all.filter(o => o.status === 'pending').length;
  const usersCount = BASE_USERS_COUNT + Object.keys(users).length;

  el.innerHTML = `
    <div class="admin-stats">
      <div class="admin-stat"><div class="val">${all.length}</div><div class="lbl">Заказов</div></div>
      <div class="admin-stat"><div class="val">${pending}</div><div class="lbl">Ожидают</div></div>
      <div class="admin-stat"><div class="val">${revenue.toLocaleString('ru-RU')} ₽</div><div class="lbl">Выручка</div></div>
      <div class="admin-stat"><div class="val">${usersCount}</div><div class="lbl">Юзеров</div></div>
    </div>

    <div class="section-title" style="margin-top:20px;">📊 Выписки в PDF</div>
    <div class="menu-list" style="margin-bottom:12px;">
      <button class="menu-item admin-only" onclick="downloadPDFStatement('month')">
        <div class="menu-icon" style="color:var(--accent);">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
            <polyline points="14 2 14 8 20 8"/>
            <line x1="9" y1="15" x2="15" y2="15"/>
            <line x1="9" y1="19" x2="15" y2="19"/>
          </svg>
        </div>
        <div class="menu-text">
          <div class="title">📥 Скачать за месяц</div>
          <div class="sub">PDF-выписка за текущий месяц</div>
        </div>
        <span class="menu-arrow">›</span>
      </button>

      <button class="menu-item admin-only" onclick="downloadPDFStatement('all')">
        <div class="menu-icon" style="color:var(--success);">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="7 10 12 15 17 10"/>
            <line x1="12" y1="15" x2="12" y2="3"/>
          </svg>
        </div>
        <div class="menu-text">
          <div class="title">📥 Скачать за всё время</div>
          <div class="sub">PDF-выписка за весь период</div>
        </div>
        <span class="menu-arrow">›</span>
      </button>
    </div>

    <div class="menu-list">
      <button class="menu-item admin-only" onclick="openOverlay('allOrdersOverlay');renderAllOrders()">
        <div class="menu-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/></svg></div>
        <div class="menu-text"><div class="title">Все заказы</div><div class="sub">${all.length} · ${pending} ожидают</div></div>
        <span class="menu-arrow">›</span>
      </button>

      <button class="menu-item admin-only" onclick="openOverlay('usersOverlay');renderUsers()">
        <div class="menu-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg></div>
        <div class="menu-text"><div class="title">Пользователи</div><div class="sub">${usersCount}</div></div>
        <span class="menu-arrow">›</span>
      </button>

      <button class="menu-item admin-only" onclick="openOverlay('consoleOverlay');renderConsole()">
        <div class="menu-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></div>
        <div class="menu-text"><div class="title">Консоль</div><div class="sub">Рассылка</div></div>
        <span class="menu-arrow">›</span>
      </button>

      <button class="menu-item admin-only" onclick="openOverlay('activityOverlay');renderActivity()">
        <div class="menu-icon" style="font-size:20px;">📊</div>
        <div class="menu-text"><div class="title">Активность</div><div class="sub">Кто что смотрел и сколько сидел</div></div>
        <span class="menu-arrow">›</span>
      </button>

      <button class="menu-item admin-only" onclick="openAdventAdmin()">
        <div class="menu-icon" style="font-size:20px;">🎄</div>
        <div class="menu-text"><div class="title">Адвент-календарь</div><div class="sub">Создать и запустить</div></div>
        <span class="menu-arrow">›</span>
      </button>
    </div>

    <div class="section-title" style="margin-top:20px;">🪙 Кешбек по умолчанию</div>
    <div class="field">
      <label>Кешбек для товаров, где не задан вручную (%)</label>
      <input type="number" id="globalCashback" value="${CONFIG.DEFAULT_CASHBACK}" min="0" max="100" />
    </div>
    <button class="admin-action-btn btn-gold" onclick="adminSaveGlobalCashback()">💾 Сохранить</button>

    <div class="section-title" style="margin-top:20px;">🪙 Лимит оплаты монетами</div>
    <div class="field">
      <label>Максимум % от заказа, который можно оплатить монетами</label>
      <input type="number" id="maxCoinPercent" value="${CONFIG.MAX_COIN_PERCENT}" min="0" max="100" />
    </div>
    <button class="admin-action-btn btn-gold" onclick="adminSaveMaxCoinPercent()">💾 Сохранить</button>

    <div class="section-title" style="margin-top:20px;">🆔 Изменить Short ID</div>
    <div class="field">
      <label>Пользователь</label>
      <select id="shortIdUserSelect">
        <option value="">-- Выберите --</option>
        ${Object.values(users).map(u => `<option value="${u.id}">${u.firstName || 'Без имени'} (${u.shortId || u.id})</option>`).join('')}
      </select>
    </div>
    <div class="field">
      <label>Новый Short ID</label>
      <input type="text" id="newShortIdValue" placeholder="SWW-XXXX-XXXX" />
    </div>
    <button class="admin-action-btn btn-purple" onclick="adminUpdateShortId()">🆔 Обновить</button>

    <div class="section-title" style="margin-top:20px;">🎁 Выдать скидку по ID</div>
    <div class="field">
      <label>Short ID</label>
      <input type="text" id="promoShortId" placeholder="SWW-XXXX-XXXX" />
    </div>
    <div class="field">
      <label>Скидка (%)</label>
      <input type="number" id="promoShortDiscount" value="10" />
    </div>
    <button class="admin-action-btn btn-green" onclick="adminGivePromoByShortId()">🎁 Выдать</button>

    <div class="section-title" style="margin-top:20px;">🪙 Выдать монеты</div>
    <div class="field">
      <label>Short ID</label>
      <input type="text" id="coinShortId" placeholder="SWW-XXXX-XXXX" />
    </div>
    <div class="field">
      <label>Сумма (+ / −)</label>
      <input type="number" id="coinAmount" placeholder="100" />
    </div>
    <button class="admin-action-btn btn-gold" onclick="adminGiveCoinsByShortId()">🪙 Выдать</button>

    <div class="section-title" style="margin-top:20px;">💰 Баланс (User ID)</div>
    <div class="field">
      <label>User ID</label>
      <input type="text" id="balanceUserId" placeholder="tg_123456789" />
    </div>
    <div class="field">
      <label>Сумма (+ / −)</label>
      <input type="number" id="balanceAmount" placeholder="100" />
    </div>
    <button class="admin-action-btn btn-gold" onclick="adminAdjustBalance()">💰 Изменить</button>

    <div class="section-title" style="margin-top:20px;">🎟 Промокоды (для профиля)</div>
    <div class="field">
      <label>Код (пусто = случайный)</label>
      <input type="text" id="rcCode" placeholder="например SUMMER или пусто" />
    </div>
    <div class="field">
      <label>Тип награды</label>
      <select id="rcType">
        <option value="coins">🪙 Монеты</option>
        <option value="discount">💎 Скидка %</option>
        <option value="case_coupon">🎫 Кейс со скидками</option>
        <option value="case_coin">🪙 Кейс с монетами</option>
      </select>
    </div>
    <div class="field">
      <label>Значение (монет / % скидки / кол-во кейсов)</label>
      <input type="number" id="rcValue" value="50" min="1" />
    </div>
    <div class="field">
      <label>Лимит активаций (сколько человек)</label>
      <input type="number" id="rcMax" value="10" min="1" />
    </div>
    <div class="field">
      <label>Сколько случайных кодов создать (до 50)</label>
      <input type="number" id="rcCount" value="1" min="1" max="50" />
    </div>
    <button class="admin-action-btn btn-gold" onclick="adminCreateRedeemCodes()">🎲 Создать промокод</button>
    <div id="rcCreated"></div>
    <div id="rcList" style="margin-top:10px;"></div>
    <button class="admin-action-btn btn-purple" onclick="adminRenderRedeemList()">🔄 Обновить список</button>

    <div class="section-title" style="margin-top:20px;">📋 Все скидки</div>
    <div id="allPromosList"></div>
    <button class="admin-action-btn btn-purple" onclick="renderAllPromosAdmin()">🔄 Обновить</button>

    <div class="section-title" style="margin-top:20px;">⚡ X2 кешбек</div>
    <button class="admin-action-btn ${cashbackX2 ? 'btn-red' : 'btn-green'}" onclick="adminToggleX2()">${cashbackX2 ? '⏹ Выключить X2 кешбек (сейчас ВКЛ)' : '⚡ Включить X2 кешбек (сейчас выкл)'}</button>
    <div style="font-size:11px;color:var(--text-dim);margin-top:6px;">Удваивает кешбек во всех новых заказах у всех клиентов, пока включено. У клиентов сверху появится плашка.</div>

    <div class="section-title" style="margin-top:20px;">🎨 Тема</div>
    <button class="admin-action-btn btn-cyan" onclick="toggleWinter()">❄️ Зимняя тема</button>

    <div class="section-title" style="margin-top:20px;color:var(--danger);">Опасная зона</div>
    <button class="admin-action-btn btn-red" onclick="adminLogout()">🚪 Выйти из админки</button>
  `;
  renderAllPromosAdmin();
  adminRenderRedeemList();
}

async function adminToggleX2() {
  if (!user || !user.isAdmin) return;
  const on = !cashbackX2;
  try {
    await db.ref('meta/settings/cashbackX2').set(on);
    toast(on ? '⚡ X2 кешбек включён для всех' : '⏹ X2 кешбек выключен', '⚡');
  } catch (e) {
    toast('❌ Нет прав: войдите админом в «Консоли» и проверьте правила Firebase', '❌');
  }
}

async function adminSaveGlobalCashback() {
  const val = parseInt(document.getElementById('globalCashback').value);
  if (isNaN(val) || val < 0 || val > 100) { toast('❌ 0-100', '❌'); return; }
  await db.ref('meta/settings/cashback').set(val);
  CONFIG.DEFAULT_CASHBACK = val;
  toast('✅ Кешбек: ' + val + '%', '🪙');
  renderAdmin();
}

async function adminSaveMaxCoinPercent() {
  const val = parseInt(document.getElementById('maxCoinPercent').value);
  if (isNaN(val) || val < 0 || val > 100) { toast('❌ 0-100', '❌'); return; }
  await db.ref('meta/settings/maxCoinPercent').set(val);
  CONFIG.MAX_COIN_PERCENT = val;
  toast('✅ Лимит монет: ' + val + '%', '🪙');
  renderAdmin();
}

async function adminUpdateShortId() {
  const uid = document.getElementById('shortIdUserSelect').value;
  const newId = document.getElementById('newShortIdValue').value.trim().toUpperCase();
  if (!uid || !newId) { toast('❌ Заполни поля', '❌'); return; }
  if (!/^[A-Z0-9\-]+$/.test(newId)) { toast('❌ Только A-Z, 0-9 и дефис', '❌'); return; }
  await db.ref('users/' + uid + '/shortId').set(newId);
  toast('🆔 ID обновлён: ' + newId, '🆔');
  document.getElementById('newShortIdValue').value = '';
}

async function adminGivePromoByShortId() {
  const shortId = document.getElementById('promoShortId').value.trim().toUpperCase();
  const discount = parseInt(document.getElementById('promoShortDiscount').value) || 10;
  if (!shortId) { toast('❌ Введите ID', '❌'); return; }
  const found = Object.values(users).find(u => u.shortId === shortId);
  if (!found) { toast('❌ Не найден', '❌'); return; }
  const code = 'GIFT-' + Math.random().toString(36).slice(2, 6).toUpperCase();
  await db.ref('promos/' + code).set({
    discount, used: false, created: Date.now(),
    type: 'gift', userId: found.id, userName: found.firstName, uses: 0, maxUses: 1
  });
  toast(`🎁 ${discount}% → ${found.firstName}`, '🎁');
  document.getElementById('promoShortId').value = '';
}

async function adminGiveCoinsByShortId() {
  const shortId = document.getElementById('coinShortId').value.trim().toUpperCase();
  const amount = parseInt(document.getElementById('coinAmount').value);
  if (!shortId || isNaN(amount)) { toast('❌ Заполни поля', '❌'); return; }
  const found = Object.values(users).find(u => u.shortId === shortId);
  if (!found) { toast('❌ Не найден', '❌'); return; }
  const ref = db.ref('users/' + found.id + '/balance');
  await ref.transaction(cur => Math.max(0, (cur || 0) + amount));
  await db.ref('users/' + found.id + '/balanceHistory').push({
    type: 'admin_adjust', amount, date: Date.now(), by: user.id
  });
  toast(`🪙 ${amount > 0 ? '+' : ''}${amount}`, '🪙');
  document.getElementById('coinShortId').value = '';
  document.getElementById('coinAmount').value = '';
}

async function adminAdjustBalance() {
  const uid = document.getElementById('balanceUserId').value.trim();
  const amount = parseInt(document.getElementById('balanceAmount').value);
  if (!uid || isNaN(amount)) { toast('❌ Заполни поля', '❌'); return; }
  const ref = db.ref('users/' + uid + '/balance');
  await ref.transaction(cur => Math.max(0, (cur || 0) + amount));
  await db.ref('users/' + uid + '/balanceHistory').push({
    type: 'admin_adjust', amount, date: Date.now(), by: user.id
  });
  toast(`💰 ${amount > 0 ? '+' : ''}${amount}`, '💰');
  document.getElementById('balanceUserId').value = '';
  document.getElementById('balanceAmount').value = '';
}

const expandedOrders = new Set();
function toggleOrderExpand(id) {
  if (expandedOrders.has(id)) expandedOrders.delete(id); else expandedOrders.add(id);
  renderAllOrders();
}

function renderAllOrders() {
  const el = document.getElementById('allOrdersContent');
  if (!orders.length) { el.innerHTML = '<div class="empty-state"><div class="icon">📦</div><h3>Заказов нет</h3></div>'; return; }
  const sorted = [...orders].sort((a, b) => (b.date || 0) - (a.date || 0));
  const row = (l, v) => `<div class="order-detail-row"><span class="lbl">${l}</span><span class="val">${v}</span></div>`;
  el.innerHTML = sorted.map(o => {
    const s = { pending: {c:'status-pending',t:'⏳'}, completed: {c:'status-completed',t:'✅'}, cancelled: {c:'status-cancelled',t:'❌'} }[o.status] || {c:'status-pending',t:'⏳'};
    const totalPrice = o.totalPrice || o.total || 0;
    const open = expandedOrders.has(o.id);
    const items = o.items || [];
    const details = open ? `
      <div style="margin-top:12px;border-top:1px solid var(--border);padding-top:10px;" onclick="event.stopPropagation()">
        ${row('Телефон:', o.userPhone || '—')}
        ${row('Username:', o.userUsername || '—')}
        ${row('Оплата:', o.payment || '—')}
        ${o.comment ? row('Комментарий:', o.comment) : ''}
        <div style="margin:10px 0 4px;font-size:13px;font-weight:700;">📋 Товары</div>
        ${items.map(it => row(itemLabelHtml(it, true), `× ${it.qty || 1} = ${it.price * (it.qty || 1)} ₽`)).join('')}
        ${o.subtotal != null ? row('Подытог:', o.subtotal + ' ₽') : ''}
        ${o.discount > 0 ? row('Купон:', '−' + o.discount + ' ₽') : ''}
        ${o.coinSpent > 0 ? row('SWWCOIN:', '−' + o.coinSpent + ' ₽') : ''}
      </div>` : '';
    const actions = o.status === 'pending' ? `
      <div style="display:flex;gap:8px;margin-top:12px;" onclick="event.stopPropagation()">
        <button class="btn btn-success btn-block" onclick="adminCompleteOrder('${o.id}')">✅ Выполнить</button>
        <button class="btn btn-danger btn-block" onclick="adminCancelOrder('${o.id}')">❌ Отменить</button>
      </div>` : '';
    const write = open && o.userId ? `<button class="btn btn-primary btn-block" style="margin-top:8px;" onclick="event.stopPropagation();adminMsgUser('${o.userId}')">✉️ Написать клиенту</button>` : '';
    return `
      <div class="order-card" data-order-id="${o.id}" onclick="toggleOrderExpand('${o.id}')">
        <div class="order-head">
          <div>
            <div class="order-id">#${o.id}</div>
            <div class="order-date">${new Date(o.date).toLocaleString('ru-RU')}</div>
            <div style="font-size:11px;color:var(--text-dim);margin-top:4px;">👤 ${o.userName} · ${o.userShortId || ''}</div>
          </div>
          <span class="order-status ${s.c}">${s.t}</span>
        </div>
        <div class="order-total">${totalPrice} ₽ <span style="font-size:12px;opacity:.6;font-weight:500;">· ${items.length} поз. ${open ? '▲' : '▼'}</span></div>
        ${details}${actions}${write}
      </div>`;
  }).join('');
}

async function adminCompleteOrder(orderId) {
  if (!user.isAdmin) return;
  if (!confirm('Подтвердить заказ #' + orderId + '?')) return;
  const snap = await db.ref('orders/' + orderId).once('value');
  const order = snap.val();
  if (!order) { toast('❌ Не найден', '❌'); return; }
  await db.ref('orders/' + orderId).update({ status: 'completed', completedAt: Date.now() });
  { const lo = orders.find(x => x.id === orderId); if (lo) lo.status = 'completed'; }
  const cb = order.cashbackEarned || Math.round((order.totalPrice || 0) * CONFIG.DEFAULT_CASHBACK / 100);
  if (cb > 0 && order.userId) {
    const ref = db.ref('users/' + order.userId + '/balance');
    await ref.transaction(cur => (cur || 0) + cb);
    await db.ref('users/' + order.userId + '/balanceHistory').push({
      type: 'cashback', amount: cb, orderId, date: Date.now()
    });
  }
  if (order.userId) {
    const us = await db.ref('users/' + order.userId + '/referredBy').once('value');
    if (us.val()) await checkReferralRewards(us.val());
  }
  toast(`✅ Выполнен · +${cb} SWWCOIN`, '✅');
  closeOverlay('orderDetailOverlay');
  renderAllOrders();
  if (order.telegramId && BOT_TOKEN && !BOT_TOKEN.startsWith('__')) {
    fetch(`${tgBase()}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: order.telegramId, text: `✅ Заказ #${orderId} выполнен!\n🪙 +${cb} SWWCOIN` })
    }).catch(() => {});
  }
}

async function adminCancelOrder(orderId) {
  if (!user.isAdmin) return;
  if (!confirm('Отменить заказ #' + orderId + '?')) return;
  const snap = await db.ref('orders/' + orderId).once('value');
  const order = snap.val();
  if (!order) return;
  for (const it of (order.items || [])) {
    const q = it.qty || 1;
    if (it.type === 'flavor') {
      const ref = db.ref(`assortment/${it.category}/${it.lineIndex}/flavors/${it.flavorIndex}/quantity`);
      await ref.transaction(cur => (cur || 0) + q);
    } else {
      const ref = db.ref(`assortment/${it.category}/${it.index}/quantity`);
      await ref.transaction(cur => (cur || 0) + q);
    }
  }
  if (order.coinSpent > 0 && order.userId) {
    const ref = db.ref('users/' + order.userId + '/balance');
    await ref.transaction(cur => (cur || 0) + order.coinSpent);
    await db.ref('users/' + order.userId + '/balanceHistory').push({
      type: 'refund', amount: order.coinSpent, orderId, date: Date.now()
    });
  }
  await db.ref('orders/' + orderId).update({ status: 'cancelled', cancelledAt: Date.now() });
  { const lo = orders.find(x => x.id === orderId); if (lo) lo.status = 'cancelled'; }
  toast('❌ Отменён', '❌');
  closeOverlay('orderDetailOverlay');
  renderAllOrders();
}

function renderUsers() {
  const el = document.getElementById('usersContent');
  const list = Object.values(users);
  if (!list.length) { el.innerHTML = '<div class="empty-state"><div class="icon">👥</div><h3>Нет пользователей</h3></div>'; return; }
  el.innerHTML = list.sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0)).map(u => `
    <div class="order-card" style="cursor:pointer;" onclick="openUserEditor('${u.id}')">
      <div style="font-weight:700;font-size:14px;">${u.firstName || 'Юзер'} ${u.isAdmin ? '👑' : ''}</div>
      <div style="font-size:11px;color:var(--text-dim);margin-top:2px;">${u.username ? '@' + u.username : ''} · ${u.shortId || u.id}</div>
      <div style="font-size:11px;color:var(--gold);margin-top:4px;">🪙 ${u.balance || 0} SWWCOIN</div>
    </div>
  `).join('');
}

function openUserEditor(uid) {
  const u = users[uid];
  if (!u) return;
  document.getElementById('editUserContent').innerHTML = `
    <div style="text-align:center;margin-bottom:16px;">
      <div style="font-size:16px;font-weight:700;">${u.firstName || 'Юзер'} ${u.username ? '@' + u.username : ''}</div>
      <div style="font-size:11px;color:var(--text-dim);margin-top:4px;font-family:monospace;">${uid}</div>
    </div>
    <div class="field"><label>Short ID</label><input type="text" id="euShortId" value="${u.shortId || ''}" /></div>
    <div class="field"><label>Баланс SWWCOIN</label><input type="number" id="euBalance" value="${u.balance || 0}" /></div>
    <button class="btn btn-primary btn-block" onclick="saveUserEditor('${uid}')">💾 Сохранить</button>
    <button class="btn btn-gold btn-block" style="margin-top:8px;" onclick="quickGivePromo('${uid}')">🎁 Выдать скидку 10%</button>
    <button class="btn btn-warning btn-block" style="margin-top:8px;" onclick="quickGiveCoins('${uid}', 100)">🪙 Выдать 100 монет</button>
  `;
  openOverlay('editUserOverlay');
}

async function saveUserEditor(uid) {
  const newShortId = document.getElementById('euShortId').value.trim().toUpperCase();
  const newBalance = parseInt(document.getElementById('euBalance').value) || 0;
  if (!newShortId || !/^[A-Z0-9\-]+$/.test(newShortId)) { toast('❌ Неверный ID', '❌'); return; }
  await db.ref('users/' + uid).update({ shortId: newShortId, balance: newBalance });
  toast('✅ Сохранено', '✅');
  closeOverlay('editUserOverlay');
  renderUsers();
}

async function quickGivePromo(uid) {
  const code = 'GIFT-' + Math.random().toString(36).slice(2, 6).toUpperCase();
  await db.ref('promos/' + code).set({
    discount: 10, used: false, created: Date.now(),
    type: 'gift', userId: uid, uses: 0, maxUses: 1
  });
  toast('🎁 Скидка 10% выдана', '🎁');
  closeOverlay('editUserOverlay');
}

async function quickGiveCoins(uid, amount) {
  const ref = db.ref('users/' + uid + '/balance');
  await ref.transaction(cur => (cur || 0) + amount);
  await db.ref('users/' + uid + '/balanceHistory').push({
    type: 'admin_adjust', amount, date: Date.now(), by: user.id
  });
  toast(`🪙 +${amount}`, '🪙');
  closeOverlay('editUserOverlay');
}

/* =========================================================
   КОНСОЛЬ АДМИНА: вход через Firebase Auth + рассылка с форматированием
   Токен бота лежит в БД (secrets/botToken) и читается ТОЛЬКО админом после входа.
   ========================================================= */
let adminBotToken = null;
function tgBase() { return TG_PROXY || `https://api.telegram.org/bot${adminBotToken}`; }
function updateBotFlag() { BOT_TOKEN = TG_PROXY ? 'proxy' : (adminBotToken ? 'admin' : '__no_proxy__'); }
const bcSleep = ms => new Promise(r => setTimeout(r, ms));

const fbAuth = (firebase.auth ? firebase.auth() : null);
if (fbAuth) {
  fbAuth.onAuthStateChanged(async u => {
    adminBotToken = null;
    if (u) {
      try {
        const s = await db.ref('secrets/botToken').once('value');
        if (typeof s.val() === 'string' && s.val()) adminBotToken = s.val();
      } catch (_) { /* нет прав — значит это не админ */ }
    }
    updateBotFlag();
    if (document.getElementById('bcAuth')) renderConsole();
  });
}

async function adminFbLogin() {
  const email = document.getElementById('bcEmail').value.trim();
  const pass = document.getElementById('bcPass').value;
  if (!email || !pass) { toast('❌ Введите email и пароль', '❌'); return; }
  try { await fbAuth.signInWithEmailAndPassword(email, pass); toast('✅ Вход выполнен', '🔐'); }
  catch (e) { toast('❌ ' + (e.code || 'ошибка входа'), '❌'); }
}
async function adminFbLogout() { try { await fbAuth.signOut(); } catch (_) {} toast('👋 Вышли', '🔐'); }

async function adminSaveBotToken() {
  const t = document.getElementById('bcTokenInput').value.trim();
  if (!/^\d{6,}:[A-Za-z0-9_-]{30,}$/.test(t)) { toast('❌ Неверный формат токена', '❌'); return; }
  try {
    await db.ref('secrets/botToken').set(t);
    adminBotToken = t; updateBotFlag();
    toast('✅ Токен сохранён в БД', '🔐'); renderConsole();
  } catch (e) { toast('❌ Нет прав записи (правила Firebase)', '❌'); }
}

function ensureBcStyles() {
  if (document.getElementById('bcStyles')) return;
  const st = document.createElement('style'); st.id = 'bcStyles';
  st.textContent = `
    .bc-toolbar{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}
    .bc-toolbar button{min-width:38px;height:36px;padding:0 10px;border-radius:10px;border:1px solid var(--border);background:var(--card);color:var(--text,inherit);font-size:14px;cursor:pointer}
    .bc-editor{min-height:140px;max-height:320px;overflow:auto;padding:12px;border-radius:12px;border:1px solid var(--border);background:var(--card);color:var(--text,inherit);font-size:15px;line-height:1.45;outline:none;white-space:pre-wrap;word-break:break-word}
    .bc-editor:focus{border-color:var(--accent)}
    .bc-editor blockquote{margin:4px 0;padding:2px 0 2px 10px;border-left:3px solid var(--accent)}
    .bc-editor .tg-spoiler{background:rgba(128,128,128,.4);border-radius:4px}
    .bc-editor code{font-family:monospace;background:rgba(128,128,128,.25);padding:0 4px;border-radius:4px}
    .bc-editor a{color:var(--accent);text-decoration:underline}
    .bc-photo-row{display:flex;align-items:center;gap:10px;margin-bottom:8px;flex-wrap:wrap}
    .bc-photo-btn{height:36px;padding:0 14px;border-radius:10px;border:1px dashed var(--accent);background:transparent;color:var(--accent);font-size:13px;font-weight:700;cursor:pointer;font-family:inherit}
    .bc-photo-prev{position:relative;margin-bottom:8px;border-radius:14px;overflow:hidden;border:1px solid var(--border);background:var(--bg-2)}
    .bc-photo-prev img{display:block;width:100%;max-height:260px;object-fit:contain}
    .bc-photo-prev button{position:absolute;top:8px;right:8px;width:30px;height:30px;border-radius:50%;border:none;background:rgba(0,0,0,.65);color:#fff;font-size:14px;cursor:pointer}`;
  document.head.appendChild(st);
}

function renderConsole() {
  ensureBcStyles();
  const ready = !!(TG_PROXY || adminBotToken);
  const signedIn = !!(fbAuth && fbAuth.currentUser);
  let authHtml;
  if (ready) {
    authHtml = `<div style="font-size:13px;color:var(--success,#06ffa5);margin-bottom:12px;">✅ Бот подключён${TG_PROXY ? ' (прокси)' : ' (токен из БД)'}
      ${signedIn ? `<a href="#" onclick="adminFbLogout();return false;" style="margin-left:10px;color:var(--text-dim);">выйти</a>` : ''}</div>`;
  } else if (!signedIn) {
    authHtml = `<div style="margin-bottom:14px;"><div style="font-size:13px;font-weight:700;margin-bottom:8px;">🔐 Вход админа (Firebase)</div>
      <div class="field"><input type="email" id="bcEmail" placeholder="email" autocomplete="username" /></div>
      <div class="field"><input type="password" id="bcPass" placeholder="пароль" autocomplete="current-password" /></div>
      <button class="admin-action-btn btn-purple" onclick="adminFbLogin()">🔐 Войти</button></div>`;
  } else {
    authHtml = `<div style="margin-bottom:14px;"><div style="font-size:13px;font-weight:700;margin-bottom:8px;">🔑 Токена в БД нет или нет прав на чтение</div>
      <div class="field"><input type="password" id="bcTokenInput" placeholder="Вставьте токен бота (один раз)" /></div>
      <button class="admin-action-btn btn-purple" onclick="adminSaveBotToken()">💾 Сохранить токен в БД</button>
      <a href="#" onclick="adminFbLogout();return false;" style="font-size:12px;color:var(--text-dim);">выйти</a></div>`;
  }

  document.getElementById('consoleContent').innerHTML = `
    <div id="bcAuth">${authHtml}</div>
    <div class="field">
      <label>Кому</label>
      <select id="consoleUser" class="field">
        <option value="__all__">📢 Всем пользователям</option>
        ${Object.values(users).filter(u => u.telegramId).map(u => `<option value="${u.id}">${u.firstName} (${u.shortId || u.id})</option>`).join('')}
      </select>
    </div>
    <div class="bc-toolbar">
      <button type="button" onmousedown="event.preventDefault();bcCmd('bold')"><b>B</b></button>
      <button type="button" onmousedown="event.preventDefault();bcCmd('italic')"><i>I</i></button>
      <button type="button" onmousedown="event.preventDefault();bcCmd('underline')"><u>U</u></button>
      <button type="button" onmousedown="event.preventDefault();bcCmd('strikeThrough')"><s>S</s></button>
      <button type="button" onmousedown="event.preventDefault();bcCmd('quote')">❝</button>
      <button type="button" onmousedown="event.preventDefault();bcCmd('spoiler')">👁</button>
      <button type="button" onmousedown="event.preventDefault();bcCmd('code')">&lt;/&gt;</button>
      <button type="button" onmousedown="event.preventDefault();bcCmd('link')">🔗</button>
      <button type="button" onmousedown="event.preventDefault();bcCmd('clear')">✖︎</button>
    </div>
    <div class="bc-photo-row">
      <button type="button" class="bc-photo-btn" onclick="document.getElementById('bcPhotoInput').click()">📷 Добавить фото</button>
      <input type="file" id="bcPhotoInput" accept="image/*" style="display:none" onchange="bcPickPhoto(this.files && this.files[0]);this.value=''" />
      <span style="font-size:11px;color:var(--text-dim);">можно и вставить из буфера</span>
    </div>
    <div id="bcPhotoPrev"></div>
    <div id="bcEditor" class="bc-editor" contenteditable="true" data-placeholder="Текст сообщения (или подпись к фото)..."></div>
    <div style="font-size:11px;color:var(--text-dim);margin:6px 0 12px;">Выделите текст и нажмите кнопку: жирный, курсив, цитата, спойлер, код, ссылка.</div>
    <div id="bcStatus" style="font-size:13px;margin-bottom:10px;"></div>
    <button class="admin-action-btn btn-cyan" onclick="bcSend('test')">🧪 Тест мне</button>
    <button class="admin-action-btn btn-orange" onclick="bcSend('send')">📢 Отправить</button>
  `;
  const ed = document.getElementById('bcEditor');
  bcRenderPhoto();
  ed.addEventListener('paste', e => {          // вставляем только чистый текст, без чужих стилей
    const files = Array.from((e.clipboardData && e.clipboardData.files) || []).filter(f => /^image\//.test(f.type));
    if (files.length) { e.preventDefault(); bcPickPhoto(files[0]); return; }
    e.preventDefault();
    const t = (e.clipboardData || window.clipboardData).getData('text/plain');
    document.execCommand('insertText', false, t);
  });
}

function bcCmd(cmd) {
  const ed = document.getElementById('bcEditor'); if (!ed) return;
  ed.focus();
  try { document.execCommand('styleWithCSS', false, false); } catch (_) {}
  if (cmd === 'link') {
    const url = prompt('Ссылка (https://...)');
    if (url && url.trim()) document.execCommand('createLink', false, url.trim());
  } else if (cmd === 'quote') bcWrap('blockquote');
  else if (cmd === 'spoiler') bcWrap('span', 'tg-spoiler');
  else if (cmd === 'code') bcWrap('code');
  else if (cmd === 'clear') { document.execCommand('removeFormat'); document.execCommand('unlink'); bcUnwrap(); }
  else document.execCommand(cmd);
}
function bcWrap(tag, cls) {
  const ed = document.getElementById('bcEditor'), sel = window.getSelection();
  if (!sel.rangeCount || sel.isCollapsed || !ed.contains(sel.getRangeAt(0).commonAncestorContainer)) { toast('Сначала выделите текст', 'ℹ️'); return; }
  const r = sel.getRangeAt(0), el = document.createElement(tag);
  if (cls) el.className = cls;
  el.appendChild(r.extractContents()); r.insertNode(el);
  sel.removeAllRanges(); const nr = document.createRange(); nr.selectNodeContents(el); sel.addRange(nr);
}
function bcUnwrap() {
  const ed = document.getElementById('bcEditor'), sel = window.getSelection();
  if (!sel.rangeCount) return;
  ed.querySelectorAll('blockquote, code, span.tg-spoiler').forEach(el => {
    if (sel.containsNode(el, true)) { while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el); el.remove(); }
  });
}

// HTML редактора -> HTML, который понимает Telegram (parse_mode: 'HTML')
function bcToTelegramHtml(root) {
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const wrap = (tag, inner) => inner.trim() ? `<${tag}>${inner}</${tag}>` : inner;
  const walk = node => {
    let out = '';
    node.childNodes.forEach(n => {
      if (n.nodeType === 3) { out += esc(n.nodeValue.replace(/\u00a0/g, ' ')); return; }
      if (n.nodeType !== 1) return;
      const t = n.tagName.toLowerCase();
      if (t === 'br') { out += '\n'; return; }
      if (t === 'code' || t === 'pre') { out += wrap('code', esc(n.textContent)); return; }
      const inner = walk(n);
      if (t === 'b' || t === 'strong') out += wrap('b', inner);
      else if (t === 'i' || t === 'em') out += wrap('i', inner);
      else if (t === 'u' || t === 'ins') out += wrap('u', inner);
      else if (t === 's' || t === 'strike' || t === 'del') out += wrap('s', inner);
      else if (t === 'a') {
        const h = n.getAttribute('href') || '';
        out += /^(https?:\/\/|tg:\/\/|mailto:)/i.test(h) && inner.trim()
          ? `<a href="${esc(h).replace(/"/g, '&quot;')}">${inner}</a>` : inner;
      }
      else if (t === 'span') out += n.classList.contains('tg-spoiler') ? wrap('tg-spoiler', inner) : inner;
      else if (t === 'blockquote') out += (out && !out.endsWith('\n') ? '\n' : '') + wrap('blockquote', inner.trim()) + '\n';
      else if (t === 'div' || t === 'p') out += (out && !out.endsWith('\n') ? '\n' : '') + inner;
      else out += inner;
    });
    return out;
  };
  return walk(root).replace(/\n{3,}/g, '\n\n').trim();
}

/* ---------- Фото в рассылке ---------- */
let bcPhoto = null;   // { blob, url }

// Сжимаем до 1600px JPEG, чтобы Telegram принял как обычное фото (а не файл)
function bcCompressImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const max = 1600, k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * k));
      c.height = Math.max(1, Math.round(img.height * k));
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => b ? resolve(b) : reject(new Error('toBlob')), 'image/jpeg', 0.88);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('img')); };
    img.src = url;
  });
}

async function bcPickPhoto(file) {
  if (!file) return;
  if (!/^image\//.test(file.type)) { toast('❌ Нужна картинка', '❌'); return; }
  try {
    const blob = await bcCompressImage(file);
    if (bcPhoto) URL.revokeObjectURL(bcPhoto.url);
    bcPhoto = { blob, url: URL.createObjectURL(blob) };
    bcRenderPhoto();
  } catch (_) { toast('❌ Не удалось прочитать фото', '❌'); }
}

function bcRemovePhoto() {
  if (bcPhoto) URL.revokeObjectURL(bcPhoto.url);
  bcPhoto = null;
  bcRenderPhoto();
}

function bcRenderPhoto() {
  const box = document.getElementById('bcPhotoPrev');
  if (!box) return;
  box.innerHTML = bcPhoto ? `
    <div class="bc-photo-prev">
      <img src="${bcPhoto.url}" alt="" />
      <button type="button" onclick="bcRemovePhoto()" aria-label="Убрать фото">✕</button>
    </div>` : '';
}

// photo: Blob (первая загрузка) или строка file_id (повторная отправка без перезагрузки)
async function tgSendPhoto(chatId, photo, captionHtml) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let j;
    try {
      let r;
      if (typeof photo === 'string') {
        r = await fetch(`${tgBase()}/sendPhoto`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, photo, ...(captionHtml ? { caption: captionHtml, parse_mode: 'HTML' } : {}) })
        });
      } else {
        const fd = new FormData();
        fd.append('chat_id', String(chatId));
        fd.append('photo', photo, 'photo.jpg');
        if (captionHtml) { fd.append('caption', captionHtml); fd.append('parse_mode', 'HTML'); }
        r = await fetch(`${tgBase()}/sendPhoto`, { method: 'POST', body: fd });
      }
      j = await r.json();
    } catch (_) { return { ok: false, desc: 'нет связи с Telegram' }; }
    if (j.ok) {
      const arr = (j.result && j.result.photo) || [];
      return { ok: true, fileId: arr.length ? arr[arr.length - 1].file_id : null };
    }
    if (j.error_code === 429 && attempt === 0) { await bcSleep(((j.parameters && j.parameters.retry_after) || 1) * 1000); continue; }
    return { ok: false, code: j.error_code, desc: j.description };
  }
  return { ok: false };
}

// Отправка одному получателю: текст, фото или фото + подпись
async function bcDeliver(chatId, html, plainLen) {
  if (!bcPhoto) return tgSendHtml(chatId, html);
  const capOk = plainLen <= 1024;
  const r = await tgSendPhoto(chatId, bcPhoto.fileId || bcPhoto.blob, capOk ? html : '');
  if (r.ok && r.fileId) bcPhoto.fileId = r.fileId;
  if (r.ok && !capOk && html) return tgSendHtml(chatId, html);   // длинный текст — отдельным сообщением
  return r;
}

async function tgSendHtml(chatId, html) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let j;
    try {
      const r = await fetch(`${tgBase()}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text: html, parse_mode: 'HTML' })
      });
      j = await r.json();
    } catch (_) { return { ok: false, desc: 'нет связи с Telegram' }; }
    if (j.ok) return { ok: true };
    if (j.error_code === 429 && attempt === 0) { await bcSleep(((j.parameters && j.parameters.retry_after) || 1) * 1000); continue; }
    return { ok: false, code: j.error_code, desc: j.description };
  }
  return { ok: false };
}

let bcSending = false;
async function bcSend(mode) {
  if (bcSending) return;
  if (!TG_PROXY && !adminBotToken) { toast('🔐 Сначала войдите как админ', '🔐'); return; }
  const editor = document.getElementById('bcEditor');
  const html = bcToTelegramHtml(editor);
  if (!html && !bcPhoto) { toast('❌ Пустое сообщение', '❌'); return; }
  const plainLen = (editor.textContent || '').trim().length;
  const status = document.getElementById('bcStatus');

  if (mode === 'test') {
    status.textContent = '⏳ Отправляем тест…';
    const r = await bcDeliver(ADMIN_TELEGRAM_ID, html, plainLen);
    status.textContent = r.ok ? '✅ Тест отправлен вам в бота' : '❌ ' + (r.desc || 'ошибка');
    return;
  }

  const target = document.getElementById('consoleUser').value;
  let ids;
  if (target === '__all__') {
    ids = [...new Set(Object.values(users).map(u => u && u.telegramId).filter(Boolean).map(String))];
  } else {
    ids = users[target] && users[target].telegramId ? [String(users[target].telegramId)] : [];
  }
  if (!ids.length) { toast('❌ Нет получателей', '❌'); return; }
  if (!confirm(`Отправить ${ids.length} получателям?`)) return;

  bcSending = true;
  let sent = 0, blocked = 0, failed = 0, lastErr = '';
  for (let i = 0; i < ids.length; i++) {
    const r = await bcDeliver(ids[i], html, plainLen);
    if (r.ok) sent++;
    else if (r.code === 403) blocked++;
    else { failed++; lastErr = r.desc || lastErr; }
    status.textContent = `⏳ ${i + 1}/${ids.length}…`;
    await bcSleep(45);
  }
  bcSending = false;
  if (bcPhoto) delete bcPhoto.fileId;
  status.textContent = `✅ Готово. Доставлено: ${sent}, заблокировали бота: ${blocked}, ошибок: ${failed}` + (lastErr ? ` (${lastErr})` : '');
}


/* =========================================================
   ПРОМОКОДЫ (отдельная система: redeemCodes)
   ========================================================= */
function sanitizeCode(raw) {
  return String(raw || '').trim().toUpperCase().replace(/[.#$\[\]\/\s]/g, '');
}

function randomCodeStr() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let r = '';
  for (let i = 0; i < 6; i++) r += chars[Math.floor(Math.random() * chars.length)];
  return 'SWW-' + r;
}

function redeemLabel(type, value) {
  if (type === 'coins') return `🪙 +${value} монет`;
  if (type === 'discount') return `💎 скидка ${value}%`;
  if (type === 'case_coupon') return `🎫 кейс со скидками ×${value}`;
  if (type === 'case_coin') return `🪙 кейс с монетами ×${value}`;
  return String(type);
}

function setRedeemResult(html) {
  const el = document.getElementById('redeemResult');
  if (el) el.innerHTML = html;
}

let redeemBusy = false;

async function redeemCode() {
  if (redeemBusy) return;
  const input = document.getElementById('redeemInput');
  const code = sanitizeCode(input ? input.value : '');
  if (!code) { toast('Введите промокод', '❌'); return; }
  redeemBusy = true;
  try {
    const ref = db.ref('redeemCodes/' + code);
    const snap = await ref.once('value');
    if (!snap.exists()) {
      setRedeemResult('<div style="color:#ff6b6b;">❌ Такого промокода не существует</div>');
      return;
    }
    let d = snap.val();
    if (d.usedBy && d.usedBy[user.id]) {
      setRedeemResult('<div style="color:var(--warning);">⚠️ Вы уже активировали этот промокод</div>');
      return;
    }
    if ((d.uses || 0) >= (d.maxUses || 0)) {
      setRedeemResult('<div style="color:#ff6b6b;">❌ Лимит данного промокода исчерпан</div>');
      return;
    }

    // Занимаем активацию атомарно
    const res = await ref.transaction(cur => {
      if (cur === null) return cur;
      if ((cur.uses || 0) >= (cur.maxUses || 0)) return;
      if (cur.usedBy && cur.usedBy[user.id]) return;
      cur.uses = (cur.uses || 0) + 1;
      if (!cur.usedBy) cur.usedBy = {};
      cur.usedBy[user.id] = Date.now();
      return cur;
    });
    if (!res.committed) {
      const again = (await ref.once('value')).val();
      if (!again) setRedeemResult('<div style="color:#ff6b6b;">❌ Такого промокода не существует</div>');
      else if (again.usedBy && again.usedBy[user.id]) setRedeemResult('<div style="color:var(--warning);">⚠️ Вы уже активировали этот промокод</div>');
      else setRedeemResult('<div style="color:#ff6b6b;">❌ Лимит данного промокода исчерпан</div>');
      return;
    }
    d = res.snapshot.val();

    // Награда
    const v = d.value || 0;
    let msg = '';
    if (d.type === 'coins') {
      await db.ref('users/' + user.id + '/balance').transaction(cur => (cur || 0) + v);
      await db.ref('users/' + user.id + '/balanceHistory').push({ type: 'promocode', amount: v, code, date: Date.now() });
      msg = `<div style="font-size:22px;font-weight:900;color:var(--gold);">+${v} SWWCOIN</div>`;
    } else if (d.type === 'discount') {
      const pc = 'PC-' + Math.random().toString(36).slice(2, 7).toUpperCase();
      await db.ref('promos/' + pc).set({
        discount: v, used: false, created: Date.now(), type: 'promocode',
        userId: user.id, userName: user.firstName, uses: 0, maxUses: 1
      });
      msg = `<div style="font-size:22px;font-weight:900;color:var(--warning);">Скидка ${v}%</div><div style="font-size:12px;color:var(--text-dim);margin-top:4px;">Код скидки: <b style="color:var(--accent);font-family:monospace;">${pc}</b></div>`;
    } else if (d.type === 'case_coupon' || d.type === 'case_coin') {
      const k = d.type === 'case_coupon' ? 'coupon' : 'coin';
      await db.ref('users/' + user.id + '/bonusCases/' + k).transaction(cur => (cur || 0) + v);
      msg = `<div style="font-size:18px;font-weight:800;color:var(--accent);">🎁 Бонусный кейс ×${v}</div><div style="font-size:12px;color:var(--text-dim);margin-top:4px;">Откройте его во вкладке «Кейсы»</div>`;
    }
    setRedeemResult(`<div style="color:#06ffa5;font-weight:700;margin-bottom:4px;">✅ Промокод активирован</div>${msg}`);
    toast('✅ Промокод активирован', '🎟');
    if (input) input.value = '';
  } catch (e) {
    console.error('redeemCode', e);
    setRedeemResult('<div style="color:#ff6b6b;">❌ Ошибка, попробуйте ещё раз</div>');
  } finally {
    redeemBusy = false;
  }
}

async function adminCreateRedeemCodes() {
  if (!user.isAdmin) return;
  const g = id => (document.getElementById(id)?.value || '').trim();
  const manual = sanitizeCode(g('rcCode'));
  const type = g('rcType');
  const value = parseInt(g('rcValue'));
  const maxUses = parseInt(g('rcMax'));
  let count = parseInt(g('rcCount')) || 1;

  if (!value || value < 1) { toast('❌ Укажите значение', '❌'); return; }
  if (type === 'discount' && value > 100) { toast('❌ Скидка 1–100%', '❌'); return; }
  if (!maxUses || maxUses < 1) { toast('❌ Укажите лимит активаций', '❌'); return; }

  const created = [];
  try {
    if (manual) {
      const ex = await db.ref('redeemCodes/' + manual).once('value');
      if (ex.exists()) { toast('❌ Такой промокод уже есть', '❌'); return; }
      created.push(manual);
    } else {
      count = Math.max(1, Math.min(count, 50));
      while (created.length < count) {
        let code = '';
        for (let t = 0; t < 8; t++) {
          const cand = randomCodeStr();
          if (created.includes(cand)) continue;
          const ex = await db.ref('redeemCodes/' + cand).once('value');
          if (!ex.exists()) { code = cand; break; }
        }
        if (!code) { toast('❌ Не удалось сгенерировать код', '❌'); break; }
        created.push(code);
      }
    }
    for (const code of created) {
      await db.ref('redeemCodes/' + code).set({
        type, value, maxUses, uses: 0, created: Date.now(), createdBy: user.id
      });
    }
  } catch (e) {
    console.error(e);
    toast('❌ Ошибка создания', '❌');
    return;
  }
  const box = document.getElementById('rcCreated');
  if (box) {
    box.innerHTML = `<div style="background:var(--card);border:1px solid var(--border);border-radius:12px;padding:10px;margin-top:8px;font-size:13px;">
      <div style="font-weight:700;margin-bottom:6px;">✅ Создано: ${created.length}</div>
      ${created.map(c => `<div style="font-family:monospace;color:var(--accent);cursor:pointer;" onclick="copyText('${c}')">${c}</div>`).join('')}
      <div style="font-size:11px;color:var(--text-dim);margin-top:6px;">Нажмите на код, чтобы скопировать</div>
    </div>`;
  }
  toast(`✅ Создано промокодов: ${created.length}`, '🎟');
  adminRenderRedeemList();
}

async function adminRenderRedeemList() {
  const el = document.getElementById('rcList');
  if (!el) return;
  try {
    const snap = await db.ref('redeemCodes').once('value');
    const all = snap.val() || {};
    const rows = Object.entries(all).sort((a, b) => (b[1].created || 0) - (a[1].created || 0)).slice(0, 60);
    if (!rows.length) { el.innerHTML = '<div style="font-size:12px;color:var(--text-dim);">Промокодов пока нет</div>'; return; }
    el.innerHTML = rows.map(([code, d]) => {
      const left = (d.maxUses || 0) - (d.uses || 0);
      return `<div style="display:flex;align-items:center;gap:8px;background:var(--card);border:1px solid var(--border);border-radius:12px;padding:10px;margin-bottom:6px;">
        <div style="flex:1;min-width:0;" onclick="copyText('${code}')">
          <div style="font-family:monospace;font-weight:700;color:var(--accent);">${code}</div>
          <div style="font-size:11px;color:var(--text-dim);">${redeemLabel(d.type, d.value)} · ${d.uses || 0}/${d.maxUses || 0}${left <= 0 ? ' · исчерпан' : ''}</div>
        </div>
        <button class="admin-action-btn btn-red" style="margin:0;padding:6px 10px;width:auto;" onclick="adminDeleteRedeem('${code}')">🗑️</button>
      </div>`;
    }).join('');
  } catch (e) {
    el.innerHTML = '<div style="font-size:12px;color:var(--danger);">Не удалось загрузить</div>';
  }
}

async function adminDeleteRedeem(code) {
  if (!user.isAdmin) return;
  if (!confirm('Удалить промокод ' + code + '?')) return;
  await db.ref('redeemCodes/' + code).remove();
  adminRenderRedeemList();
}

function renderAllPromosAdmin() {
  const el = document.getElementById('allPromosList');
  if (!el) return;
  const list = Object.entries(promos);
  if (!list.length) { el.innerHTML = '<div class="empty-state" style="padding:20px;"><div class="icon">🎫</div><h3>Нет скидок</h3></div>'; return; }
  el.innerHTML = list.sort((a, b) => (b[1].created || 0) - (a[1].created || 0)).map(([code, p]) => {
    const owner = p.userId ? (users[p.userId]?.firstName || p.userId) : 'Для всех';
    return `
      <div class="order-card" style="padding:10px;cursor:default;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <div style="flex:1;min-width:0;">
            <div style="font-weight:700;color:var(--warning);font-size:13px;">${p.discount}% · ${code}</div>
            <div style="font-size:10px;color:var(--text-dim);">${owner} · ${p.used ? '❌' : promoExpired(p) ? '🔥 сгорел' : '✅'}${p.expiresAt && !p.used && !promoExpired(p) ? ' · ' + promoLeftText(p) : ''}</div>
          </div>
          <button class="btn btn-danger btn-sm" onclick="adminDeletePromo('${code}')">✕</button>
        </div>
      </div>
    `;
  }).join('');
}

async function adminDeletePromo(code) {
  if (!confirm(`Удалить ${code}?`)) return;
  await db.ref('promos/' + code).remove();
  toast('🗑️ Удалено', '🗑️');
  renderAllPromosAdmin();
}

function adminLogout() {
  if (!confirm('Выйти из админки?')) return;
  localStorage.setItem('sww_admin_logged_out', 'true');
  localStorage.removeItem('sww_admin');
  closeOverlay('adminOverlay');
  toast('👋 Выход', '👋');
  setTimeout(() => location.reload(), 500);
}

/* =========================================================
   ВХОД ТОЛЬКО ЧЕРЕЗ TELEGRAM + ПРОВЕРКА, ЧТО ЧЕЛОВЕК РАЗРЕШИЛ БОТУ ПИСАТЬ
   ========================================================= */
function showGate(mode) {
  document.getElementById('botGate')?.remove();
  const g = document.createElement('div');
  g.id = 'botGate';
  g.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;background:var(--bg,#0b0b12);color:var(--text,#fff);';
  const botUrl = `https://t.me/${CONFIG.BOT_USERNAME}`;
  g.innerHTML = mode === 'open' ? `
    <div style="max-width:340px;">
      <div style="font-size:56px;margin-bottom:12px;">✈️</div>
      <h2 style="margin-bottom:10px;">Откройте магазин в Telegram</h2>
      <p style="opacity:.7;font-size:14px;margin-bottom:20px;">Вход возможен только через Telegram-бота.</p>
      <a href="${botUrl}" class="btn btn-primary" style="display:inline-block;padding:12px 22px;border-radius:14px;text-decoration:none;">Открыть бота</a>
    </div>` : `
    <div style="max-width:340px;">
      <div style="font-size:56px;margin-bottom:12px;">🤖</div>
      <h2 style="margin-bottom:10px;">Сначала напишите боту</h2>
      <p style="opacity:.7;font-size:14px;margin-bottom:20px;">Нажмите «Открыть бота» → <b>Start</b>, затем закройте и снова откройте магазин. Так мы сможем сообщать вам о заказах.</p>
      <button class="btn btn-primary btn-block" style="margin-bottom:10px;" onclick="gateOpenBot()">Открыть бота</button>
      <button class="btn btn-block" style="background:var(--card);border:1px solid var(--border);color:inherit;" onclick="gateRecheck()">Я написал(а) — проверить</button>
    </div>`;
  document.body.appendChild(g);
  if (window.__stopPreloader) window.__stopPreloader();
}
function gateOpenBot() {
  const url = `https://t.me/${CONFIG.BOT_USERNAME}?start=verify`;
  try { window.Telegram.WebApp.openTelegramLink(url); } catch (_) { window.open(url, '_blank'); }
}
function askWriteAccess() {
  const tg = window.Telegram?.WebApp;
  if (!tg || typeof tg.requestWriteAccess !== 'function') return Promise.resolve(false);
  try { if (tg.isVersionAtLeast && !tg.isVersionAtLeast('6.9')) return Promise.resolve(false); } catch (_) {}
  return new Promise(res => {
    const t = setTimeout(() => res(false), 120000);
    try { tg.requestWriteAccess(ok => { clearTimeout(t); res(!!ok); }); } catch (_) { clearTimeout(t); res(false); }
  });
}
async function gateRecheck() {
  const u = window.Telegram?.WebApp?.initDataUnsafe?.user;
  if (u && (u.allows_write_to_pm || await askWriteAccess())) {
    localStorage.setItem('sww_botready_' + u.id, '1');
    location.reload();
  } else toast('Бот ещё не получил ваше сообщение. Нажмите Start в боте и откройте магазин заново', 'ℹ️');
}
// true — можно пускать на сайт
async function ensureBotChat() {
  const u = window.Telegram?.WebApp?.initDataUnsafe?.user;
  if (!u) { showGate('open'); return false; }
  if (u.id === ADMIN_TELEGRAM_ID) return true;
  if (u.allows_write_to_pm || localStorage.getItem('sww_botready_' + u.id) === '1') {
    localStorage.setItem('sww_botready_' + u.id, '1');
    return true;
  }
  if (await askWriteAccess()) { localStorage.setItem('sww_botready_' + u.id, '1'); return true; }
  showGate('start');
  return false;
}

// Админ: быстро написать клиенту из карточки заказа
function adminMsgUser(uid) {
  closeOverlay('orderDetailOverlay');
  openOverlay('consoleOverlay'); renderConsole();
  const sel = document.getElementById('consoleUser'); if (sel) sel.value = uid;
}

/* =========================================================
   АДВЕНТ-КАЛЕНДАРЬ
   Данные: meta/advent  {id,name,days,startAt,endAt,rewards:[{text,coins}],status:'draft'|'live'|'stopped'}
   Получения: adventClaims/<id>/<uid>/d<день>
   В профиле показывается только пока status === 'live' и не вышло время окончания.
   ========================================================= */
let advent = null, srvOffset = 0, advClaims = {}, advForm = null;
const ADV_MAX_DAYS = 7;
const ADV_TYPES = {
  coins:       { icon: '🪙', name: 'Монеты (SWWCOIN)',  min: 1, max: 100000 },
  discount:    { icon: '💎', name: 'Скидка (%)',        min: 1, max: 100 },
  case_coupon: { icon: '🎟', name: 'Кейс со скидками (открытий)', min: 1, max: 5 },
  case_coin:   { icon: '🎰', name: 'Кейс с монетами (открытий)',  min: 1, max: 5 }
};
const advEsc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nowMs = () => Date.now() + srvOffset;
const advVisible = a => !!(a && a.status === 'live' && a.days > 0 && nowMs() <= a.endAt);
const advDay = a => Math.max(0, Math.min(a.days, Math.floor((nowMs() - a.startAt) / 86400000) + 1));
function fmtDur(ms) {
  if (ms <= 0) return '0 мин';
  const d = Math.floor(ms / 86400000), h = Math.floor(ms % 86400000 / 3600000), m = Math.floor(ms % 3600000 / 60000);
  return d ? `${d} д ${h} ч` : h ? `${h} ч ${m} мин` : `${m} мин`;
}
// Награда дня: {type, value}. Старый формат {text, coins} читается как монеты.
function advRw(rw) {
  rw = rw || {};
  if (!rw.type) return { type: 'coins', value: parseInt(rw.coins) || 0 };
  return { type: ADV_TYPES[rw.type] ? rw.type : 'coins', value: parseInt(rw.value) || 0 };
}
function advLabel(rw) {
  const r = advRw(rw);
  if (r.type === 'discount') return `Скидка ${r.value}%`;
  if (r.type === 'case_coupon') return `Кейс со скидками ×${r.value}`;
  if (r.type === 'case_coin') return `Кейс с монетами ×${r.value}`;
  return `+${r.value} SWWCOIN`;
}
function advShort(rw) {
  const r = advRw(rw);
  if (r.type === 'discount') return `−${r.value}%`;
  if (r.type === 'case_coupon') return `🎟 ×${r.value}`;
  if (r.type === 'case_coin') return `🎰 ×${r.value}`;
  return `+${r.value} 🪙`;
}
const advClamp = (type, v) => { const t = ADV_TYPES[type] || ADV_TYPES.coins; return Math.min(t.max, Math.max(t.min, parseInt(v) || t.min)); };

function listenAdvent() {
  db.ref('.info/serverTimeOffset').on('value', s => { srvOffset = s.val() || 0; });
  db.ref('meta/advent').on('value', s => {
    advent = s.val() || null;
    if (initialized && currentPage === 'profile') render();
    if (document.getElementById('adventUserOverlay')?.classList.contains('open')) renderAdventUser();
  });
}

function adventCardHtml() {
  if (!advVisible(advent)) return '';
  const d = advDay(advent);
  return `<div class="balance-card" style="cursor:pointer;margin-top:12px;" onclick="openAdventUser()">
    <div class="left"><div class="coin-big" style="font-size:26px;">🎄</div>
      <div><div class="val" style="font-size:17px;">${advEsc(advent.name)}</div>
      <div class="lbl">${d ? `День ${d} из ${advent.days}` : 'Скоро старт'} · осталось ${fmtDur(advent.endAt - nowMs())}</div></div></div>
    <button class="btn btn-gold btn-sm">Открыть</button></div>`;
}

async function openAdventUser() {
  if (!advVisible(advent)) return;
  openOverlay('adventUserOverlay');
  document.getElementById('adventUserContent').innerHTML = '<div class="empty-state"><h3>Загрузка…</h3></div>';
  try { advClaims = (await db.ref(`adventClaims/${advent.id}/${user.id}`).once('value')).val() || {}; } catch (_) { advClaims = {}; }
  renderAdventUser();
}

function renderAdventUser() {
  const el = document.getElementById('adventUserContent'); if (!el) return;
  if (!advVisible(advent)) { el.innerHTML = '<div class="empty-state"><div class="icon">🎄</div><h3>Календарь завершён</h3></div>'; return; }
  const a = advent, cur = advDay(a);
  let tiles = '';
  for (let i = 1; i <= a.days; i++) {
    const rw = a.rewards && a.rewards[i - 1];
    const got = !!advClaims['d' + i], open = i <= cur;
    tiles += `<div onclick="${open && !got ? `claimAdventDay(${i})` : `advTileInfo(${i})`}" style="padding:12px 4px;border-radius:14px;text-align:center;cursor:pointer;background:var(--card);border:1px solid ${open && !got ? 'var(--accent)' : 'var(--border)'};opacity:${open || got ? 1 : .55};">
      <div style="font-size:11px;opacity:.7;">День ${i}</div>
      <div style="font-size:24px;margin:4px 0;">${got ? '✅' : open ? '🎁' : '🔒'}</div>
      <div style="font-size:11px;color:var(--gold);min-height:14px;">${advShort(rw)}</div></div>`;
  }
  el.innerHTML = `
    <div style="font-size:13px;opacity:.75;margin-bottom:12px;">Закончится через ${fmtDur(a.endAt - nowMs())} · ${new Date(a.endAt).toLocaleString('ru-RU')}</div>
    ${cur ? `<div style="padding:12px;border-radius:12px;background:var(--card);border:1px solid var(--border);margin-bottom:12px;font-size:14px;">🎁 Сегодня: <b>${advEsc(advLabel(a.rewards && a.rewards[cur - 1]))}</b></div>` : ''}
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;">${tiles}</div>`;
}

function advTileInfo(i) {
  const a = advent, label = advLabel(a.rewards && a.rewards[i - 1]);
  if (advClaims['d' + i]) toast('✅ Получено: ' + label, '🎁');
  else toast(`🔒 Откроется через ${fmtDur(a.startAt + (i - 1) * 86400000 - nowMs())} · ${label}`, '🔒');
}

async function claimAdventDay(d) {
  const a = advent;
  if (!advVisible(a) || d > advDay(a) || d < 1) return;
  const rw = advRw(a.rewards && a.rewards[d - 1]);
  if (!rw.value) return;
  try {
    const res = await db.ref(`adventClaims/${a.id}/${user.id}/d${d}`)
      .transaction(cur => cur ? undefined : { t: nowMs(), type: rw.type, value: rw.value });
    if (!res.committed) { advClaims['d' + d] = true; renderAdventUser(); toast('Уже получено', 'ℹ️'); return; }
    advClaims['d' + d] = true;
    if (rw.type === 'coins') {
      await db.ref('users/' + user.id + '/balance').transaction(c => (c || 0) + rw.value);
      await db.ref('users/' + user.id + '/balanceHistory').push({ type: 'advent', amount: rw.value, day: d, date: Date.now() });
    } else if (rw.type === 'discount') {
      const pc = 'PC-' + Math.random().toString(36).slice(2, 7).toUpperCase();
      await db.ref('promos/' + pc).set({
        discount: rw.value, used: false, created: Date.now(), type: 'advent',
        userId: user.id, userName: user.firstName, uses: 0, maxUses: 1,
        ...(advTtlMs(a) ? { expiresAt: Date.now() + advTtlMs(a) } : {})
      });
    } else {
      const k = rw.type === 'case_coupon' ? 'coupon' : 'coin';
      await db.ref('users/' + user.id + '/bonusCases/' + k).transaction(c => (c || 0) + rw.value);
    }
    toast('🎁 ' + advLabel(rw) + (rw.type === 'discount' && advTtlMs(a) ? ' · сгорит через ' + fmtDur(advTtlMs(a)) : ''), '🎄');
    renderAdventUser();
  } catch (e) { toast('❌ Не удалось получить награду', '❌'); }
}

/* ---------- Админка адвента ---------- */
function advNewForm() {
  const s = Date.now();
  return { id: 'adv_' + s, name: 'Адвент-календарь', days: ADV_MAX_DAYS, startAt: s, endAt: s + ADV_MAX_DAYS * 86400000,
           rewards: Array.from({ length: ADV_MAX_DAYS }, () => ({ type: 'coins', value: 10 })), status: 'draft',
           promoTtlValue: 30, promoTtlUnit: 'd' };
}
// Срок жизни промокодов-скидок из адвента: число + единица (м/ч/д). 0 = не сгорает
const ADV_UNITS = { m: ['минут', 60000], h: ['часов', 3600000], d: ['дней', 86400000] };
function advTtlMs(a) {
  const v = a && a.promoTtlValue != null ? parseInt(a.promoTtlValue) : 30;
  const u = ADV_UNITS[a && a.promoTtlUnit] || ADV_UNITS.d;
  return v > 0 ? v * u[1] : 0;
}
const toLocalInput = ms => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
function openAdventAdmin() {
  if (!user.isAdmin) return;
  advForm = advent ? JSON.parse(JSON.stringify(advent)) : advNewForm();
  if (!Array.isArray(advForm.rewards)) advForm.rewards = Object.values(advForm.rewards || {});
  advForm.days = Math.min(ADV_MAX_DAYS, advForm.days || ADV_MAX_DAYS);
  advForm.rewards = advForm.rewards.map(advRw);
  openOverlay('adventOverlay'); renderAdventAdmin();
}
function advMsg(text, ok) {
  const box = document.getElementById('advMsg');
  if (box) {
    box.style.cssText = `margin:10px 0;padding:10px 12px;border-radius:12px;font-size:13px;font-weight:600;border:1px solid ${ok ? '#06ffa5' : '#ff6b6b'};color:${ok ? '#06ffa5' : '#ff6b6b'};`;
    box.textContent = text;
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  toast(text, ok ? '🎄' : '❌');
}
function advReadForm() {
  const g = id => document.getElementById(id);
  advForm.name = g('advName').value.trim();
  advForm.days = Math.max(1, Math.min(ADV_MAX_DAYS, parseInt(g('advDays').value) || 1));
  advForm.startAt = new Date(g('advStart').value).getTime() || advForm.startAt;
  advForm.endAt = new Date(g('advEnd').value).getTime() || advForm.endAt;
  if (g('advTtlVal')) {
    advForm.promoTtlValue = Math.max(0, Math.min(100000, parseInt(g('advTtlVal').value) || 0));
    advForm.promoTtlUnit = ADV_UNITS[g('advTtlUnit').value] ? g('advTtlUnit').value : 'd';
  }
  advForm.rewards = Array.from({ length: advForm.days }, (_, i) => {
    const t = g('advType' + i) ? g('advType' + i).value : 'coins';
    return { type: t, value: advClamp(t, g('advVal' + i) ? g('advVal' + i).value : 0) };
  });
}
function advDaysChanged() {
  advReadForm();
  advForm.endAt = advForm.startAt + advForm.days * 86400000;
  renderAdventAdmin();
}
function advTypeChanged(i) {
  const t = document.getElementById('advType' + i).value, inp = document.getElementById('advVal' + i);
  inp.min = ADV_TYPES[t].min; inp.max = ADV_TYPES[t].max;
  inp.value = advClamp(t, inp.value);
}
function advFillAll() {
  const t = document.getElementById('advFillType').value;
  const v = advClamp(t, document.getElementById('advFillVal').value);
  advReadForm(); advForm.rewards = advForm.rewards.map(() => ({ type: t, value: v })); renderAdventAdmin();
}
const advTypeOptions = sel => Object.entries(ADV_TYPES).map(([k, t]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${t.icon} ${t.name}</option>`).join('');
function renderAdventAdmin() {
  const f = advForm, el = document.getElementById('adventContent'); if (!el) return;
  const live = f.status === 'live', ended = live && nowMs() > f.endAt;
  const badge = ended ? '⏹ Завершён по времени' : live ? '🟢 Запущен (виден в профиле)' : f.status === 'stopped' ? '🔴 Остановлен' : '⚪ Черновик (не виден пользователям)';
  let rows = '';
  for (let i = 0; i < f.days; i++) {
    const r = advRw(f.rewards[i]), t = ADV_TYPES[r.type];
    rows += `<div style="display:flex;gap:6px;align-items:center;margin-bottom:8px;">
      <div style="width:22px;font-weight:700;font-size:13px;">${i + 1}</div>
      <select id="advType${i}" onchange="advTypeChanged(${i})" style="flex:1;min-width:0;">${advTypeOptions(r.type)}</select>
      <input type="number" id="advVal${i}" value="${r.value || t.min}" min="${t.min}" max="${t.max}" style="width:76px;" /></div>`;
  }
  el.innerHTML = `
    <div style="font-size:13px;margin-bottom:4px;">${badge}</div>
    <div id="advMsg"></div>
    <div class="field"><label>Название</label><input type="text" id="advName" value="${advEsc(f.name)}" /></div>
    <div class="field"><label>Количество дней (1–${ADV_MAX_DAYS})</label><input type="number" id="advDays" value="${f.days}" min="1" max="${ADV_MAX_DAYS}" onchange="advDaysChanged()" /></div>
    <div class="field"><label>Время начала</label><input type="datetime-local" id="advStart" value="${toLocalInput(f.startAt)}" onchange="advDaysChanged()" /></div>
    <div class="field"><label>Время окончания</label><input type="datetime-local" id="advEnd" value="${toLocalInput(f.endAt)}" /></div>
    <div class="field" style="margin-top:6px;">
      <label>🔥 Через сколько сгорят промокоды-скидки из календаря (0 = не сгорают)</label>
      <div style="display:flex;gap:8px;">
        <input type="number" id="advTtlVal" min="0" max="100000" value="${f.promoTtlValue != null ? f.promoTtlValue : 30}" style="flex:1;min-width:0;" />
        <select id="advTtlUnit" style="width:120px;">
          ${Object.entries(ADV_UNITS).map(([k, u]) => `<option value="${k}" ${(f.promoTtlUnit || 'd') === k ? 'selected' : ''}>${u[0]}</option>`).join('')}
        </select>
      </div>
      <div style="font-size:11px;color:var(--text-dim);margin-top:6px;">Отсчёт идёт с момента, когда пользователь получил награду-скидку.</div>
    </div>
    <div style="font-size:13px;font-weight:700;margin:14px 0 6px;">Подарки по дням</div>
    <div style="display:flex;gap:6px;margin-bottom:12px;">
      <select id="advFillType" style="flex:1;min-width:0;">${advTypeOptions('coins')}</select>
      <input type="number" id="advFillVal" value="10" style="width:64px;" />
      <button class="btn btn-sm" onclick="advFillAll()">Всем</button>
    </div>
    ${rows}
    <div style="display:flex;flex-direction:column;gap:8px;margin-top:14px;">
      <button class="btn btn-primary btn-block" onclick="advSave(false)">${live && !ended ? '💾 Сохранить изменения' : '💾 Сохранить черновик'}</button>
      ${live && !ended
        ? `<button class="btn btn-danger btn-block" onclick="advSetStatus('stopped')">⏹ Остановить</button>`
        : `<button class="btn btn-success btn-block" onclick="advSave(true)">🚀 Запустить (показать в профиле)</button>`}
      <button class="btn btn-block" onclick="advStats()">📊 Статистика</button>
      <button class="btn btn-block" onclick="advNew()">➕ Новый календарь</button>
      <button class="btn btn-danger btn-block" onclick="advDelete()">🗑 Удалить</button>
    </div>
    <div id="advStatsBox" style="margin-top:14px;font-size:13px;"></div>`;
}
function advValidate() {
  const f = advForm;
  if (!f.name) { advMsg('Введите название', false); return false; }
  if (!(f.endAt > f.startAt)) { advMsg('Окончание должно быть позже начала', false); return false; }
  return true;
}
async function advSave(launch) {
  if (!user.isAdmin) return;
  advReadForm();
  if (!advValidate()) return;
  if (launch) { advForm.status = 'live'; advForm.launchedAt = nowMs(); }
  try {
    await db.ref('meta/advent').set(JSON.parse(JSON.stringify(advForm)));
    renderAdventAdmin();
    advMsg(launch ? '🚀 Запущен — пользователи видят календарь в профиле' : '✅ Сохранено ' + new Date().toLocaleTimeString('ru-RU'), true);
  } catch (e) {
    advMsg('Не удалось сохранить: ' + ((e && (e.code || e.message)) || 'ошибка') + '. Проверьте вход админа в «Консоли» и правила Firebase', false);
  }
}
async function advSetStatus(st) {
  try {
    await db.ref('meta/advent/status').set(st);
    advForm.status = st; renderAdventAdmin();
    advMsg(st === 'stopped' ? '⏹ Остановлен, из профилей скрыт' : 'Готово', true);
  } catch (e) { advMsg('Не удалось: ' + ((e && (e.code || e.message)) || 'ошибка'), false); }
}
function advNew() {
  if (advent && !confirm('Создать новый календарь? Текущий будет заменён при сохранении.')) return;
  advForm = advNewForm(); renderAdventAdmin();
}
async function advDelete() {
  if (!confirm('Удалить календарь?')) return;
  try { await db.ref('meta/advent').remove(); advForm = advNewForm(); renderAdventAdmin(); advMsg('🗑 Удалено', true); }
  catch (e) { advMsg('Не удалось: ' + ((e && (e.code || e.message)) || 'ошибка'), false); }
}
async function advStats() {
  const box = document.getElementById('advStatsBox'); box.textContent = 'Загрузка…';
  try {
    const all = (await db.ref('adventClaims/' + advForm.id).once('value')).val() || {};
    const perDay = {};
    Object.values(all).forEach(days => Object.keys(days || {}).forEach(k => { perDay[k] = (perDay[k] || 0) + 1; }));
    box.innerHTML = `<div style="margin-bottom:8px;">Участников: <b>${Object.keys(all).length}</b></div>` +
      Array.from({ length: advForm.days }, (_, i) => `<div>День ${i + 1} · ${advLabel(advForm.rewards[i])}: <b>${perDay['d' + (i + 1)] || 0}</b></div>`).join('');
  } catch (_) { box.textContent = '❌ Не удалось загрузить'; }
}

/* =========================================================
   УВЕДОМЛЕНИЕ «НЕДАВНИЕ ПОСТУПЛЕНИЯ» (в стиле iOS)
   Показывается один раз за сеанс. Без вкусов: только название линейки/товара и мг или Ом/Вт.
   ========================================================= */
const NOTIF_CATS = [
  { id: 'liquids', label: 'Жидкость', icon: '💧' },
  { id: 'pouches', label: 'Шайбы', icon: '🧊' },
  { id: 'devices', label: 'Одноразка', icon: '📱' },
  { id: 'coils', label: 'Испаритель', icon: '🔥' },
  { id: 'other', label: '', icon: '📦' }
];

function collectRecentArrivals(limit) {
  const list = [];
  NOTIF_CATS.forEach(c => {
    (data[c.id] || []).forEach((item, idx) => {
      if (!item || !item.name) return;
      const inStock = LINE_CATS.includes(c.id)
        ? (item.flavors || []).some(f => (f.quantity || 0) > 0)
        : (item.quantity || 0) > 0;
      if (!inStock) return;
      list.push({ cat: c, item, idx, ts: item.restockedAt || item.addedAt || 0 });
    });
  });
  // Свежие сверху; у старых записей без даты порядок задаёт позиция в списке (новое добавляется в конец)
  list.sort((a, b) => (b.ts - a.ts) || (b.idx - a.idx));
  return { rows: list.slice(0, limit), more: Math.max(0, list.length - limit) };
}

let notifTimer = null;
function closeIosNotif() {
  const el = document.getElementById('iosNotif');
  if (!el) return;
  clearTimeout(notifTimer);
  el.classList.remove('show');
  el.classList.add('out');
  setTimeout(() => el.remove(), 450);
}

function showArrivalsNotif() {
  try { if (sessionStorage.getItem('sww_notif_shown')) return; sessionStorage.setItem('sww_notif_shown', '1'); } catch (_) {}
  if (document.getElementById('iosNotif')) return;
  const { rows, more } = collectRecentArrivals(5);
  if (!rows.length) return;

  const el = document.createElement('div');
  el.id = 'iosNotif';
  el.className = 'ios-notif';
  el.innerHTML = `
    <div class="ios-notif-head">
      <div class="ios-notif-app">
        <svg viewBox="0 0 48 48" fill="none"><path d="M24 4 L40 12 V26 C40 36 32 42 24 44 C16 42 8 36 8 26 V12 Z" fill="rgba(255,255,255,.12)" stroke="#fff" stroke-width="3" stroke-linejoin="round"/><path d="M18 22 L22 18 L26 22 L30 18" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M30 28 L26 32 L22 28 L18 32" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </div>
      <span class="ios-notif-name">SWWSHOP</span>
      <span class="ios-notif-time">сейчас</span>
    </div>
    <div class="ios-notif-title">🆕 Недавние поступления</div>
    <div class="ios-notif-list">
      ${rows.map(r => {
        const spec = specText(r.item, r.cat.id);
        const nm = ((r.cat.label ? r.cat.label + ' ' : '') + r.item.name).trim();
        return `<div class="ios-notif-row"><span class="ios-notif-ico">${r.cat.icon}</span><span class="ios-notif-nm">${advEsc(nm)}</span>${spec ? `<span class="ios-notif-spec">${advEsc(spec)}</span>` : ''}</div>`;
      }).join('')}
      ${more ? `<div class="ios-notif-more">и ещё ${more} в каталоге</div>` : ''}
    </div>`;
  document.body.appendChild(el);

  // Тап — в каталог; свайп вверх — закрыть
  let y0 = null, moved = false;
  el.addEventListener('touchstart', e => { y0 = e.touches[0].clientY; moved = false; }, { passive: true });
  el.addEventListener('touchmove', e => {
    if (y0 == null) return;
    const dy = e.touches[0].clientY - y0;
    if (dy < 0) { moved = true; el.style.transform = `translateY(${dy}px)`; el.style.transition = 'none'; }
  }, { passive: true });
  el.addEventListener('touchend', e => {
    if (y0 == null) return;
    const dy = e.changedTouches[0].clientY - y0;
    y0 = null;
    el.style.transition = '';
    if (dy < -30) { el.style.transform = ''; closeIosNotif(); }
    else el.style.transform = '';
  });
  el.addEventListener('click', () => { if (moved) return; closeIosNotif(); navigate('catalog'); });

  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('show')));
  notifTimer = setTimeout(closeIosNotif, 8000);
}

/* =========================================================
   FAQ
   ========================================================= */
const FAQ_CATS = [
  { id: 'liquids', icon: '💧', name: 'Жидкости', desc: 'Жидкости для pod-систем и вейпов: крепость в мг указана на карточке' },
  { id: 'pouches', icon: '🧊', name: 'Шайбы', desc: 'Никотиновые паучи, крепость в мг' },
  { id: 'coils', icon: '🔥', name: 'Испарители', desc: 'Сменные койлы: сопротивление (Ом) и мощность (Вт)' },
  { id: 'devices', icon: '📱', name: 'Одноразки', desc: 'Одноразовые электронные сигареты с выбором вкуса' },
  { id: 'other', icon: '📦', name: 'Прочее', desc: 'Никобустеры и всё остальное' }
];

function faqTopics() {
  const C = CONFIG;
  return [
    { id: 'order', icon: '🛒', name: 'Как сделать заказ', sub: 'Пошагово от выбора до подтверждения', steps: [
      'Откройте вкладку <b>«Каталог»</b> и выберите категорию: жидкости, шайбы, испарители, одноразки или прочее.',
      'В жидкостях, шайбах и одноразках нажмите на карточку и <b>выберите вкус</b>. В испарителях и прочем товар добавляется сразу.',
      'Нажмите кнопку <b>🛒</b> рядом с нужным вкусом или <b>«Добавить»</b>. Количество меняется кнопками <b>− / +</b>.',
      'Перейдите во вкладку <b>«Заказать»</b> (иконка корзины внизу): там вся ваша корзина и итоговая сумма.',
      'Выберите, как оплатить скидкой: <b>монетами</b> или <b>промокодом</b> (что-то одно).',
      'Заполните имя, телефон, username и способ оплаты, затем нажмите <b>«✅ Оформить заказ»</b>.',
      'Мы получим заказ и свяжемся с вами. Статус виден в <b>Профиль → Мои заказы</b>.'
    ], actions: [{ t: '🛍 Открыть каталог', js: "faqGoPage('catalog')" }, { t: '🛒 Перейти к заказу', js: "faqGoPage('order')" }] },
    { id: 'find', icon: '🔍', name: 'Как найти товар', sub: 'Категории и поиск', steps: [
      'На вкладке <b>«Каталог»</b> товары разложены по категориям, нажмите на нужную.',
      'Внутри категории есть строка <b>🔍 Поиск</b>: начните вводить название.',
      'Товары, которых нет, серые и помечены «Нет в наличии». Чтобы не пропустить новинки, смотрите уведомление <b>«Недавние поступления»</b> при входе.',
      'Характеристики видны прямо на карточке: <b>мг</b> для жидкостей, шайб, одноразок и прочего, <b>Ом и Вт</b> для испарителей.'
    ], actions: [{ t: '🛍 Открыть каталог', js: "faqGoPage('catalog')" }] },
    { id: 'coins', icon: '🪙', name: 'Монеты и кешбек', sub: 'SWWCOIN: как получить и потратить', steps: [
      'После каждого заказа вам начисляется <b>кешбек в монетах SWWCOIN</b> (обычно ' + C.DEFAULT_CASHBACK + '%, у отдельных товаров свой процент).',
      '<b>1 монета = 1 ₽.</b> Баланс виден в шапке и в профиле.',
      'В заказе включите переключатель «Списать SWWCOIN»: монетами можно оплатить до <b>' + C.MAX_COIN_PERCENT + '%</b> суммы заказа.',
      'Монеты можно тратить и на <b>кейсы</b>: кейс со скидками стоит ' + C.CASES.COUPON_PRICE + ' 🪙, кейс с монетами ' + C.CASES.COIN_PRICE + ' 🪙.',
      'Монеты и промокод в одном заказе <b>не суммируются</b>: выбирается что-то одно.'
    ], actions: [{ t: '👤 Открыть профиль', js: "faqGoPage('profile')" }] },
    { id: 'promo', icon: '🎫', name: 'Промокоды и скидки', sub: 'Как активировать и применить', steps: [
      'Откройте <b>Профиль → «🎟 Промокод»</b>, введите код и нажмите «Активировать».',
      'Монетный код сразу начислит монеты, скидочный создаст <b>скидку</b>, которая появится в «Мои скидки» и на странице заказа.',
      'Скидка за первый заказ применяется новым покупателям автоматически.',
      'Скидки из кейсов и адвента <b>сгорают</b>: срок виден в «Мои скидки», не откладывайте на потом.',
      'Если скидок несколько, при заказе выберите <b>одну</b>. Монеты в этом случае не списываются.'
    ], actions: [{ t: '👤 Открыть профиль', js: "faqGoPage('profile')" }] },
    { id: 'cases', icon: '🎁', name: 'Кейсы', sub: 'Бесплатные и за монеты', steps: [
      'Во вкладке <b>«Кейсы»</b> два кейса: со скидками и с монетами.',
      'Бесплатно кейс можно открыть раз в ' + Math.round(C.CASES.COUPON_COOLDOWN_MS / 86400000) + ' дня (скидки) и раз в ' + Math.round(C.CASES.COIN_COOLDOWN_MS / 86400000) + ' дней (монеты). Нужна подписка на наш канал.',
      'Не хотите ждать? Нажмите <b>«Купить и открыть»</b>: ' + C.CASES.COUPON_PRICE + ' 🪙 за кейс со скидками, ' + C.CASES.COIN_PRICE + ' 🪙 за кейс с монетами. Монеты спишутся с баланса.',
      'Выигранная скидка становится промокодом и <b>сгорает через 30 дней</b>.',
      '<b>Кейс с кешбеком</b>: открывается раз в 7 дней, купить его нельзя. Выпадает +1…10% к кешбеку, который действует <b>24 часа</b>. Сверху сайта видно «Ваш кешбек» и сколько времени осталось.'
    ], actions: [{ t: '🎁 К кейсам', js: "faqGoPage('cases')" }] },
    { id: 'advent', icon: '🎄', name: 'Адвент-календарь', sub: 'Подарки каждый день', steps: [
      'Когда календарь запущен, в <b>Профиле</b> появляется карточка «Адвент».',
      'Нажмите на открытый день 🎁 и заберите награду: монеты, скидку или бонусный кейс.',
      'Закрытые дни 🔒 откроются в своё время. Скидки из календаря имеют срок действия.'
    ], actions: [{ t: '👤 Открыть профиль', js: "faqGoPage('profile')" }] },
    { id: 'ref', icon: '🤝', name: 'Приглашайте друзей', sub: 'Реферальная программа', steps: [
      'В <b>Профиле</b> скопируйте свою реферальную ссылку или нажмите «Поделиться».',
      'Друг получает скидку ' + C.REFERRAL.NEW_USER_DISCOUNT + '% на первый заказ.',
      'Вы получаете <b>+' + C.REFERRAL.REFERRER_REWARD + '%</b> за каждые ' + C.REFERRAL.MIN_REFERRAL_SUM + ' ₽ оборота друга (от ' + C.REFERRAL.MIN_REFERRAL_ORDERS + ' заказов).'
    ], actions: [{ t: '👤 Открыть профиль', js: "faqGoPage('profile')" }] },
    { id: 'help', icon: '💬', name: 'Заказы и поддержка', sub: 'Статус, отмена, связь с нами', steps: [
      '<b>Профиль → Мои заказы</b>: здесь все ваши заказы и их статусы.',
      'Заказ в статусе «в обработке» можно <b>отменить</b>, товары вернутся на склад, а списанные монеты на баланс.',
      'Остались вопросы? Нажмите <b>«Поддержка»</b> в профиле: ' + C.SUPPORT_USERNAME + '.'
    ], actions: [{ t: '💬 Написать в поддержку', js: "closeOverlay('faqTopicOverlay');closeOverlay('faqOverlay');openSupport()" }] }
  ];
}

function openFaq() {
  const topics = faqTopics();
  document.getElementById('faqContent').innerHTML = `
    <div class="faq-hero">
      <div class="faq-hero-ico">❓</div>
      <div class="faq-hero-title">Как здесь всё устроено</div>
      <div class="faq-hero-sub">Нажмите на нужный пункт, и откроется подробная инструкция</div>
    </div>

    <div class="faq-block-title">🛍 Что вы хотите заказать?</div>
    <div class="faq-chips">
      ${FAQ_CATS.map(c => `<button class="faq-chip" onclick="faqGoCat('${c.id}')"><span>${c.icon}</span>${c.name}</button>`).join('')}
    </div>
    <div class="faq-cat-list">
      ${FAQ_CATS.map(c => `
        <div class="faq-cat-row" onclick="faqGoCat('${c.id}')">
          <span class="faq-cat-ico">${c.icon}</span>
          <div class="faq-cat-txt"><b>${c.name}</b><span>${c.desc}</span></div>
          <span class="menu-arrow">›</span>
        </div>`).join('')}
    </div>
    <div class="faq-hint">👆 Если что-то из этого нужно, просто нажмите на него, и мы сразу откроем нужный раздел каталога.</div>

    <div class="faq-block-title">📖 Инструкции</div>
    <div class="faq-topics">
      ${topics.map(t => `
        <button class="faq-topic" onclick="openFaqTopic('${t.id}')">
          <span class="faq-topic-ico">${t.icon}</span>
          <span class="faq-topic-txt"><b>${t.name}</b><span>${t.sub}</span></span>
          <span class="menu-arrow">›</span>
        </button>`).join('')}
    </div>`;
  openOverlay('faqOverlay');
}

function openFaqTopic(id) {
  const t = faqTopics().find(x => x.id === id);
  if (!t) return;
  document.getElementById('faqTopicTitle').textContent = t.icon + ' ' + t.name;
  document.getElementById('faqTopicContent').innerHTML = `
    <div class="faq-steps">
      ${t.steps.map((st, i) => `<div class="faq-step"><span class="faq-step-n">${i + 1}</span><div class="faq-step-t">${st}</div></div>`).join('')}
    </div>
    <div class="faq-actions">
      ${(t.actions || []).map(a => `<button class="btn btn-primary btn-block" onclick="${a.js}">${a.t}</button>`).join('')}
      <button class="btn btn-ghost btn-block" onclick="closeOverlay('faqTopicOverlay')">← К списку</button>
    </div>`;
  openOverlay('faqTopicOverlay');
}

function faqGoPage(page) {
  closeOverlay('faqTopicOverlay');
  closeOverlay('faqOverlay');
  navigate(page);
}

function faqGoCat(catId) {
  closeOverlay('faqTopicOverlay');
  closeOverlay('faqOverlay');
  currentPage = 'catalog';
  document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.page === 'catalog'));
  openCategory(catId);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* =========================================================
   ЖУРНАЛ АКТИВНОСТИ (лёгкий): одна запись на сеанс
   Пишем только важные действия + активное время. Хранится 14 дней.
   ========================================================= */
const ACT_KEEP_DAYS = 14;
const ACT_MAX_EVENTS = 80;
const act = { sid: null, start: 0, events: [], activeMs: 0, visSince: 0, dirty: false, timer: null, on: false };
const ACT_ICON = { nav: '📄', cat: '📂', line: '💧', cart: '🛒', order: '✅', case: '🎁', promo: '🎫', faq: '❓' };
const ACT_CAT = { liquids: 'Жидкости', pouches: 'Шайбы', coils: 'Испарители', devices: 'Одноразки', other: 'Прочее' };
const ACT_PAGE = { catalog: 'Каталог', order: 'Заказать', cases: 'Кейсы', profile: 'Профиль' };

function actEvent(code, detail) {
  if (!act.on) return;
  const t = Math.round((Date.now() - act.start) / 1000);
  const d = String(detail == null ? '' : detail).slice(0, 40);
  const last = act.events[act.events.length - 1];
  if (last && last[1] === code && last[2] === d && t - last[0] < 3) return;   // повторы от перерисовок не пишем
  act.events.push([t, code, d]);
  if (act.events.length > ACT_MAX_EVENTS) act.events.splice(20, 1);   // начало и конец сеанса важнее середины
  act.dirty = true;
}

function actActiveSec() {
  return Math.round((act.activeMs + (document.visibilityState === 'visible' && act.visSince ? Date.now() - act.visSince : 0)) / 1000);
}

function actFlush() {
  if (!act.on || !act.dirty || typeof db === 'undefined') return;
  act.dirty = false;
  const rec = {
    uid: user.id, name: (user.firstName || '').slice(0, 30), un: (user.username || '').slice(0, 32),
    start: act.start, last: Date.now(), act: actActiveSec(), ev: act.events
  };
  try { db.ref('activity/' + act.sid).set(rec).catch(() => {}); } catch (_) {}
}

function startActivity() {
  if (act.on || !user || user.isAdmin || !user.id) return;   // свои заходы админа не пишем
  act.on = true;
  act.sid = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  act.start = Date.now();
  act.visSince = document.visibilityState === 'visible' ? Date.now() : 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') act.visSince = Date.now();
    else { if (act.visSince) act.activeMs += Date.now() - act.visSince; act.visSince = 0; act.dirty = true; actFlush(); }
  });
  window.addEventListener('pagehide', () => { act.dirty = true; actFlush(); });
  act.timer = setInterval(() => { act.dirty = true; actFlush(); }, 60000);   // раз в минуту, одна маленькая запись
  actEvent('nav', ACT_PAGE[currentPage] || currentPage || 'Каталог');
  setTimeout(actFlush, 4000);

  // Подключаемся к действиям, не меняя их логику
  const wrap = (name, fn) => {
    const orig = window[name];
    if (typeof orig !== 'function') return;
    window[name] = function () {
      try { fn.apply(null, arguments); } catch (_) {}
      return orig.apply(this, arguments);
    };
  };
  wrap('navigate', p => actEvent('nav', ACT_PAGE[p] || p));
  wrap('openCategory', (c, g) => actEvent('cat', (ACT_CAT[c] || c) + (g ? ' / ' + g : '')));
  wrap('openLine', (c, i) => actEvent('line', data[c] && data[c][i] ? data[c][i].name : c));
  wrap('addToCartSimple', (c, i) => actEvent('cart', data[c] && data[c][i] ? data[c][i].name + specSuffix(data[c][i], c) : c));
  wrap('addToCartFlavor', (c, l, f) => { const ln = data[c] && data[c][l]; actEvent('cart', ln ? ((ln.flavors || [])[f] || {}).name + ' / ' + ln.name : c); });
  wrap('submitOrder', () => actEvent('order', 'оформление'));
  wrap('openCase', (t, paid) => actEvent('case', (t === 'coupon' ? 'скидки' : 'монеты') + (paid ? ' (куплен)' : '')));
  wrap('redeemCode', () => actEvent('promo', 'ввод кода'));
  wrap('openFaq', () => actEvent('faq', ''));
}
const specSuffix = (it, c) => { const t = specText(it, c); return t ? ' · ' + t : ''; };

/* ---------- Админка: «Активность» ---------- */
let actSessions = [];
const fmtSec = sec => sec >= 3600 ? `${Math.floor(sec / 3600)} ч ${Math.floor(sec % 3600 / 60)} мин` : sec >= 60 ? `${Math.floor(sec / 60)} мин ${sec % 60} с` : `${sec} с`;
const fmtWhen = ts => new Date(ts).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

async function renderActivity() {
  const el = document.getElementById('activityContent');
  if (!el) return;
  el.innerHTML = '<div class="empty-state"><div class="icon">⏳</div><h3>Загрузка…</h3></div>';
  try {
    // чистим записи старше срока (не больше 300 за раз)
    const cutoff = Date.now() - ACT_KEEP_DAYS * 86400000;
    const old = await db.ref('activity').orderByChild('start').endAt(cutoff).limitToFirst(300).once('value');
    const rm = {}; old.forEach(c => { rm[c.key] = null; });
    if (Object.keys(rm).length) await db.ref('activity').update(rm);
    // читаем только последние 200 сеансов
    const snap = await db.ref('activity').orderByChild('start').limitToLast(200).once('value');
    actSessions = [];
    snap.forEach(c => { const v = c.val(); if (v) actSessions.push({ id: c.key, ...v }); });
  } catch (e) {
    el.innerHTML = '<div class="empty-state"><div class="icon">🔒</div><h3>Нет доступа к журналу</h3><p>Добавьте правило для ветки activity в Firebase</p></div>';
    return;
  }
  actSessions.sort((a, b) => (b.start || 0) - (a.start || 0));
  if (!actSessions.length) { el.innerHTML = '<div class="empty-state"><div class="icon">📊</div><h3>Пока пусто</h3><p>Записи появятся, когда клиенты начнут заходить</p></div>'; return; }

  const byUser = new Map();
  actSessions.forEach(s => {
    const u = byUser.get(s.uid) || { uid: s.uid, name: s.name, un: s.un, sessions: 0, sec: 0, last: 0, orders: 0, carts: 0 };
    u.sessions++; u.sec += s.act || 0; u.last = Math.max(u.last, s.last || s.start || 0);
    (s.ev || []).forEach(e => { if (e[1] === 'order') u.orders++; if (e[1] === 'cart') u.carts++; });
    byUser.set(s.uid, u);
  });
  const users = [...byUser.values()].sort((a, b) => b.last - a.last);
  const dayAgo = Date.now() - 86400000;
  const today = actSessions.filter(s => (s.start || 0) > dayAgo);
  const todayUsers = new Set(today.map(s => s.uid)).size;
  const avg = today.length ? Math.round(today.reduce((a, s) => a + (s.act || 0), 0) / today.length) : 0;

  el.innerHTML = `
    <div class="admin-stats">
      <div class="admin-stat"><div class="val">${todayUsers}</div><div class="lbl">Людей за 24 ч</div></div>
      <div class="admin-stat"><div class="val">${today.length}</div><div class="lbl">Заходов за 24 ч</div></div>
      <div class="admin-stat"><div class="val">${fmtSec(avg)}</div><div class="lbl">Средний заход</div></div>
      <div class="admin-stat"><div class="val">${actSessions.length}</div><div class="lbl">Сеансов в журнале</div></div>
    </div>
    <div style="font-size:11px;color:var(--text-dim);margin-bottom:10px;">Последние ${actSessions.length} сеансов · записи старше ${ACT_KEEP_DAYS} дней удаляются сами</div>
    ${users.map(u => `
      <div class="order-card" onclick="showActivityUser('${advEsc(u.uid)}')">
        <div class="order-head">
          <div>
            <div class="order-id" style="font-family:inherit;">${advEsc(u.name || 'Гость')}${u.un ? ` <span style="color:var(--text-dim);font-weight:500;">@${advEsc(u.un)}</span>` : ''}</div>
            <div class="order-date">был: ${fmtWhen(u.last)}</div>
          </div>
          <span class="order-status status-completed">${fmtSec(u.sec)}</span>
        </div>
        <div class="order-items">заходов: ${u.sessions} · в корзину: ${u.carts} · оформлений: ${u.orders}</div>
      </div>`).join('')}`;
}

function showActivityUser(uid) {
  const el = document.getElementById('activityContent');
  const list = actSessions.filter(s => s.uid === uid);
  if (!el || !list.length) return;
  const nm = list[0].name || 'Гость';
  el.innerHTML = `
    <button class="back-btn" onclick="renderActivity()">← Назад</button>
    <div style="font-size:16px;font-weight:800;margin-bottom:10px;">${advEsc(nm)}${list[0].un ? ` <span style="color:var(--text-dim);font-weight:500;font-size:13px;">@${advEsc(list[0].un)}</span>` : ''}</div>
    ${list.map(s => `
      <div class="order-card" style="cursor:default;">
        <div class="order-head">
          <div class="order-id" style="font-family:inherit;">${fmtWhen(s.start)}</div>
          <span class="order-status status-pending">${fmtSec(s.act || 0)}</span>
        </div>
        <div class="act-timeline">
          ${(s.ev || []).map(e => `<div class="act-ev"><span class="act-t">${e[0] >= 60 ? Math.floor(e[0] / 60) + ':' + String(e[0] % 60).padStart(2, '0') : e[0] + 'с'}</span><span>${ACT_ICON[e[1]] || '•'} ${advEsc(e[2])}</span></div>`).join('') || '<div style="font-size:12px;color:var(--text-dim);">Нет действий</div>'}
        </div>
      </div>`).join('')}`;
}

/* =========================================================
   СТАРТ
   ========================================================= */
function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}

function showLoadError() {
  const app = document.getElementById('app');
  if (app) app.innerHTML = `
    <div class="empty-state" style="padding-top:80px;">
      <div class="icon">📡</div>
      <h3>Не удалось загрузить данные</h3>
      <p style="margin-bottom:16px;">Проверьте интернет и попробуйте ещё раз</p>
      <button class="btn btn-primary" onclick="location.reload()">🔄 Обновить</button>
    </div>`;
  if (window.__stopPreloader) window.__stopPreloader();
}

window.addEventListener('load', async () => {
  // Не зависит от сети: навигация и тема
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => navigate(btn.dataset.page));
  });
  const themeBtn = document.getElementById('themeToggle');
  if (themeBtn) themeBtn.addEventListener('click', toggleTheme);

  if ((localStorage.getItem('sww_theme') || 'dark') === 'light') document.body.classList.add('light');
  try { listenWinter(); } catch (_) {}
  try { listenAdvent(); } catch (_) {}
  if (window.Telegram?.WebApp) {
    try { window.Telegram.WebApp.ready(); window.Telegram.WebApp.expand(); } catch (_) {}
  }

  // Настройки (не критично: при ошибке остаются значения по умолчанию)
  try {
    const [cb, mc] = await withTimeout(Promise.all([
      db.ref('meta/settings/cashback').once('value'),
      db.ref('meta/settings/maxCoinPercent').once('value')
    ]), 8000);
    if (typeof cb.val() === 'number') CONFIG.DEFAULT_CASHBACK = cb.val();
    if (typeof mc.val() === 'number') CONFIG.MAX_COIN_PERCENT = mc.val();
  } catch (_) {}

  // Прелоадер остаётся, пока БД не ответила и пользователь не загружен
  try {
    if (!(await ensureBotChat())) return;   // только Telegram + разрешение писать боту
    const assortmentReady = loadAssortment();
    loadPromos();
    loadUsers();
    await withTimeout(Promise.all([assortmentReady, initUser()]), 20000);
    initialized = true;
    render();
    try { startActivity(); } catch (e) { console.warn(e); }
    if (window.__stopPreloader) window.__stopPreloader();
    setTimeout(() => { try { showArrivalsNotif(); } catch (e) { console.warn(e); } }, 1500);
  } catch (e) {
    console.error('startup error', e);
    showLoadError();
  }
});
