import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const NOTES_FILE = path.resolve(__dirname, '../../member_notes.json');

// { [cleanNumber]: [{ id, text, author, createdAt }] }
let notesMap = {};

function cleanNum(val) {
  return String(val || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
}

export function loadMemberNotes() {
  try {
    if (fs.existsSync(NOTES_FILE)) {
      const raw = fs.readFileSync(NOTES_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') notesMap = parsed;
    }
  } catch (err) {
    console.error('[MemberNotes] Erreur chargement member_notes.json:', err.message);
  }
}

export function saveMemberNotes() {
  try {
    fs.writeFileSync(NOTES_FILE, JSON.stringify(notesMap, null, 2), 'utf-8');
  } catch (err) {
    console.error('[MemberNotes] Erreur sauvegarde member_notes.json:', err.message);
  }
}

loadMemberNotes();

export function getMemberNotes(target) {
  const num = cleanNum(target);
  if (!num) return [];
  return Array.isArray(notesMap[num]) ? [...notesMap[num]].sort((a, b) => b.createdAt - a.createdAt) : [];
}

export function addMemberNote(target, text, author = 'Admin') {
  const num = cleanNum(target);
  const cleanText = String(text || '').trim();
  if (!num || !cleanText) return null;
  if (!Array.isArray(notesMap[num])) notesMap[num] = [];
  const note = {
    id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    text: cleanText,
    author: author || 'Admin',
    createdAt: Date.now()
  };
  notesMap[num].push(note);
  saveMemberNotes();
  return note;
}

export function deleteMemberNote(target, noteId) {
  const num = cleanNum(target);
  if (!num || !Array.isArray(notesMap[num])) return false;
  const before = notesMap[num].length;
  notesMap[num] = notesMap[num].filter((n) => n.id !== noteId);
  if (notesMap[num].length !== before) {
    if (notesMap[num].length === 0) delete notesMap[num];
    saveMemberNotes();
    return true;
  }
  return false;
}
