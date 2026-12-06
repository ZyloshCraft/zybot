import { getConfig } from '../config.js';
import { replyOrEditTemporary } from '../utils/stealth.js';
import { getRoleCommandsConfig } from '../services/permissionStore.js';
import { getAllCommands } from './index.js';

export function getWarnHelpGuide(p = '/') {
  return [
    '🛡️ *GUIDE MODÉRATEUR : MAÎTRISER LE /WARN*',
    '━━━━━━━━━━━━━━━━━━━━',
    'Le système de modération est conçu pour être *100% discret* : aucun message n\'est posté dans le groupe public ni en DM à la personne avertie. Toutes les alertes sont transmises dans *admintaverne*.\n',
    '📌 *1. METTRE UN AVERTISSEMENT (3 MÉTHODES) :*',
    `• *Méthode 1 (La plus rapide) :* Répondez au message du membre fautif avec :`,
    `  \`${p}warn [raison]\` (ou \`${p}av [raison]\`)`,
    `  _Exemple : \`${p}warn Spam de stickers\`_\n`,
    `• *Méthode 2 (Par mention) :*`,
    `  \`${p}warn @membre [raison]\``,
    `  _Exemple : \`${p}warn @Hugo Insultes répétées\`_\n`,
    `• *Méthode 3 (Par ID / Code) :*`,
    `  \`${p}warn <ID ou pseudo> [raison]\``,
    `  _Exemple : \`${p}warn 218193348006100 Pub non autorisée\`_\n`,
    '🔍 *2. OBTENIR L\'ID D\'UN MEMBRE EN PRIVÉ :*',
    `• Répondez à n'importe quel message d'un membre avec :`,
    `  \`${p}id\``,
    `  _➔ Le bot vous envoie immédiatement son identifiant par message privé sans rien afficher dans le groupe public._\n`,
    '📋 *3. CONSULTER LES AVERTISSEMENTS :*',
    `• \`${p}warn list\` : Liste dans admintaverne tous les membres ayant des avertissements actifs.`,
    `• \`${p}warn list @membre\` (ou avec son ID) : Affiche l'historique précis (dates, raisons, admins émetteurs).\n`,
    '🗑️ *4. EFFACER LES AVERTISSEMENTS :*',
    `• Répondez au message d'un membre avec \`${p}warn del\``,
    `• Ou tapez \`${p}warn del @membre\` (ou \`${p}warn del <ID>\`)`,
    `  _➔ Tous ses avertissements sont remis à zéro avec confirmation dans admintaverne._\n`,
    '🔄 *5. SYNCHRONISATION DES MEMBRES DU GROUPE :*',
    `• \`${p}warn scan\` : Analyse la liste des participants de la Taverne en direct pour synchroniser leurs identifiants.`,
    '━━━━━━━━━━━━━━━━━━━━',
    '💡 *Rappel :* Dès qu\'un warn est émis, vous êtes automatiquement mentionné (@Admin) dans le rapport envoyé sur *admintaverne*.'
  ].join('\n');
}

