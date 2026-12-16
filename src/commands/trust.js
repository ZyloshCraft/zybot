import { addTrustedUser, removeTrustedUser, revokeUser, unrevokeUser, getAllPermissions } from '../services/permissionStore.js';
import { replyOrEdit } from '../utils/stealth.js';
import { normalizeMessageContent } from '@whiskeysockets/baileys';
import { getConfig } from '../config.js';
import { extractTextFromMessage } from '../handlers/message.js';
import { getContact } from '../services/contactStore.js';

export default {
  name: 'trust',
  aliases: ['trusted', 'untrust', 'perms', 'permissions'],
  description: 'Gère les permissions des membres autorisés à utiliser /warn et /texte',
  async execute({ sock, msg, jid, args, isOwner }) {
    // Seul le propriétaire peut modifier les permissions du bot
    if (!isOwner) {
      return;
    }

    const sub = (args[0] || '').toLowerCase();

    // 1. Lister les permissions : /trust list ou /trusted
    if (!sub || sub === 'list' || sub === 'liste') {
      const { trusted, revoked } = getAllPermissions();

      const lines = [
        '🔐 *GESTION DES PERMISSIONS ZYBOT*',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        '⭐ *Membres de confiance (Trusted) :*',
        trusted.length === 0 ? '_(Aucun membre ajouté manuellement)_' : ''
      ];

      trusted.forEach((u, i) => {
        const roleTag = u.role === 'admin' ? '[ADMIN]' : '[MODO]';
        lines.push(`*${i + 1}.* ${roleTag} ${u.name || 'Inconnu'} • \`+${u.number}\``);
      });

      lines.push('');
      lines.push('🚫 *Membres expressément révoqués :*');
      if (revoked.length === 0) {
        lines.push('_(Aucun membre révoqué)_');
      } else {
        revoked.forEach((u, i) => {
          lines.push(`*${i + 1}.* ${u.name || 'Inconnu'} • \`+${u.number}\``);
        });
      }

      lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
      lines.push('💡 *Commandes :*');
      lines.push('• `/trust @membre [modo|admin]` : autoriser (défaut: modo)');
      lines.push('• `/untrust @membre` ou `/untrust <num>` : révoquer');
      lines.push('• `/trust remove <num>` : supprimer des listes');

      await replyOrEdit(sock, jid, msg, lines.filter(Boolean).join('\n'));
      return;
    }

    // Détecter la cible et le rôle : argument, mention, ou message cité
    let target = null;
    let action = 'trust'; // trust, untrust, remove
    let role = 'modo';

    const roleArg = args.find(a => ['modo', 'mod', 'admin'].includes(a.toLowerCase()));
    if (roleArg) {
      role = roleArg.toLowerCase() === 'admin' ? 'admin' : 'modo';
    }

    const rawContent = msg.message;
    const normalized = normalizeMessageContent(rawContent) || rawContent;
    const prefix = getConfig().prefix || '/';
    const rawCmdText = (
      normalized?.conversation ||
      normalized?.extendedTextMessage?.text ||
      normalized?.imageMessage?.caption ||
      normalized?.videoMessage?.caption ||
      ''
    ).trim().toLowerCase();

    if (sub === 'remove' || sub === 'del' || sub === 'delete') {
      action = 'remove';
      target = args[1];
    } else if (sub === 'revoke' || sub === 'ban' || rawCmdText.startsWith(`${prefix}untrust`)) {
      action = 'untrust';
      target = args[1] || args[0];
    } else if (sub === 'admin' || sub === 'modo' || sub === 'mod') {
      target = args[1];
    } else {
      target = args[0];
    }

    const contextInfo =
      normalized?.extendedTextMessage?.contextInfo ||
      normalized?.[Object.keys(normalized || {})[0]]?.contextInfo;

    // Cible via mention
    if (contextInfo?.mentionedJid && contextInfo.mentionedJid.length > 0) {
      target = contextInfo.mentionedJid[0];
    }

    // Cible via message cité
    if (!target && contextInfo?.participant) {
      target = contextInfo.participant;
    }

    if (!target) {
      await replyOrEdit(
        sock,
        jid,
        msg,
        '⚠️ Précisez une cible : `/trust @membre`, `/trust <numéro>` ou répondez au message de la personne.'
      );
      return;
    }

    const cleanNum = String(target).split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
    if (!cleanNum || cleanNum.length < 6) {
      await replyOrEdit(sock, jid, msg, '❌ Numéro de téléphone ou identifiant WhatsApp invalide.');
      return;
    }

    const contact = getContact(cleanNum);
    const displayName = contact?.notify || contact?.name || `+${cleanNum}`;

    if (action === 'remove') {
      removeTrustedUser(cleanNum);
      unrevokeUser(cleanNum);
      await replyOrEdit(
        sock,
        jid,
        msg,
        `✅ Le membre *${displayName}* (\`+${cleanNum}\`) a été retiré des listes de permissions.`
      );
      return;
    }

    if (action === 'untrust') {
      revokeUser({ target: cleanNum, name: displayName });
      await replyOrEdit(
        sock,
        jid,
        msg,
        `🚫 *Accès révoqué* : Le membre *${displayName}* (\`+${cleanNum}\`) ne peut plus utiliser \`/warn\` ni \`/texte\`.`
      );
      return;
    }

    // Action par défaut : Trust (modo ou admin)
    addTrustedUser({ target: cleanNum, name: displayName, role });
    const roleDesc = role === 'admin'
      ? 'Administrateur Bot (`admin` — toutes les commandes sauf infos personnelles)'
      : 'Modérateur (`modo` — `/warn`, `/id`, `/texte`, `/r`, `/help`)';
    await replyOrEdit(
      sock,
      jid,
      msg,
      `⭐ *Accès accordé* : *${displayName}* (\`+${cleanNum}\`) est désormais *${roleDesc}*.`
    );
  }
};
