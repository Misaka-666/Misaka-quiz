import { Question, QuizBank } from '../domain/Models';

export class PendingNoteEntry {
  bankId: string;
  questionId: string;
  addedAt: number;

  constructor(bankId: string, questionId: string, addedAt: number) {
    this.bankId = bankId;
    this.questionId = questionId;
    this.addedAt = addedAt;
  }
}

export function parsePendingNote(raw: Object): PendingNoteEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return null; }
  const row = raw as Record<string, Object>;
  const bank = row['bankId'];
  const question = row['questionId'];
  const time = row['addedAt'];
  if (typeof bank !== 'string' || !bank.trim() || typeof question !== 'string' || !question.trim() ||
    typeof time !== 'number' || !Number.isSafeInteger(time) || time < 0) { return null; }
  return new PendingNoteEntry(bank, question, time);
}

export function noteKey(note: PendingNoteEntry): string {
  return encodeURIComponent(note.bankId) + ':' + encodeURIComponent(note.questionId);
}

export class NoteRow {
  entry: PendingNoteEntry;
  bankName: string;
  question: Question;
  bankPosition: number;
  constructor(entry: PendingNoteEntry, bankName: string, question: Question, bankPosition: number) {
    this.entry = entry;
    this.bankName = bankName;
    this.question = question;
    this.bankPosition = bankPosition;
  }

  title(): string {
    return `${this.question.number.trim() || this.bankPosition}. ${this.question.question || '（无题干）'}`;
  }
}

// 只索引有待办的题库。按原题顺序读取选项，不依赖练习会话。
export function noteRows(notes: PendingNoteEntry[], banks: QuizBank[]): NoteRow[] {
  const wanted = new Map<string, Map<string, PendingNoteEntry>>();
  for (const entry of notes) {
    let group = wanted.get(entry.bankId);
    if (!group) {
      group = new Map<string, PendingNoteEntry>();
      wanted.set(entry.bankId, group);
    }
    const old = group.get(entry.questionId);
    if (!old || old.addedAt > entry.addedAt) { group.set(entry.questionId, entry); }
  }
  const rows: NoteRow[] = [];
  for (const bank of banks) {
    const group = wanted.get(bank.id);
    if (!group) { continue; }
    for (let i = 0; i < bank.questions.length; i++) {
      const q = bank.questions[i];
      const entry = group.get(q.id);
      if (entry) {
        rows.push(new NoteRow(entry, bank.name, q, i + 1));
        group.delete(q.id);
        if (!group.size) { break; }
      }
    }
  }
  return rows.sort((a: NoteRow, b: NoteRow): number =>
    a.entry.addedAt - b.entry.addedAt || noteKey(a.entry).localeCompare(noteKey(b.entry)));
}

export function readPendingNotes(raw: Object[], banks: QuizBank[]): PendingNoteEntry[] {
  const notes: PendingNoteEntry[] = [];
  for (const item of raw) {
    const entry = parsePendingNote(item);
    if (entry) { notes.push(entry); }
  }
  return noteRows(notes, banks).map((row: NoteRow): PendingNoteEntry => row.entry);
}
