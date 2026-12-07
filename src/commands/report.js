import { downloadMediaMessage, normalizeMessageContent, jidNormalizedUser } from '@whiskeysockets/baileys';
import { getConfig } from '../config.js';
import { getCachedGroupMetadata } from '../utils/groupCache.js';
import { replyOrEditTemporary } from '../utils/stealth.js';
import { formatLong } from '../utils/ui.js';
import { getContact } from '../services/contactStore.js';

export default {
  name: 'report',
  aliases: ['signaler', 'signalement'],
  description: 'Signale un message aux modérateurs dans admintaverne et confirme dans le salon',
  async execute({ sock, msg, jid, args }) {
    const config = getConfig();
    const reporterJid = msg.key.participant || msg.key.remoteJid;
    const reporterNum = reporterJid.split('@')[0].split(':')[0];

    const rawContent = msg.message;
    const normalized = normalizeMessageContent(rawContent) || rawContent;
    const contextInfo =
      normalized?.extendedTextMessage?.contextInfo ||
      normalized?.[Object.keys(normalized || {})[0]]?.contextInfo;

    const quotedMessage = contextInfo?.quotedMessage;
    if (!quotedMessage) {
      await replyOrEditTemporary(
        sock,
        jid,
        msg,
        '💡 Pour signaler un message, répondez-lui avec `/report [raison]`.',
        8000
      );
      return;
    }

    const reason = args.join(' ').trim() || 'Aucune raison précisée';
    const authorJid = contextInfo?.participant || reporterJid;
    const authorNum = authorJid.split('@')[0].split(':')[0];
    const authorContact = getContact(authorNum) || getContact(authorJid);
    const authorName = authorContact?.notify || authorContact?.name || `+${authorNum}`;

    let groupName = jid;
    if (jid.endsWith('@g.us')) {
      try {
        const meta = await getCachedGroupMetadata(sock, jid);
        if (meta?.subject) groupName = meta.subject;
      } catch {}
    }

    const qNorm = normalizeMessageContent(quotedMessage) || quotedMessage;
    const quotedText =
      qNorm.conversation ||
      qNorm.extendedTextMessage?.text ||
      qNorm.imageMessage?.caption ||
      qNorm.videoMessage?.caption ||
      qNorm.documentMessage?.caption ||
      '';

    const dateStr = new Date().toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });

    const targetAdminGroup =
      config.hub?.adminTaverne ||
      config.hub?.admintaverne ||
      config.groupAliases?.admintaverne ||
      '120363424594930135@g.us';

    const reportLines = formatLong({
      title: 'Signalement',
      subtitle: `${groupName} · ${dateStr}`,
      sections: [{
        items: [
          `Signalé par : @${reporterNum}`,
          `Auteur : @${authorNum} (${authorName})`,
          `Raison : ${reason}`,
          quotedText ? `Message : "${quotedText}"` : 'Contenu : Média joint'
        ]
      }]
    });

    const mentions = [reporterJid, authorJid].filter(Boolean);

    if (config.notifications?.reportAlerts !== false) {
      try {
        if (qNorm.imageMessage) {
          const buffer = await downloadMediaMessage({ message: quotedMessage, key: msg.key }, 'buffer', {});
          await sock.sendMessage(targetAdminGroup, { image: buffer, caption: reportLines, mentions });
        } else if (qNorm.videoMessage) {
          const buffer = await downloadMediaMessage({ message: quotedMessage, key: msg.key }, 'buffer', {});
          await sock.sendMessage(targetAdminGroup, { video: buffer, caption: reportLines, mentions });
      } else {
        await sock.sendMessage(targetAdminGroup, { text: reportLines, mentions });
      }
      } catch (err) {
        console.error('[Report] Erreur transfert signalement:', err.message);
        await sock.sendMessage(targetAdminGroup, { text: reportLines, mentions }).catch(() => {});
      }
    }

    // Répondre directement au message signalé dans le groupe en mentionnant le propriétaire
    const ownerJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : null;
    const ownerNum = ownerJid ? ownerJid.split('@')[0].split(':')[0] : null;
    const quotedTargetMsg = contextInfo?.stanzaId
      ? {
          key: {
            remoteJid: jid,
            id: contextInfo.stanzaId,
            participant: contextInfo.participant
          },
          message: quotedMessage
        }
      : msg;

    try {
      const publicText = ownerNum
        ? `🚨 Signalement effectué auprès de @${ownerNum}.`
        : '🚨 Signalement effectué auprès des modérateurs.';
      await sock.sendMessage(
        jid,
        {
          text: publicText,
          mentions: ownerJid ? [ownerJid] : []
        },
        { quoted: quotedTargetMsg }
      );
    } catch (err) {
      console.warn('[Report] Erreur réponse publique:', err.message);
    }
  }
};
