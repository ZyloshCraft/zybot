import assert from 'node:assert';
import { loadConfig, getConfig, updateConfig, isHubGroup } from '../src/config.js';
import { getCommand, getAllCommands } from '../src/commands/index.js';
import { extractTextFromMessage, isOwnerMessage } from '../src/handlers/message.js';
import { normalizeTextForSearch, isKeywordMatched } from '../src/handlers/keywordAlert.js';
import { parseScheduledTime } from '../src/services/scheduler.js';
import { trackMessage, getRecentKeys, findMessageById, getChatMessages } from '../src/services/messageStore.js';
import { parseRecipient, hasActiveWizard, clearWizard, cleanupSetupMessages } from '../src/services/programWizard.js';
import { parseTempDuration } from '../src/commands/temp.js';
import { getTodayStats, recordMessageSent, recordPrivateMessageReceived, formatRecapText } from '../src/services/statsTracker.js';
import { getBotVersion } from '../src/commands/bot.js';
import { isDndActive } from '../src/services/dnd.js';
import { trackStatus, getStatusesForUser } from '../src/services/statusStore.js';
import { addWarn, getWarns, clearWarns } from '../src/services/warnStore.js';
import { getCachedGroupMetadata, invalidateGroupMetadataCache } from '../src/utils/groupCache.js';
import {
  containsLink,
  formatRemainingTimeHuman,
  recordMemberJoin,
  clearMemberAntiRaid,
  isRecentJoin,
  recordLinkAttempt,
  getLinkWarnings,
  handleGroupAntiLink
} from '../src/services/antiLinkProtection.js';

console.log('🧪 Début des tests unitaires...');

// Test 1: Vérification des 38 commandes actives et de la version v1.28
const expected = [
  'bot', 'help', 'persoping', 'program',
  'alert', 'translate', 'clear', 'vv', 'reboot', 'edit', 'calc',
  'meteo', 'id', 'groupe', 'alias', 'temp', 'recap', 'update',
  'dnd', 'whois', 'statut', 'export', 'sticker', 'dl', 'texte',
  'resume', 'warn', 'antinsfw', 'music', 'toimg', 'pfp', 'top', 'trust', 'gw', 'bref',
  'lock', 'ask', 'cmdgroup'
];
for (const name of expected) {
  const cmd = getCommand(name);
  assert.ok(cmd, `La commande ${name} doit exister dans le registre`);
}
// Vérification des alias
assert.ok(getCommand('s'), 'L\'alias "s" pour sticker doit exister');
assert.ok(getCommand('vocal'), 'L\'alias "vocal" pour texte doit exister');
assert.ok(getCommand('transcrire'), 'L\'alias "transcrire" pour texte doit exister');
assert.ok(getCommand('transcribe'), 'L\'alias "transcribe" pour texte doit exister');
assert.ok(getCommand('save'), 'L\'alias "save" pour persoping doit exister');
assert.ok(getCommand('telecharger'), 'L\'alias "telecharger" pour dl doit exister');
assert.ok(getCommand('av'), 'L\'alias "av" pour warn doit exister');
assert.ok(getCommand('aliases'), 'L\'alias "aliases" pour alias doit exister');
assert.ok(getCommand('summary'), 'L\'alias "summary" pour resume doit exister');
assert.ok(getCommand('tldr'), 'L\'alias "tldr" pour bref doit exister');
assert.ok(getCommand('nsfw'), 'L\'alias "nsfw" pour antinsfw doit exister');
assert.ok(getCommand('mp3'), 'L\'alias "mp3" pour music doit exister');
assert.ok(getCommand('song'), 'L\'alias "song" pour music doit exister');
assert.ok(getCommand('musique'), 'L\'alias "musique" pour music doit exister');
assert.ok(getCommand('img'), 'L\'alias "img" pour toimg doit exister');
assert.ok(getCommand('toimage'), 'L\'alias "toimage" pour toimg doit exister');
assert.ok(getCommand('pp'), 'L\'alias "pp" pour pfp doit exister');
assert.ok(getCommand('avatar'), 'L\'alias "avatar" pour pfp doit exister');
assert.ok(getCommand('classement'), 'L\'alias "classement" pour top doit exister');
assert.ok(getCommand('leaderboard'), 'L\'alias "leaderboard" pour top doit exister');
assert.ok(getCommand('activite'), 'L\'alias "activite" pour top doit exister');
assert.ok(getCommand('trusted'), 'L\'alias "trusted" pour trust doit exister');
assert.ok(getCommand('untrust'), 'L\'alias "untrust" pour trust doit exister');
assert.ok(getCommand('perms'), 'L\'alias "perms" pour trust doit exister');
assert.ok(getCommand('giveaway'), 'L\'alias "giveaway" pour gw doit exister');
assert.ok(getCommand('fermer'), 'L\'alias "fermer" pour lock doit exister');
assert.ok(getCommand('unlock'), 'L\'alias "unlock" pour lock doit exister');
assert.ok(getCommand('ai'), 'L\'alias "ai" pour ask doit exister');
assert.ok(getCommand('gemini'), 'L\'alias "gemini" pour ask doit exister');

// Vérification stricte des commandes supprimées
assert.strictEqual(getCommand('rappel'), undefined, 'rappel doit être supprimé');
assert.strictEqual(getCommand('poll'), undefined, 'poll doit être supprimé');
assert.strictEqual(getCommand('tagall'), undefined, 'tagall doit être supprimé');
assert.strictEqual(getCommand('vacances'), undefined, 'vacances doit être supprimé');
assert.strictEqual(getCommand('crypto'), undefined, 'crypto doit être supprimé');
assert.strictEqual(getCommand('tacos'), undefined, 'tacos doit être désactivé');
assert.strictEqual(getCommand('taco'), undefined, 'taco doit être désactivé');

const currentVersion = getBotVersion();
assert.ok(currentVersion.includes('1.28'), `La version doit être v1.28 (obtenu: ${currentVersion})`);
console.log(`✅ Test 1 réussi : 38 commandes actives enregistrées, version ${currentVersion} validée.`);

// Test 2: Groupes du Hub Communautaire (y compris antidelete et admintaverne)
assert.strictEqual(isHubGroup('120363412992633770@g.us'), true, 'testbot doit être reconnu comme Hub Group');
assert.strictEqual(isHubGroup('120363432686901629@g.us'), true, 'importantmsg doit être reconnu comme Hub Group');
assert.strictEqual(isHubGroup('120363430665427462@g.us'), true, 'persopingunevue doit être reconnu comme Hub Group');
assert.strictEqual(isHubGroup('120363413901804206@g.us'), true, 'notifds doit être reconnu comme Hub Group');
assert.strictEqual(isHubGroup('120363430044075107@g.us'), true, 'antidelete doit être reconnu comme Hub Group');
assert.strictEqual(isHubGroup('120363424594930135@g.us'), true, 'admintaverne doit être reconnu comme Hub Group');
assert.strictEqual(isHubGroup('999999999999999999@g.us'), false, 'Un groupe externe ne doit pas être un Hub Group');
console.log('✅ Test 2 réussi : Détection des groupes du Hub Communauté validée.');

// Test 3: Mode Strict contre le spam de faux positifs (ex: "valise", "vallée" pour "val")
// Doit matcher en strict :
assert.strictEqual(isKeywordMatched('val', 'val', true), true, 'val doit matcher val');
assert.strictEqual(isKeywordMatched('Val', 'val', true), true, 'Val majuscule doit matcher val');
assert.strictEqual(isKeywordMatched('*Val*', 'val', true), true, '*Val* en gras doit matcher val');
assert.strictEqual(isKeywordMatched('salut val !', 'val', true), true, 'salut val ! doit matcher val');
assert.strictEqual(isKeywordMatched('val, tu viens ?', 'val', true), true, 'val avec ponctuation doit matcher val');
assert.strictEqual(isKeywordMatched('hey @val', 'val', true), true, 'hey @val doit matcher val');

// Doit être BLOQUÉ en strict (faux positifs de spam) :
assert.strictEqual(isKeywordMatched('Vallée', 'val', true), false, 'Vallée NE doit PAS matcher val');
assert.strictEqual(isKeywordMatched('Valle', 'val', true), false, 'Valle NE doit PAS matcher val');
assert.strictEqual(isKeywordMatched('valise', 'val', true), false, 'valise NE doit PAS matcher val');
assert.strictEqual(isKeywordMatched('valllllll', 'val', true), false, 'valllllll NE doit PAS matcher val');
assert.strictEqual(isKeywordMatched('D ailleurs je dois préparer ma valise', 'val', true), false, 'phrase avec valise NE doit PAS matcher val');
assert.strictEqual(isKeywordMatched('cheval', 'val', true), false, 'cheval NE doit PAS matcher val');
assert.strictEqual(isKeywordMatched('carnaval', 'val', true), false, 'carnaval NE doit PAS matcher val');

// Valentin doit matcher valentin mais pas val :
assert.strictEqual(isKeywordMatched('Salut valentin', 'valentin', true), true, 'Salut valentin doit matcher valentin');
assert.strictEqual(isKeywordMatched('Salut valentin', 'val', true), false, 'Salut valentin NE doit PAS matcher val en strict');
console.log('✅ Test 3 réussi : Mode strict anti-spam validé (bloque vallée, valise, etc. et accepte val isolé).');

// Test 4: Parseur de durée pour le mode /temp
const t30s = parseTempDuration('30s');
assert.strictEqual(t30s?.durationMs, 30000);
assert.strictEqual(t30s?.label, '30s');

const t5m = parseTempDuration('5m');
assert.strictEqual(t5m?.durationMs, 300000);
assert.strictEqual(t5m?.label, '5m');

const t1h = parseTempDuration('1h');
assert.strictEqual(t1h?.durationMs, 3600000);
assert.strictEqual(t1h?.label, '1h');

assert.strictEqual(parseTempDuration('invalide'), null);
console.log('✅ Test 4 réussi : Parseur de durée /temp validé.');

// Test 5: Mémorisation complète des messages pour Anti-Delete & Anti-Edit
const testMsgId = 'MSG_EDIT_TEST_' + Date.now();
trackMessage('123456789@s.whatsapp.net', { id: testMsgId, remoteJid: '123456789@s.whatsapp.net', fromMe: false }, {
  text: 'Texte avant édition',
  sender: '123456789@s.whatsapp.net',
  pushName: 'Bob',
  rawMessage: { conversation: 'Texte avant édition' }
});
const stored = findMessageById(testMsgId);
assert.ok(stored, 'Le message doit être retrouvé par son ID');
assert.strictEqual(stored.text, 'Texte avant édition');

stored.text = 'Texte après édition secrète';
assert.strictEqual(findMessageById(testMsgId)?.text, 'Texte après édition secrète');
console.log('✅ Test 5 réussi : Mémorisation et capture des modifications Anti-Edit validée.');

// Test 6: Mode Ne Pas Déranger (DND) de nuit (23:00 - 06:00 par défaut)
const nightDate1 = new Date('2026-10-25T23:30:00');
const nightDate2 = new Date('2026-10-25T02:15:00');
const nightDate3 = new Date('2026-10-25T05:59:00');
const dayDate1 = new Date('2026-10-25T06:01:00');
const dayDate2 = new Date('2026-10-25T14:30:00');
const dayDate3 = new Date('2026-10-25T22:59:00');

assert.strictEqual(isDndActive(nightDate1), true, '23:30 doit être silencieux (DND)');
assert.strictEqual(isDndActive(nightDate2), true, '02:15 doit être silencieux (DND)');
assert.strictEqual(isDndActive(nightDate3), true, '05:59 doit être silencieux (DND)');
assert.strictEqual(isDndActive(dayDate1), false, '06:01 doit être actif');
assert.strictEqual(isDndActive(dayDate2), false, '14:30 doit être actif');
assert.strictEqual(isDndActive(dayDate3), false, '22:59 doit être actif');
console.log('✅ Test 6 réussi : Algorithme DND (23h-06h traversant minuit) validé.');

// Test 7: Archivage des Statuts / Stories WhatsApp
const testSender = '33699887766@s.whatsapp.net';
trackStatus({
  key: { remoteJid: 'status@broadcast', participant: testSender, id: 'ST_001' },
  messageTimestamp: Math.floor(Date.now() / 1000),
  pushName: 'Alice',
  message: { imageMessage: { caption: 'Super journée à la plage !' } }
});
const aliceStatuses = getStatusesForUser('33699887766');
assert.strictEqual(aliceStatuses.length, 1, 'Alice doit avoir 1 statut archivé');
assert.strictEqual(aliceStatuses[0].type, 'image');
assert.strictEqual(aliceStatuses[0].caption, 'Super journée à la plage !');

// Test de recherche de statut via un identifiant LID (ex: 18081946574907@lid)
const lidSender = '18081946574907@lid';
trackStatus({
  key: { remoteJid: 'status@broadcast', participant: lidSender, id: 'ST_LID_01' },
  messageTimestamp: Math.floor(Date.now() / 1000),
  pushName: 'Valentin',
  message: { conversation: 'Statut texte LID' }
});
const lidStatuses1 = getStatusesForUser('18081946574907@lid');
assert.strictEqual(lidStatuses1.length, 1, 'Recherche par LID complet doit trouver le statut');
const lidStatuses2 = getStatusesForUser('18081946574907');
assert.strictEqual(lidStatuses2.length, 1, 'Recherche par numéro LID seul doit trouver le statut');
console.log('✅ Test 7 réussi : Système d\'archivage de statuts (numéros classiques et LIDs) validé.');

// Test 8: Extraction des messages pour la commande /export
const exportChatJid = '999888777@s.whatsapp.net';
trackMessage(exportChatJid, { id: 'EXP_01', remoteJid: exportChatJid, fromMe: false }, { text: 'Premier message test', sender: exportChatJid });
trackMessage(exportChatJid, { id: 'EXP_02', remoteJid: exportChatJid, fromMe: true }, { text: 'Deuxième message test' });
const exported = getChatMessages(exportChatJid, 10);
assert.ok(exported.length >= 2, 'getChatMessages doit retourner les messages de la conversation');
assert.strictEqual(exported[exported.length - 1].text, 'Deuxième message test');
console.log('✅ Test 8 réussi : Extraction d\'historique /export validée.');

// Test 8b : /export envoie le document + caption en MP à l'exécutant (jamais dans le groupe)
{
  const { resolveExportDmJid } = await import('../src/commands/export.js');
  const exportCmd = getCommand('export');
  const exportGroup = '120363499900011122@g.us';
  const exportModoLid = '123456789012345@lid';
  const exportModoPn = '33655550001@s.whatsapp.net';
  trackMessage(exportGroup, { id: 'EXP_G1', remoteJid: exportGroup, fromMe: false, participant: exportModoLid }, { text: 'Message de groupe 1', sender: exportModoLid });
  trackMessage(exportGroup, { id: 'EXP_G2', remoteJid: exportGroup, fromMe: false, participant: exportModoPn }, { text: 'Message de groupe 2', sender: exportModoPn });

  const exportSent = [];
  const exportAttempts = [];
  let exportFailOn = null;
  const exportSock = {
    user: { id: '33600000000:1@s.whatsapp.net', lid: '11122233344455:1@lid' },
    async sendMessage(dest, content) {
      exportAttempts.push(dest);
      if (exportFailOn && (Array.isArray(exportFailOn) ? exportFailOn.includes(dest) : dest === exportFailOn)) throw new Error('DM indisponible');
      exportSent.push({ dest, content });
      return { key: { id: 'exp_msg' } };
    },
    async groupMetadata(gid) {
      return {
        id: gid,
        subject: 'Groupe Export Test',
        participants: [
          { id: '987654321098765@lid', phoneNumber: '33655550002@s.whatsapp.net' },
          { id: '11122233344455@lid', phoneNumber: '33600000000@s.whatsapp.net' }
        ]
      };
    }
  };
  const modoMsg = (participant, extraKey = {}) => ({
    key: { remoteJid: exportGroup, fromMe: false, id: 'CMD_EXPORT', participant, ...extraKey },
    message: { conversation: '/export md 20' }
  });

  // 1. Commande en groupe avec LID + participantAlt (PN) : document en MP vers le PN
  await exportCmd.execute({ sock: exportSock, msg: modoMsg(exportModoLid, { participantAlt: exportModoPn }), jid: exportGroup, args: ['md', '20'] });
  let docSends = exportSent.filter(e => e.content?.document);
  assert.strictEqual(docSends.length, 1, 'Un seul document doit être envoyé');
  assert.strictEqual(docSends[0].dest, exportModoPn, 'Le document doit partir en MP chez l\'exécutant (numéro PN), pas dans le groupe');
  assert.ok(docSends[0].content.fileName?.endsWith('.md'), 'Le format Markdown doit être respecté');
  assert.ok(docSends[0].content.caption?.includes('Groupe Export Test'), 'La caption doit contenir le nom du groupe d\'origine');
  assert.ok(exportSent.some(e => e.dest === exportGroup && e.content?.text?.includes('envoyée en message privé')), 'Le groupe doit recevoir une confirmation de l\'envoi en MP');
  assert.ok(!exportSent.some(e => e.content?.document && e.dest === exportGroup), 'Le document ne doit jamais être publié dans le groupe');
  assert.ok(!exportSent.some(e => e.content?.document && e.dest === getConfig().hub?.systemNotifs), 'Le document ne doit plus aller dans le hub système');

  // 2. Commande en groupe avec LID seul : résolution LID -> PN via les métadonnées du groupe
  exportSent.length = 0;
  await exportCmd.execute({ sock: exportSock, msg: modoMsg('987654321098765@lid'), jid: exportGroup, args: ['10'] });
  docSends = exportSent.filter(e => e.content?.document);
  assert.strictEqual(docSends.length, 1);
  assert.strictEqual(docSends[0].dest, '33655550002@s.whatsapp.net', 'Le LID doit être résolu vers le numéro via les métadonnées du groupe');
  assert.ok(docSends[0].content.fileName?.endsWith('.txt'), 'Le format texte doit être respecté');

  // 3. Commande en groupe sans participantAlt ni métadonnée exploitable : repli sur le JID @lid
  exportSent.length = 0;
  await exportCmd.execute({ sock: exportSock, msg: modoMsg('55555555555555@lid'), jid: exportGroup, args: ['5'] });
  docSends = exportSent.filter(e => e.content?.document);
  assert.strictEqual(docSends.length, 1);
  assert.strictEqual(docSends[0].dest, '55555555555555@lid', 'Sans numéro connu, le repli doit être le JID @lid de l\'exécutant');

  // 4. Commande tapée en MP : document envoyé dans la discussion, sans confirmation supplémentaire
  exportSent.length = 0;
  const dmJid = '33655550003@s.whatsapp.net';
  trackMessage(dmJid, { id: 'EXP_DM1', remoteJid: dmJid, fromMe: false }, { text: 'Message privé', sender: dmJid });
  await exportCmd.execute({ sock: exportSock, msg: { key: { remoteJid: dmJid, fromMe: false, id: 'CMD_EXPORT_DM' }, message: { conversation: '/export' } }, jid: dmJid, args: [] });
  docSends = exportSent.filter(e => e.content?.document);
  assert.strictEqual(docSends.length, 1);
  assert.strictEqual(docSends[0].dest, dmJid, 'En MP, l\'archive doit rester dans la discussion privée');
  assert.ok(!exportSent.some(e => e.content?.text?.includes('envoyée en message privé')), 'Pas de confirmation redondante quand la commande est déjà en MP');

  // 5. Échec du MP : repli sur le @lid puis message d'erreur dans le groupe, aucun document publié
  exportSent.length = 0;
  exportAttempts.length = 0;
  exportFailOn = [exportModoPn, exportModoLid];
  await exportCmd.execute({ sock: exportSock, msg: modoMsg(exportModoLid, { participantAlt: exportModoPn }), jid: exportGroup, args: [] });
  exportFailOn = null;
  assert.deepStrictEqual(exportAttempts.filter(d => d !== exportGroup), [exportModoPn, exportModoLid], 'En cas d\'échec du PN, le repli doit tenter le JID @lid avant d\'abandonner');
  assert.ok(!exportSent.some(e => e.content?.document), 'En cas d\'échec du MP, le document ne doit pas fuiter dans le groupe');
  assert.ok(exportSent.some(e => e.dest === exportGroup && e.content?.text?.includes('Impossible d\'envoyer l\'archive en message privé')), 'Un message d\'erreur clair doit être renvoyé dans le groupe');

  // 6. Résolution directe : fromMe en groupe -> compte du bot (PN)
  const selfDm = await resolveExportDmJid({ sock: exportSock, msg: { key: { remoteJid: exportGroup, fromMe: true, id: 'CMD_SELF' } }, jid: exportGroup });
  assert.strictEqual(selfDm, '33600000000@s.whatsapp.net', 'Une commande exécutée par le compte du bot doit cibler son propre PN en MP');
  const unknownDm = await resolveExportDmJid({ sock: {}, msg: { key: { remoteJid: exportGroup, fromMe: false } }, jid: exportGroup });
  assert.strictEqual(unknownDm, '', 'Sans expéditeur identifiable, la résolution doit renvoyer une chaîne vide');
  console.log('✅ Test 8b réussi : /export envoie l\'archive en MP à l\'exécutant (PN, LID, MP, repli, erreur) validé.');
}

