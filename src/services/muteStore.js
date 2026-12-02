import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MUTES_FILE = path.resolve(__dirname, '../../mutes.json');

export const MUTE_MAX_MESSAGES = 5;

// Map key: `${groupJid}:${cleanNumber}` -> { groupJid, number, jid, name, reason, mutedBy, mutedByName, expiresAt, count, createdAt }
let mutesMap = {};

function cleanNum(val) {
  return String(val || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
}

function makeKey(groupJid, target) {
  const num = cleanNum(target);
  if (!groupJid || !num) return '';
  return `${groupJid}:${num}`;
}

export function loadMutes() {
  try {
    if (fs.existsSync(MUTES_FILE)) {
      const raw = fs.readFileSync(MUTES_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        mutesMap = parsed;
      }
    }
  } catch (err) {
    console.error('[MuteStore] Erreur chargement mutes.json:', err.message);
  }
}

export function saveMutes() {
  try {
    fs.writeFileSync(MUTES_FILE, JSON.stringify(mutesMap, null, 2), 'utf-8');
  } catch (err) {
    console.error('[MuteStore] Erreur sauvegarde mutes.json:', err.message);
  }
}

loadMutes();

export function parseMuteDuration(str) {
  if (!str) return null;
  const match = String(str).trim().match(/^(\d+)(s|m|h|j|d)$/i);
  if (!match) return null;
  const val = parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  if (val <= 0) return null;
  if (unit === 's') return val * 1000;
  if (unit === 'm') return val * 60 * 1000;
  if (unit === 'h') return val * 60 * 60 * 1000;
  if (unit === 'j' || unit === 'd') return val * 24 * 60 * 60 * 1000;
  return null;
}

export function addMute({ groupJid, target, name, reason = 'Mute temporaire', durationMs = 10 * 60 * 1000, mutedBy = '', mutedByName = 'Admin' }) {
  const key = makeKey(groupJid, target);
  if (!key) return null;
  const number = cleanNum(target);
  const entry = {
    groupJid,
    number,
    jid: target.includes('@') ? target : `${number}@s.whatsapp.net`,
    name: name || `+${number}`,
    reason: reason || 'Mute temporaire',
    mutedBy: cleanNum(mutedBy),
    mutedByName: mutedByName || 'Admin',
    createdAt: Date.now(),
    expiresAt: Date.now() + durationMs,
    count: 0
  };
  mutesMap[key] = entry;
  saveMutes();
  return entry;
}

export function removeMute(groupJid, target) {
  const key = makeKey(groupJid, target);
  if (!key || !mutesMap[key]) return false;
  delete mutesMap[key];
  saveMutes();
  return true;
}

export function getActiveMute(groupJid, target) {
  const key = makeKey(groupJid, target);
  if (!key) return null;
  const entry = mutesMap[key];
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    delete mutesMap[key];
    saveMutes();
    return null;
  }
  return entry;
}

export function recordMuteMessage(groupJid, target) {
  const entry = getActiveMute(groupJid, target);
  if (!entry) return null;
  entry.count = (entry.count || 0) + 1;
  saveMutes();
  return {
    ...entry,
    shouldBan: entry.count >= MUTE_MAX_MESSAGES
  };
}

export function listGroupMutes(groupJid) {
  const now = Date.now();
  let changed = false;
  const res = [];
  for (const [k, entry] of Object.entries(mutesMap)) {
    if (now >= entry.expiresAt) {
      delete mutesMap[k];
      changed = true;
      continue;
    }
    if (!groupJid || entry.groupJid === groupJid) {
      res.push(entry);
    }
  }
  if (changed) saveMutes();
  return res;
}

export function getActiveMutesForNumber(target) {
  const num = cleanNum(target);
  if (!num) return [];
  return listGroupMutes(null).filter((m) => m.number === num);
}
