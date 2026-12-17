import { getConfig, updateConfig } from '../config.js';
import { replyOrEdit } from '../utils/stealth.js';
import { extractTextFromMessage } from '../handlers/message.js';

export default {
  name: 'on',
  aliases: ['off'],
  description: 'Active (/on) ou désactive (/off) le bot',
  adminOnly: true,
  async execute({ sock, msg, jid, isOwner }) {
    if (!isOwner) return;

    const prefix = getConfig().prefix || '/';
    const rawText = extractTextFromMessage(msg.message).trim().toLowerCase();
    const cmdToken = rawText.startsWith(prefix.toLowerCase())
      ? rawText.slice(prefix.length).trim().split(/\s+/)[0]
      : '';
    const enable = cmdToken !== 'off';

    updateConfig((prev) => ({
      ...prev,
      botEnabled: enable
    }));

    const statusMsg = enable
      ? `🟢 *Bot activé.* Toutes les commandes et protections sont actives.`
      : `🔴 *Bot désactivé.* Tapez \`${prefix}on\` pour le réactiver.`;

    await replyOrEdit(sock, jid, msg, statusMsg);
  }
};