// Test 9: Système d'avertissements (warnStore)
const testTarget = '33611223344';
addWarn(testTarget, { groupJid: '120363424594930135@g.us', groupName: 'Taverne', reason: 'Spam vocal', admin: 'Valentin' });
addWarn(testTarget, { groupJid: '120363424594930135@g.us', groupName: 'Taverne', reason: 'Insultes', admin: 'Valentin' });
const userWarns = getWarns(testTarget);
assert.strictEqual(userWarns.length, 2, 'L\'utilisateur doit avoir 2 warns');
assert.strictEqual(userWarns[0].reason, 'Spam vocal');
assert.strictEqual(userWarns[1].reason, 'Insultes');

const cleared = clearWarns(testTarget);
assert.strictEqual(cleared, 2, '2 warns doivent avoir été effacés');
assert.strictEqual(getWarns(testTarget).length, 0, 'L\'utilisateur ne doit plus avoir de warns');
console.log('✅ Test 9 réussi : Gestion du stockage des warns (ajout, liste, suppression) validée.');

// Test 10: Cache furtif des métadonnées de groupe (anti-spam IQ Stanzas)
let fakeNetworkCalls = 0;
const mockSock = {
  groupMetadata: async (jid) => {
    fakeNetworkCalls++;
    return { id: jid, subject: 'Groupe Secret', participants: [] };
  }
};
invalidateGroupMetadataCache('test_group@g.us');
const meta1 = await getCachedGroupMetadata(mockSock, 'test_group@g.us');
assert.strictEqual(meta1.subject, 'Groupe Secret');
assert.strictEqual(fakeNetworkCalls, 1, 'Premier appel doit interroger le réseau');

const meta2 = await getCachedGroupMetadata(mockSock, 'test_group@g.us');
assert.strictEqual(meta2.subject, 'Groupe Secret');
assert.strictEqual(fakeNetworkCalls, 1, 'Deuxième appel consécutif doit provenir du cache (0 appel réseau)');
console.log('✅ Test 10 réussi : Cache furtif de métadonnées groupe (anti-flag IQ stanzas) validé.');

// Test 11: Nouveaux outils médias (/music, /toimg, /pfp)
const musicCmd = getCommand('music');
assert.ok(musicCmd && typeof musicCmd.execute === 'function');
assert.strictEqual(musicCmd.aliases.includes('mp3'), true);

const toimgCmd = getCommand('toimg');
assert.ok(toimgCmd && typeof toimgCmd.execute === 'function');
assert.strictEqual(toimgCmd.aliases.includes('img'), true);

const pfpCmd = getCommand('pfp');
assert.ok(pfpCmd && typeof pfpCmd.execute === 'function');
assert.strictEqual(pfpCmd.aliases.includes('pp'), true);

const idCmd = getCommand('id');
assert.strictEqual(idCmd.adminOnly, true, '/id doit être autorisé pour les administrateurs');

// Test 11b : /id en groupe (édition sans suppression préalable, DM à l'exécutant, silence dans le groupe)
{
  const idGroup = '120363411122233344@g.us';
  const idOwnerPn = '33600000000@s.whatsapp.net';
  const idModoLid = '444555666777888@lid';
  const idModoPn = '33655550009@s.whatsapp.net';
  const idCalls = [];
  const idSock = {
    user: { id: '33600000000:1@s.whatsapp.net', lid: '11122233344455:1@lid' },
    async sendMessage(dest, content) {
      idCalls.push({ dest, content });
      return { key: { id: 'id_msg' } };
    },
    async groupMetadata(gid) {
      return {
        id: gid,
        subject: 'Groupe ID Test',
        participants: [{ id: idModoLid, phoneNumber: idModoPn }]
      };
    }
  };

  // 1. Propriétaire en groupe sans cible : la commande est éditée en place, jamais supprimée avant
  const ownerIdMsg = { key: { remoteJid: idGroup, fromMe: true, id: 'ID_CMD_1' }, message: { conversation: '/id' } };
  await idCmd.execute({ sock: idSock, msg: ownerIdMsg, jid: idGroup, args: [], isOwner: true, isAdmin: true });
  assert.ok(!idCalls.some(c => c.dest === idGroup && c.content?.delete), 'La commande /id du propriétaire ne doit pas être supprimée avant édition');
  const idEditCall = idCalls.find(c => c.dest === idGroup && c.content?.text && c.content?.edit);
  assert.ok(idEditCall, '/id en groupe doit éditer le message de commande avec la fiche ID');
  assert.ok(idEditCall.content.text.includes(idGroup) && idEditCall.content.text.includes('Groupe ID Test'), 'La fiche doit contenir l\'ID et le nom du groupe');
  assert.strictEqual(idEditCall.content.edit.id, 'ID_CMD_1', 'L\'édition doit cibler le message de commande');

  // 2. Propriétaire en groupe en répondant à un membre : silence dans le groupe + DM à l'exécutant
  idCalls.length = 0;
  await idCmd.execute({
    sock: idSock,
    msg: {
      key: { remoteJid: idGroup, fromMe: true, id: 'ID_CMD_2' },
      message: { extendedTextMessage: { text: '/id', contextInfo: { participant: idModoLid, stanzaId: 'ID_STANZA' } } }
    },
    jid: idGroup,
    args: [],
    isOwner: true,
    isAdmin: true
  });
  assert.ok(idCalls.some(c => c.dest === idGroup && c.content?.delete?.id === 'ID_CMD_2'), 'La commande ciblée du propriétaire est supprimée du groupe');
  const idDm = idCalls.find(c => c.dest === idOwnerPn && c.content?.text);
  assert.ok(idDm && idDm.content.text.includes(idModoLid), 'L\'ID du membre ciblé doit partir en MP chez le propriétaire (PN)');
  assert.ok(!idCalls.some(c => c.dest === idGroup && c.content?.text), 'Aucun message texte ne doit être publié dans le groupe');

  // 3. Modo (non-propriétaire) en groupe sans cible : DM chez le modo (LID -> PN), rien dans le groupe
  idCalls.length = 0;
  await idCmd.execute({
    sock: idSock,
    msg: { key: { remoteJid: idGroup, fromMe: false, id: 'ID_CMD_3', participant: idModoLid }, message: { conversation: '/id' } },
    jid: idGroup,
    args: [],
    isOwner: false,
    isAdmin: true
  });
  const modoDm = idCalls.find(c => c.dest === idModoPn && c.content?.text);
  assert.ok(modoDm && modoDm.content.text.includes(idGroup), 'Le modo doit recevoir l\'ID du groupe en MP sur son numéro (PN)');
  assert.ok(!idCalls.some(c => c.dest === idGroup), 'Rien ne doit être posté dans le groupe pour un modo');

  // 4. Modo en groupe avec DM impossible : repli sur une réponse dans le groupe
  idCalls.length = 0;
  const idFailSock = {
    ...idSock,
    async sendMessage(dest, content) {
      if (dest !== idGroup) throw new Error('DM indisponible');
      idCalls.push({ dest, content });
      return { key: { id: 'id_msg' } };
    }
  };
  await idCmd.execute({
    sock: idFailSock,
    msg: { key: { remoteJid: idGroup, fromMe: false, id: 'ID_CMD_4', participant: idModoLid }, message: { conversation: '/id' } },
    jid: idGroup,
    args: [],
    isOwner: false,
    isAdmin: true
  });
  assert.ok(idCalls.some(c => c.dest === idGroup && c.content?.text?.includes(idGroup)), 'Si le MP échoue, le modo doit quand même recevoir l\'ID dans le groupe');
  console.log('✅ Test 11b réussi : /id en groupe (édition en place, DM à l\'exécutant, repli) validé.');
}


// Test 12: Recherche de participant par pseudo et WarnResolver
const { findSenderByPushName, trackMessage: trackNolan } = await import('../src/services/messageStore.js');
const { HISTORIC_TARGETS } = await import('../src/services/warnResolver.js');
assert.ok(HISTORIC_TARGETS.length >= 60, 'La liste historique doit contenir au moins 60 cibles');

trackNolan('120363421814868699@g.us', { remoteJid: '120363421814868699@g.us', id: 'nolan_test_msg', participant: '33699001122@s.whatsapp.net' }, { pushName: 'Nolan', sender: '33699001122@s.whatsapp.net', text: 'Salut' });
const foundSender = findSenderByPushName('Nolan');
assert.ok(foundSender, 'findSenderByPushName doit retrouver Nolan');
assert.ok(foundSender.pushName.toLowerCase().includes('nolan'), 'findSenderByPushName doit correspondre à Nolan');

console.log('✅ Test 11 & 12 réussis : Modules médias et WarnResolver avec recherche par pseudo validés.');

// Test 13: Guide de modération /help warn
const { getWarnHelpGuide } = await import('../src/commands/help.js');
const guide = getWarnHelpGuide('/');
assert.ok(guide.includes('Guide · /warn'), 'Le guide doit contenir le titre');
assert.ok(guide.includes('/warn'), 'Le guide doit expliquer /warn');
assert.ok(guide.includes('/id'), 'Le guide doit expliquer /id');
assert.ok(guide.includes('/warn list'), 'Le guide doit expliquer /warn list');
assert.ok(guide.includes('/warn del'), 'Le guide doit expliquer /warn del');
console.log('✅ Test 13 réussi : Guide de modération /help warn validé.');

// Test 14: WebGUI Server & Sécurité
const { startWebServer, stopWebServer } = await import('../src/web/server.js');
const server = startWebServer(3059);
assert.ok(server, 'Le serveur WebGUI doit démarrer avec succès');
stopWebServer();
console.log('✅ Test 14 réussi : Initialisation et cycle de vie WebGUI validés.');

// Test 15: Traqueur d'activité de groupe et détection des changements de pseudo
const { recordGroupMessage, getGroupLeaderboard, getAllGroupsActivity } = await import('../src/services/groupActivityStore.js');
recordGroupMessage({
  groupJid: 'test_group_123@g.us',
  groupName: 'Groupe Test Activité',
  senderJid: '33611223344@s.whatsapp.net',
  pushName: 'TestUser1'
});
recordGroupMessage({
  groupJid: 'test_group_123@g.us',
  groupName: 'Groupe Test Activité',
  senderJid: '33611223344@s.whatsapp.net',
  pushName: 'TestUser1'
});
recordGroupMessage({
  groupJid: 'test_group_123@g.us',
  groupName: 'Groupe Test Activité',
  senderJid: '33699887766@s.whatsapp.net',
  pushName: 'TestUser2'
});

const lb = getGroupLeaderboard('test_group_123@g.us');
assert.strictEqual(lb.totalMessages >= 3, true, 'Le total de messages doit être au moins 3');
assert.strictEqual(lb.leaderboard[0].count >= 2, true, 'Le premier utilisateur doit avoir au moins 2 messages');

const { checkAndTrackPseudo } = await import('../src/services/contactStore.js');
checkAndTrackPseudo('33600001111@s.whatsapp.net', 'AncienPseudo');
const pseudoChange = checkAndTrackPseudo('33600001111@s.whatsapp.net', 'NouveauPseudo');
assert.ok(pseudoChange, 'Le changement de pseudo doit être détecté');
assert.strictEqual(pseudoChange.oldName, 'AncienPseudo');
assert.strictEqual(pseudoChange.newName, 'NouveauPseudo');
console.log('✅ Test 15 réussi : Traqueur d\'activité de groupe (/top) et détection des changements de pseudo validés.');

// Test 16: Système de permissions (/trust, /untrust) et validation des droits
const { addTrustedUser, isUserTrusted, removeTrustedUser, revokeUser, isUserRevoked, unrevokeUser, canUserExecuteCommand } = await import('../src/services/permissionStore.js');

addTrustedUser({ target: '33688990011', name: 'TrustedUser' });
assert.strictEqual(isUserTrusted('33688990011'), true, 'L\'utilisateur doit être reconnu comme trusted');

revokeUser({ target: '33677889900', name: 'RevokedUser' });
assert.strictEqual(isUserRevoked('33677889900'), true, 'L\'utilisateur doit être reconnu comme révoqué');

// Vérification de canUserExecuteCommand
const allowedTrusted = await canUserExecuteCommand({
  sock: null,
  senderJid: '33688990011@s.whatsapp.net',
  commandName: 'warn',
  groupJid: '120363424594930135@g.us',
  isOwner: false
});
assert.strictEqual(allowedTrusted, true, 'Un membre trusted doit pouvoir exécuter /warn');

const deniedRevoked = await canUserExecuteCommand({
  sock: null,
  senderJid: '33677889900@s.whatsapp.net',
  commandName: 'warn',
  groupJid: '120363424594930135@g.us',
  isOwner: false
});
assert.strictEqual(deniedRevoked, false, 'Un membre révoqué NE doit PAS pouvoir exécuter /warn');

removeTrustedUser('33688990011');
unrevokeUser('33677889900');
assert.strictEqual(isUserTrusted('33688990011'), false, 'Après suppression, l\'utilisateur ne doit plus être trusted');
console.log('✅ Test 16 réussi : Système de permissions (/trust, /untrust, révocation) validé.');

// Test 17: Moteur de Giveaway (/gw, durées, réactions, /gw end et /gw reroll)
const {
  parseGiveawayDuration,
  formatRemainingTime,
  createGiveaway,
  handleGiveawayReaction,
  finishGiveaway,
  rerollGiveaway,
  getActiveGiveawayForGroup,
  getLatestGiveawayForGroup,
  getAllGiveaways
} = await import('../src/services/giveawayStore.js');

const p30m = parseGiveawayDuration('30m');
assert.strictEqual(p30m?.durationMs, 30 * 60 * 1000, '30m doit correspondre à 1800000ms');

const p2h = parseGiveawayDuration('2h');
assert.strictEqual(p2h?.durationMs, 2 * 3600 * 1000, '2h doit correspondre à 7200000ms');

const p1j = parseGiveawayDuration('1j');
assert.strictEqual(p1j?.durationMs, 24 * 3600 * 1000, '1j doit correspondre à 86400000ms');

const timeFmt = formatRemainingTime(3600000 * 2 + 1800000);
assert.ok(timeFmt.includes('2 heures'), 'formatRemainingTime doit formater les heures correctement');

// Test création et réaction giveaway
const mockSentMessages = [];
const gwMockSock = {
  sendMessage: async (jid, content) => {
    mockSentMessages.push({ jid, content });
    return { key: { remoteJid: jid, id: `msg_${Date.now()}` } };
  }
};

const gw = createGiveaway({
  groupJid: 'test_group_gw@g.us',
  messageId: 'gw_announce_123',
  messageKey: { remoteJid: 'test_group_gw@g.us', id: 'gw_announce_123' },
  prize: 'Discord Nitro 1 mois',
  durationMs: 60000,
  creatorJid: '33600000000@s.whatsapp.net'
});

assert.strictEqual(gw.status, 'active');
assert.strictEqual(gw.prize, 'Discord Nitro 1 mois');

// Simuler réaction d'un participant 1
await handleGiveawayReaction({
  sock: gwMockSock,
  messageId: 'gw_announce_123',
  reactorJid: '33611223344@s.whatsapp.net',
  emoji: '🎉',
  pushName: 'GamerOne'
});

// Simuler réaction d'un participant 2
await handleGiveawayReaction({
  sock: gwMockSock,
  messageId: 'gw_announce_123',
  reactorJid: '33655667788@s.whatsapp.net',
  emoji: '🚀',
  pushName: 'GamerTwo'
});

assert.strictEqual(gw.participants.length, 2, 'Il doit y avoir 2 participants');

// Vérifier que le DM de confirmation a été envoyé
const dmSent = mockSentMessages.find(m => m.jid.includes('33611223344'));
assert.ok(dmSent, 'Un DM de confirmation doit être envoyé au participant');
assert.ok(dmSent.content.text.includes('Participation enregistrée'), 'Le texte du DM doit confirmer la participation');

// Clôturer le giveaway (/gw end)
const endRes = await finishGiveaway(gwMockSock, gw.id);
assert.strictEqual(gw.status, 'completed');
assert.ok(gw.winner, 'Un gagnant doit être sélectionné');
const firstWinnerNumber = gw.winner.number;

// Relancer le tirage (/gw reroll)
const rerollRes = await rerollGiveaway(gwMockSock, gw.id);
assert.strictEqual(rerollRes.success, true);
assert.ok(rerollRes.winner, 'Un nouveau gagnant doit être sélectionné');
assert.strictEqual(rerollRes.winner.number !== firstWinnerNumber, true, 'Le reroll avec 2 participants doit désigner le second');

// Test helpers de recherche
const activeGw = getActiveGiveawayForGroup('test_group_gw@g.us');
assert.strictEqual(activeGw, undefined, 'Le giveaway étant terminé, aucun actif ne doit être retourné');

const latestGw = getLatestGiveawayForGroup('test_group_gw@g.us');
assert.strictEqual(latestGw?.id, gw.id, 'Le dernier giveaway doit être retrouvé');

console.log('✅ Test 17 réussi : Moteur de giveaway (/gw, durées, réactions, /gw end et /gw reroll) validé.');

// Test 18: Protection Anti-Raid / Anti-Lien pour les nouveaux membres (< 10 min)
assert.strictEqual(containsLink('Rejoignez mon serveur https://discord.gg/abc'), true);
assert.strictEqual(containsLink('Lien chat.whatsapp.com/12345'), true);
assert.strictEqual(containsLink('Visitez test.fr/accueil'), true);
assert.strictEqual(containsLink('Bonjour tout le monde !'), false);
assert.strictEqual(containsLink('Version 1.2 du jeu'), false);

const testGroup = '120363999999999999@g.us';
const newMember = '33699887766@s.whatsapp.net';

// 1. Enregistrer l'arrivée du membre
recordMemberJoin(testGroup, newMember, Date.now());
const joinStatus = isRecentJoin(testGroup, newMember);
assert.ok(joinStatus, 'Le membre doit être reconnu comme nouvel arrivant (< 10 min)');
assert.ok(joinStatus.remainingMs > 0, 'Il doit rester du temps de probation');

// 2. Tester les avertissements successifs
let deletedCount = 0;
let kicked = false;
const sentMessages = [];

const antiRaidMockSock = {
  user: { id: '33600000000:1@s.whatsapp.net' },
  sendMessage: async (dest, content) => {
    if (content.delete) {
      deletedCount++;
    } else {
      sentMessages.push({ dest, content });
    }
  },
  groupMetadata: async () => ({
    subject: 'Groupe Test AntiRaid',
    participants: [
      { id: '33600000000:1@s.whatsapp.net', admin: 'admin' },
      { id: newMember, admin: null }
    ]
  }),
  groupParticipantsUpdate: async (jid, participants, action) => {
    if (action === 'remove' && participants.includes(newMember)) {
      kicked = true;
    }
  }
};

// Tentatives 1 à 4 : Avertissements et suppression du lien
for (let i = 1; i <= 4; i++) {
  const handled = await handleGroupAntiLink({
    sock: antiRaidMockSock,
    msg: { key: { remoteJid: testGroup, id: `msg_${i}`, fromMe: false } },
    jid: testGroup,
    text: `Rejoignez https://pub.com/${i}`,
    senderJid: newMember
  });
  assert.strictEqual(handled, true, `La tentative ${i} doit être interceptée`);
  assert.strictEqual(deletedCount, i, `Le message ${i} doit être supprimé`);
  const lastMsg = sentMessages[sentMessages.length - 1];
  const expectedRemaining = 5 - i;
  assert.ok(
    lastMsg.content.text.includes(`${expectedRemaining} lien`),
    `Le message doit indiquer ${expectedRemaining} lien(s) restant(s) avant ban`
  );
}

