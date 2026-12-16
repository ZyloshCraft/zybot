import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { replyOrEdit } from '../utils/stealth.js';
import { formatLong } from '../utils/ui.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TACOS_FILE = path.resolve(__dirname, '../../tacos.json');

const TACOS_COOLDOWN_MS = 60 * 60 * 1000;
const tacosLastUsed = new Map();
const vipFreeNext = new Set();

export function clearTacosCooldowns() {
  tacosLastUsed.clear();
  vipFreeNext.clear();
}

function loadTacosStats() {
  try {
    if (fs.existsSync(TACOS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(TACOS_FILE, 'utf-8'));
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {}
  return {};
}

function saveTacosStats(stats) {
  try {
    fs.writeFileSync(TACOS_FILE, JSON.stringify(stats, null, 2), 'utf-8');
  } catch {}
}

export function getTacosCount(target) {
  const num = String(target || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
  if (!num) return 0;
  const stats = loadTacosStats();
  return stats[num]?.count || 0;
}

export function setTacosCount(target, count, name = '') {
  const num = String(target || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
  if (!num) return 0;
  const nextCount = Math.max(0, Math.floor(Number(count) || 0));
  const stats = loadTacosStats();
  const prevName = stats[num]?.name || name || `+${num}`;
  stats[num] = { name: prevName, count: nextCount };
  saveTacosStats(stats);
  return nextCount;
}

export function getAllTacos() {
  const stats = loadTacosStats();
  return Object.entries(stats)
    .map(([number, u]) => ({
      number,
      name: u?.name || `+${number}`,
      count: Number(u?.count) || 0
    }))
    .sort((a, b) => b.count - a.count);
}

const TACOS_LINES = [
  'Bonjour, asseyez-vous, on va vous servir votre tacos.',
  'Installez-vous confortablement, votre tacos arrive.',
  'Prenez place, le chef sort votre tacos du grill.',
  'Bienvenue ! Asseyez-vous deux minutes, ça arrive chaud.',
  'Posez-vous là, on vous apporte votre commande.'
];

const RARITIES = [
  { label: 'Classique', weight: 55, noteMin: 6, noteMax: 8 },
  { label: 'Gratiné', weight: 25, noteMin: 7, noteMax: 9 },
  { label: 'Légendaire', weight: 12, noteMin: 9, noteMax: 10 },
  { label: 'Tacos maudit à l\'ananas', weight: 8, noteMin: 1, noteMax: 3 }
];

function pickRarity() {
  const total = RARITIES.reduce((s, r) => s + r.weight, 0);
  let roll = Math.random() * total;
  for (const r of RARITIES) {
    roll -= r.weight;
    if (roll <= 0) {
      const note = Math.floor(Math.random() * (r.noteMax - r.noteMin + 1)) + r.noteMin;
      return { label: r.label, note };
    }
  }
  return { label: 'Classique', note: 7 };
}

export default {
  name: 'tacos',
  aliases: ['taco'],
  description: 'Sert un tacos virtuel avec rareté, easter eggs et classement (/tacos top)',
  async execute({ sock, msg, jid, args = [], isOwner, isAdmin }) {
    if (args[0]?.toLowerCase() === 'top') {
      if (!isOwner && !isAdmin) {
        try {
          await sock.sendMessage(jid, { react: { text: '🔒', key: msg.key } });
        } catch {}
        return;
      }
      const stats = loadTacosStats();
      const sorted = Object.entries(stats)
        .map(([num, u]) => ({ num, name: u.name || `+${num}`, count: u.count || 0 }))
        .filter((u) => u.count > 0)
        .sort((a, b) => b.count - a.count)
        .slice(0, 10);

      const text = sorted.length
        ? formatLong({
            title: 'Tacos · Classement',
            sections: [{ items: sorted.map((u, i) => `${i + 1}. *${u.name}* — ${u.count} tacos`) }]
          })
        : '*Tacos · Classement* — Aucun tacos servi pour le moment.';

      await replyOrEdit(sock, jid, msg, text);
      return;
    }

    const senderJid = msg.key.participant || msg.key.remoteJid;
    const senderNum = (senderJid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '') || senderJid;

    if (!isOwner && senderNum) {
      if (vipFreeNext.has(senderNum)) {
        vipFreeNext.delete(senderNum);
      } else {
        const now = Date.now();
        const lastUsed = tacosLastUsed.get(senderNum) || 0;
        if (now - lastUsed < TACOS_COOLDOWN_MS) {
          try {
            await sock.sendMessage(jid, { react: { text: '⏳', key: msg.key } });
          } catch {}
          return;
        }
        tacosLastUsed.set(senderNum, now);
      }
    }

    // Incrémenter le compteur
    const stats = loadTacosStats();
    const displayName = msg.pushName || `+${senderNum}`;
    if (!stats[senderNum]) stats[senderNum] = { name: displayName, count: 0 };
    stats[senderNum].name = displayName;
    stats[senderNum].count += 1;
    const totalCount = stats[senderNum].count;
    saveTacosStats(stats);

    // 1 chance sur 15 : événement rare / easter egg
    const eggRoll = Math.floor(Math.random() * 15);
    if (eggRoll === 0) {
      await replyOrEdit(
        sock,
        jid,
        msg,
        `*Serveur* : _Le serveur s'est trompé de table et vous sert une salade verte..._\nNote du chef : 0/10 · Total : ${totalCount} tacos`
      );
      return;
    }
    if (eggRoll === 1) {
      await replyOrEdit(
        sock,
        jid,
        msg,
        `*Serveur* : _Oups, le chef a oublié la sauce. Tacos sec garanti._\nNote du chef : 2/10 · Total : ${totalCount} tacos`
      );
      return;
    }
    if (eggRoll === 2 && senderNum) {
      vipFreeNext.add(senderNum);
      await replyOrEdit(
        sock,
        jid,
        msg,
        `*Serveur* : _Tacos VIP offert par la maison ! Votre prochain /tacos est sans attente._\nRareté : VIP · Note : 10/10 · Total : ${totalCount} tacos`
      );
      return;
    }

    const line = TACOS_LINES[Math.floor(Math.random() * TACOS_LINES.length)];
    const { label, note } = pickRarity();
    await replyOrEdit(
      sock,
      jid,
      msg,
      `*Serveur* : _${line}_\nRareté : *${label}* · Note du chef : ${note}/10 · Total : ${totalCount} tacos`
    );
  }
};
