import { normalizeMessageContent, jidNormalizedUser } from '@whiskeysockets/baileys';
import { getConfig } from '../config.js';
import { getCachedGroupMetadata } from '../utils/groupCache.js';
import { formatShort, formatError } from '../utils/ui.js';
import { replyOrEditTemporary } from '../utils/stealth.js';
import { getContact } from '../services/contactStore.js';
import { findSenderByPushName } from '../services/messageStore.js';
import { addBanRecord } from '../services/banStore.js';
import { recordAuditLog } from '../services/auditLogStore.js';

export default {
  name: 'ban',
  aliases: ['kick'],
  description: 'Bannit un membre du groupe avec motif et enregistre qui a banni et pourquoi',
  adminOnly: true,
  async execute({ sock, msg, jid, args }) {
    if (!jid || !jid.endsWith('@g.us')) {
      await replyOrEditTemporary(sock, jid, msg, '⚠️ La commande `/ban` doit être utilisée dans un groupe.', 6000);
      return;
    }

    const config = getConfig();
    const rawContent = msg.message;
    const normalized = normalizeMessageContent(rawContent) || rawContent;
    const contextInfo =
      normalized?.extendedTextMessage?.contextInfo ||
      normalized?.[Object.keys(normalized || {})[0]]?.contextInfo;

    let targetJid = null;
    let reasonArgs = [...args];

    if (contextInfo?.participant && contextInfo?.quotedMessage) {
      targetJid = contextInfo.participant;
    } else if (contextInfo?.mentionedJid && contextInfo.mentionedJid.length > 0) {
      targetJid = contextInfo.mentionedJid[0];
      if (reasonArgs[0] && reasonArgs[0].startsWith('@')) {
        reasonArgs.shift();
      }
    } else if (args.length > 0) {
      const first = args[0].trim();
      const digits = first.replace(/[^0-9]/g, '');
      if (digits.length >= 7) {
        targetJid = `${digits}@s.whatsapp.net`;
        reasonArgs.shift();
      } else {
        const found = findSenderByPushName(first, jid);
        if (found?.sender) {
          targetJid = found.sender;
          reasonArgs.shift();
        }
      }
    }

    if (!targetJid) {
      await replyOrEditTemporary(
        sock,
        jid,
        msg,
        'Usage : `/ban @membre [raison]` ou répondez au message du membre avec `/ban [raison]`.',
        8000
      );
      return;
    }

    const targetNum = targetJid.split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
    const myNum = sock.user?.id ? sock.user.id.split('@')[0].split(':')[0] : null;
    if (myNum && targetNum === myNum) {
      await replyOrEditTemporary(sock, jid, msg, '⚠️ Impossible de bannir le bot lui-même.', 6000);
      return;
    }

    const reason = reasonArgs.join(' ').trim() || 'Aucune raison précisée';
    const issuerJid = msg.key.participant || msg.key.remoteJid;
    const issuerNum = issuerJid.split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
    const issuerContact = getContact(issuerNum) || getContact(issuerJid);
    const issuerName = msg.pushName || issuerContact?.notify || issuerContact?.name || `+${issuerNum}`;

    const targetContact = getContact(targetNum) || getContact(targetJid);
    const targetName = targetContact?.notify || targetContact?.name || `+${targetNum}`;

    let groupName = jid;
    let exactParticipantJid = targetJid;
    try {
      const meta = await getCachedGroupMetadata(sock, jid);
      if (meta?.subject) groupName = meta.subject;
      if (meta?.participants) {
        const match = meta.participants.find(
          (p) => p.id === targetJid || p.id.split('@')[0].split(':')[0] === targetNum
        );
        if (match?.id) exactParticipantJid = match.id;
      }
    } catch {}

    // 1. Envoyer le message dans le groupe avant le ban
    try {
      await sock.sendMessage(jid, {
        text: formatShort('Ban', `@${targetNum} a été banni par @${issuerNum}`, [`Raison : ${reason}`]),
        mentions: [exactParticipantJid, jidNormalizedUser(issuerJid)].filter(Boolean)
      });
    } catch (err) {
      console.warn('[Ban] Erreur envoi annonce ban dans groupe:', err.message);
    }

    // 2. Expulser (ban) la personne du groupe
    try {
      await sock.groupParticipantsUpdate(jid, [exactParticipantJid], 'remove');
    } catch (err) {
      console.error(`[Ban] Échec expulsion de +${targetNum}:`, err.message);
      await replyOrEditTemporary(
        sock,
        jid,
        msg,
        `❌ Impossible d'expulser @${targetNum} (vérifiez que le bot est administrateur du groupe).`,
        8000
      );
      return;
    }

    // 3. Enregistrer dans banStore (qui a banni et pourquoi)
    addBanRecord({
      targetJid: exactParticipantJid,
      targetNumber: targetNum,
      targetName,
      reason,
      bannedByJid: issuerJid,
      bannedByName: issuerName,
      groupJid: jid,
      groupName
    });

    recordAuditLog({
      type: 'moderation',
      action: 'BAN',
      user: `+${issuerNum}`,
      pushName: issuerName,
      chatJid: jid,
      chatName: groupName,
      details: `Ban de +${targetNum} (${targetName}) — Raison : ${reason}`,
      status: 'warning'
    });

    // 4. Rapport détaillé dans admintaverne
    const adminTaverne =
      config.hub?.adminTaverne ||
      config.hub?.admintaverne ||
      config.groupAliases?.admintaverne ||
      '120363424594930135@g.us';

    const dateStr = new Date().toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });

    const reportText = formatShort('Ban', `@${targetNum} (${targetName}) banni par @${issuerNum}`, [
      `Raison : ${reason}`,
      `Groupe : ${groupName} · ${dateStr}`
    ]);

    if (config.notifications?.banAlerts !== false) {
      try {
        await sock.sendMessage(adminTaverne, {
          text: reportText,
          mentions: [exactParticipantJid, jidNormalizedUser(issuerJid)].filter(Boolean)
        });
      } catch {}
    }
  }
};