assert.strictEqual(kicked, false, 'Le membre ne doit pas encore être expulsé avant 5 avertissements');

// Tentative 5 : Expulsion
const handled5 = await handleGroupAntiLink({
  sock: antiRaidMockSock,
  msg: { key: { remoteJid: testGroup, id: 'msg_5', fromMe: false } },
  jid: testGroup,
  text: 'Encore un lien https://spam.gg',
  senderJid: newMember
});

assert.strictEqual(handled5, true);
assert.strictEqual(kicked, true, 'Le membre doit être expulsé à la 5ème tentative');
const banGroupMsg = sentMessages.find(m => m.dest === testGroup && m.content.text.includes('expulsé après 5 liens non autorisés'));
assert.ok(banGroupMsg, 'Le message d expulsion doit être envoyé dans le groupe');
const antiRaidReport = sentMessages.find(m => m.dest === '120363417208216592@g.us' && m.content.text?.includes('RAPPORT · BAN AUTO (ANTI-RAID)'));
assert.ok(antiRaidReport, 'Le ban anti-raid doit être consigné dans le groupe rapport');
assert.ok(antiRaidReport.content.text.includes('5 liens'), 'Le rapport anti-raid doit rappeler le motif');
assert.ok(!antiRaidReport.content.mentions || antiRaidReport.content.mentions.length === 0, 'Le rapport anti-raid ne doit pinguer personne');
assert.ok(!sentMessages.some(m => m.dest === '120363424594930135@g.us' && String(m.content.text || '').includes('Anti-Raid')), 'Plus d alerte anti-raid dans admintaverne');

// Nettoyage
clearMemberAntiRaid(testGroup, newMember);

console.log('✅ Test 18 réussi : Protection Anti-Raid / Anti-Lien (< 10 min, mentions, 5 avertissements, ban) validée.');

// Test 19: Commande /bref (résumé express de pavés et messages)
const brefCmd = getCommand('bref');
assert.ok(brefCmd, 'La commande bref doit être disponible');

// 1. Test message trop court (pas besoin d appel IA)
let brefSent = null;
const brefMockSock = {
  user: { id: '33600000000:1@s.whatsapp.net' },
  sendMessage: async (dest, content) => {
    brefSent = { dest, content };
  }
};

await brefCmd.execute({
  sock: brefMockSock,
  msg: { key: { remoteJid: '33612345678@s.whatsapp.net', fromMe: false } },
  jid: '33612345678@s.whatsapp.net',
  args: ['Salut ca va ?']
});

assert.ok(brefSent, 'Un message doit être envoyé pour le texte court');
assert.ok(brefSent.content.text.includes('déjà très court'), 'Le message doit indiquer qu il est déjà très court');

console.log('✅ Test 19 réussi : Commande /bref et alias /tldr validés.');

// Test 20: PersopingStore, Notifications & Séparation SuperAdmin
const { addPersopingEntry, getAllPersopings, deletePersoping } = await import('../src/services/persopingStore.js');
const entry = addPersopingEntry({
  stanzaId: 'test_stanza_999',
  author: 'Alice',
  originalDate: '11/11/2026 21:00',
  origin: 'Groupe Secret',
  text: 'Message top secret archivé'
});
assert.strictEqual(entry.author, 'Alice');
assert.strictEqual(entry.text, 'Message top secret archivé');
const allP = getAllPersopings();
assert.ok(allP.some(p => p.id === 'test_stanza_999'), 'Le persoping doit être présent dans la liste');
deletePersoping('test_stanza_999');
const afterDel = getAllPersopings();
assert.ok(!afterDel.some(p => p.id === 'test_stanza_999'), 'Le persoping doit être supprimé');

const cfgTest = getConfig();
assert.ok(cfgTest.notifications, 'Les notifications doivent être configurées');
assert.ok(cfgTest.web?.superadminPassword && cfgTest.web.superadminPassword.length >= 8, 'Le mot de passe superadmin doit être configuré et sécurisé');

console.log('✅ Test 20 réussi : PersopingStore, Notifications et SuperAdmin validés.');

// Test 21: AntiDeleteStore, AuditLogStore, Heatmap horaire et nouvelles commandes (/lock, /ask)
const { recordInterceptedMessage, getInterceptedMessages, clearInterceptedMessages } = await import('../src/services/antiDeleteStore.js');
const { recordAuditLog, getAuditLogs, clearAuditLogs } = await import('../src/services/auditLogStore.js');
const { computePeakHour } = await import('../src/services/groupActivityStore.js');

// 1. AntiDeleteStore
clearInterceptedMessages();
recordInterceptedMessage({
  id: 'test_deleted_123',
  type: 'deleted',
  sender: '+33611223344',
  senderPushName: 'TestUser',
  chatJid: 'test_group@g.us',
  chatName: 'Groupe Test',
  text: 'Message supprimé test',
  mediaType: 'text'
});
const intercepted = getInterceptedMessages();
assert.ok(intercepted.length >= 1, 'Au moins un message supprimé doit être enregistré');
assert.strictEqual(intercepted[0].id, 'test_deleted_123');
assert.strictEqual(intercepted[0].type, 'deleted');

// 2. AuditLogStore
clearAuditLogs();
recordAuditLog({
  type: 'command',
  action: '/lock',
  user: '+33600000000',
  pushName: 'Admin',
  chatJid: 'test_group@g.us',
  details: 'Groupe verrouillé',
  status: 'success'
});
const logs = getAuditLogs();
assert.ok(logs.length >= 1, 'Au moins un audit log doit être enregistré');
assert.strictEqual(logs[0].action, '/lock');
assert.strictEqual(logs[0].status, 'success');

// 3. PeakHour Heatmap
const sampleHourly = Array(24).fill(0);
sampleHourly[14] = 42; // pic à 14h
sampleHourly[20] = 85; // pic maximal à 20h
const peak = computePeakHour(sampleHourly);
assert.strictEqual(peak.peakHour, 20);
assert.strictEqual(peak.peakCount, 85);
assert.ok(peak.formatted.includes('20h00 - 21h00'), 'La plage de pointe doit être 20h00 - 21h00');

// 4. Commandes /lock et /ask
const lockCmd = getCommand('lock');
assert.ok(lockCmd, 'La commande /lock doit exister');
assert.ok(lockCmd.aliases.includes('fermer'));
assert.ok(lockCmd.aliases.includes('unlock'));

const askCmd = getCommand('ask');
assert.ok(askCmd, 'La commande /ask doit exister');
assert.ok(askCmd.aliases.includes('ai'));
assert.ok(askCmd.aliases.includes('gemini'));

console.log('✅ Test 21 réussi : AntiDeleteStore, AuditLogStore, Heatmap Heures de pointe, /lock et /ask validés.');

// Test 22: Gemini Service candidates, sélection SuperAdmin et résilience
import { getCandidateModels } from '../src/services/geminiService.js';
const origAiModel = getConfig().speech?.aiModel || 'auto';
const defaultCandidates = await getCandidateModels(null);
assert.ok(Array.isArray(defaultCandidates) && defaultCandidates.length >= 3, 'getCandidateModels doit retourner les modèles de fallback');
if (origAiModel && origAiModel !== 'auto') {
  assert.strictEqual(defaultCandidates[0], origAiModel, 'Le modèle choisi par l\'utilisateur doit être en tête');
} else {
  assert.strictEqual(defaultCandidates[0], 'gemma-4-31b-it', 'gemma-4-31b-it doit être en tête par défaut');
}

// Test sélection personnalisée depuis SuperAdmin
updateConfig((cur) => ({ ...cur, speech: { ...(cur.speech || {}), aiModel: 'gemini-4-hydrogen' } }));
const customCandidates = await getCandidateModels(null);
assert.strictEqual(customCandidates[0], 'gemini-4-hydrogen', 'Le modèle choisi dans SuperAdmin doit être placé en index 0');

// Rétablir
updateConfig((cur) => ({ ...cur, speech: { ...(cur.speech || {}), aiModel: origAiModel } }));
console.log('✅ Test 22 réussi : Service Gemini et sélection de modèle SuperAdmin validés.');

// Test 23: Endpoint public Top 50 Taverne d'Ionia et Heatmap 24h
recordGroupMessage({
  groupJid: '120363421814868699@g.us',
  groupName: "Taverne d'Ionia",
  senderJid: '33766337937@s.whatsapp.net',
  pushName: 'Valentin',
  timestamp: Date.now()
});
recordGroupMessage({
  groupJid: '120363421814868699@g.us',
  groupName: "Taverne d'Ionia",
  senderJid: '18081946574907@lid',
  pushName: 'Val',
  timestamp: Date.now()
});

const srv = startWebServer(3059);
try {
  const topRes = await fetch('http://127.0.0.1:3059/api/public/top-taverne');
  assert.strictEqual(topRes.status, 200, 'L\'endpoint /api/public/top-taverne doit répondre 200');
  const topData = await topRes.json();
  assert.strictEqual(topData.success, true);
  assert.strictEqual(topData.groupJid, '120363421814868699@g.us');
  assert.strictEqual(topData.groupName, "Taverne d'Ionia");
  assert.ok(topData.totalMessages >= 2, 'Doit avoir comptabilisé les messages de test');
  assert.strictEqual(topData.hourlyActivity.length, 24, 'Doit contenir 24 tranches horaires');
  assert.ok(Array.isArray(topData.top) && topData.top.length >= 2, 'Doit lister les membres dans le Top');
  assert.strictEqual(topData.top[0].rank, 1);
  assert.ok(topData.top[0].percentage.includes('%'));
} finally {
  stopWebServer();
}
console.log('✅ Test 23 réussi : Endpoint public Top 50 Taverne d\'Ionia et Heatmap 24h validés.');

// Test 24: Détecteur Anti-Spam (exclusion du classement et alerte admintaverne avec motif)
import { checkGroupMessageSpam, handleSpamAlert, resetSpamDetector } from '../src/services/spamDetector.js';
resetSpamDetector();

const spammerJid = '33699887766@s.whatsapp.net';
const spamGroup = '120363421814868699@g.us';

// 1. Message normal
const norm1 = checkGroupMessageSpam({
  groupJid: spamGroup,
  groupName: "Taverne d'Ionia",
  senderJid: spammerJid,
  pushName: 'SpamUser',
  text: 'Salut tout le monde, comment ça va aujourd\'hui ?',
  timestamp: Date.now()
});
assert.strictEqual(norm1.isSpam, false, 'Un message normal ne doit pas être considéré comme spam');

// 2. Détection par répétition consécutive (3 fois le même message)
resetSpamDetector();
const rep1 = checkGroupMessageSpam({ groupJid: spamGroup, senderJid: spammerJid, text: 'spam', timestamp: Date.now() });
assert.strictEqual(rep1.isSpam, false);
const rep2 = checkGroupMessageSpam({ groupJid: spamGroup, senderJid: spammerJid, text: 'spam', timestamp: Date.now() + 100 });
assert.strictEqual(rep2.isSpam, false);
const rep3 = checkGroupMessageSpam({ groupJid: spamGroup, senderJid: spammerJid, text: 'spam', timestamp: Date.now() + 200 });
assert.strictEqual(rep3.isSpam, true, 'Le 3ème message consécutif identique doit être détecté comme spam');
assert.ok(rep3.reason.includes('Répétition'), 'La raison doit mentionner la répétition');

// 3. Détection par rafale rapide (burst flood >= 5 messages en 4s)
resetSpamDetector();
const baseT = Date.now();
for (let i = 0; i < 4; i++) {
  const r = checkGroupMessageSpam({ groupJid: spamGroup, senderJid: spammerJid, text: `message différent ${i}`, timestamp: baseT + i * 400 });
  assert.strictEqual(r.isSpam, false);
}
const burst5 = checkGroupMessageSpam({ groupJid: spamGroup, senderJid: spammerJid, text: 'cinquième message en 2s', timestamp: baseT + 1800 });
assert.strictEqual(burst5.isSpam, true, '5 messages en moins de 4s doivent déclencher l\'Anti-Spam');
assert.ok(burst5.reason.includes('Cadence'), 'La raison doit mentionner la cadence');

// 4. Détection flood de caractères (50+ répétitions d\'un caractère)
resetSpamDetector();
const floodChar = checkGroupMessageSpam({
  groupJid: spamGroup,
  senderJid: spammerJid,
  text: 'Salut ' + 'a'.repeat(60) + ' test',
  timestamp: Date.now()
});
assert.strictEqual(floodChar.isSpam, true, 'Caractère répété 60 fois doit être détecté');

// 5. Test envoi d\'alerte explicative dans admintaverne avec cooldown
let sentAlertTarget = null;
let sentAlertText = null;
let sentAlertMentions = null;

const spamMockSock = {
  async sendMessage(target, content) {
    sentAlertTarget = target;
    sentAlertText = content.text;
    sentAlertMentions = content.mentions;
    return { key: { id: 'alert_msg_1' } };
  }
};

// Par défaut, spamAlerts est désactivé dans admintaverne
await handleSpamAlert({
  sock: spamMockSock,
  groupJid: spamGroup,
  groupName: "Taverne d'Ionia",
  senderJid: spammerJid,
  pushName: 'SpamUser',
  text: 'spam',
  reason: 'Répétition'
});
assert.strictEqual(sentAlertTarget, null, 'Les alertes anti-spam doivent être désactivées par défaut dans admintaverne');

const cfg24 = getConfig();
const prevSpamAlert24 = cfg24.notifications?.spamAlerts;
if (!cfg24.notifications) cfg24.notifications = {};
cfg24.notifications.spamAlerts = true;
await handleSpamAlert({
  sock: spamMockSock,
  groupJid: spamGroup,
  groupName: "Taverne d'Ionia",
  senderJid: spammerJid,
  pushName: 'SpamUser',
  text: 'spam',
  reason: 'Répétition du même message 3 fois consécutives (spam de doublons)'
});
cfg24.notifications.spamAlerts = prevSpamAlert24;

assert.strictEqual(sentAlertTarget, '120363424594930135@g.us', 'L\'alerte doit cibler admintaverne');
assert.ok(sentAlertText.includes('[Anti-Spam Taverne]'), 'Le titre d\'alerte doit être présent');
assert.ok(sentAlertText.includes('Répétition du même message'), 'La raison explicite doit figurer dans le message');
assert.ok(sentAlertText.includes('comptabilisé'), 'L\'avertissement de non-comptabilisation doit figurer');
assert.ok(Array.isArray(sentAlertMentions) && sentAlertMentions.includes(spammerJid), 'L\'expéditeur doit être mentionné');

// Test cooldown : un 2e spam dans la minute ne ré-envoie pas de message dans admintaverne
sentAlertText = null;
await handleSpamAlert({
  sock: spamMockSock,
  groupJid: spamGroup,
  groupName: "Taverne d'Ionia",
  senderJid: spammerJid,
  pushName: 'SpamUser',
  text: 'spam2',
  reason: 'Répétition'
});
assert.strictEqual(sentAlertText, null, 'Le cooldown doit empêcher de spammer le salon admintaverne');

console.log('✅ Test 24 réussi : Anti-Spam d\'activité (rejet du classement et alerte admintaverne) validé.');

// Test 25: Commande /translate et résilience multi-niveaux (pas d'erreur 'AUTO' MyMemory)
const { default: translateCmd, performTranslation, detectLikelySourceLang } = await import('../src/commands/translate.js');
assert.ok(translateCmd, 'La commande /translate doit être définie');
assert.strictEqual(detectLikelySourceLang('Hello world', 'fr'), 'en', 'Doit détecter l\'anglais');
assert.strictEqual(detectLikelySourceLang('Hola amigo', 'fr'), 'es', 'Doit détecter l\'espagnol');
assert.strictEqual(detectLikelySourceLang('Привет мир', 'fr'), 'ru', 'Doit détecter le russe');

// Test de traduction réelle
const transResult = await performTranslation('Hello world', 'fr');
assert.ok(transResult.translatedText, 'Un texte traduit doit être retourné');
assert.ok(transResult.translatedText.toLowerCase().includes('bonjour'), 'Doit contenir la traduction française');

// Test résilience MyMemory : simulation Google 429
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (url.includes('google')) {
    return { ok: false, status: 429, json: async () => ({}) };
  }
  return originalFetch(url, opts);
};

const fallbackResult = await performTranslation('Hello friend', 'fr');
assert.ok(fallbackResult.translatedText, 'Le fallback MyMemory doit renvoyer une traduction');
assert.ok(!fallbackResult.translatedText.includes('INVALID'), 'Le texte ne doit jamais contenir d\'erreur MyMemory AUTO');
globalThis.fetch = originalFetch;

console.log('✅ Test 25 réussi : Traduction multi-niveaux et fallback anti-erreur MyMemory validés.');

// Test 26: Programmation de messages avec médias réels et endpoints SuperAdmin
const {
  addScheduledMessage,
  listScheduledMessages,
  removeScheduledMessage,
  forceSendScheduledMessage,
  getScheduledMessage,
  dispatchScheduledMessage
} = await import('../src/services/scheduler.js');
const fsModule = (await import('node:fs')).default;

// 1. Ajout d'un message programmé avec média
const fakeImgBase64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const schedItem = addScheduledMessage({
  jid: '120363421814868699@g.us',
  targetName: "Taverne d'Ionia",
  message: 'Voici l\'image programmée pour l\'événement',
  targetTimestamp: Date.now() + 3600000,
  media: {
    type: 'image',
    fileName: 'test_event.png',
    mimetype: 'image/png',
    base64: fakeImgBase64
  }
});

assert.ok(schedItem.id, 'Le message programmé doit avoir un identifiant');
assert.ok(schedItem.media, 'Le média doit être attaché');
assert.strictEqual(schedItem.media.type, 'image');
assert.ok(fsModule.existsSync(schedItem.media.path), 'Le fichier média temporaire doit être créé sur le disque');

// 2. Vérification de la liste
const allSched = listScheduledMessages();
const found = allSched.find(m => m.id === schedItem.id);
assert.ok(found, 'Le message doit figurer dans la liste des messages programmés');
assert.strictEqual(found.hasMedia, true, 'hasMedia doit être vrai');

// 3. Test envoi dispatch avec mock socket
let sentPayload = null;
let sentJid = null;
const schedMockSock = {
  sendMessage: async (dest, content) => {
    sentJid = dest;
    sentPayload = content;
    return { key: { id: 'sent_sched_1' } };
  },
  sendPresenceUpdate: async () => {}
};

await dispatchScheduledMessage(schedMockSock, schedItem);
assert.strictEqual(sentJid, '120363421814868699@g.us');
assert.ok(sentPayload.image, 'Le payload doit contenir le buffer image WhatsApp');
assert.strictEqual(sentPayload.caption, 'Voici l\'image programmée pour l\'événement');
assert.ok(!fsModule.existsSync(schedItem.media.path), 'Le fichier média doit avoir été nettoyé après envoi');
removeScheduledMessage(schedItem.id);

// 4. Test suppression avec nettoyage
const schedItem2 = addScheduledMessage({
  jid: '120363421814868699@g.us',
  message: 'Autre test',
  targetTimestamp: Date.now() + 7200000,
  media: {
    type: 'audio',
    fileName: 'vocal.mp3',
    mimetype: 'audio/mp3',
    base64: fakeImgBase64,
    ptt: true
  }
});
assert.ok(fsModule.existsSync(schedItem2.media.path));
removeScheduledMessage(schedItem2.id);
assert.ok(!fsModule.existsSync(schedItem2.media.path), 'La suppression doit détruire le fichier média associé');

