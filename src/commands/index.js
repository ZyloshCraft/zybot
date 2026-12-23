import botCmd from './bot.js';
import helpCmd from './help.js';
import persopingCmd from './persoping.js';
import programCmd from './program.js';
import alertCmd from './alert.js';
import translateCmd from './translate.js';
import clearCmd from './clear.js';
import vvCmd from './vv.js';
import rebootCmd from './reboot.js';
import editCmd from './edit.js';
import calcCmd from './calc.js';
import meteoCmd from './meteo.js';
import idCmd from './id.js';
import groupeCmd from './groupe.js';
import aliasCmd from './alias.js';
import tempCmd from './temp.js';
import recapCmd from './recap.js';
import updateCmd from './update.js';
import dndCmd from './dnd.js';
import whoisCmd from './whois.js';
import statutCmd from './statut.js';
import exportCmd from './export.js';
import stickerCmd from './sticker.js';
import dlCmd from './dl.js';
import texteCmd from './texte.js';
import resumeCmd from './resume.js';
import warnCmd from './warn.js';
import antinsfwCmd from './antinsfw.js';
import musicCmd from './music.js';
import toimgCmd from './toimg.js';
import pfpCmd from './pfp.js';
import topCmd from './top.js';
import trustCmd from './trust.js';
import gwCmd from './gw.js';
import brefCmd from './bref.js';
import lockCmd from './lock.js';
import askCmd from './ask.js';
import macroCmd from './macro.js';
import reportCmd from './report.js';
import profilCmd from './profil.js';
import banCmd from './ban.js';
import unbanCmd from './unban.js';
import muteCmd from './mute.js';
import dossierCmd from './dossier.js';
import piCmd from './pi.js';
import wrappedCmd from './wrapped.js';
import toggleCmd from './toggle.js';
import cmdgroupCmd from './cmdgroup.js';

const commands = new Map();

function registerCommand(cmd) {
  commands.set(cmd.name.toLowerCase(), cmd);
  if (cmd.aliases && Array.isArray(cmd.aliases)) {
    for (const alias of cmd.aliases) {
      commands.set(alias.toLowerCase(), cmd);
    }
  }
}

registerCommand(botCmd);
registerCommand(helpCmd);
registerCommand(persopingCmd);
registerCommand(programCmd);
registerCommand(alertCmd);
registerCommand(translateCmd);
registerCommand(clearCmd);
registerCommand(vvCmd);
registerCommand(rebootCmd);
registerCommand(editCmd);
registerCommand(calcCmd);
registerCommand(meteoCmd);
registerCommand(idCmd);
registerCommand(groupeCmd);
registerCommand(aliasCmd);
registerCommand(tempCmd);
registerCommand(recapCmd);
registerCommand(updateCmd);
registerCommand(dndCmd);
registerCommand(whoisCmd);
registerCommand(statutCmd);
registerCommand(exportCmd);
registerCommand(stickerCmd);
registerCommand(dlCmd);
registerCommand(texteCmd);
registerCommand(resumeCmd);
registerCommand(warnCmd);
registerCommand(antinsfwCmd);
registerCommand(musicCmd);
registerCommand(toimgCmd);
registerCommand(pfpCmd);
registerCommand(topCmd);
registerCommand(trustCmd);
registerCommand(gwCmd);
registerCommand(brefCmd);
registerCommand(lockCmd);
registerCommand(askCmd);
registerCommand(macroCmd);
registerCommand(reportCmd);
registerCommand(profilCmd);
registerCommand(banCmd);
registerCommand(unbanCmd);
registerCommand(muteCmd);
registerCommand(dossierCmd);
registerCommand(piCmd);
registerCommand(wrappedCmd);
registerCommand(toggleCmd);
registerCommand(cmdgroupCmd);

export function getCommand(name) {
  if (!name) return undefined;
  return commands.get(name.toLowerCase());
}

export function getAllCommands() {
  const unique = new Set(commands.values());
  return Array.from(unique);
}
