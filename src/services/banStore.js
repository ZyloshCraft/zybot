import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BANS_FILE = path.resolve(__dirname, '../../bans.json');

let bansCache = null;

export function loadBans() {
  try {
    if (fs.existsSync(BANS_FILE)) {
      const raw = fs.readFileSync(BANS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      bansCache = Array.isArray(parsed) ? parsed : [];
    } else {
      bansCache = [];
      saveBans(bansCache);
    }
  } catch (err) {
    console.error('[BanStore] Erreur chargement bans.json:', err.message);
    bansCache = [];
  }
  return bansCache;
}

export function saveBans(list) {
  try {
    bansCache = list;
    fs.writeFileSync(BANS_FILE, JSON.stringify(list, null, 2), 'utf-8');
  } catch (err) {
    console.error('[BanStore] Erreur sauvegarde bans.json:', err.message);
  }
}

export function addBanRecord({
  targetJid,
  targetNumber,
  targetName,
  reason = 'Aucune raison précisée',
  bannedByJid = '',
  bannedByName = '',
  groupJid = '',
  groupName = ''
}) {
  const list = loadBans();
  const cleanNum = String(targetNumber || targetJid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
  const entry = {
    id: `ban_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    targetJid: targetJid || `${cleanNum}@s.whatsapp.net`,
    number: cleanNum,
    name: targetName || (cleanNum ? `+${cleanNum}` : 'Membre'),
    reason: String(reason || 'Aucune raison précisée').trim(),
    bannedByJid: bannedByJid || '',
    bannedByNumber: bannedByJid ? bannedByJid.split('@')[0].split(':')[0].replace(/[^0-9]/g, '') : '',
    bannedByName: bannedByName || 'Modération',
    groupJid: groupJid || '',
    groupName: groupName || "Taverne d'Ionia",
    timestamp: Date.now()
  };

  list.unshift(entry);
  saveBans(list);
  return entry;
}

export function getAllBans() {
  return loadBans();
}

export function deleteBanRecord(id) {
  const list = loadBans();
  const idx = list.findIndex((b) => b.id === id);
  if (idx === -1) return false;
  list.splice(idx, 1);
  saveBans(list);
  return true;
}

export function removeBanByNumber(target) {
  const cleanNum = String(target || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
  if (!cleanNum) return 0;
  const list = loadBans();
  const filtered = list.filter((b) => b.number !== cleanNum);
  const removed = list.length - filtered.length;
  if (removed > 0) {
    saveBans(filtered);
  }
  return removed;
}
