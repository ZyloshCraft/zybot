import { getConfig } from '../config.js';
import { replyOrEdit, replyOrEditTemporary } from '../utils/stealth.js';
import { formatLong } from '../utils/ui.js';
import { getRoleCommandsConfig } from '../services/permissionStore.js';
import { getAllCommands } from './index.js';

export function getWarnHelpGuide(p = '/') {
  return formatLong({
    title: 'Guide · /warn',
    subtitle: 'Avertissements avec annonce dans le salon et rapport dans le groupe rapport',
    sections: [
      {
        heading: 'Mettre un avertissement',
        items: [
          `En répondant au message : \`${p}warn [raison]\` (ou \`${p}av [raison]\`)`,
          `Par mention : \`${p}warn @membre [raison]\``,
          `Par ID / pseudo : \`${p}warn <ID|pseudo> [raison]\``
        ]
      },
      {
        heading: 'Consulter & gérer',
        items: [
          `\`${p}warn list\` — Liste des membres avertis`,
          `\`${p}warn list @membre\` — Détail d'un membre`,
          `\`${p}warn del @membre\` — Remettre à zéro`,
          `\`${p}warn scan\` — Synchroniser les identifiants du groupe`,
          `\`${p}id\` (en réponse) — Recevoir l'ID du membre en privé`
        ]
      },
      {
        heading: 'Rapport & preuves',
        items: [
          'Chaque warn est consigné dans le groupe rapport avec la mention de son auteur.',
          `L'auteur du warn est invité à déposer ses preuves : \`${p}export <nombre>\` dans le groupe d'origine (le fichier arrive en MP), puis transfert dans le groupe rapport ou capture.`,
          `Un \`${p}warn del\` est aussi consigné dans le rapport, sans demande de preuves.`
        ]
      }
    ],
    footer: 'Chaque warn est notifié dans le groupe rapport avec votre mention.'
  });
}

export function getMuteHelpGuide(p = '/') {
  return formatLong({
    title: 'Guide · /mute',
    subtitle: 'Mute temporaire par tolérance (5 messages max avant ban automatique)',
    sections: [
      {
        heading: 'Fonctionnement',
        items: [
          'WhatsApp ne permet pas de bloquer techniquement un seul membre dans un groupe.',
          'Chaque message envoyé (1 à 4) déclenche un rappel : X/5 messages avant ban automatique.',
          'Au 5ème message pendant le mute, le membre est banni automatiquement du groupe.',
          'Anti-bypass : s\'il quitte le groupe puis le rejoint pendant son mute, 3h sont ajoutées au mute.',
          'Le mute expire tout seul à la fin de la durée (ou via /unmute).'
        ]
      },
      {
        heading: 'Utilisation',
        items: [
          `En répondant : \`${p}mute [durée] [raison]\``,
          `Par mention : \`${p}mute @membre [durée] [raison]\``,
          `Par pseudo / numéro : \`${p}mute <pseudo|numéro> [durée] [raison]\``,
          'Durées : `s`, `m`, `h`, `j` (défaut : `10m`)'
        ]
      },
      {
        heading: 'Gestion',
        items: [
          `\`${p}mute list\` — Voir les mutes actifs et le temps restant`,
          `\`${p}unmute @membre\` (ou \`${p}mute off @membre\`) — Lever le mute`
        ]
      }
    ],
    footer: 'Le propriétaire du bot ne peut pas être mute. Chaque mute (et ban auto) est consigné dans le groupe rapport avec demande de preuves à son auteur.'
  });
}

export function buildRoleHelpMenu({ role, prefix = '/' }) {
  const allCmds = getAllCommands();
  const cmdMap = new Map(allCmds.map(c => [c.name.toLowerCase(), c]));
  const allNames = allCmds.map(c => c.name);
  const roleConfig = getRoleCommandsConfig(allNames);

  const defaultSet = new Set(roleConfig.default || []);
  const roleList = role === 'admin' ? (roleConfig.admin || []) : (roleConfig.modo || []);
  const roleOnly = roleList.filter(name => !defaultSet.has(name) && name !== 'help');

  const formatLine = (name) => {
    const cmd = cmdMap.get(name);
    if (!cmd) return `\`${prefix}${name}\``;
    const aliasHint = cmd.aliases?.length ? ` (${cmd.aliases.map(a => `\`${prefix}${a}\``).join(', ')})` : '';
    return `\`${prefix}${cmd.name}\`${aliasHint} — ${cmd.description}`;
  };

  if (role === 'admin') {
    const modNames = ['warn', 'ban', 'unban', 'mute', 'lock', 'antinsfw', 'id', 'r', 'trust'];
    const sections = [];
    const modItems = roleOnly.filter(n => modNames.includes(n)).map(formatLine);
    const otherItems = roleOnly.filter(n => !modNames.includes(n)).map(formatLine);
    const publicItems = [...defaultSet].map(formatLine);
    const guideItems = [];
    if (roleList.includes('warn')) guideItems.push(`\`${prefix}help warn\` — Guide du ${prefix}warn`);
    if (roleList.includes('mute')) guideItems.push(`\`${prefix}help mute\` — Guide du ${prefix}mute`);

    if (modItems.length) sections.push({ heading: 'Modération & Groupe', items: modItems });
    if (otherItems.length) sections.push({ heading: 'Outils, Médias & IA', items: otherItems });
    if (publicItems.length) sections.push({ heading: 'Commandes Membre', items: publicItems });
    if (guideItems.length) sections.push({ heading: 'Guides', items: guideItems });

    return formatLong({
      title: 'ZyBot · Commandes Administrateur (Accès étendu)',
      sections,
      footer: 'Liste générée selon vos permissions Administrateur.'
    });
  }

  const sections = [];
  const modoItems = roleOnly.map(formatLine);
  const publicItems = [...defaultSet].map(formatLine);
  const guideItems = [];
  if (roleList.includes('warn')) guideItems.push(`\`${prefix}help warn\` — Guide du ${prefix}warn`);
  if (roleList.includes('mute')) guideItems.push(`\`${prefix}help mute\` — Guide du ${prefix}mute`);

  if (modoItems.length) sections.push({ heading: 'Modération', items: modoItems });
  if (publicItems.length) sections.push({ heading: 'Commandes Membre', items: publicItems });
  if (guideItems.length) sections.push({ heading: 'Guides', items: guideItems });

  return formatLong({
    title: 'ZyBot · Commandes Modérateur',
    sections,
    footer: 'Commandes autorisées pour le rôle Modérateur.'
  });
}

