import { getConfig } from '../config.js';

/**
 * Vérifie si le mode "Ne Pas Déranger" (DND) est actuellement actif.
 * Horaires par défaut : 23h00 à 06h00.
 * @param {Date} [checkDate=new Date()]
 * @returns {boolean}
 */
export function isDndActive(checkDate = new Date()) {
  const config = getConfig();
  const dnd = config.dnd;
  if (!dnd || dnd.enabled === false) return false;

  const now = checkDate;

  // 1. DND temporaire jusqu'à une heure précise (/dnd 2h)
  if (dnd.until && typeof dnd.until === 'number') {
    if (now.getTime() < dnd.until) return true;
  }

  // 2. Plage horaire récurrente (défaut : 23:00 à 06:00)
  const startStr = dnd.start || '23:00';
  const endStr = dnd.end || '06:00';

  const [startHour, startMin] = startStr.split(':').map((n) => parseInt(n, 10));
  const [endHour, endMin] = endStr.split(':').map((n) => parseInt(n, 10));

  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const startMinutes = (startHour || 0) * 60 + (startMin || 0);
  const endMinutes = (endHour || 0) * 60 + (endMin || 0);

  if (startMinutes > endMinutes) {
    return currentMinutes >= startMinutes || currentMinutes < endMinutes;
  }
  return currentMinutes >= startMinutes && currentMinutes < endMinutes;
}
