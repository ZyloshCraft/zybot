import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig } from '../config.js';
import { getWarns } from './warnStore.js';
import { getAllBans } from './banStore.js';
import { getGroupLeaderboard } from './groupActivityStore.js';
import { getContact } from './contactStore.js';
import { getTacosCount } from '../commands/tacos.js';
import { getChatMessages } from './messageStore.js';
import { getCachedGroupMetadata } from '../utils/groupCache.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WRAPPED_FILE = path.resolve(__dirname, '../../wrapped-2026.json');

export const WRAPPED_UNLOCK_TS = new Date('2027-01-01T00:00:00+01:00').getTime();

const STOPWORDS = new Set([
  'pour', 'dans', 'avec', 'mais', 'plus', 'tout', 'tous', 'toute', 'toutes',
  'etre', 'être', 'avoir', 'faire', 'cest', 'quoi', 'vous', 'nous', 'elle',
  'elles', 'leur', 'leurs', 'comme', 'aussi', 'bien', 'meme', 'même', 'autre',
  'encore', 'alors', 'donc', 'quand', 'rien', 'trop', 'vrai', 'gens', 'truc',
  'juste', 'fait', 'suis', 'sont', 'était', 'etait', 'sera', 'peut', 'veux',
  'veut', 'faut', 'allez', 'aller', 'ouais', 'mdrr', 'ptdr', 'haha', 'chez',
  'sans', 'sous', 'vers', 'cette', 'cela', 'celui', 'celle', 'sauf', 'apres',
  'tacos', 'taco'
]);

const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

function cleanNum(jid) {
  return String(jid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
}

function getDateKey(ts = Date.now()) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function createEmptyUser(num, name = '') {
  return {
    number: num,
    name: name || `+${num}`,
    messages: 0,
    vocals: 0,
    vocalSeconds: 0,
    stickers: 0,
    media: 0,
    reactions: 0,
    deleted: 0,
    edited: 0,
    revives: 0,
    totalChars: 0,
    maxMsgChars: 0,
    capsMsgs: 0,
    nightMsgs: 0,
    morningMsgs: 0,
    weekendMsgs: 0,
    hours: Array(24).fill(0),
    activeDays: [],
    replyTo: {},
    replyDelays: { sum: 0, count: 0, minMs: null },
    wordCounts: {}
  };
}

function createEmptyStore() {
  return {
    published2027: false,
    lastGroupMessageAt: {},
    aliases: {},
    users: {},
    global: {
      totalMessages: 0,
      totalVocals: 0,
      totalVocalSeconds: 0,
      totalStickers: 0,
      totalMedia: 0,
      totalReactions: 0,
      totalDeleted: 0,
      totalEdited: 0,
      hours: Array(24).fill(0),
      daily: {},
      wordCounts: {},
      emojiCounts: {}
    }
  };
}

let store = null;
let saveTimer = null;
const pendingPings = new Map(); // `${groupJid}:${targetNum}` -> timestamp

export function loadWrappedStore() {
  if (store) return store;
  try {
    if (fs.existsSync(WRAPPED_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(WRAPPED_FILE, 'utf-8'));
      const empty = createEmptyStore();
      store = {
        ...empty,
        ...parsed,
        global: { ...empty.global, ...(parsed.global || {}) },
        aliases: parsed.aliases || {},
        users: parsed.users || {},
        lastGroupMessageAt: parsed.lastGroupMessageAt || {}
      };
      return store;
    }
  } catch {}
  store = createEmptyStore();
  return store;
}

export function saveWrappedStore() {
  try {
    fs.writeFileSync(WRAPPED_FILE, JSON.stringify(loadWrappedStore(), null, 2), 'utf-8');
  } catch {}
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveWrappedStore();
  }, 15000);
  if (typeof saveTimer.unref === 'function') saveTimer.unref();
}

function pruneMapTop(obj, maxKeys) {
  const entries = Object.entries(obj);
  if (entries.length <= maxKeys * 2) return obj;
  entries.sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(entries.slice(0, maxKeys));
}

function ensureUser(num, name) {
  const s = loadWrappedStore();
  if (!s.users[num]) {
    s.users[num] = createEmptyUser(num, name);
  } else if (name && !name.startsWith('+')) {
    s.users[num].name = name;
  }
  return s.users[num];
}

