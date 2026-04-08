const admin = require('firebase-admin');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const logger = require('firebase-functions/logger');

const twilio = require('twilio');
const sgMail = require('@sendgrid/mail');

admin.initializeApp();
const db = admin.firestore();

function requireEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable: ${name}`);
  return v;
}

const SENDGRID_API_KEY = (() => {
  try {
    return process.env.SENDGRID_API_KEY;
  } catch (_) {
    return null;
  }
})();

const SENDGRID_FROM_EMAIL = process.env.SENDGRID_FROM_EMAIL;

const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_FROM_PHONE = process.env.TWILIO_FROM_PHONE;

function formatDue(ms) {
  if (!Number.isFinite(ms)) return '';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch (_) {
    return new Date(ms).toLocaleString();
  }
}

function truncate(s, max) {
  const str = String(s || '');
  if (str.length <= max) return str;
  return str.slice(0, Math.max(0, max - 1)) + '…';
}

function buildLines(todos) {
  return todos
    .slice(0, 5)
    .map((t) => {
      const due = t.dueAt ? ` (due ${formatDue(t.dueAt)})` : '';
      return `- ${truncate(t.title, 80)}${due}`;
    })
    .join('\n');
}

async function loadActiveTodosByUid() {
  const snap = await db
    .collectionGroup('todos')
    .where('completed', '==', false)
    .get();

  const map = new Map();
  snap.forEach((doc) => {
    const data = doc.data() || {};
    const uid = doc.ref.parent.parent && doc.ref.parent.parent.id;
    if (!uid) return;
    const dueAt =
      typeof data.dueAt === 'number'
        ? data.dueAt
        : data.dueAt && data.dueAt.toMillis
          ? data.dueAt.toMillis()
          : null;

    const arr = map.get(uid) || [];
    arr.push({
      id: doc.id,
      title: data.title || '',
      dueAt,
      completed: Boolean(data.completed),
    });
    map.set(uid, arr);
  });

  map.forEach((arr) => {
    arr.sort((a, b) => (a.dueAt || 0) - (b.dueAt || 0));
  });

  return map;
}

async function loadProfiles() {
  const snap = await db.collection('profiles').get();
  return snap.docs.map((d) => ({ id: d.id, data: d.data() || {} }));
}

async function sendEmail({ to, subject, text }) {
  if (!SENDGRID_API_KEY || !SENDGRID_FROM_EMAIL) return;
  sgMail.setApiKey(SENDGRID_API_KEY);
  await sgMail.send({
    to,
    from: SENDGRID_FROM_EMAIL,
    subject,
    text,
  });
}

async function sendSms({ to, body }) {
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_FROM_PHONE) return;
  const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);
  await client.messages.create({
    from: TWILIO_FROM_PHONE,
    to,
    body,
  });
}

async function runMorning() {
  const [activeMap, profiles] = await Promise.all([
    loadActiveTodosByUid(),
    loadProfiles(),
  ]);

  const sends = [];

  for (const profile of profiles) {
    const email = profile.data.email;
    const phoneNumber = profile.data.phoneNumber;
    const uid = profile.id;

    const activeTodos = activeMap.get(uid) || [];

    if (activeTodos.length === 0) {
      const subject = 'Good morning! Create your first todo list';
      const text =
        'Good morning! Add your first todo list today.\n\nTip: Use the due date/time so reminders are easier.';
      const sms = 'Good morning! Create your first todo list today.';

      if (email) sends.push(sendEmail({ to: email, subject, text }));
      if (phoneNumber) sends.push(sendSms({ to: phoneNumber, body: sms }));
      continue;
    }

    const subject = `Good morning! You have ${activeTodos.length} pending todo(s)`;
    const lines = buildLines(activeTodos);
    const text = `Good morning!\n\nPending todos:\n${lines}\n\nHave a productive day!`;
    const sms = `Good morning! Pending: ${activeTodos
      .slice(0, 3)
      .map((t) => truncate(t.title, 40))
      .join('; ')}`;

    if (email) sends.push(sendEmail({ to: email, subject, text }));
    if (phoneNumber) sends.push(sendSms({ to: phoneNumber, body: sms }));
  }

  const results = await Promise.allSettled(sends);
  const rejected = results.filter((r) => r.status === 'rejected');
  if (rejected.length) {
    logger.warn(`Morning reminder: ${rejected.length} send(s) failed`);
  }
}

async function runNight() {
  const [activeMap, profiles] = await Promise.all([
    loadActiveTodosByUid(),
    loadProfiles(),
  ]);

  const sends = [];

  for (const profile of profiles) {
    const email = profile.data.email;
    const phoneNumber = profile.data.phoneNumber;
    const uid = profile.id;

    const activeTodos = activeMap.get(uid) || [];
    if (activeTodos.length === 0) continue;

    const subject = `Night reminder: you still have ${activeTodos.length} todo(s)`;
    const lines = buildLines(activeTodos);
    const text = `Good night!\n\nPending todos to do:\n${lines}\n\nPlease do them tomorrow too.`;
    const sms = `Night reminder: pending todos: ${activeTodos
      .slice(0, 3)
      .map((t) => truncate(t.title, 40))
      .join('; ')}`;

    if (email) sends.push(sendEmail({ to: email, subject, text }));
    if (phoneNumber) sends.push(sendSms({ to: phoneNumber, body: sms }));
  }

  const results = await Promise.allSettled(sends);
  const rejected = results.filter((r) => r.status === 'rejected');
  if (rejected.length) {
    logger.warn(`Night reminder: ${rejected.length} send(s) failed`);
  }
}

exports.remindMorning = onSchedule(
  { schedule: '0 8 * * *', timeZone: 'Asia/Kolkata' },
  async () => {
    await runMorning();
  }
);

exports.remindNight = onSchedule(
  { schedule: '0 20 * * *', timeZone: 'Asia/Kolkata' },
  async () => {
    await runNight();
  }
);

