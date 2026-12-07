import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { getConfig } from '../config.js';
import { generateWithGemini, generateMultimodalWithGemini } from './geminiService.js';
import { recordApiUsage } from './apiUsageStore.js';

/**
 * Convertit un buffer audio WhatsApp (OGG Opus) en WAV 16kHz mono
 * @param {Buffer} audioBuffer
 * @returns {Promise<string>} Chemin du fichier WAV généré
 */
export async function convertOggToWav(audioBuffer) {
  const tempDir = os.tmpdir();
  const inputPath = path.join(tempDir, `voice_${Date.now()}_in.ogg`);
  const outputPath = path.join(tempDir, `voice_${Date.now()}_out.wav`);

  fs.writeFileSync(inputPath, audioBuffer);

  return new Promise((resolve, reject) => {
    const args = [
      '-i', inputPath,
      '-af', 'highpass=f=80,dynaudnorm=f=150:g=15',
      '-ar', '16000',
      '-ac', '1',
      '-c:a', 'pcm_s16le',
      '-y', outputPath
    ];

    const proc = spawn('ffmpeg', args);

    proc.on('close', (code) => {
      try {
        if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath);
      } catch {}

      if (code === 0 && fs.existsSync(outputPath)) {
        resolve(outputPath);
      } else {
        reject(new Error(`FFmpeg audio conversion failed with code ${code}`));
      }
    });

    proc.on('error', (err) => {
      try {
        if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath);
      } catch {}
      reject(err);
    });
  });
}

/**
 * Récupère les clés API configurées (depuis config.json ou les fichiers .env possibles)
 */
