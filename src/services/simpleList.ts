import { ParsedImportRow } from '../types';

/**
 * A list typed or pasted by hand: one entry per line, "word = meaning" with whatever separator came naturally.
 * Returns nothing when the text does not look like such a list (a real CSV with headers, free prose).
 */
export function parseSimpleList(text: string): ParsedImportRow[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length || /^(term|word|parola|search ?text|translation|traduzione)\b/i.test(lines[0])) return [];
  const rows: ParsedImportRow[] = [];
  lines.forEach((line) => {
    const m = line.match(/^(.+?)\s*(?:\t|=|;|:|\s[-–—]\s|,)\s*(.+)$/);
    if (!m) return;
    const term = m[1].replace(/^["“]|["”]$/g, '').trim();
    const translation = m[2].replace(/^["“]|["”]$/g, '').trim();
    if (!term || !translation || term.split(/\s+/).length > 6) return;
    rows.push({ term, translation, sourceLang: 'en', targetLang: 'it', synonyms: [], exampleSource: '', exampleTranslation: '', selected: true });
  });
  // Mostly unparsable lines mean this is not a list: let the other readers have it.
  return rows.length >= Math.max(1, Math.ceil(lines.length * 0.6)) ? rows : [];
}