// 5. Test API SuperAdmin
const testSrv = startWebServer(3059);
try {
  // Test GET /api/superadmin/scheduled sans auth -> 401 ou 403
  const unauthRes = await fetch('http://127.0.0.1:3059/api/superadmin/scheduled');
  assert.ok([401, 403].includes(unauthRes.status), 'Accès sans auth SuperAdmin doit être refusé');

  // Login SuperAdmin
  const cfg = getConfig();
  const superPwd = cfg.web?.superadminPassword || 'Jevaisencore-2020';
  const loginRes = await fetch('http://127.0.0.1:3059/api/superadmin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: superPwd })
  });
  const cookie = loginRes.headers.get('set-cookie');

  // Test GET /api/superadmin/scheduled authentifié -> 200
  const authRes = await fetch('http://127.0.0.1:3059/api/superadmin/scheduled', {
    headers: { Cookie: cookie }
  });
  assert.strictEqual(authRes.status, 200);
  const authData = await authRes.json();
  assert.strictEqual(authData.success, true);

  // Test POST /api/superadmin/scheduled/create
  const createRes = await fetch('http://127.0.0.1:3059/api/superadmin/scheduled/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      target: '120363421814868699@g.us',
      targetName: 'Taverne d\'Ionia',
      message: 'Test message API',
      targetTimestamp: Date.now() + 1800000,
      media: {
        type: 'image',
        fileName: 'test.jpg',
        mimetype: 'image/jpeg',
        base64: fakeImgBase64
      }
    })
  });
  assert.strictEqual(createRes.status, 200);
  const createData = await createRes.json();
  assert.strictEqual(createData.success, true);
  assert.ok(createData.item.id);

  // Test POST /api/superadmin/scheduled/delete
  const delRes = await fetch('http://127.0.0.1:3059/api/superadmin/scheduled/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ id: createData.item.id })
  });
  assert.strictEqual(delRes.status, 200);
  const delData = await delRes.json();
  assert.strictEqual(delData.success, true);
} finally {
  stopWebServer();
}

console.log('✅ Test 26 réussi : Programmation de messages avec médias réels et endpoints SuperAdmin validés.');

// Test 27: Top Hebdo / Mensuel / Global
const weekLb = getGroupLeaderboard('120363421814868699@g.us', 50, 'week');
const monthLb = getGroupLeaderboard('120363421814868699@g.us', 50, 'month');
const allLb = getGroupLeaderboard('120363421814868699@g.us', 50, 'all');
assert.strictEqual(weekLb.period, 'week');
assert.strictEqual(monthLb.period, 'month');
assert.strictEqual(allLb.period, 'all');
assert.ok(weekLb.totalMessages >= 2, 'Le Top semaine doit inclure les messages enregistrés aujourd\'hui');
console.log('✅ Test 27 réussi : Classements Hebdo, Mensuel et Global validés.');

// Test 28: Export & Import Complet ZIP (Migration d'hébergeur)
const { createBackupBuffer, parseZipBuffer, restoreBackupFromZip, buildZipBuffer } = await import('../src/services/backupService.js');
const zipRes = createBackupBuffer();
assert.ok(Buffer.isBuffer(zipRes.buffer), 'Le backup doit être un Buffer');
assert.strictEqual(zipRes.buffer.slice(0, 2).toString('utf-8'), 'PK', 'Le buffer doit avoir la signature ZIP (PK)');
assert.ok(zipRes.filesCount >= 1, 'Au moins un fichier JSON doit être archivé');
assert.ok(zipRes.includedFiles.includes('config.json'), 'config.json doit être inclus dans l\'export');

// Test parsing + restauration + filtrage de sécurité
const parsedEntries = parseZipBuffer(zipRes.buffer);
assert.strictEqual(parsedEntries.length, zipRes.filesCount);

const maliciousZip = buildZipBuffer([
  { name: '../evil.js', data: Buffer.from('console.log(1)') },
  { name: 'stats.json', data: Buffer.from(fsModule.existsSync('stats.json') ? fsModule.readFileSync('stats.json') : '{}') }
]);
const restoreRes = restoreBackupFromZip(maliciousZip);
assert.ok(restoreRes.skippedFiles.includes('../evil.js'), 'Les fichiers hors whitelist / path traversal doivent être rejetés');
assert.ok(restoreRes.restoredFiles.includes('stats.json'), 'stats.json doit être restauré');
console.log('✅ Test 28 réussi : Export & Import complet ZIP (migration + sécurité) validés.');

// Test 29: Message de bienvenue Taverne d'Ionia & API Admin /api/welcome
const { handleGroupParticipantsUpdate } = await import('../src/services/groupEvents.js');
let welcomeSent = null;
const welcomeMockSock = {
  sendMessage: async (dest, content) => {
    if (dest === '120363421814868699@g.us') {
      welcomeSent = { dest, content };
    }
    return { key: { id: 'w_1' } };
  }
};
await handleGroupParticipantsUpdate(welcomeMockSock, {
  id: '120363421814868699@g.us',
  action: 'add',
  participants: ['33612345678@s.whatsapp.net']
});
assert.ok(welcomeSent, 'Un message de bienvenue doit être envoyé dans la Taverne d\'Ionia');
assert.ok(welcomeSent.content.text.includes('@33612345678'), 'Le nouveau membre doit être mentionné');
assert.ok(Array.isArray(welcomeSent.content.mentions) && welcomeSent.content.mentions.includes('33612345678@s.whatsapp.net'));
console.log('✅ Test 29 réussi : Message de bienvenue Taverne d\'Ionia validé.');

// Test 30: Macros / Réponses Rapides (/r)
const { upsertMacro, getMacro, listMacros, deleteMacro } = await import('../src/services/macroStore.js');
const rCmd = getCommand('r');
assert.ok(rCmd, 'La commande /r doit être enregistrée');
const savedMacro = upsertMacro({ name: 'testregles', text: 'Lisez les règles !' });
assert.strictEqual(savedMacro.name, 'testregles');
assert.strictEqual(getMacro('testregles')?.text, 'Lisez les règles !');
assert.ok(listMacros().some(m => m.name === 'testregles'));
assert.strictEqual(deleteMacro('testregles'), true);
assert.strictEqual(getMacro('testregles'), null);
addTrustedUser({ target: '33699112233', name: 'MacroTester' });
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33699112233@s.whatsapp.net', commandName: 'r', groupJid: '120363421814868699@g.us', isOwner: false }), true, 'Un membre trust doit pouvoir utiliser /r');
removeTrustedUser('33699112233');
console.log('✅ Test 30 réussi : Macros / Réponses Rapides (/r) validées.');

// Test 31: Export & téléchargement des statuts WhatsApp (statusStore + /statut + SuperAdmin)
const { trackStatus: trackSt, getStatusesForUser: getStUser, listAllStatusesDetailed, getStatusById } = await import('../src/services/statusStore.js');
const testStId = `st_media_test_${Date.now()}`;
trackSt({
  key: { id: testStId, participant: '33655443322@s.whatsapp.net', remoteJid: 'status@broadcast' },
  pushName: 'LucasTest',
  messageTimestamp: Math.floor(Date.now() / 1000),
  message: { imageMessage: { caption: 'Super coucher de soleil', mimetype: 'image/jpeg' } }
});
const lucasByPseudo = getStUser('LucasTest');
assert.ok(lucasByPseudo.length >= 1, 'Doit retrouver le statut par pseudo');
const detailedSt = listAllStatusesDetailed();
const stFound = detailedSt.find(s => s.id === testStId);
assert.ok(stFound && stFound.type === 'image' && stFound.hasMedia === true, 'Le statut image doit figurer avec hasMedia=true');
assert.ok(getStatusById(testStId), 'getStatusById doit retrouver le statut');
console.log('✅ Test 31 réussi : Archivage et export des statuts WhatsApp validés.');

// Test 32: Permissions à 2 niveaux (modo vs admin) & /help adapté
const { getUserTrustLevel } = await import('../src/services/permissionStore.js');
addTrustedUser({ target: '33611112222', name: 'ModoUser', role: 'modo' });
addTrustedUser({ target: '33633334444', name: 'AdminBotUser', role: 'admin' });

assert.strictEqual(await getUserTrustLevel({ sock: null, senderJid: '33611112222@s.whatsapp.net', groupJid: '120363421814868699@g.us', isOwner: false }), 'modo');
assert.strictEqual(await getUserTrustLevel({ sock: null, senderJid: '33633334444@s.whatsapp.net', groupJid: '120363421814868699@g.us', isOwner: false }), 'admin');

// Modo : accès warn, help, r, id, texte — bloqué sur dl, lock, persoping
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33611112222@s.whatsapp.net', commandName: 'warn', groupJid: '120363421814868699@g.us', isOwner: false }), true);
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33611112222@s.whatsapp.net', commandName: 'help', groupJid: '120363421814868699@g.us', isOwner: false }), true);
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33611112222@s.whatsapp.net', commandName: 'dl', groupJid: '120363421814868699@g.us', isOwner: false }), false);
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33611112222@s.whatsapp.net', commandName: 'persoping', groupJid: '120363421814868699@g.us', isOwner: false }), false);

// Admin : accès à toutes les commandes générales (dl, lock, ask, gw, warn, help) — bloqué sur infos personnelles (persoping, vv, statut, export, clear, trust)
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33633334444@s.whatsapp.net', commandName: 'dl', groupJid: '120363421814868699@g.us', isOwner: false }), true);
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33633334444@s.whatsapp.net', commandName: 'lock', groupJid: '120363421814868699@g.us', isOwner: false }), true);
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33633334444@s.whatsapp.net', commandName: 'ask', groupJid: '120363421814868699@g.us', isOwner: false }), true);
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33633334444@s.whatsapp.net', commandName: 'persoping', groupJid: '120363421814868699@g.us', isOwner: false }), false);
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33633334444@s.whatsapp.net', commandName: 'vv', groupJid: '120363421814868699@g.us', isOwner: false }), false);
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33633334444@s.whatsapp.net', commandName: 'statut', groupJid: '120363421814868699@g.us', isOwner: false }), false);
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33633334444@s.whatsapp.net', commandName: 'trust', groupJid: '120363421814868699@g.us', isOwner: false }), false);
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33633334444@s.whatsapp.net', commandName: 'groupe', groupJid: '120363421814868699@g.us', isOwner: false }), false);
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33633334444@s.whatsapp.net', commandName: 'whois', groupJid: '120363421814868699@g.us', isOwner: false }), false);
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33633334444@s.whatsapp.net', commandName: 'recap', groupJid: '120363421814868699@g.us', isOwner: false }), false);
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33633334444@s.whatsapp.net', commandName: 'program', groupJid: '120363421814868699@g.us', isOwner: false }), false);
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33633334444@s.whatsapp.net', commandName: 'bot', groupJid: '120363421814868699@g.us', isOwner: false }), false);

// Test /help adapté au rôle
const helpCmd = getCommand('help');
let helpMsgText = '';
const helpMockSock = { sendMessage: async (_d, c) => { helpMsgText = c.text; } };
await helpCmd.execute({ sock: helpMockSock, msg: { key: { participant: '33611112222@s.whatsapp.net' } }, jid: '120363421814868699@g.us', args: [], isOwner: false, isAdmin: true, trustLevel: 'modo' });
assert.ok(helpMsgText.includes('Commandes Modérateur') && !helpMsgText.includes('persoping'), 'Le /help modo ne doit lister que les commandes modo');

await helpCmd.execute({ sock: helpMockSock, msg: { key: { participant: '33633334444@s.whatsapp.net' } }, jid: '120363421814868699@g.us', args: [], isOwner: false, isAdmin: true, trustLevel: 'admin' });
assert.ok(helpMsgText.includes('Accès étendu') && helpMsgText.includes('/dl'), 'Le /help admin doit lister les commandes étendues');

removeTrustedUser('33611112222');
removeTrustedUser('33633334444');
console.log('✅ Test 32 réussi : Permissions à 2 niveaux (modo / admin) et /help adapté validés.');

// Test 33: Alerte déconnexion, /report discret et /profil public
const { sendDisconnectAlert } = await import('../src/services/disconnectNotifier.js');
assert.strictEqual(typeof sendDisconnectAlert, 'function', 'sendDisconnectAlert doit être exporté');

const reportCmd = getCommand('report');
const profilCmd = getCommand('profil');
assert.ok(reportCmd && profilCmd, '/report et /profil doivent être enregistrés');

// Vérifier que n'importe quel membre non révoqué peut exécuter /report et /profil
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33600112233@s.whatsapp.net', commandName: 'report', groupJid: '120363421814868699@g.us', isOwner: false }), true);
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33600112233@s.whatsapp.net', commandName: 'profil', groupJid: '120363421814868699@g.us', isOwner: false }), true);

// Simuler /report d'un message cité
const sentReports = [];
const reportMockSock = {
  user: { id: '33766337937:1@s.whatsapp.net' },
  sendMessage: async (dest, content, options) => {
    sentReports.push({ dest, content, options });
    return { key: { id: 'rep_1' } };
  },
  groupMetadata: async () => ({ subject: "Taverne d'Ionia", participants: [] })
};
await reportCmd.execute({
  sock: reportMockSock,
  jid: '120363421814868699@g.us',
  args: ['Insulte', 'gratuite'],
  msg: {
    key: { id: 'cmd_rep_1', remoteJid: '120363421814868699@g.us', participant: '33600112233@s.whatsapp.net', fromMe: false },
    message: {
      extendedTextMessage: {
        text: '/report Insulte gratuite',
        contextInfo: {
          stanzaId: 'bad_msg_1',
          participant: '33699887766@s.whatsapp.net',
          quotedMessage: { conversation: 'Message problématique' }
        }
      }
    }
  }
});
assert.ok(sentReports.some(r => r.content?.text?.includes('*Signalement*') && r.content.text.includes('Insulte gratuite')), '/report doit transmettre le signalement');
assert.ok(sentReports.some(r => r.dest === '120363421814868699@g.us' && r.content?.text?.includes('Signalement effectué') && r.content.mentions?.includes('33766337937@s.whatsapp.net') && r.options?.quoted?.key?.id === 'bad_msg_1'), '/report doit répondre au message signalé en mentionnant le propriétaire');

