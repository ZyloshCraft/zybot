import { normalizeMessageContent } from '@whiskeysockets/baileys';
import { getGroupLeaderboard } from '../services/groupActivityStore.js';
import { getWarns } from '../services/warnStore.js';
import { getContact } from '../services/contactStore.js';
import { getCachedGroupMetadata } from '../utils/groupCache.js';
import { replyOrEdit } from '../utils/stealth.js';

const TAVERNE_JID = '120363421814868699@g.us';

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
  async execute({ sock, msg, jid }) {
    const rawContent = msg.message;
    const normalized = normalizeMessageContent(rawContent) || rawContent;
    const contextInfo =
      normalized?.extendedTextMessage?.contextInfo ||
      normalized?.[Object.keys(normalized || {})[0]]?.contextInfo;

    const senderJid = msg.key.participant || msg.key.remoteJid;
    let targetJid = senderJid;

    if (contextInfo?.mentionedJid?.length) {
      targetJid = contextInfo.mentionedJid[0];
    } else if (contextInfo?.participant) {
      targetJid = contextInfo.participant;
    }

    const cleanNum = targetJid.split('@')[0].split(':')[0];
    const targetGroup = jid.endsWith('@g.us') ? jid : TAVERNE_JID;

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

    const formatStat = (s) => (s.rank ? `#${s.rank} (${s.count} msgs)` : 'Non classé (0 msg)');

    const lines = [
      `📊 *Profil — ${displayName}*`,
      `📍 *Groupe :* ${groupName}`,
      '━━━━━━━━━━━━━━━━━━━━',
      `🏆 *Global :* ${formatStat(allStats)}`,
      `📅 *30 jours :* ${formatStat(monthStats)}`,
      `⚡ *7 jours :* ${formatStat(weekStats)}`,
      `⚖️ *Avertissements :* ${warns.length}/3`,
      '━━━━━━━━━━━━━━━━━━━━'
    ];

    const profileText = lines.join('\n');

    // En groupe, envoyer en privé pour éviter de polluer (avec repli si DM impossible)
    if (jid.endsWith('@g.us') && !msg.key.fromMe) {
      try {
        await sock.sendMessage(senderJid, { text: profileText });
        return;
      } catch {}
    }

    await replyOrEdit(sock, jid, msg, profileText);
  }
};