export function getMuteHelpGuide(p = '/') {
  return [
    '🔇 *GUIDE MODÉRATEUR : MAÎTRISER LE /MUTE*',
    '━━━━━━━━━━━━━━━━━━━━',
    'Sur WhatsApp, il est impossible d\'empêcher techniquement un seul membre d\'écrire dans un groupe. Le `/mute` fonctionne donc par *tolérance limitée* :\n',
    '⚙️ *1. COMMENT ÇA MARCHE ?*',
    '• Dès qu\'un membre est mute, le bot annonce son mute dans le groupe.',
    '• À chacun de ses messages (1 à 4), le bot lui rappelle : _« vous êtes mute (X/5 messages avant ban automatique) »_.',
    '• Au *5ème message* envoyé pendant le mute, le bot le *bannit (expulse) automatiquement* du groupe et l\'enregistre dans le casier des bans.',
    '• Une fois la durée écoulée (ou via `/unmute`), le mute expire tout seul.\n',
    '📌 *2. MUTE UN MEMBRE (4 MÉTHODES) :*',
    `• *En répondant à son message :* \`${p}mute [durée] [raison]\``,
    `  _Ex : \`${p}mute 15m Hors-sujet répété\`_\n`,
    `• *Par mention :* \`${p}mute @membre [durée] [raison]\``,
    `  _Ex : \`${p}mute @Hugo 1h Spam\`_\n`,
    `• *Par pseudo ou numéro/ID :* \`${p}mute <pseudo|numéro> [durée] [raison]\`\n`,
    '⏱️ *3. DURÉES ACCEPTÉES :*',
    '• `s` = secondes · `m` = minutes · `h` = heures · `j` ou `d` = jours',
    '• *Durée par défaut :* `10m` (si aucune durée n\'est indiquée).\n',
    '📋 *4. VOIR & LEVER UN MUTE :*',
    `• \`${p}mute list\` : Affiche les membres mute du groupe, leur compteur (X/5) et le temps restant.`,
    `• \`${p}unmute @membre\` (ou \`${p}mute off @membre\` / en répondant) : Enlève le mute immédiatement.`,
    '━━━━━━━━━━━━━━━━━━━━',
    '🔒 _Note : Le propriétaire du bot ne peut pas être mute._'
  ].join('\n');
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
    if (!cmd) return `• ${prefix}${name}`;
    const aliasHint = cmd.aliases?.length ? ` (alias: ${cmd.aliases.map(a => `${prefix}${a}`).join(', ')})` : '';
    return `• ${prefix}${cmd.name}${aliasHint} : ${cmd.description}`;
  };

  if (role === 'admin') {
    const modNames = ['warn', 'ban', 'mute', 'lock', 'antinsfw', 'id', 'r', 'trust'];
    const modLines = roleOnly.filter(n => modNames.includes(n)).map(formatLine);
    const otherLines = roleOnly.filter(n => !modNames.includes(n)).map(formatLine);
    const publicLines = [...defaultSet].map(formatLine);

    const lines = [
      '🛡️ *ZyBot — Commandes Administrateur (Accès étendu)*',
      '━━━━━━━━━━━━━━━━━━━━'
    ];
    if (modLines.length > 0) {
      lines.push('⚖️ *MODÉRATION & GROUPE :*', ...modLines, '');
    }
    if (otherLines.length > 0) {
      lines.push('✨ *OUTILS, MÉDIAS & IA :*', ...otherLines, '');
    }
    if (publicLines.length > 0) {
      lines.push('👤 *COMMANDES MEMBRE :*', ...publicLines, '');
    }
    lines.push('📚 *GUIDES DÉTAILLÉS :*');
    if (roleList.includes('warn')) lines.push(`• ${prefix}help warn : Guide complet du ${prefix}warn`);
    if (roleList.includes('mute')) lines.push(`• ${prefix}help mute : Guide complet du ${prefix}mute`);
    lines.push('━━━━━━━━━━━━━━━━━━━━');
    lines.push('🔒 _Liste générée selon vos permissions Administrateur._');
    return lines.join('\n');
  }

  // Rôle Modérateur ('modo')
  const modoLines = roleOnly.map(formatLine);
  const publicLines = [...defaultSet].map(formatLine);
  const lines = [
    '🛡️ *ZyBot — Commandes Modérateur*',
    '━━━━━━━━━━━━━━━━━━━━',
    ...(modoLines.length > 0 ? ['⚖️ *TES COMMANDES MODÉRATEUR :*', ...modoLines, ''] : ['_Aucune commande modérateur active._', '']),
    ...(publicLines.length > 0 ? ['👤 *COMMANDES MEMBRE :*', ...publicLines, ''] : []),
    '📚 *GUIDES DÉTAILLÉS :*'
  ];
  if (roleList.includes('warn')) lines.push(`• ${prefix}help warn : Guide complet du ${prefix}warn`);
  if (roleList.includes('mute')) lines.push(`• ${prefix}help mute : Guide complet du ${prefix}mute`);
  lines.push('━━━━━━━━━━━━━━━━━━━━');
  lines.push('💡 _Tu vois uniquement les commandes autorisées pour le rôle Modérateur._');
  return lines.join('\n');
}

