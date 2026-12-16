import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getGlobalWrapped } from './wrappedStore.js';

function escapeDrawtext(str) {
  return String(str || '')
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, '’')
    .replace(/%/g, '\\%')
    .replace(/\n/g, ' ');
}

function findFontFile() {
  const candidates = [
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
    '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
    '/System/Library/Fonts/Helvetica.ttc'
  ];
  for (const f of candidates) {
    if (fs.existsSync(f)) return f;
  }
  return null;
}

/**
 * Génère une vidéo MP4 verticale (720x1280, 18s) du Wrapped Global de la Taverne via FFmpeg.
 * @returns {Promise<Buffer>}
 */
export async function generateGlobalWrappedVideo() {
  const g = getGlobalWrapped();
  const outPath = path.join(os.tmpdir(), `zybot_wrapped_${Date.now()}_${Math.floor(Math.random() * 10000)}.mp4`);
  const font = findFontFile();
  const fontOpt = font ? `:fontfile=${escapeDrawtext(font)}` : '';

  const t1 = g.topTalkers?.[0] ? `1. ${g.topTalkers[0].name} (${g.topTalkers[0].count})` : 'Aucun message';
  const t2 = g.topTalkers?.[1] ? `2. ${g.topTalkers[1].name} (${g.topTalkers[1].count})` : '';
  const t3 = g.topTalkers?.[2] ? `3. ${g.topTalkers[2].name} (${g.topTalkers[2].count})` : '';

  const nightOwl = g.trophies?.nightOwl ? `Oiseau de nuit: ${g.trophies.nightOwl.name} (${g.trophies.nightOwl.value})` : 'Oiseau de nuit: --';
  const vocalKing = g.trophies?.vocalKing ? `Roi du vocal: ${g.trophies.vocalKing.name} (${g.trophies.vocalKing.value})` : 'Roi du vocal: --';
  const streakKing = g.trophies?.longestStreak ? `Meilleur streak: ${g.trophies.longestStreak.name} (${g.trophies.longestStreak.value}j)` : 'Meilleur streak: --';

  const reviver = g.trophies?.reviver ? `Reveilleur: ${g.trophies.reviver.name} (${g.trophies.reviver.value}x)` : 'Reveilleur: --';
  const deleter = g.trophies?.deleter ? `Effaceur: ${g.trophies.deleter.name} (${g.trophies.deleter.value})` : 'Effaceur: --';
  const topWord = g.topWords?.[0] ? `Mot culte: ${g.topWords[0].word} (${g.topWords[0].count}x)` : 'Mot culte: --';

  const slides = [
    { bg: '#0c0d10', title: 'TAVERNE D IONIA', sub: 'WRAPPED 2026', line1: 'Une annee en chiffres', line2: 'Pret pour le bilan ?' },
    { bg: '#13151a', title: `${g.totalMessages} MESSAGES`, sub: `Heure de pointe : ${g.peakHour}h`, line1: `${g.totalVocals} vocaux (${g.totalVocalMinutes} min)`, line2: `${g.totalStickers} stickers · ${g.totalMedia} medias` },
    { bg: '#17120e', title: 'PODIUM BAVARDS', sub: t1, line1: t2 || ' ', line2: t3 || ' ' },
    { bg: '#0f1715', title: 'TROPHEES', sub: nightOwl, line1: vocalKing, line2: streakKing },
    { bg: '#16111a', title: 'INSOLITE', sub: reviver, line1: deleter, line2: topWord },
    { bg: '#0c0d10', title: 'TON WRAPPED PERSO', sub: 'Tape /wrapped dans le chat', line1: 'Decouvre tes stats', line2: 'Bonne annee 2027 !' }
  ];

  const filterParts = [];
  const concatInputs = [];
  slides.forEach((s, idx) => {
    const label = `v${idx}`;
    const draw = [
      `color=c=${s.bg}:s=720x1280:d=3:r=25`,
      `drawtext=text='${escapeDrawtext(s.title)}'${fontOpt}:fontcolor=#e87b35:fontsize=46:x=(w-text_w)/2:y=420`,
      `drawtext=text='${escapeDrawtext(s.sub)}'${fontOpt}:fontcolor=#eef0f5:fontsize=30:x=(w-text_w)/2:y=530`,
      `drawtext=text='${escapeDrawtext(s.line1)}'${fontOpt}:fontcolor=#a0a7b8:fontsize=26:x=(w-text_w)/2:y=610`,
      `drawtext=text='${escapeDrawtext(s.line2)}'${fontOpt}:fontcolor=#a0a7b8:fontsize=26:x=(w-text_w)/2:y=670`,
      `fade=t=in:st=0:d=0.25,fade=t=out:st=2.75:d=0.25[${label}]`
    ].join(',');
    filterParts.push(draw);
    concatInputs.push(`[${label}]`);
  });

  const filterComplex = `${filterParts.join(';')};${concatInputs.join('')}concat=n=${slides.length}:v=1:a=0[outv]`;

  await new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', [
      '-filter_complex', filterComplex,
      '-map', '[outv]',
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-preset', 'ultrafast',
      '-movflags', '+faststart',
      '-y', outPath
    ]);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('close', (code) => {
      if (code === 0 && fs.existsSync(outPath)) resolve();
      else reject(new Error(`FFmpeg wrapped video failed (${code}): ${stderr.slice(-200)}`));
    });
    proc.on('error', reject);
  });

  try {
    return fs.readFileSync(outPath);
  } finally {
    try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch {}
  }
}
