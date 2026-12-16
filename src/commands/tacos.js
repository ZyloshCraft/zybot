import { replyOrEdit } from '../utils/stealth.js';

const TACOS_COOLDOWN_MS = 60 * 60 * 1000;
const tacosLastUsed = new Map();

export function clearTacosCooldowns() {
  tacosLastUsed.clear();
}

const TACOS_MESSAGES = [
  '*Serveur* : _Bonjour, asseyez-vous, on va vous servir votre tacos._',
  '*Serveur* : _Installez-vous confortablement, votre tacos 3 viandes sauce algérienne arrive._',
  '*Serveur* : _Prenez place, le chef prépare votre tacos bien gratiné._',
  '*Serveur* : _Bienvenue ! Asseyez-vous deux minutes, votre tacos sort tout juste du grill._',
  '*Serveur* : _Table pour un ? Asseyez-vous, on vous sert le tacos maison dans un instant._',
  '*Serveur* : _Asseyez-vous, votre tacos double fromage est en route._',
  '*Serveur* : _Installez-vous, on vous apporte votre tacos avec supplément frites._',
  '*Serveur* : _Bonjour ! Posez-vous là, le tacos spécial Taverne arrive chaud._'
];

export default {
  name: 'tacos',
  aliases: ['taco'],
  description: 'Sert un tacos virtuel (cooldown 1h)',
  async execute({ sock, msg, jid, isOwner }) {
    const senderJid = msg.key.participant || msg.key.remoteJid;
    const senderNum = (senderJid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '') || senderJid;

    if (!isOwner && senderNum) {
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

    const line = TACOS_MESSAGES[Math.floor(Math.random() * TACOS_MESSAGES.length)];
    await replyOrEdit(sock, jid, msg, line);
  }
};