export function isWrappedUnlocked() {
  // Wrapped déployé pour tous les membres avant la date initiale du 1er janvier 2027.
  return true;
}

export function markWrappedPublished() {
  const s = loadWrappedStore();
  s.published2027 = true;
  saveWrappedStore();
}

export function isWrappedPublished() {
  return Boolean(loadWrappedStore().published2027);
}

export function recordWrappedMessage({
  groupJid,
  senderJid,
  pushName = '',
  text = '',
  mediaType = 'text',
  audioSeconds = 0,
  quotedSenderJid = null,
  mentionedJids = [],
  timestamp = Date.now()
}) {
  if (!groupJid || !groupJid.endsWith('@g.us')) return;
  const cfg = getConfig();
  const taverneJid = cfg.hub?.taverne || '120363421814868699@g.us';
  if (groupJid !== taverneJid) return;

  const num = cleanNum(senderJid);
  if (!num) return;

  const s = loadWrappedStore();
  const u = ensureUser(num, pushName);
  const dt = new Date(timestamp);
  const hour = dt.getHours();
  const dayOfWeek = dt.getDay();
  const dateKey = getDateKey(timestamp);

  // Réveilleur (> 2h de silence)
  const prevTs = s.lastGroupMessageAt[groupJid] || 0;
  if (prevTs > 0 && timestamp - prevTs >= 2 * 60 * 60 * 1000) {
    u.revives += 1;
  }
  s.lastGroupMessageAt[groupJid] = timestamp;

  // Temps de réponse si quelqu'un l'avait ping/cité récemment (< 30 min)
  const pingKey = `${groupJid}:${num}`;
  const pingTs = pendingPings.get(pingKey);
  if (pingTs && timestamp > pingTs && timestamp - pingTs <= 30 * 60 * 1000) {
    const delta = timestamp - pingTs;
    u.replyDelays.sum += delta;
    u.replyDelays.count += 1;
    if (u.replyDelays.minMs === null || delta < u.replyDelays.minMs) {
      u.replyDelays.minMs = delta;
    }
    pendingPings.delete(pingKey);
  }

  // Enregistrer les pings sortants (Duo + suivi temps de réponse)
  const targets = new Set();
  const qNum = cleanNum(quotedSenderJid);
  if (qNum && qNum !== num) targets.add(qNum);
  for (const m of mentionedJids || []) {
    const mNum = cleanNum(m);
    if (mNum && mNum !== num) targets.add(mNum);
  }
  for (const tNum of targets) {
    u.replyTo[tNum] = (u.replyTo[tNum] || 0) + 1;
    pendingPings.set(`${groupJid}:${tNum}`, timestamp);
  }

  // Compteurs généraux
  u.messages += 1;
  u.hours[hour] = (u.hours[hour] || 0) + 1;
  if (!u.activeDays.includes(dateKey)) u.activeDays.push(dateKey);
  if (hour >= 0 && hour < 6) u.nightMsgs += 1;
  if (hour >= 6 && hour < 10) u.morningMsgs += 1;
  if (dayOfWeek === 0 || dayOfWeek === 6) u.weekendMsgs += 1;

  s.global.totalMessages += 1;
  s.global.hours[hour] = (s.global.hours[hour] || 0) + 1;
  s.global.daily[dateKey] = (s.global.daily[dateKey] || 0) + 1;

  if (mediaType === 'audio') {
    u.vocals += 1;
    u.vocalSeconds += Math.max(0, Number(audioSeconds) || 0);
    s.global.totalVocals += 1;
    s.global.totalVocalSeconds += Math.max(0, Number(audioSeconds) || 0);
  } else if (mediaType === 'sticker') {
    u.stickers += 1;
    s.global.totalStickers += 1;
  } else if (mediaType === 'image' || mediaType === 'video') {
    u.media += 1;
    s.global.totalMedia += 1;
  }

  const cleanText = String(text || '').trim();
  if (cleanText && !cleanText.startsWith('/')) {
    const len = cleanText.length;
    u.totalChars += len;
    if (len > u.maxMsgChars) u.maxMsgChars = len;
    if (len >= 5 && /[A-ZÀÂÄÉÈÊËÏÎÔÖÙÛÜÇ]/.test(cleanText) && cleanText === cleanText.toUpperCase() && cleanText !== cleanText.toLowerCase()) {
      u.capsMsgs += 1;
    }

    const words = cleanText
      .toLowerCase()
      .replace(/https?:\/\/\S+/g, '')
      .replace(/[^a-zàâäéèêëïîôöùûüç0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !STOPWORDS.has(w) && !/^\d+$/.test(w));

    for (const w of words) {
      u.wordCounts[w] = (u.wordCounts[w] || 0) + 1;
      s.global.wordCounts[w] = (s.global.wordCounts[w] || 0) + 1;
    }
    u.wordCounts = pruneMapTop(u.wordCounts, 40);
    s.global.wordCounts = pruneMapTop(s.global.wordCounts, 120);

    const emojis = cleanText.match(EMOJI_RE) || [];
    for (const em of emojis) {
      s.global.emojiCounts[em] = (s.global.emojiCounts[em] || 0) + 1;
    }
    s.global.emojiCounts = pruneMapTop(s.global.emojiCounts, 40);
  }

  scheduleSave();
}

export function recordWrappedReaction({ groupJid, senderJid, pushName = '', emoji = '' }) {
  if (!groupJid || !groupJid.endsWith('@g.us')) return;
  const cfg = getConfig();
  const taverneJid = cfg.hub?.taverne || '120363421814868699@g.us';
  if (groupJid !== taverneJid) return;
  const num = cleanNum(senderJid);
  if (!num) return;

  const s = loadWrappedStore();
  const u = ensureUser(num, pushName);
  u.reactions += 1;
  s.global.totalReactions += 1;
  if (emoji) {
    s.global.emojiCounts[emoji] = (s.global.emojiCounts[emoji] || 0) + 1;
  }
  scheduleSave();
}

export function recordWrappedDelete(senderJid) {
  const num = cleanNum(senderJid);
  if (!num) return;
  const s = loadWrappedStore();
  const u = ensureUser(num, '');
  u.deleted += 1;
  s.global.totalDeleted += 1;
  scheduleSave();
}

export function recordWrappedEdit(senderJid) {
  const num = cleanNum(senderJid);
  if (!num) return;
  const s = loadWrappedStore();
  const u = ensureUser(num, '');
  u.edited += 1;
  s.global.totalEdited += 1;
  scheduleSave();
}

function computeLongestStreak(days = []) {
  if (!days.length) return 0;
  const sorted = [...new Set(days)].sort();
  let best = 1;
  let cur = 1;
  for (let i = 1; i < sorted.length; i++) {
    const prev = new Date(`${sorted[i - 1]}T00:00:00Z`).getTime();
    const curr = new Date(`${sorted[i]}T00:00:00Z`).getTime();
    if (curr - prev === 86400000) {
      cur += 1;
      if (cur > best) best = cur;
    } else {
      cur = 1;
    }
  }
  return best;
}

function resolveName(num, fallback = '') {
  const c = getContact(num);
  return c?.notify || c?.name || fallback || `+${num}`;
}

export function linkWrappedIdentity(idA, idB) {
  const a = cleanNum(idA);
  const b = cleanNum(idB);
  if (!a || !b || a === b || a.length < 5 || b.length < 5) return;
  const s = loadWrappedStore();
  if (!s.aliases) s.aliases = {};
  const listA = Array.isArray(s.aliases[a]) ? s.aliases[a] : [];
  const listB = Array.isArray(s.aliases[b]) ? s.aliases[b] : [];
  let changed = false;
  if (!listA.includes(b)) {
    s.aliases[a] = [...listA, b];
    changed = true;
  }
  if (!listB.includes(a)) {
    s.aliases[b] = [...listB, a];
    changed = true;
  }
  if (changed) scheduleSave();
}

export async function syncWrappedIdentities(sock) {
  if (!sock) return;
  if (sock.user?.id && sock.user?.lid) {
    linkWrappedIdentity(sock.user.id, sock.user.lid);
  }
  const cfg = getConfig();
  const taverneJid = cfg.hub?.taverne || '120363421814868699@g.us';
  try {
    const meta = await getCachedGroupMetadata(sock, taverneJid);
    for (const p of meta?.participants || []) {
      const pn = p.phoneNumber || (p.jid && p.jid.endsWith('@s.whatsapp.net') ? p.jid : null) || (p.id && p.id.endsWith('@s.whatsapp.net') ? p.id : null);
      const lid = p.lid || (p.id && p.id.endsWith('@lid') ? p.id : null);
      if (pn && lid) linkWrappedIdentity(pn, lid);
      if (pn && p.id && pn !== p.id) linkWrappedIdentity(pn, p.id);
    }
  } catch {}
}

function getLinkedIds(num) {
  const s = loadWrappedStore();
  const visited = new Set([num]);
  const queue = [num];
  while (queue.length > 0) {
    const cur = queue.shift();
    const neighbors = s.aliases?.[cur] || [];
    for (const n of neighbors) {
      if (n && !visited.has(n)) {
        visited.add(n);
        queue.push(n);
      }
    }
  }
  return Array.from(visited);
}

function mergeUserEntries(ids, primaryNum) {
  const s = loadWrappedStore();
  const merged = createEmptyUser(primaryNum, resolveName(primaryNum));
  const activeDaysSet = new Set();

  for (const id of ids) {
    const entry = s.users?.[id];
    if (!entry) continue;
    if (entry.name && !entry.name.startsWith('+') && merged.name.startsWith('+')) {
      merged.name = entry.name;
    }
    merged.messages += entry.messages || 0;
    merged.vocals += entry.vocals || 0;
    merged.vocalSeconds += entry.vocalSeconds || 0;
    merged.stickers += entry.stickers || 0;
    merged.media += entry.media || 0;
    merged.reactions += entry.reactions || 0;
    merged.deleted += entry.deleted || 0;
    merged.edited += entry.edited || 0;
    merged.revives += entry.revives || 0;
    merged.totalChars += entry.totalChars || 0;
    if ((entry.maxMsgChars || 0) > merged.maxMsgChars) merged.maxMsgChars = entry.maxMsgChars || 0;
    merged.capsMsgs += entry.capsMsgs || 0;
    merged.nightMsgs += entry.nightMsgs || 0;
    merged.morningMsgs += entry.morningMsgs || 0;
    merged.weekendMsgs += entry.weekendMsgs || 0;

    for (let h = 0; h < 24; h++) {
      merged.hours[h] = (merged.hours[h] || 0) + (entry.hours?.[h] || 0);
    }
    for (const d of entry.activeDays || []) activeDaysSet.add(d);
    for (const [k, v] of Object.entries(entry.replyTo || {})) {
      merged.replyTo[k] = (merged.replyTo[k] || 0) + v;
    }
    for (const [w, c] of Object.entries(entry.wordCounts || {})) {
      merged.wordCounts[w] = (merged.wordCounts[w] || 0) + c;
    }
    if (entry.replyDelays) {
      merged.replyDelays.sum += entry.replyDelays.sum || 0;
      merged.replyDelays.count += entry.replyDelays.count || 0;
      if (
        entry.replyDelays.minMs !== null &&
        entry.replyDelays.minMs !== undefined &&
        (merged.replyDelays.minMs === null || entry.replyDelays.minMs < merged.replyDelays.minMs)
      ) {
        merged.replyDelays.minMs = entry.replyDelays.minMs;
      }
    }
  }

  merged.activeDays = Array.from(activeDaysSet);
  return merged;
}

function hydrateFromHistoryIfEmpty(u, taverneJid, idSet) {
  if (u.messages > 0) return;
  const history = getChatMessages(taverneJid, 50000);
  if (!history || !history.length) return;
  const activeDaysSet = new Set(u.activeDays || []);

  for (const item of history) {
    const sNum = cleanNum(item?.sender);
    if (!sNum || !idSet.has(sNum)) continue;
    if (item.pushName && u.name.startsWith('+')) u.name = item.pushName;
    const ts = item.timestamp || Date.now();
    const dt = new Date(ts);
    const hour = dt.getHours();
    const dayOfWeek = dt.getDay();
    const dateKey = getDateKey(ts);

    u.messages += 1;
    u.hours[hour] = (u.hours[hour] || 0) + 1;
    activeDaysSet.add(dateKey);
    if (hour >= 0 && hour < 6) u.nightMsgs += 1;
    if (hour >= 6 && hour < 10) u.morningMsgs += 1;
    if (dayOfWeek === 0 || dayOfWeek === 6) u.weekendMsgs += 1;

    const cleanText = String(item.text || '').trim();
    if (cleanText && !cleanText.startsWith('/')) {
      const len = cleanText.length;
      u.totalChars += len;
      if (len > u.maxMsgChars) u.maxMsgChars = len;
      if (len >= 5 && /[A-ZÀÂÄÉÈÊËÏÎÔÖÙÛÜÇ]/.test(cleanText) && cleanText === cleanText.toUpperCase() && cleanText !== cleanText.toLowerCase()) {
        u.capsMsgs += 1;
      }
      const words = cleanText
        .toLowerCase()
        .replace(/https?:\/\/\S+/g, '')
        .replace(/[^a-zàâäéèêëïîôöùûüç0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 4 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
      for (const w of words) {
        u.wordCounts[w] = (u.wordCounts[w] || 0) + 1;
      }
    }
  }
  u.activeDays = Array.from(activeDaysSet);
}

export function getUserWrapped(target) {
  const num = cleanNum(target);
  if (!num) return null;
  const ids = getLinkedIds(num);
  const idSet = new Set(ids);
  const u = mergeUserEntries(ids, num);

  const cfg = getConfig();
  const taverneJid = cfg.hub?.taverne || '120363421814868699@g.us';
  hydrateFromHistoryIfEmpty(u, taverneJid, idSet);

  const lb = getGroupLeaderboard(taverneJid, 500, 'all');
  let rank = null;
  let activityMsgs = 0;
  lb.leaderboard.forEach((x, idx) => {
    if (idSet.has(cleanNum(x.id))) {
      activityMsgs += x.count || 0;
      if (rank === null || idx + 1 < rank) rank = idx + 1;
    }
  });
  const totalMsgs = Math.max(u.messages, activityMsgs);

  // Heure de pic
  let peakHour = 0;
  for (let h = 1; h < 24; h++) {
    if ((u.hours[h] || 0) > (u.hours[peakHour] || 0)) peakHour = h;
  }

  // Duo préféré
  const duoEntries = Object.entries(u.replyTo || {}).sort((a, b) => b[1] - a[1]);
  const topDuo = duoEntries[0]
    ? { number: duoEntries[0][0], name: resolveName(duoEntries[0][0]), count: duoEntries[0][1] }
    : null;

  // Mot signature
  const topWords = Object.entries(u.wordCounts || {})
    .filter(([word]) => !STOPWORDS.has(word))
    .sort((a, b) => b[1] - a[1]);
  const signatureWord = topWords[0] ? { word: topWords[0][0], count: topWords[0][1] } : null;

  const avgChars = u.messages > 0 ? Math.round(u.totalChars / u.messages) : 0;
  const capsPercent = u.messages > 0 ? Math.round((u.capsMsgs / u.messages) * 100) : 0;
  const nightPercent = u.messages > 0 ? Math.round((u.nightMsgs / u.messages) * 100) : 0;
  const morningPercent = u.messages > 0 ? Math.round((u.morningMsgs / u.messages) * 100) : 0;
  const weekendPercent = u.messages > 0 ? Math.round((u.weekendMsgs / u.messages) * 100) : 0;
  const avgReplySec = u.replyDelays?.count > 0 ? Math.round(u.replyDelays.sum / u.replyDelays.count / 1000) : null;
  const fastestReplySec = u.replyDelays?.minMs !== null && u.replyDelays?.minMs !== undefined
    ? Math.max(1, Math.round(u.replyDelays.minMs / 1000))
    : null;
  const streak = computeLongestStreak(u.activeDays);
  const warnsCount = Math.max(0, ...ids.map((id) => (getWarns(id) || []).length));
  const tacosCount = ids.reduce((acc, id) => acc + getTacosCount(id), 0);

  let resolvedDisplayName = resolveName(num, '');
  if (resolvedDisplayName.startsWith('+')) {
    for (const id of ids) {
      const candidate = resolveName(id, '');
      if (!candidate.startsWith('+')) {
        resolvedDisplayName = candidate;
        break;
      }
    }
  }
  if (resolvedDisplayName.startsWith('+') && u.name && !u.name.startsWith('+')) {
    resolvedDisplayName = u.name;
  }

  // Profil automatique
  let archetype = 'Habitué de la Taverne';
  if (nightPercent >= 30) archetype = 'Oiseau de nuit';
  else if (u.vocals >= 15) archetype = 'Machine à vocaux';
  else if (u.stickers >= 30) archetype = 'Roi du Sticker';
  else if (avgChars >= 80) archetype = 'Écrivain de Pavés';
  else if (tacosCount >= 5) archetype = 'Client VIP du Tacos';
  else if (streak >= 7) archetype = 'Pilier Régulier';

  return {
    number: num,
    name: resolvedDisplayName,
    archetype,
    rank,
    totalMembers: lb.leaderboard.length,
    totalMessages: totalMsgs,
    vocals: u.vocals,
    vocalMinutes: Math.round((u.vocalSeconds / 60) * 10) / 10,
    stickers: u.stickers,
    media: u.media,
    reactions: u.reactions,
    deleted: u.deleted,
    edited: u.edited,
    revives: u.revives,
    avgChars,
    maxMsgChars: u.maxMsgChars,
    capsPercent,
    nightPercent,
    morningPercent,
    weekendPercent,
    peakHour,
    streak,
    activeDaysCount: (u.activeDays || []).length,
    avgReplySec,
    fastestReplySec,
    topDuo,
    signatureWord,
    warnsCount,
    tacosCount
  };
}

export function getGlobalWrapped() {
  const s = loadWrappedStore();
  const cfg = getConfig();
  const taverneJid = cfg.hub?.taverne || '120363421814868699@g.us';
  const lb = getGroupLeaderboard(taverneJid, 500, 'all');

  const usersArr = Object.values(s.users || {});
  const pickTop = (fn) => {
    let best = null;
    let bestVal = 0;
    for (const u of usersArr) {
      const val = fn(u);
      if (val > bestVal) {
        bestVal = val;
        best = { number: u.number, name: resolveName(u.number, u.name), value: val };
      }
    }
    return best;
  };

  let peakHour = 0;
  for (let h = 1; h < 24; h++) {
    if ((s.global.hours[h] || 0) > (s.global.hours[peakHour] || 0)) peakHour = h;
  }

  const dailyEntries = Object.entries(s.global.daily || {}).sort((a, b) => b[1] - a[1]);
  const peakDay = dailyEntries[0] ? { date: dailyEntries[0][0], count: dailyEntries[0][1] } : null;

  const topWords = Object.entries(s.global.wordCounts || {})
    .filter(([word]) => !STOPWORDS.has(word))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([word, count]) => ({ word, count }));

  const topEmojis = Object.entries(s.global.emojiCounts || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([emoji, count]) => ({ emoji, count }));

  return {
    totalMessages: Math.max(s.global.totalMessages, lb.totalMessages || 0),
    totalVocals: s.global.totalVocals,
    totalVocalMinutes: Math.round((s.global.totalVocalSeconds / 60) * 10) / 10,
    totalStickers: s.global.totalStickers,
    totalMedia: s.global.totalMedia,
    totalReactions: s.global.totalReactions,
    totalDeleted: s.global.totalDeleted,
    totalEdited: s.global.totalEdited,
    totalBans: getAllBans().length,
    peakHour,
    peakDay,
    topWords,
    topEmojis,
    topTalkers: lb.leaderboard.slice(0, 3).map((u, i) => ({ rank: i + 1, name: u.name, count: u.count })),
    trophies: {
      nightOwl: pickTop((u) => u.nightMsgs || 0),
      vocalKing: pickTop((u) => u.vocals || 0),
      stickerKing: pickTop((u) => u.stickers || 0),
      reviver: pickTop((u) => u.revives || 0),
      deleter: pickTop((u) => u.deleted || 0),
      editor: pickTop((u) => u.edited || 0),
      longestStreak: pickTop((u) => computeLongestStreak(u.activeDays || [])),
      biggestPave: pickTop((u) => u.maxMsgChars || 0)
    }
  };
}
