import { normalizeMessageContent, jidNormalizedUser } from '@whiskeysockets/baileys';
import { replyOrEditTemporary } from '../utils/stealth.js';
import { formatShort, formatError, formatUsage } from '../utils/ui.js';
import { getContact, searchContactByPseudo } from '../services/contactStore.js';
import { findSenderByPushName } from '../services/messageStore.js';
import { removeBanByNumber } from '../services/banStore.js';
import { recordAuditLog } from '../services/auditLogStore.js';
import { resolveModerator, sendModerationReport } from '../services/moderationReport.js';

export default {
  name: 'unban',
  aliases: ['deban'],
  description: 'Débannit un membre du casier et tente de le réintégrer au groupe',
  adminOnly: true,
  async execute({ sock, msg, jid, args }) {
    if (!jid || !jid.endsWith('@g.us')) {
      await replyOrEditTemporary(sock, jid, msg, formatError('Unban', 'Commande utilisable uniquement dans un groupe.'), 6000);
      return;
    }

    const rawContent = msg.message;
    const normalized = normalizeMessageContent(rawContent) || rawContent;
    const contextInfo =
      normalized?.extendedTextMessage?.contextInfo ||
      normalized?.[Object.keys(normalized || {})[0]]?.contextInfo;

    let targetJid = null;
    if (contextInfo?.participant && contextInfo?.quotedMessage) {
      targetJid = contextInfo.participant;
    } else if (contextInfo?.mentionedJid && contextInfo.mentionedJid.length > 0) {
      targetJid = contextInfo.mentionedJid[0];
    } else if (args.length > 0) {
      const first = args[0].replace(/^@/, '').trim();
      const digits = first.replace(/[^0-9]/g, '');
      if (digits.length >= 7) {
        targetJid = `${digits}@s.whatsapp.net`;
      } else {
        const found = findSenderByPushName(first, jid) || searchContactByPseudo(first);
        if (found?.sender || found?.id) {
          targetJid = found.sender || found.id;
        }
      }
    }

    if (!targetJid) {
      await replyOrEditTemporary(
        sock,
        jid,
        msg,
        formatUsage('/unban @membre', 'Ciblez par mention, numéro ou en répondant à un message.'),
        8000
      );
      return;
    }

    const cleanTargetJid = jidNormalizedUser(targetJid);
    const targetNum = cleanTargetJid.split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
    const { jid: rawActorJid, num: actorNum } = resolveModerator({ sock, msg });
    const actorJid = rawActorJid || '';
    const actorDisplayJid = actorJid ? jidNormalizedUser(actorJid) : '';
    const actorName = msg.pushName || getContact(actorNum)?.notify || (actorNum ? `+${actorNum}` : 'Modération');

    const removedCount = removeBanByNumber(targetNum);

    let addedToGroup = false;
    let inviteHint = '';
    try {
      const res = await sock.groupParticipantsUpdate(jid, [cleanTargetJid], 'add');
      const status = Array.isArray(res) ? String(res[0]?.status || '') : '';
      if (!status || status === '200') {
        addedToGroup = true;
      } else if (status === '403' || status === '408') {
        inviteHint = 'Réglages privés : envoi d’un lien d’invitation requis.';
      }
    } catch {
      inviteHint = 'Ajout direct impossible (vérifiez les droits admin ou ses réglages privés).';
    }

    recordAuditLog({
      type: 'moderation',
      action: 'UNBAN',
      user: actorNum,
      pushName: actorName,
      chatJid: jid,
      details: `+${targetNum} débanni (${removedCount} entrée(s) retirée(s), réintégré: ${addedToGroup})`,
      status: 'success'
    });

    const summary = addedToGroup
      ? `@${targetNum} réintégré au groupe par @${actorNum}`
      : `@${targetNum} débanni du casier par @${actorNum}`;
    const details = [];
    if (removedCount > 0) details.push(`Casier : ${removedCount} ban(s) retiré(s)`);
    if (inviteHint) details.push(inviteHint);

    await sock.sendMessage(jid, {
      text: formatShort('Unban', summary, details),
      mentions: [...new Set([cleanTargetJid, actorDisplayJid].filter(Boolean))]
    });

    // Trace dans le groupe rapport : pas de demande de preuves pour un unban
    const targetContact = getContact(targetNum);
    const targetName = targetContact?.notify || targetContact?.name || `+${targetNum}`;
    await sendModerationReport(sock, {
      text: `📁 *RAPPORT · UNBAN*\n${formatShort('Unban', `+${targetNum} (${targetName}) ${addedToGroup ? 'réintégré au groupe' : 'débanni du casier'} par @${actorNum}`, [
        `Groupe : ${jid}`,
        ...details
      ])}`,
      mentions: actorDisplayJid ? [actorDisplayJid] : []
    });
  }
};