// Simuler /profil
let profilSentText = '';
const profilMockSock = {
  sendMessage: async (_dest, content) => {
    profilSentText = content.text;
    return { key: { id: 'prof_1' } };
  },
  groupMetadata: async () => ({ subject: "Taverne d'Ionia", participants: [] })
};
await profilCmd.execute({
  sock: profilMockSock,
  jid: '120363421814868699@g.us',
  args: [],
  msg: {
    key: { id: 'cmd_prof_1', remoteJid: '120363421814868699@g.us', participant: '33766337937@s.whatsapp.net', fromMe: false },
    pushName: 'Val',
    message: { conversation: '/profil' }
  }
});
assert.ok(profilSentText.includes('Global') && profilSentText.includes('30 jours') && profilSentText.includes('7 jours') && profilSentText.includes('Avertissements'), '/profil doit afficher Global, 30j, 7j et warns');
assert.ok(/Global : (#\d+ \(\d+ msgs\)|Non classé \(0 msg\))/.test(profilSentText), '/profil doit afficher le nombre de messages ou « Non classé (0 msg) » pour la période globale');
assert.ok(/30 jours : (#\d+ \(\d+ msgs\)|Non classé \(0 msg\))/.test(profilSentText), '/profil doit afficher le nombre de messages pour 30 jours');
assert.ok(/7 jours : (#\d+ \(\d+ msgs\)|Non classé \(0 msg\))/.test(profilSentText), '/profil doit afficher le nombre de messages pour 7 jours');
assert.ok(!profilSentText.includes('Tacos'), '/profil ne doit plus afficher les tacos');

console.log('✅ Test 33 réussi : Alerte déconnexion, /report discret et /profil validés.');

// Test 34: Commande /ban, permissions admins Taverne, banStore et /api/public/bans
const { getAllBans, deleteBanRecord } = await import('../src/services/banStore.js');
const banCmd = getCommand('ban');
assert.ok(banCmd && banCmd.aliases.includes('kick'), '/ban et /kick doivent être enregistrés');

// Vérifier que les admins Taverne / modo peuvent /ban
addTrustedUser({ target: '33644445555', name: 'ModoBan', role: 'modo' });
assert.strictEqual(await canUserExecuteCommand({ sock: null, senderJid: '33644445555@s.whatsapp.net', commandName: 'ban', groupJid: '120363421814868699@g.us', isOwner: false }), true);
removeTrustedUser('33644445555');

const banEvents = [];
const banMockSock = {
  user: { id: '33766337937:1@s.whatsapp.net' },
  groupMetadata: async () => ({
    subject: "Taverne d'Ionia",
    participants: [{ id: '33677778888@s.whatsapp.net', admin: null }]
  }),
  sendMessage: async (dest, content) => {
    banEvents.push({ type: 'msg', dest, content });
    return { key: { id: 'b_1' } };
  },
  groupParticipantsUpdate: async (dest, users, action) => {
    banEvents.push({ type: 'kick', dest, users, action });
  }
};

await banCmd.execute({
  sock: banMockSock,
  jid: '120363421814868699@g.us',
  args: ['33677778888', 'Troll', 'répété'],
  msg: {
    key: { id: 'cmd_ban_1', remoteJid: '120363421814868699@g.us', participant: '33644445555@s.whatsapp.net', fromMe: false },
    pushName: 'ModoTest',
    message: { conversation: '/ban 33677778888 Troll répété' }
  }
});

// Vérifier l'ordre : message d'annonce d'abord, puis expulsion
const groupMsgIdx = banEvents.findIndex(e => e.type === 'msg' && e.dest === '120363421814868699@g.us' && e.content.text.includes('a été banni') && e.content.text.includes('Troll répété'));
const kickIdx = banEvents.findIndex(e => e.type === 'kick' && e.action === 'remove');
assert.ok(groupMsgIdx !== -1 && kickIdx !== -1 && groupMsgIdx < kickIdx, 'Le message @membre a été banni doit précéder l\'expulsion');

const recordedBan = getAllBans().find(b => b.number === '33677778888' && b.reason === 'Troll répété');
assert.ok(recordedBan && recordedBan.bannedByName === 'ModoTest', 'Le banStore doit conserver qui a banni et pourquoi');

// Rapport unique dans le groupe rapport : ping de l'admin + demande de preuves, rien dans admintaverne
const banReport = banEvents.find(e => e.type === 'msg' && e.dest === '120363417208216592@g.us');
assert.ok(banReport, 'Le ban doit être consigné dans le groupe rapport');
assert.ok(banReport.content.text.includes('RAPPORT · BAN'), 'Le rapport doit porter le titre RAPPORT · BAN');
assert.ok(banReport.content.text.includes('Preuves'), 'Le rapport de ban doit demander des preuves');
assert.ok(banReport.content.text.includes('/export'), 'La demande de preuves doit citer /export');
assert.ok(banReport.content.text.includes('@33644445555'), 'Le rapport doit mentionner l admin émetteur');
assert.deepStrictEqual(banReport.content.mentions, ['33644445555@s.whatsapp.net'], 'Seul l admin émetteur doit être ping (pas la cible)');
assert.ok(!banEvents.some(e => e.type === 'msg' && e.dest === '120363424594930135@g.us'), 'Plus aucun rapport de ban dans admintaverne');

const banSrv = startWebServer(3060);
await new Promise(r => setTimeout(r, 80));
try {
  const pubBansRes = await fetch('http://127.0.0.1:3060/api/public/bans');
  assert.strictEqual(pubBansRes.status, 200);
  const pubBansData = await pubBansRes.json();
  assert.ok(pubBansData.success && pubBansData.bans.some(b => b.id === recordedBan.id));
} finally {
  stopWebServer();
  if (recordedBan) deleteBanRecord(recordedBan.id);
}
console.log('✅ Test 34 réussi : Commande /ban, permissions admins Taverne, banStore et /api/public/bans validés.');

// Test 35 : Télémétrie btop (systemMonitor + routes /btop et /api/btop/metrics)
const { getSystemMetrics } = await import('../src/services/systemMonitor.js');
const sysMetrics = await getSystemMetrics();
assert.ok(sysMetrics && sysMetrics.host && sysMetrics.host.hostname, 'host.hostname requis');
assert.ok(sysMetrics.cpu && Array.isArray(sysMetrics.cpu.perCore) && sysMetrics.cpu.perCore.length > 0, 'cpu.perCore requis');
assert.ok(sysMetrics.memory && sysMetrics.memory.totalMb > 0, 'memory.totalMb requis');
assert.ok(sysMetrics.disk && sysMetrics.network && Array.isArray(sysMetrics.processes), 'disk, network et processes requis');

startWebServer(3061);
await new Promise(r => setTimeout(r, 80));
try {
  const unauthMetrics = await fetch('http://127.0.0.1:3061/api/btop/metrics');
  assert.strictEqual(unauthMetrics.status, 401, '/api/btop/metrics doit rejeter sans session');

  const unauthPage = await fetch('http://127.0.0.1:3061/btop', { redirect: 'manual' });
  assert.strictEqual(unauthPage.status, 302, '/btop doit rediriger sans session');

  const adminPass = getConfig().web?.password || 'admin';
  const loginRes = await fetch('http://127.0.0.1:3061/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: adminPass }),
  });
  assert.strictEqual(loginRes.status, 200, 'Login admin doit réussir');
  const cookieHeader = (loginRes.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(cookieHeader, 'Cookie de session attendu');

  const authMetrics = await fetch('http://127.0.0.1:3061/api/btop/metrics', {
    headers: { Cookie: cookieHeader },
  });
  assert.strictEqual(authMetrics.status, 200);
  const metricsJson = await authMetrics.json();
  assert.ok(metricsJson.cpu && typeof metricsJson.cpu.totalPercent === 'number');

  const authPage = await fetch('http://127.0.0.1:3061/btop', {
    headers: { Cookie: cookieHeader },
  });
  assert.strictEqual(authPage.status, 200);
  const btopHtml = await authPage.text();
  assert.ok(btopHtml.includes('btop · Raspberry Pi'), 'btop.html doit être servi');
} finally {
  stopWebServer();
}
console.log('✅ Test 35 réussi : Télémétrie systemMonitor et routes protégées /btop + /api/btop/metrics validés.');

// Test 36 : Matrice des commandes par rôle (default / modo / admin) et page dédiée /superadmin/permissions
const {
  getRoleCommandsConfig,
  setRoleCommandsConfig,
  toggleRoleCommand,
  canUserExecuteCommand: canExecRole,
  addTrustedUser: addTrust36,
  removeTrustedUser: removeTrust36
} = await import('../src/services/permissionStore.js');

const allCmds36 = ['ban', 'warn', 'meteo', 'report', 'profil', 'bref', 'top', 'ask', 'resume', 'translate'];
const origRoleCmds = getRoleCommandsConfig(allCmds36);
addTrust36({ target: '33699887766', name: 'Modo36', role: 'modo' });
try {
  toggleRoleCommand('modo', 'ban', false, ['ban', 'warn', 'meteo', 'report', 'profil']);
  const canModoBan = await canExecRole({ sock: null, senderJid: '33699887766@s.whatsapp.net', commandName: 'ban', groupJid: '120363421814868699@g.us', isOwner: false });
  const canModoKick = await canExecRole({ sock: null, senderJid: '33699887766@s.whatsapp.net', commandName: 'kick', groupJid: '120363421814868699@g.us', isOwner: false });
  const canModoWarn = await canExecRole({ sock: null, senderJid: '33699887766@s.whatsapp.net', commandName: 'warn', groupJid: '120363421814868699@g.us', isOwner: false });
  assert.strictEqual(canModoBan, false, '/ban doit être désactivé pour modo');
  assert.strictEqual(canModoKick, false, 'alias /kick doit aussi être désactivé pour modo');
  assert.strictEqual(canModoWarn, true, '/warn doit rester actif pour modo');

  toggleRoleCommand('default', 'meteo', true, ['ban', 'warn', 'meteo', 'report', 'profil']);
  const canDefaultMeteo = await canExecRole({ sock: null, senderJid: '33600000001@s.whatsapp.net', commandName: 'meteo', groupJid: '120363421814868699@g.us', isOwner: false });
  assert.strictEqual(canDefaultMeteo, true, '/meteo activé pour default doit être accessible');

  startWebServer(3062);
  await new Promise(r => setTimeout(r, 80));
  try {
    const saPass = getConfig().web?.superadminPassword || 'Jevaisencore-2020';
    const saLogin = await fetch('http://127.0.0.1:3062/api/superadmin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: saPass }),
    });
    assert.strictEqual(saLogin.status, 200);
    const saCookie = (saLogin.headers.get('set-cookie') || '').split(';')[0];

    const permsRes = await fetch('http://127.0.0.1:3062/api/permissions', { headers: { Cookie: saCookie } });
    assert.strictEqual(permsRes.status, 200);
    const permsJson = await permsRes.json();
    assert.ok(Array.isArray(permsJson.commands) && permsJson.commands.length > 0 && permsJson.roleCommands);

    const toggleRes = await fetch('http://127.0.0.1:3062/api/permissions/commands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: saCookie },
      body: JSON.stringify({ role: 'modo', command: 'ban', enabled: true })
    });
    assert.strictEqual(toggleRes.status, 200);
    const toggleJson = await toggleRes.json();
    assert.ok(toggleJson.roleCommands.modo.includes('ban'));

    const pageRes = await fetch('http://127.0.0.1:3062/superadmin/permissions', { headers: { Cookie: saCookie } });
    assert.strictEqual(pageRes.status, 200);
    const pageHtml = await pageRes.text();
    assert.ok(pageHtml.includes('Permissions · ZyBot') && pageHtml.includes('Commandes par rôle'));
  } finally {
    stopWebServer();
  }
} finally {
  removeTrust36('33699887766');
  setRoleCommandsConfig(null);
}
console.log('✅ Test 36 réussi : Matrice commandes par rôle et page dédiée /superadmin/permissions validées.');

// Test 37 : /mute (5 messages avant ban auto sans suppression), Fiche membre Admin & PM2 btop logs
const muteCmd = getCommand('mute');
assert.ok(muteCmd, 'Commande /mute enregistrée');
const { handleMutedUserMessage } = await import('../src/handlers/message.js');
const { removeMute, getActiveMute, MUTE_REJOIN_PENALTY_MS } = await import('../src/services/muteStore.js');
const { addMemberNote, deleteMemberNote, getMemberNotes } = await import('../src/services/memberNotesStore.js');

const muteEvents = [];
const mockMuteSock = {
  user: { id: '33600000000:1@s.whatsapp.net' },
  async sendMessage(dest, content) {
    muteEvents.push({ type: 'msg', dest, content });
    return { key: { id: 'mute_msg' } };
  },
  async groupParticipantsUpdate(dest, participants, action) {
    muteEvents.push({ type: 'kick', dest, participants, action });
  }
};

await muteCmd.execute({
  sock: mockMuteSock,
  jid: '120363421814868699@g.us',
  args: ['@33655554444', '10m', 'Spam'],
  msg: {
    key: { id: 'm1', fromMe: false, participant: '33611112222@s.whatsapp.net', remoteJid: '120363421814868699@g.us' },
    pushName: 'ModoTest',
    message: {
      extendedTextMessage: {
        text: '/mute @33655554444 10m Spam',
        contextInfo: { mentionedJid: ['33655554444@s.whatsapp.net'] }
      }
    }
  }
});

// Rapport de mute dans le groupe rapport : ping de l'auteur + demande de preuves
const muteReport37 = muteEvents.find(e => e.type === 'msg' && e.dest === '120363417208216592@g.us' && e.content.text?.includes('RAPPORT · MUTE'));
assert.ok(muteReport37, 'Le mute doit être consigné dans le groupe rapport');
assert.ok(muteReport37.content.text.includes('Preuves') && muteReport37.content.text.includes('/export'), 'Le rapport de mute doit demander des preuves');
assert.ok(muteReport37.content.text.includes('@33611112222'), 'Le rapport de mute doit mentionner l auteur du mute');
assert.deepStrictEqual(muteReport37.content.mentions, ['33611112222@s.whatsapp.net'], 'Seul l auteur du mute doit être ping');
assert.ok(!muteEvents.some(e => e.type === 'msg' && e.dest === '120363424594930135@g.us'), 'Aucun rapport de mute dans admintaverne');

// 4 messages -> avertissements sans ban ni suppression
for (let i = 1; i <= 4; i++) {
  const banned = await handleMutedUserMessage({
    sock: mockMuteSock,
    jid: '120363421814868699@g.us',
    senderJid: '33655554444@s.whatsapp.net',
    pushName: 'MuteUser'
  });
  assert.strictEqual(banned, false, `Message ${i}/5 ne doit pas bannir`);
}
assert.ok(!muteEvents.some(e => e.type === 'kick'), 'Pas d\'expulsion avant le 5e message');
assert.ok(!muteEvents.some(e => e.content?.delete), 'Les messages du membre mute ne doivent pas être supprimés');

// Anti-bypass : quitter puis rejoindre pendant le mute ajoute exactement 3h
assert.strictEqual(MUTE_REJOIN_PENALTY_MS, 3 * 60 * 60 * 1000, 'La pénalité de retour doit être de 3h');
const muteBeforeLeave = getActiveMute('120363421814868699@g.us', '33655554444');
const expiresBeforeLeave = muteBeforeLeave.expiresAt;
const countBeforeLeave = muteBeforeLeave.count;
const rejoinNotices = [];
const rejoinSock = {
  sendMessage: async (dest, content) => { rejoinNotices.push({ dest, content }); return { key: { id: 'rejoin_msg' } }; }
};
await handleGroupParticipantsUpdate(rejoinSock, {
  id: '120363421814868699@g.us',
  action: 'remove',
  participants: ['33655554444@s.whatsapp.net']
});
await handleGroupParticipantsUpdate(rejoinSock, {
  id: '120363421814868699@g.us',
  action: 'add',
  participants: ['33655554444@s.whatsapp.net']
});
const muteAfterRejoin = getActiveMute('120363421814868699@g.us', '33655554444');
assert.ok(muteAfterRejoin && muteAfterRejoin.expiresAt === expiresBeforeLeave + MUTE_REJOIN_PENALTY_MS, 'Un départ/retour doit ajouter 3h au mute');
assert.strictEqual(muteAfterRejoin.count, countBeforeLeave, 'Le compteur de messages en cours doit être conservé après un départ/retour');
assert.ok(rejoinNotices.some(n => n.dest === '120363421814868699@g.us' && n.content?.text?.includes('Mute prolongé') && n.content.text.includes('+3h')), 'Le groupe doit être prévenu de la prolongation du mute');

// 5e message -> ban automatique
const banned5 = await handleMutedUserMessage({
  sock: mockMuteSock,
  jid: '120363421814868699@g.us',
  senderJid: '33655554444@s.whatsapp.net',
  pushName: 'MuteUser'
});
assert.strictEqual(banned5, true, 'Le 5e message doit déclencher le ban automatique');
assert.ok(muteEvents.some(e => e.type === 'kick' && e.action === 'remove'), 'Expulsion attendue au 5e message');
const autoBanReport37 = muteEvents.find(e => e.type === 'msg' && e.dest === '120363417208216592@g.us' && e.content.text?.includes('RAPPORT · BAN AUTO (MUTE)'));
assert.ok(autoBanReport37, 'L auto-ban 5/5 doit être consigné dans le groupe rapport');
assert.ok(autoBanReport37.content.text.includes('Preuves') && autoBanReport37.content.text.includes('/export'), 'L auto-ban 5/5 doit demander les preuves du mute d origine');
assert.deepStrictEqual(autoBanReport37.content.mentions, ['33611112222@s.whatsapp.net'], 'Le rapport auto-ban doit pinger l auteur du mute');
const autoBanRecord = getAllBans().find(b => b.number === '33655554444' && b.reason.includes('5/5'));
assert.ok(autoBanRecord, 'Le ban automatique doit être enregistré dans banStore');
if (autoBanRecord) deleteBanRecord(autoBanRecord.id);

// Anti-bypass après auto-ban : le mute est conservé, le retour ajoute 3h et remet le compteur à 0
const mutedAfterAutoBan = getActiveMute('120363421814868699@g.us', '33655554444');
assert.ok(mutedAfterAutoBan && mutedAfterAutoBan.autoBannedAt, 'Le mute auto-banni doit être conservé pour pénaliser un retour');
const expiresAfterAutoBan = mutedAfterAutoBan.expiresAt;
const rejoinAfterBanNotices = [];
const rejoinBanSock = {
  sendMessage: async (dest, content) => { rejoinAfterBanNotices.push({ dest, content }); return { key: { id: 'rejoin_ban_msg' } }; }
};
await handleGroupParticipantsUpdate(rejoinBanSock, {
  id: '120363421814868699@g.us',
  action: 'add',
  participants: ['33655554444@s.whatsapp.net']
});
const muteAfterBanRejoin = getActiveMute('120363421814868699@g.us', '33655554444');
assert.ok(muteAfterBanRejoin && muteAfterBanRejoin.expiresAt === expiresAfterAutoBan + MUTE_REJOIN_PENALTY_MS, 'Rejoindre après auto-ban doit ajouter 3h au mute');
assert.strictEqual(muteAfterBanRejoin.count, 0, 'Le compteur doit repartir de zéro après auto-ban + retour');
assert.ok(!muteAfterBanRejoin.autoBannedAt, 'Le flag auto-ban doit être levé après le retour');
const firstMsgAfterBanRejoin = await handleMutedUserMessage({
  sock: mockMuteSock,
  jid: '120363421814868699@g.us',
  senderJid: '33655554444@s.whatsapp.net',
  pushName: 'MuteUser'
});
assert.strictEqual(firstMsgAfterBanRejoin, false, 'Après auto-ban + retour, le 1er message doit être un avertissement (1/5), pas un ban immédiat');
removeMute('120363421814868699@g.us', '33655554444');

// /unmute : trace dans le groupe rapport, ping de l'acteur, SANS demande de preuves
await muteCmd.execute({
  sock: mockMuteSock,
  jid: '120363421814868699@g.us',
  args: ['@33655554444', '10m', 'Mute pour unmute'],
  msg: {
    key: { id: 'm_unmute_0', fromMe: false, participant: '33611112222@s.whatsapp.net', remoteJid: '120363421814868699@g.us' },
    pushName: 'ModoTest',
    message: { extendedTextMessage: { text: '/mute @33655554444 10m Mute pour unmute', contextInfo: { mentionedJid: ['33655554444@s.whatsapp.net'] } } }
  }
});
muteEvents.length = 0;
await muteCmd.execute({
  sock: mockMuteSock,
  jid: '120363421814868699@g.us',
  args: ['@33655554444'],
  msg: {
    key: { id: 'm_unmute_1', fromMe: false, participant: '33611112222@s.whatsapp.net', remoteJid: '120363421814868699@g.us' },
    pushName: 'ModoTest',
    message: { extendedTextMessage: { text: '/unmute @33655554444', contextInfo: { mentionedJid: ['33655554444@s.whatsapp.net'] } } }
  }
});
const unmuteReport37 = muteEvents.find(e => e.type === 'msg' && e.dest === '120363417208216592@g.us' && e.content.text?.includes('RAPPORT · UNMUTE'));
assert.ok(unmuteReport37, 'L unmute doit être consigné dans le groupe rapport');
assert.ok(!unmuteReport37.content.text.includes('Preuves'), 'Pas de demande de preuves pour un unmute');
assert.deepStrictEqual(unmuteReport37.content.mentions, ['33611112222@s.whatsapp.net'], 'L unmute doit pinger son auteur');

// Notes membre + API Fiche Admin + btop pm2-logs
const note37 = addMemberNote('33611112222', 'Note test modération', 'AdminTest');
assert.ok(note37 && getMemberNotes('33611112222').some(n => n.id === note37.id));

startWebServer(3063);
await new Promise(r => setTimeout(r, 80));
try {
  const adminPass = getConfig().web?.password || 'admin';
  const loginRes = await fetch('http://127.0.0.1:3063/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: adminPass }),
  });
  const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];

  const memberRes = await fetch('http://127.0.0.1:3063/api/admin/member/33611112222', { headers: { Cookie: cookie } });
  assert.strictEqual(memberRes.status, 200);
  const memberJson = await memberRes.json();
  assert.ok(memberJson.success && memberJson.member.notes.some(n => n.id === note37.id));

  const pm2LogsRes = await fetch('http://127.0.0.1:3063/api/btop/pm2-logs', { headers: { Cookie: cookie } });
  assert.strictEqual(pm2LogsRes.status, 200);
  const pm2LogsJson = await pm2LogsRes.json();
  assert.ok(pm2LogsJson.success && Array.isArray(pm2LogsJson.errors));
} finally {
  stopWebServer();
  if (note37) deleteMemberNote('33611112222', note37.id);
}
console.log('✅ Test 37 réussi : /mute (5 messages avant auto-ban), Fiche membre Admin et /api/btop/pm2-logs validés.');

// Test 38 : Cooldown 10 min sur /profil avec réaction sablier ⏳ sans réponse texte
const { clearProfilCooldowns, PROFIL_COOLDOWN_MS } = await import('../src/commands/profil.js');
assert.strictEqual(PROFIL_COOLDOWN_MS, 10 * 60 * 1000, 'Le cooldown /profil doit être de 10 minutes');
clearProfilCooldowns();
const profilCmd38 = getCommand('profil');
const profilEvents = [];
const mockProfilSock = {
  async sendMessage(dest, content) {
    profilEvents.push({ dest, content });
    return { key: { id: 'p_msg' } };
  },
  async sendPresenceUpdate() {}
};
const profilMsg = {
  key: { id: 'pm1', fromMe: false, participant: '33644332211@s.whatsapp.net', remoteJid: '120363421814868699@g.us' },
  pushName: 'SpammerProfil',
  message: { conversation: '/profil' }
};
await profilCmd38.execute({ sock: mockProfilSock, msg: profilMsg, jid: '120363421814868699@g.us', isOwner: false });
assert.strictEqual(profilEvents.length, 1);
assert.ok(profilEvents[0].content.text.includes('Profil ·'), '1er /profil doit répondre avec le profil');

await profilCmd38.execute({ sock: mockProfilSock, msg: profilMsg, jid: '120363421814868699@g.us', isOwner: false });
assert.strictEqual(profilEvents.length, 2);
assert.deepStrictEqual(profilEvents[1].content.react, { text: '⏳', key: profilMsg.key }, '2e /profil dans les 10 minutes doit réagir avec ⏳ sans texte');
assert.strictEqual(profilEvents[1].content.text, undefined);

// Après 10 minutes, /profil doit répondre de nouveau
const realNow38 = Date.now;
Date.now = () => realNow38() + PROFIL_COOLDOWN_MS + 1000;
try {
  await profilCmd38.execute({ sock: mockProfilSock, msg: profilMsg, jid: '120363421814868699@g.us', isOwner: false });
} finally {
  Date.now = realNow38;
}
assert.strictEqual(profilEvents.length, 3);
assert.ok(profilEvents[2].content.text?.includes('Profil ·'), 'Après 10 minutes, /profil doit répondre à nouveau');
clearProfilCooldowns();
console.log('✅ Test 38 réussi : Cooldown 10 min sur /profil avec réaction ⏳ validé.');

// Test 39 : Onglet Stockage SuperAdmin (storageMonitor + /api/superadmin/storage)
const { getStorageBreakdown } = await import('../src/services/storageMonitor.js');
const breakdown39 = await getStorageBreakdown();
assert.ok(breakdown39.disk && Array.isArray(breakdown39.categories) && breakdown39.categories.length >= 6);

startWebServer(3064);
await new Promise(r => setTimeout(r, 80));
try {
  const saPass = getConfig().web?.superadminPassword || 'Jevaisencore-2020';
  const saLogin = await fetch('http://127.0.0.1:3064/api/superadmin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: saPass }),
  });
  const saCookie = (saLogin.headers.get('set-cookie') || '').split(';')[0];

  const stRes = await fetch('http://127.0.0.1:3064/api/superadmin/storage', { headers: { Cookie: saCookie } });
  assert.strictEqual(stRes.status, 200);
  const stJson = await stRes.json();
  assert.ok(stJson.success && stJson.categories.some(c => c.key === 'statuses') && stJson.categories.some(c => c.key === 'message_history'));

  const protectedPurge = await fetch('http://127.0.0.1:3064/api/superadmin/storage/purge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: saCookie },
    body: JSON.stringify({ key: 'auth_info' })
  });
  assert.strictEqual(protectedPurge.status, 400, 'auth_info ne doit jamais être purgeable');
} finally {
  stopWebServer();
}
console.log('✅ Test 39 réussi : Onglet Stockage SuperAdmin et protection auth_info validés.');

// Test 40 : Rétention complète 15 jours de l'historique des messages (>350 msgs conservés, >15j purgés)
const { trackMessage: track40, getChatMessages: getHist40, findMessageById: getOne40, pruneExpiredMessages: prune40, MESSAGE_RETENTION_MS } = await import('../src/services/messageStore.js');
const testGroup40 = 'test_retention_15d@g.us';
const now40 = Date.now();
// Ajouter 1 message expiré (>15j)
track40(testGroup40, { remoteJid: testGroup40, id: 'old_16d', fromMe: false }, { timestamp: now40 - MESSAGE_RETENTION_MS - 60000, text: 'Ancien message 16j' });
// Ajouter 350 messages récents (<15j) -> ne doivent PAS être coupés à 300
for (let i = 0; i < 350; i++) {
  track40(testGroup40, { remoteJid: testGroup40, id: `recent_${i}`, fromMe: false }, { timestamp: now40 - (350 - i) * 1000, text: `Message ${i}` });
}
prune40(now40);
const hist40 = getHist40(testGroup40, 1000);
assert.strictEqual(hist40.length, 350, 'Les 350 messages de moins de 15 jours doivent tous être conservés');
assert.strictEqual(getOne40('old_16d'), null, 'Le message de plus de 15 jours doit être purgé');
assert.ok(getOne40('recent_0') && getOne40('recent_349'), 'Le 1er et dernier message récent doivent être retrouvables');
console.log('✅ Test 40 réussi : Rétention complète 15 jours (messageStore) validée.');