async function sendRoleHelp({ sock, msg, jid, text }) {
  if (!jid.endsWith('@g.us')) {
    await sock.sendMessage(jid, { text });
    return;
  }

  const rawParticipant = msg.key.participant || msg.key.remoteJid;
  let dmJid = msg.key.participantPn || rawParticipant;

  if (dmJid && dmJid.endsWith('@lid')) {
    try {
      const pn = await sock.signalRepository?.lidMapping?.getPNForLID?.(dmJid);
      if (pn) dmJid = pn;
    } catch {}
  }

  // Si on a un vrai JID téléphone (@s.whatsapp.net), on envoie en privé + réaction 📩
  if (dmJid && dmJid.endsWith('@s.whatsapp.net')) {
    try {
      await sock.sendMessage(dmJid, { text });
      if (msg.key?.id) {
        try {
          await sock.sendMessage(jid, { react: { text: '📩', key: msg.key } });
        } catch {}
      }
      return;
    } catch {}
  }

  // Sinon (LID non résolu ou échec DM), on répond directement dans le groupe (temporaire 30s)
  await replyOrEditTemporary(sock, jid, msg, text, 30000);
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

    // 3. Menu complet du propriétaire (32 commandes)
    const text = [
      '🤖 *ZyBot — Menu des Commandes*',
      '━━━━━━━━━━━━━━━━━━━━',
      '✨ *OUTILS & MÉDIAS DU QUOTIDIEN :*',
      `• ${p}s : Convertit une image ou vidéo en sticker WhatsApp`,
      `• ${p}toimg : Convertit un sticker cité en photo standard ou vidéo animée`,
      `• ${p}music <titre> : Télécharge une musique en MP3 haute qualité (alias: ${p}mp3)`,
      `• ${p}dl <lien> : Télécharge une vidéo TikTok, Insta, Twitter, YouTube (avec progressbar)`,
      `• ${p}pfp [@membre|groupe] : Récupère la photo de profil en pleine résolution (alias: ${p}pp)`,
      `• ${p}texte : Transcrit une note vocale en texte (alias: ${p}transcrire)`,
      `• ${p}bref : Résumé express en 1 phrase d'un pavé ou d'un long vocal (alias: ${p}tldr)`,
      `• ${p}resume [nb] : Résumé IA ultra-rapide des échanges (défaut 50, max 200)`,
      `• ${p}top [nb] : Classement des membres les plus actifs par messages envoyés`,
      `• ${p}gw [<lot> ; <durée>|end|reroll] : Tirage au sort, fin anticipée et reroll (alias: ${p}giveaway)`,
      `• ${p}export [nb] : Archive la discussion en fichier texte (.txt) dans notifds`,
      `• ${p}persoping : Sauvegarde message cité avec date/heure exacte (alias: ${p}save)`,
      `• ${p}vv : Capture discrètement une vue unique en clair`,
      `• ${p}statut [cible|id@lid] : Archive les stories d'un contact ou identifiant LID`,
      `• ${p}whois [@contact|numéro] : Fiche profil complète (Photo HD, bio, groupes)`,
      `• ${p}temp <temps|off> : Auto-destruction de vos messages (ex: 5m, 1h)`,
      `• ${p}clear <nb> [all|me] : Supprime vos messages instantanément`,
      `• ${p}edit <texte> : Modifie votre message récent directement`,
      `• ${p}translate [lang] [texte] : Traduction instantanée`,
      `• ${p}calc <calcul> : Calculatrice rapide (ex: 25*4+10)`,
      `• ${p}meteo [ville] : Météo en direct`,
      '',
      '⚙️ *ADMINISTRATION & GESTION DU BOT :*',
      `• ${p}warn [@membre|list|del] : Gestion des avertissements (alias: ${p}av)`,
      `• ${p}mute [@membre|list|off] / ${p}unmute : Mute temporaire (5 msgs max avant ban)`,
      `• ${p}help warn / ${p}help mute : Guides complets de modération`,
      `• ${p}id : Affiche l'ID unique de la discussion ou envoie l'ID d'un membre en DM`,
      `• ${p}trust [add|del|list] : Gère les autorisations accordées aux membres (/warn, /texte)`,
      `• ${p}antinsfw [check|on|off] : Filtre et scan IA Anti-NSFW dans vos groupes`,
      `• ${p}alias [list|add|del] : Affiche et gère vos alias de groupes`,
      `• ${p}groupe : Liste vos groupes WhatsApp et leurs IDs`,
      `• ${p}program : Assistant interactif de message programmé`,
      `• ${p}alert [list|add|del|ignore] : Alertes mots-clés & blacklist trolls`,
      `• ${p}dnd [on|off|2h|23h 06h] : Mode Ne Pas Déranger (silence la nuit)`,
      `• ${p}recap : Statistiques d'activité du jour`,
      `• ${p}update [force|on|off] : Mises à jour automatiques depuis GitHub`,
      `• ${p}reboot : Redémarre le bot`,
      `• ${p}bot : Statut, uptime, performances et version`,
      '━━━━━━━━━━━━━━━━━━━━'
    ].join('\n');

    await replyOrEditTemporary(sock, jid, msg, text, 10000);
  }
};
