const admin = require('firebase-admin');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const logger = require('firebase-functions/logger');

const twilio = require('twilio');

admin.initializeApp();
const db = admin.firestore();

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

function normalizePhone(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const compact = s.replace(/[^\d+]/g, '');
  if (/^\d{10}$/.test(compact)) return `+91${compact}`;
  if (/^\+\d{10,15}$/.test(compact)) return compact;
  return '';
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

async function runDueSoonSms() {
  // Run frequently. Find todos due ~10 minutes from now (within a small window),
  // send SMS once, then mark reminded10m=true on the todo doc.
  const now = Date.now();
  const target = now + 10 * 60 * 1000;
  const windowMs = 2 * 60 * 1000; // +/- 2 minutes
  const start = target - windowMs;
  const end = target + windowMs;

  const snap = await db
    .collectionGroup('todos')
    .where('completed', '==', false)
    .where('dueAt', '>=', start)
    .where('dueAt', '<=', end)
    .get();

  if (snap.empty) return;

  const uids = new Set();
  const todos = [];

  snap.forEach((doc) => {
    const data = doc.data() || {};
    if (data.reminded10m === true) return;
    const uid = doc.ref.parent.parent && doc.ref.parent.parent.id;
    if (!uid) return;
    uids.add(uid);
    todos.push({ uid, ref: doc.ref, id: doc.id, data });
  });

  if (todos.length === 0) return;

  const profileSnaps = await Promise.all(
    Array.from(uids).map((uid) => db.collection('profiles').doc(uid).get())
  );
  const profiles = new Map();
  profileSnaps.forEach((s) => {
    if (!s.exists) return;
    profiles.set(s.id, s.data() || {});
  });

  const writer = db.bulkWriter();
  const sends = [];

  for (const t of todos) {
    const profile = profiles.get(t.uid) || {};
    const phoneNumber = normalizePhone(profile.phoneNumber);
    if (!phoneNumber) continue;

    const title = t.data.title || 'Todo';
    const dueAt =
      typeof t.data.dueAt === 'number'
        ? t.data.dueAt
        : t.data.dueAt && t.data.dueAt.toMillis
          ? t.data.dueAt.toMillis()
          : null;

    const body = dueAt
      ? `Reminder: "${truncate(title, 70)}" is due at ${formatDue(dueAt)} (in 10 minutes).`
      : `Reminder: "${truncate(title, 70)}" is due soon (in 10 minutes).`;

    sends.push(
      sendSms({ to: phoneNumber, body })
        .then(() => {
          writer.update(t.ref, {
            reminded10m: true,
            reminded10mSentAt: admin.firestore.FieldValue.serverTimestamp(),
            notifiedPhone: phoneNumber,
          });
        })
        .catch((err) => {
          logger.error(`Failed to send SMS for todo ${t.id} to ${phoneNumber}`, err);
          throw err;
        })
    );
  }

  const results = await Promise.allSettled(sends);
  const rejected = results.filter((r) => r.status === 'rejected');
  if (rejected.length) {
    logger.warn(`Due-soon reminder: ${rejected.length} send(s) failed`);
  }

  await writer.close();
}

exports.remindDueSoon10m = onSchedule(
  { schedule: 'every 1 minutes', timeZone: 'Asia/Kolkata' },
  async () => {
    await runDueSoonSms();
  }
);