// Test 41 : Recherche historique 15j SuperAdmin (/api/superadmin/history) & QR PNG (qrPng.js)
const { searchMessageHistory } = await import('../src/services/messageStore.js');
const { qrTextToPngDataUrl } = await import('../src/utils/qrPng.js');
const qrDataUrl = qrTextToPngDataUrl('2@test_baileys_qr_string');
assert.ok(qrDataUrl && qrDataUrl.startsWith('data:image/png;base64,'), 'qrTextToPngDataUrl doit produire un PNG base64');

const localSearch = searchMessageHistory({ query: 'Message 349', groupJid: testGroup40 });
assert.strictEqual(localSearch.totalMatched, 1);
assert.strictEqual(localSearch.items[0].text, 'Message 349');

startWebServer(3065);
await new Promise(r => setTimeout(r, 80));
try {
  const saPass = getConfig().web?.superadminPassword || 'Jevaisencore-2020';
  const saLogin = await fetch('http://127.0.0.1:3065/api/superadmin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: saPass }),
  });
  const saCookie = (saLogin.headers.get('set-cookie') || '').split(';')[0];
  const histRes = await fetch(`http://127.0.0.1:3065/api/superadmin/history?q=${encodeURIComponent('Message 349')}&group=${encodeURIComponent(testGroup40)}`, {
    headers: { Cookie: saCookie }
  });
  assert.strictEqual(histRes.status, 200);
  const histJson = await histRes.json();
  assert.ok(histJson.success && histJson.totalMatched === 1 && histJson.items[0].text === 'Message 349');
} finally {
  stopWebServer();
}
console.log('✅ Test 41 réussi : Recherche historique 15j SuperAdmin et génération QR PNG validés.');

// Test 42 : Persistance Stealth & DND (/api/superadmin/config/update) & non-régression == false dans l'UI
{
  const fsMod = (await import('node:fs')).default;
  const pathMod = (await import('node:path')).default;
  const superadminHtml = fsMod.readFileSync(pathMod.join(process.cwd(), 'src/web/public/superadmin.html'), 'utf8');
  const indexHtml = fsMod.readFileSync(pathMod.join(process.cwd(), 'src/web/public/index.html'), 'utf8');
  assert.ok(!/enabled\s*==\s*false/.test(superadminHtml), 'superadmin.html ne doit plus contenir enabled== false');
  assert.ok(!/enabled\s*==\s*false/.test(indexHtml), 'index.html ne doit plus contenir enabled== false');

  const prevStealth = getConfig().stealth?.enabled;
  const prevDnd = getConfig().dnd?.enabled;
  startWebServer(3066);
  await new Promise(r => setTimeout(r, 80));
  try {
    const saPass = getConfig().web?.superadminPassword || 'Jevaisencore-2020';
    const saLogin = await fetch('http://127.0.0.1:3066/api/superadmin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: saPass }),
    });
    const saCookie = (saLogin.headers.get('set-cookie') || '').split(';')[0];

    // Activer Stealth et DND
    const updRes = await fetch('http://127.0.0.1:3066/api/superadmin/config/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: saCookie },
      body: JSON.stringify({
        stealth: { enabled: true, humanTypingMinMs: 1500, humanTypingMaxMs: 3500 },
        dnd: { enabled: true, start: '23:00', end: '06:00' }
      }),
    });
    assert.strictEqual(updRes.status, 200);
    const cfgRes = await fetch('http://127.0.0.1:3066/api/superadmin/config', {
      headers: { Cookie: saCookie }
    });
    const cfgJson = await cfgRes.json();
    assert.strictEqual(cfgJson.config.stealth.enabled, true, 'stealth.enabled doit rester true après rechargement');
    assert.strictEqual(cfgJson.config.dnd.enabled, true, 'dnd.enabled doit rester true après rechargement');

    // Restaurer état initial
    await fetch('http://127.0.0.1:3066/api/superadmin/config/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: saCookie },
      body: JSON.stringify({
        stealth: { enabled: prevStealth ?? false },
        dnd: { enabled: prevDnd ?? false }
      }),
    });
  } finally {
    stopWebServer();
  }
}
console.log('✅ Test 42 réussi : Persistance Stealth/DND et non-régression UI validées.');

// Test 43 : Message public /warn (@membre a été averti pour <raison> par @modo)
{
  const warnCmd = (await import('../src/commands/warn.js')).default;
  const sentMessages = [];
  const mockSock43 = {
    user: { id: '33600000000:1@s.whatsapp.net' },
    groupMetadata: async () => ({ subject: 'Groupe Test Warn', participants: [] }),
    sendPresenceUpdate: async () => {},
    sendMessage: async (to, content) => {
      sentMessages.push({ to, content });
      return { key: { id: 'mock_id' } };
    }
  };
  const testGroup43 = '120363999999999999@g.us';
  const target43 = '33612345678@s.whatsapp.net';
  const modo43 = '33687654321@s.whatsapp.net';

  try {
    await warnCmd.execute({
      sock: mockSock43,
      msg: {
        key: { remoteJid: testGroup43, participant: modo43, fromMe: false, id: 'msg_warn_43' },
        pushName: 'ModoTest',
        message: { extendedTextMessage: { text: '/warn @33612345678 Spam répété', contextInfo: { mentionedJid: [target43] } } }
      },
      jid: testGroup43,
      args: ['@33612345678', 'Spam', 'répété'],
      isOwner: false,
      isAdmin: true
    });

    const publicNotice = sentMessages.find(m => m.to === testGroup43 && m.content?.text);
    assert.ok(publicNotice, 'Un message public doit être envoyé dans le groupe');
    assert.strictEqual(publicNotice.content.text, '@33612345678 a été averti pour Spam répété par @33687654321');
    assert.deepStrictEqual(publicNotice.content.mentions, [target43, modo43]);

    // Rapport unique dans le groupe rapport : ping du modo + demande de preuves
    const warnReport = sentMessages.find(m => m.to === '120363417208216592@g.us' && m.content?.text?.includes('RAPPORT · WARN'));
    assert.ok(warnReport, 'Le warn doit être consigné dans le groupe rapport');
    assert.ok(warnReport.content.text.includes('Preuves') && warnReport.content.text.includes('/export'), 'Le rapport de warn doit demander des preuves');
    assert.ok(warnReport.content.text.includes('@33687654321'), 'Le rapport de warn doit mentionner le modo émetteur');
    assert.deepStrictEqual(warnReport.content.mentions, [modo43], 'Seul le modo émetteur doit être ping dans le rapport');
    assert.ok(!sentMessages.some(m => m.to === '120363424594930135@g.us'), 'Plus aucun warn dans admintaverne');
    assert.ok(!sentMessages.some(m => m.to === '120363413901804206@g.us'), 'Plus aucun warn dans notifds');
    assert.ok(sentMessages.some(m => m.to === '120363417208216592@g.us' && m.content?.text?.includes('Spam répété')), 'Le rapport doit contenir la raison');

    // /warn del : trace dans le rapport avec ping, SANS demande de preuves
    sentMessages.length = 0;
    await warnCmd.execute({
      sock: mockSock43,
      msg: {
        key: { remoteJid: testGroup43, participant: modo43, fromMe: false, id: 'msg_warn_del_43' },
        pushName: 'ModoTest',
        message: { extendedTextMessage: { text: '/warn del @33612345678', contextInfo: { mentionedJid: [target43] } } }
      },
      jid: testGroup43,
      args: ['del', '@33612345678'],
      isOwner: false,
      isAdmin: true
    });
    const resetReport = sentMessages.find(m => m.to === '120363417208216592@g.us' && m.content?.text?.includes('RAPPORT · WARN RESET'));
    assert.ok(resetReport, 'Le /warn del doit être consigné dans le groupe rapport');
    assert.ok(resetReport.content.text.includes('@33687654321'), 'Le reset doit mentionner le modo émetteur');
    assert.deepStrictEqual(resetReport.content.mentions, [modo43], 'Le reset doit pinger le modo émetteur');
    assert.ok(!resetReport.content.text.includes('Preuves'), 'Pas de demande de preuves pour un /warn del');
    assert.ok(!sentMessages.some(m => m.to === '120363424594930135@g.us'), 'Plus aucun warn del dans admintaverne');
    assert.ok(!sentMessages.some(m => m.to === '120363413901804206@g.us'), 'Plus aucun warn del dans notifds');
  } finally {
    clearWarns('33612345678');
  }
}
console.log('✅ Test 43 réussi : Message public /warn avec mentions @membre et @modo validé.');

// Test 44 : Guide /help mute
{
  const { getMuteHelpGuide } = await import('../src/commands/help.js');
  const muteGuide = getMuteHelpGuide('/');
  assert.ok(muteGuide.includes('/mute') && muteGuide.includes('/unmute') && muteGuide.includes('/mute list'), 'Le guide /help mute doit documenter /mute, /unmute et /mute list');
  assert.ok(muteGuide.includes('5ème message') && muteGuide.includes('10m'), 'Le guide /help mute doit expliquer la règle des 5 messages et la durée par défaut');
  assert.ok(muteGuide.includes('3h') && muteGuide.includes('rejoint'), 'Le guide /help mute doit documenter la pénalité de 3h en cas de départ/rejoint');
}
console.log('✅ Test 44 réussi : Guide détaillé /help mute validé.');

// Test 45 : Menus /help dynamiques par rôle (modo vs admin)
{
  const { buildRoleHelpMenu } = await import('../src/commands/help.js');
  const modoMenu = buildRoleHelpMenu({ role: 'modo', prefix: '/' });
  const adminMenu = buildRoleHelpMenu({ role: 'admin', prefix: '/' });

  assert.ok(modoMenu.includes('Commandes Modérateur'), 'Le menu modo doit avoir le titre Modérateur');
  assert.ok(modoMenu.includes('/warn') && modoMenu.includes('/mute') && modoMenu.includes('/ban'), 'Le menu modo doit contenir warn, mute, ban');
  assert.ok(!modoMenu.includes('/lock') && !modoMenu.includes('/vv'), 'Le menu modo ne doit pas contenir lock ou vv');

  assert.ok(adminMenu.includes('Commandes Administrateur'), 'Le menu admin doit avoir le titre Administrateur');
  assert.ok(adminMenu.includes('/lock') && adminMenu.includes('/warn'), 'Le menu admin doit contenir lock et warn');
  assert.ok(!adminMenu.includes('/vv') && !adminMenu.includes('/persoping'), 'Le menu admin ne doit pas contenir les commandes owner-only');
}
console.log('✅ Test 45 réussi : Menus /help propres aux rôles modo et admin validés.');

// Test 46 : Détection de transcription tronquée & nettoyage d'artefacts Whisper (transcriber.js)
{
  const { isSuspiciouslyShort, cleanWhisperArtifacts, transcribeAudioBuffer } = await import('../src/services/transcriber.js');
  assert.strictEqual(cleanWhisperArtifacts('Sous-titrage ST\' 501'), '');
  assert.strictEqual(cleanWhisperArtifacts('Salut les gars ça va'), 'Salut les gars ça va');
  assert.strictEqual(isSuspiciouslyShort('Euh oui voilà', 30), true, '3 mots pour un vocal de 30s doit déclencher le fallback');
  assert.strictEqual(isSuspiciouslyShort('Salut tout le monde je vous préviens que je serai là ce soir vers vingt heures avec les potes', 30), false);
  assert.strictEqual(isSuspiciouslyShort('Ok parfait', 3), false, 'Un vocal court de 3s avec 2 mots est normal');

  const origFetch = global.fetch;
  const origGroqKey = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = 'gsk_test_mock_key';
  let capturedUrl = '';
  let capturedForm = null;
  let capturedAuth = '';
  global.fetch = async (url, opts) => {
    capturedUrl = url;
    capturedForm = opts?.body;
    capturedAuth = opts?.headers?.Authorization || '';
    return {
      ok: true,
      json: async () => ({ text: 'Test OGG en mémoire' })
    };
  };
  try {
    const out46 = await transcribeAudioBuffer(Buffer.from('OggS-test'), 5);
    assert.strictEqual(out46, 'Test OGG en mémoire');
    assert.strictEqual(capturedUrl, 'https://api.groq.com/openai/v1/audio/transcriptions');
    assert.strictEqual(capturedAuth, 'Bearer gsk_test_mock_key');
    assert.strictEqual(capturedForm.get('model'), 'whisper-large-v3-turbo');
    const fileEntry = capturedForm.get('file');
    assert.strictEqual(fileEntry.name, 'audio.ogg');
    assert.strictEqual(fileEntry.type, 'audio/ogg');
  } finally {
    global.fetch = origFetch;
    if (origGroqKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = origGroqKey;
  }
}
console.log('✅ Test 46 réussi : Contrôle qualité transcription vocale (anti-troncature 30s) validé.');

// Test 47 : Exclusion gemma en mode audio & Cooldown 5 min sur /texte
{
  const { getCandidateModels } = await import('../src/services/geminiService.js');
  const audioModels = await getCandidateModels(null, { requireAudio: true });
  assert.ok(audioModels.every(m => !m.toLowerCase().includes('gemma')), 'Aucun modèle gemma ne doit être sélectionné pour la transcription audio');

  const texteMod = await import('../src/commands/texte.js');
  const texteCmd = texteMod.default;
  texteMod.clearTexteCooldowns();

  const reactions47 = [];
  const mockSock47 = {
    sendMessage: async (_jid, content) => {
      if (content?.react) reactions47.push(content.react.text);
      return { key: { id: 'status_47' } };
    }
  };
  const audioMsg47 = {
    key: { remoteJid: '120363421814868699@g.us', participant: '33699001122@s.whatsapp.net', fromMe: false, id: 'm1' },
    message: {
      extendedTextMessage: {
        text: '/texte',
        contextInfo: { stanzaId: 'q1', participant: '33611111111@s.whatsapp.net', quotedMessage: { audioMessage: { seconds: 5 } } }
      }
    }
  };

  // 1er appel non-owner -> passe le cooldown (puis échoue downloadMediaMessage sur mock, c'est normal)
  await texteCmd.execute({ sock: mockSock47, msg: audioMsg47, jid: '120363421814868699@g.us', args: [], isOwner: false });
  // 2ème appel immédiat -> bloqué par cooldown 5 min avec réaction ⏳
  await texteCmd.execute({ sock: mockSock47, msg: audioMsg47, jid: '120363421814868699@g.us', args: [], isOwner: false });
  assert.ok(reactions47.includes('⏳'), 'Le 2ème /texte d\'un membre en moins de 5 min doit déclencher la réaction ⏳');
  texteMod.clearTexteCooldowns();
}
console.log('✅ Test 47 réussi : Exclusion gemma audio & cooldown 5 min sur /texte validés.');

// Test 48 : Commande /unban, removeBanByNumber et DA Option 1 (ui.js)
{
  const { formatShort, formatLong, formatProgress } = await import('../src/utils/ui.js');
  const shortMsg = formatShort('Warn', '@membre averti par @modo', ['Raison : Spam']);
  assert.ok(shortMsg.includes('*Warn* — @membre averti par @modo') && !shortMsg.includes('━━━━'));
  const longMsg = formatLong({ title: 'ZyBot · Test', sections: [{ heading: 'Section', items: ['item 1'] }], footer: 'Note' });
  assert.ok(longMsg.includes('*ZyBot · Test*') && longMsg.includes('• item 1') && !longMsg.includes('━━━━'));
  const progMsg = formatProgress('Transcription', 60, 'Analyse...');
  assert.ok(progMsg.includes('*Transcription* · `60%`') && progMsg.includes('[██████░░░░]'));

  const { addBanRecord, getAllBans, removeBanByNumber } = await import('../src/services/banStore.js');
  const unbanCmd = (await import('../src/commands/unban.js')).default;
  assert.ok(getCommand('unban') && getCommand('deban'), '/unban et son alias /deban doivent être enregistrés');

  addBanRecord({ targetNumber: '33677889900', targetName: 'UnbanTest', reason: 'Test unban', groupJid: '120363421814868699@g.us' });
  const unbanSent = [];
  let addedCalled = false;
  const mockSock48 = {
    groupParticipantsUpdate: async (_g, _u, action) => {
      if (action === 'add') addedCalled = true;
      return [{ status: '200' }];
    },
    sendMessage: async (dest, content) => {
      unbanSent.push({ dest, content });
      return { key: { id: 'u48' } };
    }
  };

  await unbanCmd.execute({
    sock: mockSock48,
    msg: {
      key: { remoteJid: '120363421814868699@g.us', participant: '33611112222@s.whatsapp.net', fromMe: false, id: 'm48' },
      pushName: 'Modo48',
      message: { extendedTextMessage: { text: '/unban @33677889900', contextInfo: { mentionedJid: ['33677889900@s.whatsapp.net'] } } }
    },
    jid: '120363421814868699@g.us',
    args: ['@33677889900']
  });

  assert.strictEqual(addedCalled, true, '/unban doit tenter de réintégrer le membre');
  assert.ok(!getAllBans().some(b => b.number === '33677889900'), 'Le ban doit être retiré de banStore');
  assert.ok(unbanSent.some(e => e.dest === '120363421814868699@g.us' && e.content.text?.includes('*Unban*') && e.content.text?.includes('@33677889900')));
  const unbanReport48 = unbanSent.find(e => e.dest === '120363417208216592@g.us' && e.content.text?.includes('RAPPORT · UNBAN'));
  assert.ok(unbanReport48, 'L unban doit être consigné dans le groupe rapport');
  assert.ok(unbanReport48.content.text.includes('@33611112222'), 'Le rapport d unban doit mentionner l acteur');
  assert.deepStrictEqual(unbanReport48.content.mentions, ['33611112222@s.whatsapp.net'], 'Seul l acteur doit être ping dans le rapport d unban');
  assert.ok(!unbanReport48.content.text.includes('Preuves'), 'Pas de demande de preuves pour un unban');
  assert.ok(!unbanSent.some(e => e.dest === '120363424594930135@g.us'), 'Aucun unban dans admintaverne');
  removeBanByNumber('33677889900');
}
console.log('✅ Test 48 réussi : Commande /unban, removeBanByNumber et DA Option 1 validés.');

// Test 49 : Onglet Bans WebGUI (/api/bans & /api/bans/unban)
{
  const { addBanRecord, getAllBans } = await import('../src/services/banStore.js');
  addBanRecord({ targetNumber: '33644556677', targetName: 'WebBanTest', reason: 'Spam panel', bannedByName: 'AdminWeb' });

  startWebServer(3067);
  await new Promise(r => setTimeout(r, 80));
  try {
    const saPass = getConfig().web?.superadminPassword || 'Jevaisencore-2020';
    const saLogin = await fetch('http://127.0.0.1:3067/api/superadmin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: saPass }),
    });
    const saCookie = (saLogin.headers.get('set-cookie') || '').split(';')[0];

    const listRes = await fetch('http://127.0.0.1:3067/api/bans', { headers: { Cookie: saCookie } });
    assert.strictEqual(listRes.status, 200);
    const listJson = await listRes.json();
    const found = listJson.bans.find(b => b.number === '33644556677');
    assert.ok(found && found.reason === 'Spam panel', '/api/bans doit lister le membre banni et sa raison');

    const unbanRes = await fetch('http://127.0.0.1:3067/api/bans/unban', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: saCookie },
      body: JSON.stringify({ id: found.id, number: '33644556677' })
    });
    assert.strictEqual(unbanRes.status, 200);
    const unbanJson = await unbanRes.json();
    assert.ok(unbanJson.success && !getAllBans().some(b => b.number === '33644556677'), '/api/bans/unban doit retirer le ban');
  } finally {
    stopWebServer();
  }
}
console.log('✅ Test 49 réussi : Onglet Bans WebGUI (/api/bans & /api/bans/unban) validé.');

