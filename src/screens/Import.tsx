import React, { useState } from 'react';
import { ArrowLeft, Check, Upload } from 'lucide-react';
import { Mascot } from '../mascot/Mascot';
import { VocabItem, ParsedImportRow } from '../types';
import { parseCsvContent, parseExcelFile } from '../services/parsers';
import { parseUnstructuredImport } from '../services/gemini';

interface ImportProps {
  existingVocabItems: VocabItem[];
  onBulkImport: (newItems: VocabItem[]) => void;
  onNavigateToHome: () => void;
}

/**
 * A list typed or pasted by hand: one entry per line, "word = meaning" with whatever separator came naturally.
 * Returns nothing when the text does not look like such a list (a real CSV with headers, free prose).
 */
function parseSimpleList(text: string): ParsedImportRow[] {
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

export const Import: React.FC<ImportProps> = ({
  existingVocabItems,
  onBulkImport,
  onNavigateToHome,
}) => {
  const [isParsing, setIsParsing] = useState(false);
  const [parsedRows, setParsedRows] = useState<ParsedImportRow[]>([]);
  const [rawText, setRawText] = useState('');
  const [importSource, setImportSource] = useState<'file' | 'text'>('text');
  const [successCount, setSuccessCount] = useState<number | null>(null);
  const [readError, setReadError] = useState('');

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsParsing(true);
    setSuccessCount(null);
    setReadError('');

    try {
      const fileName = file.name.toLowerCase();
      if (fileName.endsWith('.csv') || fileName.endsWith('.txt')) {
        const text = await file.text();
        const rows = parseCsvContent(text);
        setParsedRows(rows);
      } else if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls')) {
        const buffer = await file.arrayBuffer();
        const rows = parseExcelFile(buffer);
        setParsedRows(rows);
      } else {
        // Fallback or PDF via Gemini parsing
        const text = await file.text();
        const items = await parseUnstructuredImport(text);
        const rows: ParsedImportRow[] = items.map((i: any) => ({
          term: i.term || '',
          translation: i.translation || '',
          sourceLang: i.sourceLang || 'en',
          targetLang: i.targetLang || 'it',
          synonyms: i.synonyms || [],
          exampleSource: i.exampleSource || '',
          exampleTranslation: i.exampleTranslation || '',
          selected: true,
        }));
        setParsedRows(rows);
      }
    } catch (err) {
      console.error(err);
      setReadError('Non sono riuscito a leggere questo file. Prova con un CSV, un Excel o un file di testo.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleTextParse = async () => {
    if (!rawText.trim() || isParsing) return;
    setIsParsing(true);
    setSuccessCount(null);
    setReadError('');

    try {
      // A hand-written list first, then a real CSV, then the AI reader for free text.
      let rows = parseSimpleList(rawText);
      if (rows.length === 0) rows = parseCsvContent(rawText);
      if (rows.length === 0) {
        // Fallback to Gemini AI text parser
        const items = await parseUnstructuredImport(rawText);
        rows = items.map((i: any) => ({
          term: i.term || '',
          translation: i.translation || '',
          sourceLang: i.sourceLang || 'en',
          targetLang: i.targetLang || 'it',
          synonyms: i.synonyms || [],
          exampleSource: i.exampleSource || '',
          exampleTranslation: i.exampleTranslation || '',
          selected: true,
        }));
      }
      setParsedRows(rows);
      if (!rows.length) setReadError('Non ho trovato parole in questo testo. Prova a scriverne una per riga con il significato accanto.');
    } catch (e) {
      console.error(e);
      setReadError('Non sono riuscito a leggere il testo. Controlla la connessione e riprova.');
    } finally {
      setIsParsing(false);
    }
  };

  const toggleSelectAll = (select: boolean) => {
    setParsedRows((prev) => prev.map((r) => ({ ...r, selected: select })));
  };

  const handleConfirmImport = () => {
    const selected = parsedRows.filter((r) => r.selected && r.term.trim() && r.translation.trim());
    if (selected.length === 0) return;

    const existingMap = new Map<string, VocabItem>();
    existingVocabItems.forEach((item) => {
      const key = `${item.term.trim().toLowerCase()}_${item.sourceLang}`;
      existingMap.set(key, item);
    });

    const itemsToSave: VocabItem[] = [];

    selected.forEach((row) => {
      const key = `${row.term.trim().toLowerCase()}_${row.sourceLang}`;
      const existing = existingMap.get(key);

      if (existing) {
        // Merge without resetting box level or review date
        const updatedSynonyms = Array.from(new Set([...existing.synonyms, ...row.synonyms]));
        itemsToSave.push({
          ...existing,
          synonyms: updatedSynonyms,
          exampleSource: existing.exampleSource || row.exampleSource,
          exampleTranslation: existing.exampleTranslation || row.exampleTranslation,
        });
      } else {
        // Create new VocabItem in Box 1
        itemsToSave.push({
          id: `imported_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          term: row.term.trim(),
          translation: row.translation.trim(),
          sourceLang: row.sourceLang,
          targetLang: row.targetLang,
          synonyms: row.synonyms,
          exampleSource: row.exampleSource,
          exampleTranslation: row.exampleTranslation,
          origin: 'import',
          originDetail: 'File importato',
          createdAt: Date.now(),
          lastReviewedAt: null,
          box: 1,
          nextReviewAt: Date.now(),
          correctStreak: 0,
          wrongCount: 0,
        });
      }
    });

    onBulkImport(itemsToSave);
    setSuccessCount(itemsToSave.length);
    setParsedRows([]);
  };

  const selectedCount = parsedRows.filter((r) => r.selected && r.term.trim() && r.translation.trim()).length;
  const known = new Set(existingVocabItems.map((item) => `${item.term.trim().toLowerCase()}_${item.sourceLang}`));

  if (successCount !== null) {
    return (
      <div className="max-w-xl mx-auto pb-28 animate-screen">
        <header className="bg-tela text-[#1c2740] rounded-b-[28px] px-5 pb-6 pt-[max(env(safe-area-inset-top),1.25rem)] text-center">
          <Mascot pose="happy" size={150} variant="blend" mood="cheer" className="mx-auto" />
          <h1 className="text-[2rem] leading-tight font-bold mt-1">
            {successCount} {successCount === 1 ? 'parola' : 'parole'} nella tana
          </h1>
          <p className="opacity-75 mt-1">Le trovi nel Ripasso, pronte per la prima volta.</p>
        </header>
        <div className="px-5 mt-6 space-y-2.5">
          <button type="button" onClick={onNavigateToHome} className="btn-zucca w-full text-base">
            Torna a Oggi
          </button>
          <button type="button" onClick={() => setSuccessCount(null)} className="btn-secondary w-full text-base">
            Aggiungine altre
          </button>
        </div>
      </div>
    );
  }

  if (parsedRows.length > 0) {
    return (
      <div className="max-w-xl mx-auto px-5 pt-[max(env(safe-area-inset-top),1rem)] pb-44">
        <button type="button" onClick={() => setParsedRows([])} className="h-10 -ml-2 px-2 rounded-full flex items-center gap-1.5 text-sm font-bold text-muted cursor-pointer">
          <ArrowLeft className="w-5 h-5" />
          Indietro
        </button>
        <h1 className="text-2xl font-bold mt-1">Controlla le parole</h1>
        <p className="text-muted mt-1">Ho letto {parsedRows.length} {parsedRows.length === 1 ? 'voce' : 'voci'}. Correggi quello che non torna e togli il segno a quelle che non vuoi.</p>
        <div className="flex gap-2 mt-4">
          <button type="button" onClick={() => toggleSelectAll(true)} className="h-10 px-4 rounded-full border-[1.5px] border-edge bg-surface text-sm font-bold cursor-pointer">
            Tutte
          </button>
          <button type="button" onClick={() => toggleSelectAll(false)} className="h-10 px-4 rounded-full border-[1.5px] border-edge bg-surface text-sm font-bold cursor-pointer">
            Nessuna
          </button>
        </div>
        <ul className="mt-3 space-y-2.5">
          {parsedRows.map((row, idx) => {
            const update = (patch: Partial<ParsedImportRow>) => setParsedRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
            const already = known.has(`${row.term.trim().toLowerCase()}_${row.sourceLang}`);
            return (
              <li key={idx} className={`bg-surface rounded-2xl border-[1.5px] p-3 flex items-start gap-3 ${row.selected ? 'border-primary/50' : 'border-edge opacity-60'}`}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={row.selected}
                  aria-label={`Aggiungi ${row.term || 'questa voce'}`}
                  onClick={() => update({ selected: !row.selected })}
                  className={`shrink-0 w-8 h-8 mt-1.5 rounded-lg border-2 flex items-center justify-center cursor-pointer ${
                    row.selected ? 'bg-primary border-primary text-on-primary' : 'border-edge bg-ground'
                  }`}
                >
                  {row.selected && <Check className="w-5 h-5" />}
                </button>
                <div className="flex-1 min-w-0 space-y-2">
                  <input type="text" value={row.term} onChange={(e) => update({ term: e.target.value })} className="input-tana w-full h-11 font-word text-lg font-semibold" aria-label="Parola" />
                  <input type="text" value={row.translation} onChange={(e) => update({ translation: e.target.value })} className="input-tana w-full h-11 text-base" aria-label="Significato" />
                  {already && <p className="text-xs font-bold text-muted">Già nella tana: la aggiorno senza azzerare i progressi.</p>}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="fixed bottom-16 inset-x-0 z-30 pb-[env(safe-area-inset-bottom)] pointer-events-none">
          <div className="max-w-xl mx-auto px-5 pb-3 pt-6 bg-gradient-to-t from-ground via-ground to-transparent pointer-events-auto">
            <button type="button" onClick={handleConfirmImport} disabled={selectedCount === 0} className="btn-zucca w-full text-base">
              {selectedCount === 0 ? 'Scegli almeno una parola' : `Salva ${selectedCount} ${selectedCount === 1 ? 'parola' : 'parole'} nella tana`}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto px-5 pt-[max(env(safe-area-inset-top),1rem)] pb-28">
      <button type="button" onClick={onNavigateToHome} className="h-10 -ml-2 px-2 rounded-full flex items-center gap-1.5 text-sm font-bold text-muted cursor-pointer">
        <ArrowLeft className="w-5 h-5" />
        Oggi
      </button>
      <h1 className="text-2xl font-bold mt-1">Aggiungi parole</h1>
      <p className="text-muted mt-1">Una lista che hai già, gli appunti di un corso, le parole di un libro: finiscono nella tana e nel ripasso.</p>

      <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-ink/6 mt-5" role="tablist">
        {([
          { id: 'text', label: 'Scrivi o incolla' },
          { id: 'file', label: 'Carica un file' },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={importSource === t.id}
            onClick={() => setImportSource(t.id)}
            className={`h-11 rounded-xl font-bold cursor-pointer ${importSource === t.id ? 'bg-surface shadow-card text-ink' : 'text-muted'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {readError && (
        <p role="alert" className="mt-4 rounded-2xl bg-bad-soft text-bad-ink p-3.5 text-sm font-medium leading-snug">
          {readError}
        </p>
      )}

      {isParsing ? (
        <div className="flex flex-col items-center gap-3 text-center py-14" role="status">
          <Mascot pose="digging" size={110} />
          <p className="font-bold text-lg">Leggo le parole…</p>
        </div>
      ) : importSource === 'text' ? (
        <div className="mt-4">
          <textarea
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            rows={9}
            placeholder={'to rely on = fare affidamento su\nthorough, accurato\noppure un testo qualsiasi: le parole le trovo io'}
            aria-label="Le parole da aggiungere"
            className="input-tana w-full text-base leading-relaxed py-3.5 resize-y min-h-[14rem]"
          />
          <p className="text-sm text-muted mt-2">Una parola per riga con il significato, separati da virgola, punto e virgola, = o tab. Va bene anche un testo libero.</p>
          <button type="button" onClick={handleTextParse} disabled={!rawText.trim()} className="btn-zucca w-full text-base mt-4">
            Leggi le parole
          </button>
        </div>
      ) : (
        <label className="mt-4 flex flex-col items-center justify-center gap-3 text-center min-h-[15rem] rounded-[20px] border-2 border-dashed border-primary/40 bg-surface px-6 py-8 cursor-pointer">
          <span className="w-14 h-14 rounded-full bg-primary/10 text-primary flex items-center justify-center">
            <Upload className="w-7 h-7" />
          </span>
          <span className="font-bold text-lg">Scegli un file</span>
          <span className="text-sm text-muted">CSV, Excel (.xlsx, .xls) o testo. Prima colonna la parola, seconda il significato.</span>
          <input type="file" accept=".csv,.xlsx,.xls,.txt" onChange={handleFileUpload} className="sr-only" />
        </label>
      )}
    </div>
  );
};
