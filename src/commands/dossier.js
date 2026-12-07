import { normalizeMessageContent } from '@whiskeysockets/baileys';
import { replyOrEdit } from '../utils/stealth.js';
import { formatLong, formatUsage } from '../utils/ui.js';
import { searchMessageHistory, findSenderByPushName } from '../services/messageStore.js';
import { getContact, searchContactByPseudo } from '../services/contactStore.js';
import { getWarns } from '../services/warnStore.js';
import { getAllBans } from '../services/banStore.js';
import { getActiveMutesForNumber } from '../services/muteStore.js';

const STOPWORDS = new Set([
  'pour', 'dans', 'avec', 'mais', 'plus', 'tout', 'tous', 'toute', 'toutes',
  'etre', 'être', 'avoir', 'faire', 'cest', 'quoi', 'vous', 'nous', 'elle',
  'elles', 'leur', 'leurs', 'comme', 'aussi', 'bien', 'meme', 'même', 'autre',
  'encore', 'alors', 'donc', 'quand', 'rien', 'trop', 'vrai', 'gens', 'truc',
  'juste', 'faire', 'fait', 'suis', 'sont', 'était', 'etait', 'sera', 'peut',
  'veux', 'veut', 'faut', 'allez', 'aller', 'ouais', 'mdrr', 'ptdr', 'haha'
]);

function extractTopWords(items, limit = 5) {
  const counts = new Map();
  for (const m of items) {
    const words = String(m.text || '')
      .toLowerCase()
      .replace(/https?:\/\/\S+/g, '')
      .replace(/[^a-zàâäéèêëïîôöùûüç0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
    for (const w of words) {
      counts.set(w, (counts.get(w) || 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([word, count]) => `\`${word}\` (${count})`);
}

function getPeakHour(items) {
  if (!items.length) return 'N/A';
  const hours = new Array(24).fill(0);
  for (const m of items) {
    if (m.timestamp) {
      const h = new Date(m.timestamp).getHours();
      hours[h] += 1;
    }
  }
  let bestH = 0;
  for (let h = 1; h < 24; h++) {
    if (hours[h] > hours[bestH]) bestH = h;
  }
  return `${String(bestH).padStart(2, '0')}h (${hours[bestH]} msgs)`;
}

export default {
  name: 'dossier',
  aliases: ['fiche'],
  description: 'Affiche le dossier complet 15j d\'un membre (activité, mots clés, casier)',
  adminOnly: true,
  async execute({ sock, msg, jid, args }) {
    const rawContent = msg.message;
    const normalized = normalizeMessageContent(rawContent) || rawContent;
    const contextInfo =
      normalized?.extendedTextMessage?.contextInfo ||
      normalized?.[Object.keys(normalized || {})[0]]?.contextInfo;

    let targetNum = null;
    if (contextInfo?.participant && contextInfo?.quotedMessage) {
      targetNum = contextInfo.participant.split('@')[0].split(':')[0];
    } else if (contextInfo?.mentionedJid?.length) {
      targetNum = contextInfo.mentionedJid[0].split('@')[0].split(':')[0];
    } else if (args[0]) {
      const clean = args[0].replace(/^@/, '').trim();
      const digits = clean.replace(/[^0-9]/g, '');
      if (digits.length >= 6) {
        targetNum = digits;
      } else {
        const found = findSenderByPushName(clean, jid) || searchContactByPseudo(clean);
        if (found?.sender || found?.id) {
          targetNum = (found.sender || found.id).split('@')[0].split(':')[0];
        }
      }
    }

    if (!targetNum) {
      await replyOrEdit(sock, jid, msg, formatUsage('/dossier @membre', 'Mentionnez un membre, répondez à son message ou indiquez son pseudo/numéro.'));
      return;
    }

    const contact = getContact(targetNum);
    const displayName = contact?.notify || contact?.name || `+${targetNum}`;
    const history = searchMessageHistory({ sender: targetNum, limit: 1000 });
    const items = history.items || [];

    const warns = getWarns(targetNum) || [];
    const bans = getAllBans().filter((b) => String(b.number || '').replace(/[^0-9]/g, '') === targetNum);
    const mutes = getActiveMutesForNumber(targetNum) || [];

    const topWords = extractTopWords(items, 5);
    const peakHour = getPeakHour(items);
    const recentMsgs = items.slice(0, 3).map((m) => {
      const dt = m.timestamp
        ? new Date(m.timestamp).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
        : '';
      const txt = String(m.text || '').replace(/\s+/g, ' ').trim();
      const short = txt.length > 70 ? `${txt.slice(0, 67)}...` : txt;
      return `[${dt}] "${short}"`;
    });

    const sections = [
      {
        heading: 'Activité (15 derniers jours)',
        items: [
          `Messages enregistrés : ${items.length}`,
          `Heure de pic : ${peakHour}`,
          `Mots fréquents : ${topWords.length ? topWords.join(', ') : 'Aucun'}`
        ]
      },
      {
        heading: 'Casier',
        items: [
          `Warns : ${warns.length}/3 · Bans : ${bans.length} · Mutes actifs : ${mutes.length}`
        ]
      }
    ];

    if (recentMsgs.length > 0) {
      sections.push({
        heading: 'Derniers messages',
        items: recentMsgs
      });
    }

    await replyOrEdit(
      sock,
      jid,
      msg,
      formatLong({
        title: `Dossier · ${displayName}`,
        subtitle: `+${targetNum}`,
        sections
      })
    );
  }
};