// Test 50 : Commande /dossier @membre
{
  const dossierCmd = (await import('../src/commands/dossier.js')).default;
  assert.ok(getCommand('dossier') && getCommand('fiche'), '/dossier et /fiche doivent être enregistrés');
  let dossierText = '';
  const mockSock50 = {
    sendPresenceUpdate: async () => {},
    sendMessage: async (_jid, content) => {
      dossierText = content.text;
      return { key: { id: 'd50' } };
    }
  };
  await dossierCmd.execute({
    sock: mockSock50,
    msg: {
      key: { remoteJid: '120363421814868699@g.us', participant: '33611112222@s.whatsapp.net', fromMe: false, id: 'm50' },
      message: { extendedTextMessage: { text: '/dossier @33612345678', contextInfo: { mentionedJid: ['33612345678@s.whatsapp.net'] } } }
    },
    jid: '120363421814868699@g.us',
    args: ['@33612345678']
  });
  assert.ok(dossierText.includes('*Dossier ·') && dossierText.includes('Activité (15 derniers jours)') && dossierText.includes('Casier'), '/dossier doit afficher la fiche complète');
}
console.log('✅ Test 50 réussi : Commande /dossier @membre validée.');

// Test 51 : Sauvegarde automatique hebdomadaire (runWeeklyBackupCheck)
{
  const { runWeeklyBackupCheck } = await import('../src/services/backupService.js');
  assert.strictEqual(typeof runWeeklyBackupCheck, 'function');
}
console.log('✅ Test 51 réussi : Service de sauvegarde hebdomadaire validé.');

// Test 52 : Commande /pi et comparatif hebdo dans /top
{
  const piCmd = (await import('../src/commands/pi.js')).default;
  assert.ok(getCommand('pi') && getCommand('raspi'), '/pi et /raspi doivent être enregistrés');
  let piText = '';
  const mockSock52 = {
    sendPresenceUpdate: async () => {},
    sendMessage: async (_jid, content) => {
      piText = content.text;
      return { key: { id: 'pi52' } };
    }
  };
  await piCmd.execute({ sock: mockSock52, msg: { key: { fromMe: false, id: 'm52' } }, jid: '120363421814868699@g.us' });
  assert.ok(piText.includes('*Raspberry Pi*') && piText.includes('RAM :') && piText.includes('Disque :'), '/pi doit afficher CPU, RAM et disque');

  const weekRes = getGroupLeaderboard('120363421814868699@g.us', 10, 'week');
  assert.ok('weekDeltaPercent' in weekRes, 'getGroupLeaderboard(week) doit retourner weekDeltaPercent');
}
console.log('✅ Test 52 réussi : Commande /pi et comparatif hebdo /top validés.');

// Test 53 : Onglet Usages API SuperAdmin (/api/superadmin/api-usage)
{
  const { recordApiUsage, getApiUsageStats, resetApiUsageStats } = await import('../src/services/apiUsageStore.js');
  resetApiUsageStats();
  recordApiUsage({ provider: 'groq', model: 'whisper-large-v3', ok: true, audioSeconds: 25 });
  recordApiUsage({ provider: 'gemini', model: 'gemini-2.5-flash', ok: false, quotaHit: true, error: 'HTTP 429' });
  const stats = getApiUsageStats();
  assert.strictEqual(stats.groq.today.requests, 1);
  assert.strictEqual(stats.groq.today.audioSeconds, 25);
  assert.strictEqual(stats.gemini.today.quotaHits, 1);
  resetApiUsageStats();
}
console.log('✅ Test 53 réussi : Suivi des usages API (Groq & Gemini) validé.');

// Test 54 : Désactivation de /tacos tout en conservant le stockage par personne
{
  const tacosMod = await import('../src/commands/tacos.js');
  assert.strictEqual(getCommand('tacos'), undefined, '/tacos ne doit plus être enregistré');
  assert.strictEqual(getCommand('taco'), undefined, '/taco ne doit plus être enregistré');

  tacosMod.setTacosCount('33655443322', 7, 'TestUser');
  assert.strictEqual(tacosMod.getTacosCount('33655443322'), 7, 'Le nombre de tacos par personne doit rester conservé');

  const { canUserExecuteCommand: canExecTaverne } = await import('../src/services/permissionStore.js');
  assert.strictEqual(await canExecTaverne({ sock: null, senderJid: '33655443322@s.whatsapp.net', commandName: 'profil', groupJid: '99999999999@g.us', isOwner: false }), false, '/profil doit être bloqué dans les autres groupes');
  assert.strictEqual(await canExecTaverne({ sock: null, senderJid: '33655443322@s.whatsapp.net', commandName: 'wrapped', groupJid: '33655443322@s.whatsapp.net', isOwner: false }), false, '/wrapped doit être bloqué en DM');
}
console.log('✅ Test 54 réussi : /tacos retiré avec conservation du compteur par personne.');

// Test 55 : Collecteur Wrapped 2026, /wrapped @membre et API Stories
{
  const { recordWrappedMessage, recordWrappedDelete, recordWrappedEdit, getUserWrapped, getGlobalWrapped, linkWrappedIdentity } = await import('../src/services/wrappedStore.js');
  const wrappedCmd = (await import('../src/commands/wrapped.js')).default;
  assert.ok(getCommand('wrapped') && getCommand('wrap'), '/wrapped et /wrap doivent être enregistrés');

  const taverne = getConfig().hub?.taverne || '120363421814868699@g.us';
  const now55 = Date.now();
  recordWrappedMessage({
    groupJid: taverne,
    senderJid: '33688776655@s.whatsapp.net',
    pushName: 'WrappedTest',
    text: 'SALUT LES GARS',
    mediaType: 'text',
    quotedSenderJid: '33611112222@s.whatsapp.net',
    timestamp: now55
  });
  recordWrappedMessage({
    groupJid: taverne,
    senderJid: '33688776655@s.whatsapp.net',
    pushName: 'WrappedTest',
    mediaType: 'audio',
    audioSeconds: 120,
    timestamp: now55 + 1000
  });
  recordWrappedDelete('33688776655@s.whatsapp.net');
  recordWrappedEdit('33688776655@s.whatsapp.net');

  const uw = getUserWrapped('33688776655');
  assert.ok(uw.totalMessages >= 2 && uw.vocals >= 1 && uw.vocalMinutes >= 2 && uw.deleted >= 1 && uw.edited >= 1 && uw.streak >= 1);

  // Vérifier le mapping LID <-> numéro
  recordWrappedMessage({
    groupJid: taverne,
    senderJid: '999888777666@lid',
    pushName: 'WrappedLid',
    text: 'Message via LID',
    mediaType: 'text',
    timestamp: now55 + 2000
  });
  linkWrappedIdentity('33766337937@s.whatsapp.net', '999888777666@lid');
  const uwLinked = getUserWrapped('33766337937');
  assert.ok(uwLinked.totalMessages >= 1, 'Le Wrapped via numéro doit fusionner les stats du LID lié');
  const gw = getGlobalWrapped();
  assert.ok(gw.totalMessages >= 2);

  let wReply = '';
  const mockSock55 = {
    sendPresenceUpdate: async () => {},
    sendMessage: async (_j, c) => { wReply = c.text; return { key: { id: 'w55' } }; }
  };
  await wrappedCmd.execute({
    sock: mockSock55,
    msg: {
      key: { remoteJid: taverne, participant: '33600000001@s.whatsapp.net', fromMe: false, id: 'mw55' },
      message: { extendedTextMessage: { text: '/wrapped @33688776655', contextInfo: { mentionedJid: ['33688776655@s.whatsapp.net'] } } }
    },
    jid: taverne,
    args: ['@33688776655'],
    isOwner: true,
    isAdmin: true
  });
  assert.ok(wReply.includes('*Wrapped 2026') && wReply.includes('https://zylosh.playit.plus/bot/wrapped/33688776655'));
  assert.ok(!wReply.includes('preview=1') && !wReply.includes('1er janvier'), 'Le Wrapped doit être débloqué sans preview');

  await wrappedCmd.execute({
    sock: mockSock55,
    msg: { key: { remoteJid: taverne, fromMe: true, id: 'mw55_glob' }, message: { conversation: '/wrapped global' } },
    jid: taverne,
    args: ['global'],
    isOwner: true,
    isAdmin: true
  });
  assert.ok(wReply.includes('https://zylosh.playit.plus/bot/wrapped/global'));

  // Un simple membre peut demander son propre Wrapped (plus de verrou propriétaire)
  let wMemberReply = '';
  const mockSock55Member = {
    sendPresenceUpdate: async () => {},
    sendMessage: async (_j, c) => { if (c.text) wMemberReply = c.text; return { key: { id: 'w55m' } }; }
  };
  const prevStealth55 = { ...(getConfig().stealth || {}) };
  updateConfig((prev) => ({ ...prev, stealth: { ...(prev.stealth || {}), enabled: false } }));
  try {
    await wrappedCmd.execute({
      sock: mockSock55Member,
      msg: { key: { remoteJid: taverne, participant: '33688776655@s.whatsapp.net', fromMe: false, id: 'mw55m' }, message: { conversation: '/wrapped' } },
      jid: taverne,
      args: [],
      isOwner: false,
      isAdmin: false
    });
  } finally {
    updateConfig((prev) => ({ ...prev, stealth: prevStealth55 }));
  }
  assert.ok(wMemberReply.includes('*Wrapped 2026') && wMemberReply.includes('/wrapped/33688776655') && !wMemberReply.includes('preview=1') && !wMemberReply.includes('1er janvier'), '/wrapped en tant que membre doit renvoyer son Wrapped débloqué');

  const { canUserExecuteCommand: canExecWrapped } = await import('../src/services/permissionStore.js');
  assert.strictEqual(await canExecWrapped({ sock: null, senderJid: '33600000001@s.whatsapp.net', commandName: 'wrapped', groupJid: taverne, isOwner: false }), true, '/wrapped doit être accessible aux membres dans la Taverne quand aucun groupe commandes n\'est configuré');
  assert.strictEqual(await canExecWrapped({ sock: null, senderJid: '33600000001@s.whatsapp.net', commandName: 'wrap', groupJid: taverne, isOwner: false }), true, 'L\'alias /wrap doit aussi être accessible');
  assert.strictEqual(await canExecWrapped({ sock: null, senderJid: '33600000001@s.whatsapp.net', commandName: 'wrapped', groupJid: '33600000001@s.whatsapp.net', isOwner: false }), false, '/wrapped doit rester bloqué en DM');

  startWebServer(3068);
  await new Promise(r => setTimeout(r, 80));
  try {
    const htmlRes = await fetch('http://127.0.0.1:3068/wrapped/33688776655?preview=1');
    assert.strictEqual(htmlRes.status, 200);
    const htmlText = await htmlRes.text();
    assert.ok(htmlText.includes('ZyBot Wrapped 2026'));

    const apiRes = await fetch('http://127.0.0.1:3068/api/public/wrapped/33688776655');
    assert.strictEqual(apiRes.status, 200, 'Le Wrapped personnel doit être accessible sans preview');
    const apiJson = await apiRes.json();
    assert.ok(apiJson.success && apiJson.wrapped.number === '33688776655');

    const apiPreviewRes = await fetch('http://127.0.0.1:3068/api/public/wrapped/33688776655?preview=1');
    assert.strictEqual(apiPreviewRes.status, 200);

    const globalApiRes = await fetch('http://127.0.0.1:3068/api/public/wrapped/global');
    assert.strictEqual(globalApiRes.status, 200, 'Le Wrapped Global doit être accessible à tous sans code');
    const globalApiJson = await globalApiRes.json();
    assert.ok(globalApiJson.success && globalApiJson.isGlobal && globalApiJson.global);

    const globalCodeRes = await fetch('http://127.0.0.1:3068/api/public/wrapped/global?code=666');
    assert.strictEqual(globalCodeRes.status, 200, 'L\'ancien lien admin avec code doit continuer de fonctionner');
  } finally {
    stopWebServer();
  }
}
console.log('✅ Test 55 réussi : Collecteur Wrapped 2026 et /wrapped @membre validés.');

// Test 56 : Commandes /on et /off (propriétaire uniquement)
{
  const toggleCmd = getCommand('on');
  assert.ok(toggleCmd && getCommand('off') === toggleCmd, '/on et /off doivent être enregistrés');
  const { canUserExecuteCommand: canExecToggle } = await import('../src/services/permissionStore.js');
  assert.strictEqual(await canExecToggle({ sock: null, senderJid: '33600000001@s.whatsapp.net', commandName: 'off', groupJid: '120363421814868699@g.us', isOwner: false }), false);

  let tReply = '';
  const mockSock56 = {
    sendPresenceUpdate: async () => {},
    sendMessage: async (_j, c) => { tReply = c.text; return { key: { id: 't56' } }; }
  };
  await toggleCmd.execute({
    sock: mockSock56,
    msg: { key: { remoteJid: '33766337937@s.whatsapp.net', fromMe: true, id: 'm56_off' }, message: { conversation: '/off' } },
    jid: '33766337937@s.whatsapp.net',
    isOwner: true
  });
  assert.strictEqual(getConfig().botEnabled, false);
  assert.ok(tReply.includes('désactivé'));

  await toggleCmd.execute({
    sock: mockSock56,
    msg: { key: { remoteJid: '33766337937@s.whatsapp.net', fromMe: true, id: 'm56_on' }, message: { conversation: '/on' } },
    jid: '33766337937@s.whatsapp.net',
    isOwner: true
  });
  assert.strictEqual(getConfig().botEnabled, true);
  assert.ok(tReply.includes('activé'));
}
console.log('✅ Test 56 réussi : Commandes /on et /off validées.');

