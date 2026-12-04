import { getConfig } from '../config.js';

/**
 * Envoie une alerte de déconnexion prolongée via Discord Webhook
 */
export async function sendDisconnectAlert({ reason = 'Connexion perdue', durationMin = 3 } = {}) {
  const config = getConfig();
  const title = 'ZyBot Hors Ligne';
  const body = `WhatsApp est déconnecté depuis ${durationMin} min.\nRaison : ${reason}`;

  // Webhook Discord optionnel
  const webhookUrl = config.notifications?.discordWebhookUrl?.trim();
  if (webhookUrl && /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//i.test(webhookUrl)) {
    try {
      await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          embeds: [
            {
              title: `⚠️ ${title}`,
              description: body,
              color: 0xe5484d,
              timestamp: new Date().toISOString()
            }
          ]
        })
      });
    } catch (err) {
      console.warn('[DisconnectAlert] Erreur Discord Webhook:', err.message);
    }
  }
}

/**
 * Envoie une confirmation lorsque le bot se reconnecte après une alerte
 */
export async function sendReconnectAlert() {
  const config = getConfig();
  const body = 'La connexion WhatsApp de ZyBot est rétablie.';

  const webhookUrl = config.notifications?.discordWebhookUrl?.trim();
  if (webhookUrl && /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//i.test(webhookUrl)) {
    try {
      await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          embeds: [
            {
              title: '✅ ZyBot Reconnecté',
              description: body,
              color: 0x4cc38a,
              timestamp: new Date().toISOString()
            }
          ]
        })
      });
    } catch {}
  }
}
