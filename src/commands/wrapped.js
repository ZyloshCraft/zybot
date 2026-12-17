import { normalizeMessageContent } from '@whiskeysockets/baileys';
import { getConfig } from '../config.js';
import { replyOrEdit } from '../utils/stealth.js';
import { formatShort, formatError } from '../utils/ui.js';
import { findSenderByPushName } from '../services/messageStore.js';
import { searchContactByPseudo } from '../services/contactStore.js';
import { getUserWrapped, isWrappedUnlocked, syncWrappedIdentities } from '../services/wrappedStore.js';

export default {
  name: 'wrapped',
  aliases: ['wrap'],
  description: 'Affiche votre Wrapped 2026 (ou génère la vidéo globale avec /wrapped global)',
  async execute({ sock, msg, jid, args = [], isOwner }) {
    if (!isOwner) {
      try {
        await sock.sendMessage(jid, { react: { text: '🔒', key: msg.key } });
      } catch {}
      return;
    }

    const sub = args[0]?.toLowerCase();
    const cfg = getConfig();
    const baseUrl = (cfg.web?.publicUrl || 'https://zylosh.playit.plus/bot').replace(/\/+$/, '');

    // 1. /wrapped global (ou /wrapped gobal) : lien vers le Wrapped Global
    if (sub === 'global' || sub === 'gobal') {
      const globalUrl = `${baseUrl}/wrapped/global`;
      const text = formatShort('Wrapped 2026 · Taverne d\'Ionia', 'Bilan global de l\'année', [
        `Découvre les stats globales et les trophées : ${globalUrl}`
      ]);
      await replyOrEdit(sock, jid, msg, text);
      return;
    }

    // 2. /wrapped [@membre]
    const unlocked = isWrappedUnlocked();
    if (!unlocked && !isOwner && !isAdmin) {
      await replyOrEdit(sock, jid, msg, '*Wrapped 2026* — Disponible pour tout le monde le *1er janvier 2027*.');
      return;
    }

    const rawContent = msg.message;
    const normalized = normalizeMessageContent(rawContent) || rawContent;
    const contextInfo =
      normalized?.extendedTextMessage?.contextInfo ||
      normalized?.[Object.keys(normalized || {})[0]]?.contextInfo;

    let targetNum = null;
    if ((isOwner || isAdmin) && contextInfo?.mentionedJid?.length) {
      targetNum = contextInfo.mentionedJid[0].split('@')[0].split(':')[0];
    } else if ((isOwner || isAdmin) && contextInfo?.participant && contextInfo?.quotedMessage) {
      targetNum = contextInfo.participant.split('@')[0].split(':')[0];
    } else if ((isOwner || isAdmin) && args[0]) {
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
      const senderJid = msg.key.fromMe ? (sock.user?.id || msg.key.remoteJid) : (msg.key.participant || msg.key.remoteJid);
      targetNum = (senderJid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
    }

    await syncWrappedIdentities(sock);
    const w = getUserWrapped(targetNum);
    if (!w) {
      await replyOrEdit(sock, jid, msg, formatError('Wrapped', 'Membre introuvable.'));
      return;
    }

    const previewQuery = !unlocked ? '?preview=1' : '';
    const storyUrl = `${baseUrl}/wrapped/${w.number}${previewQuery}`;

    const text = formatShort(`Wrapped 2026 · ${w.name}`, 'Ton récapitulatif de l\'année est prêt', [
      `Découvre tes stats et ton profil : ${storyUrl}`
    ]);

    await replyOrEdit(sock, jid, msg, text);
  }
};
