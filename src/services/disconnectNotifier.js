import { getConfig } from '../config.js';
import { sendNtfyNotification } from './ntfy.js';

/**
 * Envoie une alerte de déconnexion prolongée via ntfy et/ou Discord Webhook
 */
export async function sendDisconnectAlert({ reason = 'Connexion perdue', durationMin = 3 } = {}) {
  const config = getConfig();
  const title = 'ZyBot Hors Ligne';
  const body = `WhatsApp est déconnecté depuis ${durationMin} min.\nRaison : ${reason}`;

  // 1. Notification push ntfy (contourne DND car critique)
  try {
    await sendNtfyNotification({
      title: `⚠️ ${title}`,
      message: body,
      priority: 'urgent',
      tags: ['warning', 'rotating_light'],
      bypassDnd: true
    });
  } catch (err) {
    console.warn('[DisconnectAlert] Erreur ntfy:', err.message);
  }

  // 2. Webhook Discord optionnel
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

  try {
    await sendNtfyNotification({
      title: '✅ ZyBot Reconnecté',
      message: body,
      priority: 'default',
      tags: ['white_check_mark'],
      bypassDnd: true
    });
  } catch {}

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