async function sendRoleHelp({ sock, msg, jid, text }) {
  await replyOrEdit(sock, jid, msg, text);
}

export default {
  name: 'help',
  aliases: ['aide', 'menu'],
  description: 'Liste organisée de toutes les commandes disponibles ou guide spécifique',
  adminOnly: true,
  async execute({ sock, msg, jid, args, isOwner, isAdmin, trustLevel }) {
    const config = getConfig();
    const p = config.prefix || '/';
    const sub = args[0]?.toLowerCase();

    // 1. Guide spécifique pour le /warn (/help warn ou /help av)
    if (sub === 'warn' || sub === 'av' || sub === 'avertir' || sub === 'moderation') {
      const guideText = getWarnHelpGuide(p);
      if (!isOwner && jid.endsWith('@g.us')) {
        await sendRoleHelp({ sock, msg, jid, text: guideText });
        return;
      }
      await replyOrEditTemporary(sock, jid, msg, guideText, 30000);
      return;
    }

    // 1b. Guide spécifique pour le /mute (/help mute ou /help unmute)
    if (sub === 'mute' || sub === 'unmute') {
      const guideText = getMuteHelpGuide(p);
      if (!isOwner && jid.endsWith('@g.us')) {
        await sendRoleHelp({ sock, msg, jid, text: guideText });
        return;
      }
      await replyOrEditTemporary(sock, jid, msg, guideText, 30000);
      return;
    }

    // 2. Menu Admin Bot (selon permissions du rôle 'admin')
    if (!isOwner && trustLevel === 'admin') {
      const adminBotMenu = buildRoleHelpMenu({ role: 'admin', prefix: p });
      await sendRoleHelp({ sock, msg, jid, text: adminBotMenu });
      return;
    }

    // 3. Menu Modérateur (selon permissions du rôle 'modo')
    if (!isOwner && (trustLevel === 'modo' || isAdmin)) {
      const modoMenu = buildRoleHelpMenu({ role: 'modo', prefix: p });
      await sendRoleHelp({ sock, msg, jid, text: modoMenu });
      return;
    }

    // 4. Menu complet du propriétaire
    const text = formatLong({
      title: 'ZyBot · Commandes Propriétaire',
      sections: [
        {
          heading: 'Outils & Médias',
          items: [
            `\`${p}s\` / \`${p}toimg\` — Stickers & conversion`,
            `\`${p}music <titre>\` / \`${p}dl <lien>\` — MP3 & vidéos`,
            `\`${p}pfp [@membre|groupe]\` — Photo de profil HD`,
            `\`${p}texte\` / \`${p}bref\` / \`${p}resume [nb]\` — Transcription & résumés IA`,
            `\`${p}ask <question>\` — Question IA`,
            `\`${p}top [nb|week|month]\` — Classement d'activité`,
            `\`${p}gw [<lot> ; <durée>|end|reroll]\` — Giveaways`,
            `\`${p}translate\` / \`${p}calc\` / \`${p}meteo\` — Utilitaires`
          ]
        },
        {
          heading: 'Privé & Données',
          items: [
            `\`${p}persoping\` / \`${p}vv\` / \`${p}statut\` — Sauvegarde & archives`,
            `\`${p}whois [@membre]\` / \`${p}export [nb]\` — Fiche & export TXT`,
            `\`${p}temp <durée|off>\` / \`${p}clear <nb>\` / \`${p}edit <texte>\` — Messages`
          ]
        },
        {
          heading: 'Administration & Système',
          items: [
            `\`${p}warn\` / \`${p}ban\` / \`${p}unban\` / \`${p}mute\` / \`${p}unmute\` — Modération`,
            `\`${p}help warn\` / \`${p}help mute\` — Guides détaillés`,
            `\`${p}lock [on|off]\` / \`${p}antinsfw\` / \`${p}trust\` — Sécurité & accès`,
            `\`${p}id\` / \`${p}alias\` / \`${p}groupe\` / \`${p}program\` / \`${p}alert\` — Gestion`,
            `\`${p}dnd\` / \`${p}recap\` / \`${p}update\` / \`${p}reboot\` / \`${p}bot\` — Système`
          ]
        }
      ]
    });

    await replyOrEditTemporary(sock, jid, msg, text, 10000);
  }
};
