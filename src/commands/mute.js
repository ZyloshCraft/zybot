import { normalizeMessageContent, jidNormalizedUser } from '@whiskeysockets/baileys';
import { getConfig } from '../config.js';
import { formatShort, formatLong, formatError, formatUsage } from '../utils/ui.js';
import { replyOrEditTemporary } from '../utils/stealth.js';
import { getCachedGroupMetadata } from '../utils/groupCache.js';
import { getContact } from '../services/contactStore.js';
import {
  resolveModerator,
  sendModerationReport,
  buildEvidenceRequestLine
} from '../services/moderationReport.js';
import { findSenderByPushName } from '../services/messageStore.js';
import { recordAuditLog } from '../services/auditLogStore.js';
import {
  addMute,
  removeMute,
  listGroupMutes,
  parseMuteDuration,
  MUTE_MAX_MESSAGES
} from '../services/muteStore.js';

function formatRemaining(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.ceil(sec / 60);
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  const rem = min % 60;
  return rem ? `${h}h${rem}m` : `${h}h`;
}

export default {
  name: 'mute',
  aliases: ['unmute'],
  description: 'Mute temporairement un membre (5 messages autorisés avant ban automatique)',
  adminOnly: true,
  async execute({ sock, msg, jid, args }) {
    if (!jid || !jid.endsWith('@g.us')) {
      await replyOrEditTemporary(sock, jid, msg, '⚠️ La commande `/mute` doit être utilisée dans un groupe.', 6000);
      return;
    }

    const rawContent = msg.message;
    const normalized = normalizeMessageContent(rawContent) || rawContent;
    const prefix = getConfig().prefix || '/';
    const rawText = (
      normalized?.conversation ||
      normalized?.extendedTextMessage?.text ||
      normalized?.imageMessage?.caption ||
      normalized?.videoMessage?.caption ||
      ''
    ).trim().toLowerCase();
    const isUnmuteAlias = rawText.startsWith(`${prefix}unmute`) || args[0]?.toLowerCase() === 'off';

    if (args[0]?.toLowerCase() === 'list') {
      const active = listGroupMutes(jid);
      if (active.length === 0) {
        await replyOrEditTemporary(sock, jid, msg, '🔇 Aucun membre mute actuellement dans ce groupe.', 6000);
        return;
      }
      const lines = active.map(
        (m) => `• *${m.name}* (+${m.number}) — ${m.count}/${MUTE_MAX_MESSAGES} msgs · reste ${formatRemaining(m.expiresAt - Date.now())}`
      );
      await replyOrEditTemporary(
        sock,
        jid,
        msg,
        formatLong({
          title: `Mutes actifs (${active.length})`,
          sections: [{ items: lines }]
        }),
        12000
      );
      return;
    }

    const contextInfo =
      normalized?.extendedTextMessage?.contextInfo ||
      normalized?.[Object.keys(normalized || {})[0]]?.contextInfo;

    let targetJid = null;
    let restArgs = [...args];
    if (restArgs[0]?.toLowerCase() === 'off') restArgs.shift();

    if (contextInfo?.participant && contextInfo?.quotedMessage) {
      targetJid = contextInfo.participant;
    } else if (contextInfo?.mentionedJid && contextInfo.mentionedJid.length > 0) {
      targetJid = contextInfo.mentionedJid[0];
      if (restArgs[0] && restArgs[0].startsWith('@')) {
        restArgs.shift();
      }
    } else if (restArgs.length > 0) {
      const first = restArgs[0].trim();
      const digits = first.replace(/[^0-9]/g, '');
      if (digits.length >= 7) {
        targetJid = `${digits}@s.whatsapp.net`;
        restArgs.shift();
      } else if (!parseMuteDuration(first)) {
        const found = findSenderByPushName(first, jid);
        if (found?.sender) {
          targetJid = found.sender;
          restArgs.shift();
        }
      }
    }

    if (!targetJid) {
      await replyOrEditTemporary(
        sock,
        jid,
        msg,
        'Usage : `/mute @membre [durée] [raison]` (ex: `10m`, `1h`), `/mute list`, `/unmute @membre`.',
        8000
      );
      return;
    }

    const targetNum = targetJid.split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
    const myNum = sock.user?.id ? sock.user.id.split('@')[0].split(':')[0] : null;
    if (myNum && targetNum === myNum) {
      await replyOrEditTemporary(sock, jid, msg, '❌ Impossible de mute le propriétaire du bot.', 5000);
      return;
    }

    const normalizedTarget = jidNormalizedUser(targetJid);
    const contact = getContact(targetNum);
    const targetName = contact?.notify || contact?.name || `+${targetNum}`;

    const { jid: actorJid, num: actorNum } = resolveModerator({ sock, msg });
    const actorName = msg.pushName || getContact(actorNum)?.notify || (actorNum ? `+${actorNum}` : 'Admin');

    if (isUnmuteAlias) {
      const removed = removeMute(jid, targetNum);
      await sock.sendMessage(jid, {
        text: formatShort('Unmute', removed ? `@${targetNum} n'est plus mute` : `@${targetNum} n'était pas mute`),
        mentions: [normalizedTarget]
      });
      // Trace dans le groupe rapport (pas de demande de preuves pour un unmute)
      await sendModerationReport(sock, {
        text: `📁 *RAPPORT · UNMUTE*\n${formatShort('Unmute', `+${targetNum} (${targetName}) ${removed ? "n'est plus mute" : "n'était pas mute"}`, [
          `Groupe : ${jid}`,
          `Par : @${actorNum}${actorName ? ` (${actorName})` : ''}`
        ])}`,
        mentions: actorJid ? [actorJid] : []
      });
      return;
    }

    let durationMs = 10 * 60 * 1000;
    let durationLabel = '10m';
    if (restArgs[0]) {
      const parsed = parseMuteDuration(restArgs[0]);
      if (parsed) {
        durationMs = parsed;
        durationLabel = restArgs.shift();
      }
    }
    const reason = restArgs.join(' ').trim() || 'Mute temporaire';

    addMute({
      groupJid: jid,
      target: normalizedTarget,
      name: targetName,
      reason,
      durationMs,
      mutedBy: actorNum,
      mutedByName: actorName,
      mutedByJid: actorJid
    });

    recordAuditLog({
      type: 'moderation',
      action: 'MUTE',
      user: actorNum,
      pushName: actorName,
      chatJid: jid,
      details: `${targetName} (+${targetNum}) mute ${durationLabel} — ${reason}`,
      status: 'success'
    });

    await sock.sendMessage(jid, {
      text: formatShort('Mute', `@${targetNum} mute pour ${durationLabel} (${MUTE_MAX_MESSAGES} msgs max avant ban)`, [
        `Raison : ${reason}`
      ]),
      mentions: [normalizedTarget]
    });

    let groupName = jid;
    try {
      const meta = await getCachedGroupMetadata(sock, jid);
      if (meta?.subject) groupName = meta.subject;
    } catch {}

    // Rapport dans le groupe rapport : ping de l'admin + demande de preuves
    await sendModerationReport(sock, {
      text: `📁 *RAPPORT · MUTE*\n${formatShort('Mute', `+${targetNum} (${targetName}) mute ${durationLabel} par @${actorNum}`, [
        `Raison : ${reason}`,
        `Groupe : ${groupName} (${jid})`,
        `Durée : ${durationLabel} · ${MUTE_MAX_MESSAGES} msgs max avant ban auto`
      ])}\n${buildEvidenceRequestLine(actorNum)}`,
      mentions: actorJid ? [actorJid] : []
    });
  }
};
