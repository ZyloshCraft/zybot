import { getConfig, updateConfig, getCommandsGroupJid } from '../config.js';
import { getCachedGroupMetadata } from '../utils/groupCache.js';
import { replyOrEdit } from '../utils/stealth.js';
import { formatLong, formatError } from '../utils/ui.js';

const OFF_ARGS = ['off', 'reset', 'none', 'disable', 'desactiver', 'désactiver', 'stop'];
const STATUS_ARGS = ['status', 'statut', 'show', 'aide', 'help'];
const JID_REGEX = /^\d[\d-]*@g\.us$/i;

async function groupLabel(sock, groupJid) {
  try {
    const meta = await getCachedGroupMetadata(sock, groupJid);
    if (meta?.subject) return `${meta.subject} (${groupJid})`;
  } catch {}
  return groupJid;
}

export default {
  name: 'cmdgroup',
  aliases: ['commandes', 'setcmdgroup'],
  description: 'Définit le groupe dédié où les membres peuvent utiliser les commandes (propriétaire uniquement)',
  async execute({ sock, msg, jid, args }) {
    const prefix = getConfig().prefix || '/';
    const arg = (args[0] || '').trim();
    const lower = arg.toLowerCase();
    const isGroup = Boolean(jid && jid.endsWith('@g.us'));

    // 1. Désactivation : /cmdgroup off
    if (OFF_ARGS.includes(lower)) {
      updateConfig((prev) => ({
        ...prev,
        hub: { ...(prev.hub || {}), commands: '' }
      }));
      await replyOrEdit(
        sock,
        jid,
        msg,
        formatLong({
          title: 'Groupe commandes désactivé',
          sections: [{
            items: [
              'Les commandes membres (/profil, /report...) fonctionnent à nouveau dans la Taverne.',
              'Les commandes de modération restent inchangées.'
            ]
          }]
        })
      );
      return;
    }

    // 2. Définition : /cmdgroup dans le groupe dédié, ou /cmdgroup <JID>
    const explicitJid = JID_REGEX.test(arg) ? arg : null;
    if (explicitJid || (isGroup && !arg)) {
      const targetJid = explicitJid || jid;
      updateConfig((prev) => ({
        ...prev,
        hub: { ...(prev.hub || {}), commands: targetJid }
      }));
      const label = await groupLabel(sock, targetJid);
      await replyOrEdit(
        sock,
        jid,
        msg,
        formatLong({
          title: 'Groupe commandes défini',
          subtitle: label,
          sections: [{
            items: [
              'Les commandes membres (/profil, /report...) ne sont autorisées que dans ce groupe.',
              'La Taverne reste ouverte aux commandes de modération (/warn, /ban, /mute, /lock...) et à /report.',
              `/profil et /top affichent le classement de la Taverne même depuis ce groupe.`,
              `Désactiver : ${prefix}cmdgroup off`
            ]
          }]
        })
      );
      return;
    }

    // 3. Statut / aide : /cmdgroup, /cmdgroup status, ou argument invalide
    if (arg && !STATUS_ARGS.includes(lower)) {
      await replyOrEdit(
        sock,
        jid,
        msg,
        formatError(
          'Groupe commandes',
          `Argument non reconnu : "${arg}". Utilise ${prefix}cmdgroup (dans le groupe dédié), ${prefix}cmdgroup <JID> ou ${prefix}cmdgroup off.`
        )
      );
      return;
    }

    const current = getCommandsGroupJid();
    if (current) {
      const label = await groupLabel(sock, current);
      await replyOrEdit(
        sock,
        jid,
        msg,
        formatLong({
          title: 'Groupe commandes',
          subtitle: 'Actif',
          sections: [{
            items: [
              `Groupe : ${label}`,
              `Redéfinir : ${prefix}cmdgroup dans le nouveau groupe`,
              `Désactiver : ${prefix}cmdgroup off`
            ]
          }]
        })
      );
      return;
    }

    await replyOrEdit(
      sock,
      jid,
      msg,
      formatLong({
        title: 'Groupe commandes',
        subtitle: 'Non configuré',
        sections: [{
          heading: 'Utilisation',
          items: [
            `Envoie \`${prefix}cmdgroup\` dans le groupe dédié pour le définir.`,
            `Ou \`${prefix}cmdgroup <JID>\` (ex. 120363000000000000@g.us).`,
            `\`${prefix}cmdgroup off\` pour désactiver la restriction.`
          ]
        }]
      })
    );
  }
};