export function getSpeechKeys() {
  const possiblePaths = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(os.homedir(), '.env'),
    path.resolve(os.homedir(), 'zybot/.env')
  ];

  for (const p of possiblePaths) {
    try {
      if (fs.existsSync(p)) {
        const raw = fs.readFileSync(p, 'utf-8');
        for (const line of raw.split('\n')) {
          const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
          if (m) {
            const k = m[1];
            const v = (m[2] || '').trim().replace(/^['"]|['"]$/g, '');
            if (v && !process.env[k]) {
              process.env[k] = v;
            }
          }
        }
      }
    } catch {}
  }

  const config = getConfig();
  return {
    groqKey: config.speech?.groqApiKey || process.env.GROQ_API_KEY,
    geminiKey: config.speech?.geminiApiKey || process.env.GEMINI_API_KEY
  };
}

const WHISPER_HALLUCINATION_PATTERNS = [
  /^sous-?titr(e|age)/i,
  /^merci d['’]avoir regard[ée]/i,
  /^amara\.org/i
];

export function cleanWhisperArtifacts(text) {
  const cleaned = String(text || '').trim();
  if (!cleaned) return '';
  if (WHISPER_HALLUCINATION_PATTERNS.some((re) => re.test(cleaned)) && cleaned.split(/\s+/).length <= 8) {
    return '';
  }
  return cleaned;
}

export function isSuspiciouslyShort(text, durationSec) {
  const cleaned = cleanWhisperArtifacts(text);
  if (!cleaned) return true;
  if (!durationSec || durationSec < 8) return false;
  const words = cleaned.split(/\s+/).filter(Boolean).length;
  const minExpectedWords = Math.min(12, Math.max(4, Math.floor(durationSec / 4)));
  return words < minExpectedWords;
}

async function callGroqWhisper({ audioData, groqKey, model, language = 'fr' }) {
  const formData = new FormData();
  const blob = new Blob([audioData], { type: 'audio/wav' });
  formData.append('file', blob, 'audio.wav');
  formData.append('model', model);
  if (language) formData.append('language', language);
  formData.append('temperature', '0');
  formData.append('response_format', 'verbose_json');
  formData.append(
    'prompt',
    'Transcription fidèle et complète d’une note vocale WhatsApp en français, langage familier, abréviations et ponctuation naturelle compris.'
  );

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${groqKey}` },
    body: formData,
    signal: AbortSignal.timeout(25000)
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`Groq HTTP ${res.status}: ${errBody.slice(0, 120)}`);
  }

  const data = await res.json();
  return {
    text: cleanWhisperArtifacts(data.text),
    duration: typeof data.duration === 'number' ? data.duration : 0
  };
}

/**
 * Transcrit un fichier audio WAV en texte
 * @param {string} wavPath - Chemin vers le fichier WAV
 * @returns {Promise<string>}
 */
export async function transcribeAudioFile(wavPath) {
  const { groqKey, geminiKey } = getSpeechKeys();
  const audioData = fs.readFileSync(wavPath);
  // WAV 16kHz 16-bit mono = 32 000 octets/seconde (en-tête 44 octets)
  const wavDurationSec = Math.max(0, (audioData.length - 44) / 32000);
  let bestCandidate = '';
  let lastErrorMsg = '';

  // 1. Transcription rapide via Groq Whisper (temperature=0 + verbose_json + contrôle de complétude)
  if (groqKey) {
    try {
      const primary = await callGroqWhisper({ audioData, groqKey, model: 'whisper-large-v3', language: 'fr' });
      const durationSec = primary.duration || wavDurationSec;
      recordApiUsage({ provider: 'groq', model: 'whisper-large-v3', ok: true, audioSeconds: durationSec });
      bestCandidate = primary.text;

      if (bestCandidate && !isSuspiciouslyShort(bestCandidate, durationSec)) {
        return bestCandidate;
      }

      // Si résultat trop court pour la durée (ex: 3 mots pour 30s), retenter sans forcer la langue avec turbo
      console.warn(`[Transcriber] Résultat Whisper suspect (${bestCandidate.split(/\s+/).filter(Boolean).length} mots pour ${durationSec.toFixed(1)}s), tentative de secours...`);
      try {
        const retry = await callGroqWhisper({ audioData, groqKey, model: 'whisper-large-v3-turbo', language: null });
        if (retry.text.length > bestCandidate.length) {
          bestCandidate = retry.text;
        }
        if (bestCandidate && !isSuspiciouslyShort(bestCandidate, durationSec)) {
          return bestCandidate;
        }
      } catch (retryErr) {
        console.warn('[Transcriber] Échec retry Groq turbo:', retryErr.message);
      }
    } catch (err) {
      lastErrorMsg = err.message;
      recordApiUsage({ provider: 'groq', model: 'whisper-large-v3', ok: false, audioSeconds: wavDurationSec, error: err.message });
      console.warn('[Transcriber] Échec Groq Whisper:', err.message);
    }
  }

  // 2. Transcription via Gemini API (écoute intégrale de bout en bout, immunisée contre l'arrêt précoce)
  if (geminiKey) {
    try {
      const audioBase64 = audioData.toString('base64');
      const { text } = await generateMultimodalWithGemini({
        parts: [
          {
            text: 'Transcris fidèlement et intégralement tout cet enregistrement audio du début à la fin (en français ou dans la langue parlée). Ne résume pas, ne coupe rien, et ne rajoute aucun commentaire ni préambule.'
          },
          {
            inlineData: {
              mimeType: 'audio/wav',
              data: audioBase64
            }
          }
        ],
        maxTokens: 2048,
        temperature: 0,
        geminiKey,
        requireAudio: true
      });
      const geminiClean = (text || '').trim();
      if (geminiClean && geminiClean.length >= bestCandidate.length) {
        return geminiClean;
      }
    } catch (err) {
      lastErrorMsg = err.message;
      console.warn('[Transcriber] Échec transcription Gemini:', err.message);
    }
  }

  if (bestCandidate) {
    return bestCandidate;
  }

  if (groqKey || geminiKey) {
    throw new Error(`Impossible de transcrire ce vocal pour le moment (${lastErrorMsg || 'service IA temporairement indisponible'}). Réessayez dans un instant.`);
  }

  // 3. Fallback sans clé
  throw new Error(
    'Pour activer la transcription vocale instantanée, ajoutez votre clé gratuite Groq (Whisper) ou Gemini dans config.json ("speech": { "groqApiKey": "..." }).'
  );
}

/**
 * Résume un message ou un texte vocal en 1 à 2 phrases directes et naturelles
 * @param {string} text - Contenu à résumer
 * @returns {Promise<string>}
 */
export async function summarizeBriefly(text) {
  if (!text || typeof text !== 'string' || text.trim().length === 0) {
    throw new Error('Aucun texte à résumer.');
  }

  const cleanText = text.trim();
  if (cleanText.length < 25) {
    return cleanText;
  }

  const { groqKey, geminiKey } = getSpeechKeys();
  const prompt = `Voici un message (ou la transcription d'une note vocale) reçu sur WhatsApp :\n"""\n${cleanText}\n"""\n\nRésume en 1 à 2 phrases directes et naturelles en français ce que la personne veut, demande ou dit d'important. Reste très concis, sans fioritures ni formule de politesse.`;

  // 1. Tenter Groq (ultra-rapide, ~0.2s)
  if (groqKey) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${groqKey}`
        },
        body: JSON.stringify({
          model: 'llama-3.3-70b-versatile',
          messages: [{ role: 'user', content: prompt }],
          max_tokens: 180,
          temperature: 0.3
        })
      });

      if (res.ok) {
        const data = await res.json();
        const content = data.choices?.[0]?.message?.content?.trim();
        if (content) return content;
      }
    } catch {}
  }

  // 2. Tenter Gemini
  if (geminiKey) {
    try {
      const { text: content } = await generateWithGemini({
        prompt,
        maxTokens: 180,
        temperature: 0.3,
        geminiKey
      });
      if (content) return content;
    } catch {}
  }

  throw new Error('Pour utiliser /bref, ajoutez une clé gratuite Groq ou Gemini dans config.json ("speech": { "groqApiKey": "..." ou "geminiApiKey": "..." }).');
}
