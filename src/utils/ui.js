/**
 * Direction Artistique unifiée ZyBot — Option 1 (Tactique / Minimaliste)
 * Sobre, lisible, sans séparateurs lourds ni surcharge d'emojis.
 */

export function formatShort(title, summary = '', details = []) {
  const header = summary ? `*${title}* — ${summary}` : `*${title}*`;
  const lines = [header];
  const detailList = Array.isArray(details) ? details : [details];
  for (const d of detailList) {
    if (d !== undefined && d !== null && String(d).trim() !== '') {
      lines.push(String(d).trim());
    }
  }
  return lines.join('\n');
}

export function formatLong({ title, subtitle = '', sections = [], footer = '' }) {
  const blocks = [];
  const head = [`*${title}*`];
  if (subtitle) head.push(`_${subtitle}_`);
  blocks.push(head.join('\n'));

  for (const sec of sections) {
    if (!sec || !Array.isArray(sec.items) || sec.items.length === 0) continue;
    const secLines = [];
    if (sec.heading) secLines.push(`*${sec.heading}*`);
    for (const item of sec.items) {
      if (item !== undefined && item !== null && String(item).trim() !== '') {
        const str = String(item).trim();
        secLines.push(str.startsWith('•') ? str : `• ${str}`);
      }
    }
    if (secLines.length > 0) {
      blocks.push(secLines.join('\n'));
    }
  }

  if (footer) {
    blocks.push(`_${footer}_`);
  }

  return blocks.join('\n\n');
}

export function formatProgress(title, percent, stage = '') {
  const clamped = Math.min(100, Math.max(0, Math.round(percent)));
  const filled = Math.min(10, Math.max(0, Math.round((clamped / 100) * 10)));
  const bar = '█'.repeat(filled) + '░'.repeat(10 - filled);
  const stagePart = stage ? ` _${stage}_` : '';
  return `*${title}* · \`${clamped}%\`\n[${bar}]${stagePart}`;
}

export function formatError(context, message) {
  return `*Erreur · ${context}* — ${message}`;
}

export function formatUsage(command, usage) {
  return `*Usage* — \`${command}\`\n${usage}`;
}
