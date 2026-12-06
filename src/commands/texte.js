import { downloadMediaMessage, normalizeMessageContent } from '@whiskeysockets/baileys';
import fs from 'node:fs';
import { replyOrEdit } from '../utils/stealth.js';
import { convertOggToWav, transcribeAudioFile } from '../services/transcriber.js';

const TEXTE_COOLDOWN_MS = 5 * 60 * 1000;
const texteLastUsed = new Map();

export function clearTexteCooldowns() {
  texteLastUsed.clear();
}

function formatProgressText(percent, label) {
  const clamped = Math.min(100, Math.max(0, Math.round(percent)));
  const filled = Math.min(10, Math.max(0, Math.round((clamped / 100) * 10)));
  const bar = '█'.repeat(filled) + '░'.repeat(10 - filled);
  return `${label}\n[${bar}] *${clamped}%*`;
}

export default {
  name: 'texte',
  aliases: ['transcrire', 'transcribe', 'transcription', 'vocal'],
  description: 'Transcrit une note vocale WhatsApp en texte écrit sans l\'écouter',
  async execute({ sock, msg, jid, args, isOwner }) {
    const rawContent = msg.message;
    const normalized = normalizeMessageContent(rawContent) || rawContent;
    const contextInfo =
      normalized?.extendedTextMessage?.contextInfo ||
      normalized?.[Object.keys(normalized || {})[0]]?.contextInfo;

    let targetMessage = null;
    let targetKey = null;

    const quotedMessage = contextInfo?.quotedMessage;
    if (quotedMessage) {
      const qNorm = normalizeMessageContent(quotedMessage) || quotedMessage;
      if (qNorm.audioMessage) {
        targetMessage = quotedMessage;
        targetKey = { id: contextInfo.stanzaId, remoteJid: jid, participant: contextInfo.participant };
      }
    } else if (normalized.audioMessage) {
      targetMessage = rawContent;
      targetKey = msg.key;
    }

    if (!targetMessage) {
      await replyOrEdit(
        sock,
        jid,
        msg,
        'Usage : Répondez à une note vocale avec `/texte` (ou `/transcribe`) pour la convertir en texte.'
      );
      return;
    }

    const senderJid = msg.key.participant || msg.key.remoteJid;
    const senderNum = (senderJid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '') || senderJid;
    if (!isOwner && senderNum) {
      const now = Date.now();
      const lastUsed = texteLastUsed.get(senderNum) || 0;
      if (now - lastUsed < TEXTE_COOLDOWN_MS) {
        try {
          await sock.sendMessage(jid, { react: { text: '⏳', key: msg.key } });
        } catch {}
        return;
      }
      texteLastUsed.set(senderNum, now);
    }

    let editKey = msg?.key?.fromMe ? msg.key : null;
    let isUpdating = false;

    const updateProgress = async (text) => {
      if (isUpdating) return;
      isUpdating = true;
      try {
        if (editKey) {
          await sock.sendMessage(jid, { text, edit: editKey });
        } else {
          const sent = await sock.sendMessage(jid, { text }, { quoted: msg });
          if (sent?.key) editKey = sent.key;
        }
      } catch {
        // Fallback silencieux si l'édition échoue
      } finally {
        isUpdating = false;
      }
    };

    await updateProgress(formatProgressText(15, '🎧 *Téléchargement du vocal...*'));

    let wavFile = null;
    let progressTimer = null;

    try {
      // 1. Télécharger l'audio
      const audioBuffer = await downloadMediaMessage(
        { key: targetKey, message: targetMessage },
        'buffer',
        {}
      );

      if (!audioBuffer || audioBuffer.length === 0) {
        await updateProgress('❌ Impossible de télécharger la note vocale.');
        return;
      }

      // 2. Conversion & normalisation audio
      await updateProgress(formatProgressText(35, '🎚️ *Normalisation audio (FFmpeg)...*'));
      wavFile = await convertOggToWav(audioBuffer);

      // 3. Transcription IA avec barre de progression dynamique
      let currentPercent = 60;
      await updateProgress(formatProgressText(currentPercent, '🧠 *Transcription IA en cours...*'));

      progressTimer = setInterval(() => {
        if (currentPercent < 90) {
          currentPercent = Math.min(90, currentPercent + 10);
          const stageLabel =
            currentPercent >= 85
              ? '🧠 *Finalisation de la transcription...*'
              : '🧠 *Analyse du vocal en cours...*';
          updateProgress(formatProgressText(currentPercent, stageLabel)).catch(() => {});
        }
      }, 2500);

      const transcribedText = await transcribeAudioFile(wavFile);
      clearInterval(progressTimer);
      progressTimer = null;

      const senderNum = (contextInfo?.participant || jid).split('@')[0];
      const resultText = [
        `📝 *Transcription vocale (+${senderNum}) :*`,
        '━━━━━━━━━━━━━━━━━━━━',
        `"${transcribedText}"`,
        '━━━━━━━━━━━━━━━━━━━━'
      ].join('\n');

      if (editKey) {
        try {
          await sock.sendMessage(jid, { text: resultText, edit: editKey });
        } catch {
          await sock.sendMessage(jid, { text: resultText }, { quoted: msg });
        }
      } else {
        await replyOrEdit(sock, jid, msg, resultText);
      }
    } catch (err) {
      console.error('[Texte] Erreur transcription vocale:', err);
      const errText = `⚠️ ${err.message}`;
      if (editKey) {
        try {
          await sock.sendMessage(jid, { text: errText, edit: editKey });
        } catch {
          await replyOrEdit(sock, jid, msg, errText);
        }
      } else {
        await replyOrEdit(sock, jid, msg, errText);
      }
    } finally {
      if (progressTimer) clearInterval(progressTimer);
      if (wavFile && fs.existsSync(wavFile)) {
        try {
          fs.unlinkSync(wavFile);
        } catch {}
      }
    }
  }
};