// Test 57 : Groupe commandes dédié (hub.commands + /cmdgroup)
{
  const { getConfig: getCfg57, updateConfig: updateCfg57, getCommandsGroupJid } = await import('../src/config.js');
  const { canUserExecuteCommand: canExec57 } = await import('../src/services/permissionStore.js');
  const { recordGroupMessage } = await import('../src/services/groupActivityStore.js');
  const { invalidateGroupMetadataCache } = await import('../src/utils/groupCache.js');
  const cmdGroupCmd = getCommand('cmdgroup');
  assert.ok(cmdGroupCmd && getCommand('commandes') === cmdGroupCmd && getCommand('setcmdgroup') === cmdGroupCmd, '/cmdgroup et ses alias doivent être enregistrés');

  const prevHub57 = { ...(getCfg57().hub || {}) };
  const taverne57 = getCfg57().hub?.taverne || '120363421814868699@g.us';
  const cmdGroup57 = '120363999900000001@g.us';
  const otherGroup57 = '120363888800000002@g.us';
  const member57 = '33600700757@s.whatsapp.net';
  const staff57 = '33611611657@s.whatsapp.net';
  const target57 = '33688990057@s.whatsapp.net';

  try {
    // 57a : sans groupe commandes configuré, comportement historique inchangé
    updateCfg57((prev) => ({ ...prev, hub: { ...(prev.hub || {}), commands: '' } }));
    assert.strictEqual(getCommandsGroupJid(), '');
    assert.strictEqual(await canExec57({ sock: null, senderJid: member57, commandName: 'profil', groupJid: taverne57, isOwner: false }), true);
    assert.strictEqual(await canExec57({ sock: null, senderJid: member57, commandName: 'profil', groupJid: otherGroup57, isOwner: false }), false);

    // 57b : /cmdgroup dans le groupe dédié définit hub.commands
    let reply57 = '';
    const mockSock57 = {
      sendPresenceUpdate: async () => {},
      groupMetadata: async (g) => ({ subject: g === cmdGroup57 ? 'Commandes ZyBot' : g === taverne57 ? "Taverne d'Ionia" : 'Autre groupe', participants: [] }),
      sendMessage: async (_j, c) => { reply57 = c.text || reply57; return { key: { id: 'r57' } }; }
    };
    await cmdGroupCmd.execute({
      sock: mockSock57,
      msg: { key: { remoteJid: cmdGroup57, fromMe: true, id: 'm57_set' }, message: { conversation: '/cmdgroup' } },
      jid: cmdGroup57,
      args: [],
      isOwner: true,
      isAdmin: true
    });
    assert.strictEqual(getCommandsGroupJid(), cmdGroup57, '/cmdgroup dans un groupe doit définir hub.commands');
    assert.ok(reply57.includes('Commandes ZyBot') && reply57.includes('Groupe commandes défini'));

    // 57c : membre — commandes membres uniquement dans le groupe commandes ; /report reste permis dans la Taverne
    assert.strictEqual(await canExec57({ sock: null, senderJid: member57, commandName: 'profil', groupJid: cmdGroup57, isOwner: false }), true, '/profil doit être autorisé dans le groupe commandes');
    assert.strictEqual(await canExec57({ sock: null, senderJid: member57, commandName: 'stats', groupJid: cmdGroup57, isOwner: false }), true, 'Les alias de /profil doivent suivre');
    assert.strictEqual(await canExec57({ sock: null, senderJid: member57, commandName: 'profil', groupJid: taverne57, isOwner: false }), false, '/profil doit être bloqué dans la Taverne quand un groupe commandes est défini');
    assert.strictEqual(await canExec57({ sock: null, senderJid: member57, commandName: 'profil', groupJid: otherGroup57, isOwner: false }), false);
    assert.strictEqual(await canExec57({ sock: null, senderJid: member57, commandName: 'report', groupJid: taverne57, isOwner: false }), true, '/report doit rester possible dans la Taverne');
    assert.strictEqual(await canExec57({ sock: null, senderJid: member57, commandName: 'report', groupJid: cmdGroup57, isOwner: false }), true);
    assert.strictEqual(await canExec57({ sock: null, senderJid: member57, commandName: 'report', groupJid: otherGroup57, isOwner: false }), false);
    assert.strictEqual(await canExec57({ sock: null, senderJid: member57, commandName: 'warn', groupJid: taverne57, isOwner: false }), false);
    assert.strictEqual(await canExec57({ sock: null, senderJid: member57, commandName: 'cmdgroup', groupJid: cmdGroup57, isOwner: false }), false, '/cmdgroup doit rester réservé au propriétaire');

    // 57d : propriétaire et modérateur — la modération reste possible dans la Taverne
    assert.strictEqual(await canExec57({ sock: null, senderJid: '33766337957@s.whatsapp.net', commandName: 'profil', groupJid: taverne57, isOwner: true }), true, 'Le propriétaire peut toujours utiliser /profil dans la Taverne');
    addTrustedUser({ target: '33611611657', name: 'Modo57', role: 'modo' });
    assert.strictEqual(await canExec57({ sock: null, senderJid: staff57, commandName: 'warn', groupJid: taverne57, isOwner: false }), true, 'Un modo doit toujours pouvoir /warn dans la Taverne');
    assert.strictEqual(await canExec57({ sock: null, senderJid: staff57, commandName: 'ban', groupJid: taverne57, isOwner: false }), true, 'Un modo doit toujours pouvoir /ban dans la Taverne');
    assert.strictEqual(await canExec57({ sock: null, senderJid: staff57, commandName: 'profil', groupJid: taverne57, isOwner: false }), false, 'Un modo ne fait plus /profil dans la Taverne');
    assert.strictEqual(await canExec57({ sock: null, senderJid: staff57, commandName: 'profil', groupJid: cmdGroup57, isOwner: false }), true, 'Un modo peut /profil dans le groupe commandes');

    // 57e : /profil et /top exécutés dans le groupe commandes ciblent bien les stats de la Taverne
    invalidateGroupMetadataCache(taverne57);
    invalidateGroupMetadataCache(cmdGroup57);
    recordGroupMessage({ groupJid: taverne57, groupName: "Taverne d'Ionia", senderJid: target57, pushName: 'Cible57', timestamp: Date.now() });
    recordGroupMessage({ groupJid: taverne57, groupName: "Taverne d'Ionia", senderJid: target57, pushName: 'Cible57', timestamp: Date.now() + 1000 });
    let profReply57 = '';
    const profSock57 = {
      sendMessage: async (_dest, content) => { profReply57 = content.text || profReply57; return { key: { id: 'p57' } }; },
      groupMetadata: async (g) => ({ subject: g === cmdGroup57 ? 'Commandes ZyBot' : g === taverne57 ? "Taverne d'Ionia" : 'Autre groupe', participants: [] })
    };
    await profilCmd.execute({
      sock: profSock57,
      jid: cmdGroup57,
      args: [],
      msg: { key: { id: 'p57_cmd', remoteJid: cmdGroup57, participant: target57, fromMe: true }, pushName: 'Cible57', message: { conversation: '/profil' } }
    });
    assert.ok(profReply57.includes("Taverne d'Ionia") && /#\d+ \(\d+ msgs\)/.test(profReply57), '/profil dans le groupe commandes doit afficher le classement de la Taverne avec le nombre de messages');
    assert.ok(!profReply57.includes('Commandes ZyBot'), '/profil ne doit pas afficher le nom du groupe commandes');

    let topReply57 = '';
    const topSock57 = {
      sendMessage: async (_dest, content) => { topReply57 = content.text || topReply57; return { key: { id: 't57' } }; },
      groupMetadata: async (g) => ({ subject: g === cmdGroup57 ? 'Commandes ZyBot' : g === taverne57 ? "Taverne d'Ionia" : 'Autre groupe', participants: [] })
    };
    await getCommand('top').execute({
      sock: topSock57,
      jid: cmdGroup57,
      args: [],
      msg: { key: { id: 't57_cmd', remoteJid: cmdGroup57, participant: target57, fromMe: true }, message: { conversation: '/top' } },
      isOwner: false
    });
    assert.ok(topReply57.includes("Taverne d'Ionia") && !topReply57.includes('Commandes ZyBot'), '/top dans le groupe commandes doit afficher le classement de la Taverne');
    assert.ok(!topReply57.includes('Compteurs masqués'), '/top ne doit plus masquer les compteurs');
    assert.ok(/— \d[\d\s.]* msg \(\d+\.\d%\)/.test(topReply57), '/top doit afficher le nombre de messages par membre avec le pourcentage');
    assert.ok(/\d[\d\s.]* messages/.test(topReply57), '/top doit afficher le total de messages dans le sous-titre');

    // 57f : /cmdgroup <JID> explicite puis /cmdgroup off
    await cmdGroupCmd.execute({
      sock: mockSock57,
      msg: { key: { remoteJid: '33766337957@s.whatsapp.net', fromMe: true, id: 'm57_jid' }, message: { conversation: '/cmdgroup ' + otherGroup57 } },
      jid: '33766337957@s.whatsapp.net',
      args: [otherGroup57],
      isOwner: true,
      isAdmin: true
    });
    assert.strictEqual(getCommandsGroupJid(), otherGroup57, '/cmdgroup <JID> doit définir le groupe indiqué');

    await cmdGroupCmd.execute({
      sock: mockSock57,
      msg: { key: { remoteJid: '33766337957@s.whatsapp.net', fromMe: true, id: 'm57_off' }, message: { conversation: '/cmdgroup off' } },
      jid: '33766337957@s.whatsapp.net',
      args: ['off'],
      isOwner: true,
      isAdmin: true
    });
    assert.strictEqual(getCommandsGroupJid(), '', '/cmdgroup off doit désactiver la restriction');
    assert.strictEqual(await canExec57({ sock: null, senderJid: member57, commandName: 'profil', groupJid: taverne57, isOwner: false }), true, 'Après /cmdgroup off, /profil doit fonctionner à nouveau dans la Taverne');

    // 57g : argument invalide refusé proprement
    reply57 = '';
    await cmdGroupCmd.execute({
      sock: mockSock57,
      msg: { key: { remoteJid: '33766337957@s.whatsapp.net', fromMe: true, id: 'm57_bad' }, message: { conversation: '/cmdgroup nimportequoi' } },
      jid: '33766337957@s.whatsapp.net',
      args: ['nimportequoi'],
      isOwner: true,
      isAdmin: true
    });
    assert.ok(reply57.includes('Argument non reconnu') && getCommandsGroupJid() === '');
  } finally {
    removeTrustedUser('33611611657');
    updateCfg57((prev) => ({ ...prev, hub: prevHub57 }));
  }
}
console.log('✅ Test 57 réussi : Groupe commandes dédié (/cmdgroup) et restriction des commandes membres validés.');

// Test 58 : Redirection des commandes membres tapées dans la Taverne
// (1re fois : une phrase vers le groupe commandes ; ensuite : réaction ❌ uniquement)
{
  const { getConfig: getCfg58, updateConfig: updateCfg58 } = await import('../src/config.js');
  const { handleMessagesUpsert } = await import('../src/handlers/message.js');
  const { isMovedToCommandsGroup: isMoved58 } = await import('../src/services/permissionStore.js');
  const { resetMovedCommandNotified, hasBeenNotifiedMoved, clearCommandsGroupInviteCache } = await import('../src/services/commandsGroupRedirect.js');
  const { invalidateGroupMetadataCache: invalidateCache58 } = await import('../src/utils/groupCache.js');

  const taverne58 = getCfg58().hub?.taverne || '120363421814868699@g.us';
  const cmdGroup58 = '120363999900000058@g.us';
  const otherGroup58 = '120363888800000058@g.us';
  const memberA58 = '33600700758@s.whatsapp.net';
  const memberB58 = '33600700759@s.whatsapp.net';
  const revoked58 = '33600700760@s.whatsapp.net';
  const memberCmd58 = '33600700761@s.whatsapp.net';
  const memberOther58 = '33600700762@s.whatsapp.net';
  const memberWrap58 = '33600700763@s.whatsapp.net';
  const prevHub58 = { ...(getCfg58().hub || {}) };
  const prevStealth58 = { ...(getCfg58().stealth || {}) };

  resetMovedCommandNotified();
  invalidateCache58(cmdGroup58);
  invalidateCache58(taverne58);

  const events58 = [];
  const mockSock58 = {
    groupMetadata: async (g) => ({
      subject: g === cmdGroup58 ? 'Commandes ZyBot' : g === taverne58 ? "Taverne d'Ionia" : 'Autre groupe',
      participants: []
    }),
    groupInviteCode: async (g) => (g === cmdGroup58 ? 'CODE58' : null),
    sendPresenceUpdate: async () => {},
    sendMessage: async (dest, content) => {
      events58.push({ dest, content });
      return { key: { id: `r58_${events58.length}` } };
    }
  };

  const makeMsg58 = (id, groupJid, participant, text, extra = {}) => ({
    key: { id, remoteJid: groupJid, participant, fromMe: false, ...(extra.key || {}) },
    pushName: extra.pushName || 'Membre58',
    messageTimestamp: Math.floor(Date.now() / 1000),
    message: { conversation: text }
  });
  const send58 = async (msg) => {
    events58.length = 0;
    await handleMessagesUpsert({ sock: mockSock58, upsert: { type: 'notify', messages: [msg] }, restartClient: async () => {} });
    return events58.slice();
  };

  try {
    updateCfg58((prev) => ({
      ...prev,
      hub: { ...(prev.hub || {}), commands: cmdGroup58, taverne: taverne58 },
      stealth: { ...(prev.stealth || {}), enabled: false }
    }));
    revokeUser({ target: '33600700760', name: 'Revoked58' });

    // 58a : seules les commandes membres dans la Taverne déclenchent la redirection
    assert.strictEqual(isMoved58({ commandName: 'profil', groupJid: taverne58, senderJid: memberA58 }), true);
    assert.strictEqual(isMoved58({ commandName: 'stats', groupJid: taverne58, senderJid: memberA58 }), true, 'Les alias de /profil doivent aussi rediriger');
    assert.strictEqual(isMoved58({ commandName: 'wrapped', groupJid: taverne58, senderJid: memberA58 }), true, '/wrapped est une commande membre redirigée depuis la Taverne');
    assert.strictEqual(isMoved58({ commandName: 'wrap', groupJid: taverne58, senderJid: memberA58 }), true, 'L\'alias /wrap suit la même règle');
    assert.strictEqual(isMoved58({ commandName: 'wrapped', groupJid: cmdGroup58, senderJid: memberA58 }), false, '/wrapped dans le groupe commandes = exécution normale');
    assert.strictEqual(isMoved58({ commandName: 'report', groupJid: taverne58, senderJid: memberA58 }), false, '/report dans la Taverne ne doit pas rediriger');
    assert.strictEqual(isMoved58({ commandName: 'warn', groupJid: taverne58, senderJid: memberA58 }), false, 'La modération ne doit pas rediriger');
    assert.strictEqual(isMoved58({ commandName: 'top', groupJid: taverne58, senderJid: memberA58 }), false, 'Une commande non membre ne redirige pas');
    assert.strictEqual(isMoved58({ commandName: 'profil', groupJid: otherGroup58, senderJid: memberA58 }), false, 'Autre groupe = silencieux');
    assert.strictEqual(isMoved58({ commandName: 'profil', groupJid: cmdGroup58, senderJid: memberA58 }), false, 'Groupe commandes = exécution normale');
    assert.strictEqual(isMoved58({ commandName: 'profil', groupJid: taverne58, senderJid: revoked58 }), false, 'Un membre révoqué reste ignoré silencieusement');

    // 58b : 1re fois — une seule phrase avec le nom du groupe et le lien d'invitation
    assert.strictEqual(hasBeenNotifiedMoved('33600700758'), false);
    const first58 = await send58(makeMsg58('m58_a1', taverne58, memberA58, '/profil'));
    assert.strictEqual(first58.length, 1, 'La 1re commande membre dans la Taverne doit envoyer exactement un message');
    assert.strictEqual(first58[0].dest, taverne58);
    assert.ok(typeof first58[0].content.text === 'string', 'La 1re réponse doit être un texte');
    assert.ok(!first58[0].content.react, 'Pas de réaction à la 1re tentative');
    assert.ok(first58[0].content.text.includes('déplacées'), 'Le message doit indiquer que les commandes ont été déplacées');
    assert.ok(first58[0].content.text.includes('flood'), 'Le message doit mentionner le flood');
    assert.ok(first58[0].content.text.includes('Commandes ZyBot'), 'Le message doit nommer le groupe commandes');
    assert.ok(first58[0].content.text.includes('https://chat.whatsapp.com/CODE58'), 'Le message doit contenir le lien du groupe commandes');
    assert.ok(!first58[0].content.text.includes('\n'), 'Le message de redirection doit tenir en une phrase');
    assert.strictEqual(hasBeenNotifiedMoved('33600700758'), true);

    // 58c : 2e fois — aucune phrase, uniquement la réaction ❌ sur le message
    const second58 = await send58(makeMsg58('m58_a2', taverne58, memberA58, '/profil'));
    assert.strictEqual(second58.length, 1, 'La 2e tentative doit produire uniquement une réaction');
    assert.strictEqual(second58[0].dest, taverne58);
    assert.deepStrictEqual(second58[0].content.react, { text: '❌', key: { id: 'm58_a2', remoteJid: taverne58, participant: memberA58, fromMe: false } });
    assert.strictEqual(second58[0].content.text, undefined, 'Aucun texte à la 2e tentative');

    // 58d : alias (/stats) — aussi une simple réaction, sans nouveau texte
    const alias58 = await send58(makeMsg58('m58_a3', taverne58, memberA58, '/stats'));
    assert.strictEqual(alias58.length, 1);
    assert.strictEqual(alias58[0].content.react?.text, '❌');
    assert.strictEqual(alias58[0].content.text, undefined);

    // 58e : un autre membre — 1re fois pour lui = phrase à nouveau, sans réaction
    const other58 = await send58(makeMsg58('m58_b1', taverne58, memberB58, '/profil'));
    assert.strictEqual(other58.length, 1);
    assert.ok(other58[0].content.text?.includes('déplacées') && other58[0].content.text.includes('Commandes ZyBot'));
    assert.ok(!other58[0].content.react);

    // 58f : /profil dans le groupe commandes — exécution normale, pas de redirection
    const inCmd58 = await send58(makeMsg58('m58_c1', cmdGroup58, memberCmd58, '/profil'));
    assert.strictEqual(inCmd58.length, 1, '/profil dans le groupe commandes doit répondre normalement');
    assert.ok(inCmd58[0].content.text?.includes('Profil') && inCmd58[0].content.text.includes("Taverne d'Ionia"), '/profil dans le groupe commandes doit afficher le profil Taverne');
    assert.ok(!inCmd58[0].content.text.includes('déplacées'));
    assert.ok(!inCmd58[0].content.react);

    // 58g : autre groupe — silencieux
    const silent58 = await send58(makeMsg58('m58_d1', otherGroup58, memberOther58, '/profil'));
    assert.strictEqual(silent58.length, 0, 'Dans un autre groupe, /profil reste silencieux');
    assert.strictEqual(hasBeenNotifiedMoved('33600700762'), false, 'Le silence dans un autre groupe ne marque pas le membre comme prévenu');
    const silentWrap58 = await send58(makeMsg58('m58_d2', otherGroup58, memberOther58, '/wrapped'));
    assert.strictEqual(silentWrap58.length, 0, 'Dans un autre groupe, /wrapped reste silencieux');

    // 58h : membre révoqué dans la Taverne — silencieux, ni phrase ni réaction
    const revokedRun58 = await send58(makeMsg58('m58_e1', taverne58, revoked58, '/profil'));
    assert.strictEqual(revokedRun58.length, 0, 'Un membre révoqué reste silencieux');
    assert.strictEqual(hasBeenNotifiedMoved('33600700760'), false);

    // 58i : propriétaire dans la Taverne — /profil s'exécute normalement
    const owner58 = await send58(makeMsg58('m58_f1', taverne58, '33766337937@s.whatsapp.net', '/profil', { key: { fromMe: true }, pushName: 'Val' }));
    assert.strictEqual(owner58.length, 1, 'Le propriétaire garde /profil dans la Taverne');
    assert.ok(owner58[0].content.text?.includes('Profil') && !owner58[0].content.text.includes('déplacées'));
    assert.ok(!owner58[0].content.react);

    // 58j : /wrapped tapé dans la Taverne par un membre — 1re fois phrase, ensuite réaction ❌
    const wrapTaverne58 = await send58(makeMsg58('m58_g1', taverne58, memberWrap58, '/wrapped'));
    assert.strictEqual(wrapTaverne58.length, 1, 'La 1re commande /wrapped dans la Taverne doit envoyer la phrase de redirection');
    assert.ok(wrapTaverne58[0].content.text?.includes('déplacées') && wrapTaverne58[0].content.text.includes('Commandes ZyBot'));
    assert.ok(!wrapTaverne58[0].content.react);
    const wrapTaverneAgain58 = await send58(makeMsg58('m58_g2', taverne58, memberWrap58, '/wrapped'));
    assert.strictEqual(wrapTaverneAgain58.length, 1);
    assert.strictEqual(wrapTaverneAgain58[0].content.react?.text, '❌');
    assert.strictEqual(wrapTaverneAgain58[0].content.text, undefined);

    // 58k : /wrapped dans le groupe commandes — Wrapped personnel débloqué (sans preview ni date)
    const wrapCmd58 = await send58(makeMsg58('m58_h1', cmdGroup58, memberCmd58, '/wrapped'));
    assert.strictEqual(wrapCmd58.length, 1, '/wrapped dans le groupe commandes doit répondre au membre');
    assert.ok(wrapCmd58[0].content.text?.includes('Wrapped 2026') && wrapCmd58[0].content.text.includes('/wrapped/33600700761'), '/wrapped doit renvoyer le lien du Wrapped du membre');
    assert.ok(!wrapCmd58[0].content.text.includes('preview=1') && !wrapCmd58[0].content.text.includes('1er janvier'), 'Le Wrapped doit être débloqué');
    assert.ok(!wrapCmd58[0].content.react);

    // 58l : /wrapped global dans le groupe commandes — lien du Wrapped global (débloqué)
    const wrapGlobal58 = await send58(makeMsg58('m58_h2', cmdGroup58, memberCmd58, '/wrapped global'));
    assert.strictEqual(wrapGlobal58.length, 1);
    assert.ok(wrapGlobal58[0].content.text?.includes('/wrapped/global'), '/wrapped global doit renvoyer le lien du Wrapped global');
    assert.ok(!wrapGlobal58[0].content.react);
  } finally {
    unrevokeUser('33600700760');
    resetMovedCommandNotified();
    clearCommandsGroupInviteCache();
    updateCfg58((prev) => ({ ...prev, hub: prevHub58, stealth: prevStealth58 }));
  }
}
console.log('✅ Test 58 réussi : Redirection unique vers le groupe commandes puis réaction ❌ validées.');

// Test 59 : Résolution de l'auteur des rapports de modération et cible du groupe rapport
{
  const {
    getModerationReportJid,
    resolveModerator,
    buildEvidenceRequestLine,
    MODERATION_REPORT_FALLBACK_JID
  } = await import('../src/services/moderationReport.js');
  const RAPPORT_59 = '120363417208216592@g.us';

  // fromMe sans participant : le bot lui-même, jamais le JID du groupe
  const selfMod = resolveModerator({
    sock: { user: { id: '33600000000:1@s.whatsapp.net' } },
    msg: { key: { fromMe: true, remoteJid: '120363421814868699@g.us' } }
  });
  assert.strictEqual(selfMod.jid, '33600000000@s.whatsapp.net', 'fromMe sans participant doit résoudre le PN du bot');
  assert.strictEqual(selfMod.num, '33600000000');
  assert.ok(!selfMod.jid.endsWith('@g.us'), 'Ne jamais retomber sur un JID de groupe');

  // fromMe avec participant (bot dans un groupe, suffixe appareil nettoyé)
  const selfGroupMod = resolveModerator({
    sock: { user: { id: '33600000000:1@s.whatsapp.net' } },
    msg: { key: { fromMe: true, remoteJid: '120363421814868699@g.us', participant: '33687654321:12@s.whatsapp.net' } }
  });
  assert.strictEqual(selfGroupMod.jid, '33687654321@s.whatsapp.net');
  assert.strictEqual(selfGroupMod.num, '33687654321');

  // Membre/admin classique
  const memberMod = resolveModerator({
    sock: { user: { id: '33600000000:1@s.whatsapp.net' } },
    msg: { key: { fromMe: false, remoteJid: '120363421814868699@g.us', participant: '33644445555@s.whatsapp.net' } }
  });
  assert.strictEqual(memberMod.jid, '33644445555@s.whatsapp.net');
  assert.strictEqual(memberMod.num, '33644445555');

  // fromMe sans user ni participant : chaîne vide, jamais le groupe
  const unknownMod = resolveModerator({
    sock: {},
    msg: { key: { fromMe: true, remoteJid: '120363421814868699@g.us' } }
  });
  assert.strictEqual(unknownMod.jid, '');
  assert.strictEqual(unknownMod.num, '');

  // Ligne de demande de preuves
  const evidenceLine = buildEvidenceRequestLine('33687654321');
  assert.ok(evidenceLine.includes('@33687654321') && evidenceLine.includes('/export') && evidenceLine.includes('Preuves'));

  // Résolution de la cible : fallback dur, puis alias, puis hub
  const prevHubRapport59 = getConfig().hub?.rapport;
  const prevAliasRapport59 = getConfig().groupAliases?.rapport;
  try {
    updateConfig((prev) => {
      const next = { ...prev, groupAliases: { ...(prev.groupAliases || {}) }, hub: { ...(prev.hub || {}) } };
      delete next.hub.rapport;
      delete next.groupAliases.rapport;
      return next;
    });
    assert.strictEqual(getModerationReportJid(), MODERATION_REPORT_FALLBACK_JID, 'Sans alias, le groupe rapport par défaut doit être utilisé');
    assert.strictEqual(MODERATION_REPORT_FALLBACK_JID, RAPPORT_59);

    updateConfig((prev) => ({ ...prev, groupAliases: { ...(prev.groupAliases || {}), rapport: '120363111111111111@g.us' } }));
    assert.strictEqual(getModerationReportJid(), '120363111111111111@g.us', 'groupAliases.rapport doit être prioritaire sur le fallback');

    updateConfig((prev) => ({ ...prev, hub: { ...(prev.hub || {}), rapport: '120363222222222222@g.us' } }));
    assert.strictEqual(getModerationReportJid(), '120363222222222222@g.us', 'hub.rapport doit être prioritaire sur groupAliases.rapport');
  } finally {
    updateConfig((prev) => {
      const next = { ...prev, groupAliases: { ...(prev.groupAliases || {}) }, hub: { ...(prev.hub || {}) } };
      if (prevAliasRapport59 === undefined) delete next.groupAliases.rapport;
      else next.groupAliases.rapport = prevAliasRapport59;
      if (prevHubRapport59 === undefined) delete next.hub.rapport;
      else next.hub.rapport = prevHubRapport59;
      return next;
    });
  }
}
console.log('✅ Test 59 réussi : résolution des rapports de modération (modérateur, preuves, cible rapport) validée.');

console.log('\n🎉 Tous les tests unitaires sont passés avec succès !');
