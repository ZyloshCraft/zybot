import { normalizeMessageContent } from '@whiskeysockets/baileys';
import { getGroupLeaderboard } from '../services/groupActivityStore.js';
import { getWarns } from '../services/warnStore.js';
import { getContact } from '../services/contactStore.js';
import { getCachedGroupMetadata } from '../utils/groupCache.js';
import { replyOrEdit } from '../utils/stealth.js';
import { formatLong } from '../utils/ui.js';
import { getConfig, getCommandsGroupJid } from '../config.js';

const DEFAULT_TAVERNE_JID = '120363421814868699@g.us';
export const PROFIL_COOLDOWN_MS = 10 * 60 * 1000;
const profilLastUsed = new Map();

export function clearProfilCooldowns() {
  profilLastUsed.clear();
}

function findRankInLeaderboard(leaderboard, cleanNum) {
  const idx = leaderboard.findIndex((u) => {
    const uNum = (u.id || '').split('@')[0].split(':')[0];
    return uNum === cleanNum;
  });
  if (idx === -1) return { rank: null, count: 0 };
  return { rank: idx + 1, count: leaderboard[idx].count || 0 };
}

export default {
  name: 'profil',
  aliases: ['profile', 'stats'],
  description: 'Affiche votre classement d\'activité (Global, 30j, 7j) et vos avertissements',
  async execute({ sock, msg, jid, isOwner }) {
    const senderJid = msg.key.participant || msg.key.remoteJid;
    const senderNum = (senderJid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '') || senderJid;

    if (!isOwner && senderNum) {
      const now = Date.now();
      const lastUsed = profilLastUsed.get(senderNum) || 0;
      if (now - lastUsed < PROFIL_COOLDOWN_MS) {
        try {
          await sock.sendMessage(jid, { react: { text: '⏳', key: msg.key } });
        } catch {}
        return;
      }
      profilLastUsed.set(senderNum, now);
    }

    const rawContent = msg.message;
    const normalized = normalizeMessageContent(rawContent) || rawContent;
    const contextInfo =
      normalized?.extendedTextMessage?.contextInfo ||
      normalized?.[Object.keys(normalized || {})[0]]?.contextInfo;

    let targetJid = senderJid;

    if (contextInfo?.mentionedJid?.length) {
      targetJid = contextInfo.mentionedJid[0];
    } else if (contextInfo?.participant) {
      targetJid = contextInfo.participant;
    }

    const cleanNum = targetJid.split('@')[0].split(':')[0];
    const taverneJid = getConfig().hub?.taverne || DEFAULT_TAVERNE_JID;
    const commandsGroupJid = getCommandsGroupJid();
    // Appelée depuis le groupe commandes, /profil affiche toujours le classement de la Taverne
    const isCommandsGroup = Boolean(commandsGroupJid) && jid === commandsGroupJid;
    const targetGroup = jid.endsWith('@g.us') && !isCommandsGroup ? jid : taverneJid;

    let groupName = "Taverne d'Ionia";
    try {
      const meta = await getCachedGroupMetadata(sock, targetGroup);
      if (meta?.subject) groupName = meta.subject;
    } catch {}

    const allData = getGroupLeaderboard(targetGroup, 500, 'all');
    const monthData = getGroupLeaderboard(targetGroup, 500, 'month');
    const weekData = getGroupLeaderboard(targetGroup, 500, 'week');

    const allStats = findRankInLeaderboard(allData.leaderboard, cleanNum);
    const monthStats = findRankInLeaderboard(monthData.leaderboard, cleanNum);
    const weekStats = findRankInLeaderboard(weekData.leaderboard, cleanNum);

    const warns = getWarns(cleanNum) || [];
    const contact = getContact(cleanNum) || getContact(targetJid);
    const displayName = contact?.notify || contact?.name || (targetJid === senderJid ? msg.pushName : null) || `+${cleanNum}`;

    const formatStat = (s) => (s.rank ? `#${s.rank} (${s.count || 0} msgs)` : 'Non classé (0 msg)');

    const profileText = formatLong({
      title: `Profil · ${displayName}`,
      subtitle: `Groupe : ${groupName}`,
      sections: [{
        items: [
          `Global : ${formatStat(allStats)}`,
          `30 jours : ${formatStat(monthStats)}`,
          `7 jours : ${formatStat(weekStats)}`,
          `Avertissements : ${warns.length}/3`
        ]
      }]
    });
    await replyOrEdit(sock, jid, msg, profileText);
  }
};
