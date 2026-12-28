# Raccoonary: redesign (ramo `redesign`)

Appunti per chi riprende il lavoro. Lo scopo e le regole dell'app non sono cambiati.

## Identità visiva

Tutti i colori sono token in `src/index.css` (tema chiaro e scuro). Nessun colore va più scritto a mano nei componenti: si usano le classi `bg-ground`, `bg-surface`, `text-ink`, `text-muted`, `bg-primary`, `text-on-primary`, `bg-ok-soft`, `text-bad-ink`, `border-edge`, ecc.

- I colori vengono dal procione: denim della felpa (`primary`), tela dietro di lui (`tela`), ambra della lettera sul cappello (`reward`), antracite degli anelli della coda (`ring-dark`, `ring-light`).
- Caratteri, serviti dall'app (niente Google Fonts): Atkinson Hyperlegible Next per l'interfaccia, Literata per le parole da studiare (classe `font-word`).
- La coda ad anelli è il segno ricorrente: `TailProgress` (avanzamento di una sessione) e `TailBoxes` (le cinque scatole) in `src/ui/TailRings.tsx`.
- Il procione è dipinto su fondo tela: sulle fasce `bg-tela` si usa `<Mascot variant="blend" />`, altrove il medaglione tondo.
- Tema: `src/services/theme.ts`, scelta in Profilo.

## Navigazione

`src/components/BottomNav.tsx` sostituisce il menu ad hamburger. Le schermate a tutto schermo (sessione di ripasso, pronuncia, percorso, test) la nascondono.

## Motore di ripasso (`src/engine`)

- `distractors.ts`: sceglie le risposte sbagliate per confondibilità (stessa forma grammaticale, grafia simile, falsi amici, lunghezza simile) da tre fonti: trabocchetti scritti dall'AI per la parola (`VocabItem.confusables`, salvati una volta), insiemi di parole confondibili inglese/italiano (`confusablesEnIt.ts`), parole della tana. Non propone mai un sinonimo della risposta giusta.
- `session.ts`: il formato dipende dalla scatola (1 scegli il significato, 2 scegli la parola o completa la frase, 3 scrivi nella frase o dettato, 4-5 scrivi la parola). Una parola sbagliata torna tre domande dopo in formato più facile. Entrano in sessione solo le parole in scadenza; l'allenamento libero non sposta le scadenze.
- `checkAnswer.ts`: correzione locale (errori di battitura, alternative). L'AI viene interpellata solo quando la risposta potrebbe essere un sinonimo valido.
- Test: `npm test`.

## Pronuncia

Registrazione convertita in WAV 16 kHz (`src/services/speech.ts`) e mandata a `/api/assess-pronunciation`, che restituisce punteggio, parole sbagliate e un consiglio. Fonetica e consiglio per parola da `/api/pronunciation-pack` (salvati sulla parola). Se il servizio non risponde resta l'autovalutazione a orecchio.

## Fase 2 (su `main`)

- `src/ui/ExercisePlayer.tsx`: un solo componente per scelta multipla, completamento, riordino a tessere e risposta scritta; `fromLegacyExercise` adatta gli esercizi come li restituisce l'AI e garantisce che siano risolvibili. Correzione in `src/engine/gradeSentence.ts` (contrazioni equivalenti, desinenze che contano).
- Grammatica rifatta: elenco per livello, pagina dell'argomento con la spiegazione scritta dall'AI (`src/ui/Markdown.tsx`), esercizi a tutto schermo, risultato. Gli esercizi generici di ripiego non fanno superare l'argomento.
- Percorso rifatto come sentiero di tappe rotonde che serpeggia, con fumetto sulla tappa da fare e scheda al tocco; ha la barra di navigazione.
- Traduttore: campi grandi a tutta larghezza, senza scheda introduttiva.
- Movimento: `src/ui/Confetti.tsx` (coriandoli, contatore), `Mascot mood` (saltello, abbattimento, saluto), striscia "N di fila", bagliore sulla coda, vibrazione (`src/services/haptics.ts`).
- Le animazioni finiscono con `transform: none`: un transform che resta intrappola i figli `position: fixed`.

## Lezioni del Percorso (su `main`)

- `src/components/pathway/LessonRunner.tsx` sostituisce `GuidedLessonModal`: lezione a tutto schermo. Vocaboli: parole nuove sul tema della lezione (più tre delle più deboli della tana), presentate una alla volta e poi chieste due volte con il motore di ripasso; si salvano nella tana solo con la stella. Grammatica: regola, poi `ExercisePlayer`. Lettura: `ReadingSection` (ancora da rifare).
- `QuizRunner.tsx`: checkpoint e mini test sono lo stesso componente; soglia 60% sul numero reale di domande.
- Le ghiande della lezione (10) ora vengono accreditate davvero (`onEarnAcorns`).
- Le animazioni d'ingresso riempiono solo all'indietro: un'animazione che resta applicata crea un contesto di impilamento e i pannelli a tutto schermo finivano sotto il menu.
- `theme_color` del manifest è bianco: Android colora con quello la striscia di sistema sotto il menu.

## Piano

1. Fatto: lezioni del Percorso, checkpoint, mini test.
2. Letture e Scenari a tutto schermo, con ascolto dei dialoghi.
3. Profilo, elenco delle parole (`TanaManager`), aggiunta parole, test di livello, accesso, benvenuto e nuovo tutorial.
4. Gioco: obiettivo giornaliero, serie, traguardi, statistiche; coppie minime nella pronuncia.
5. Procione animato (clip generate con Higgsfield, da decidere in base ai crediti) e set di pose coerente.
6. Tecnica: pacchetto JavaScript da 1,6 MB da spezzare, codice non più usato (`Navigation.tsx`, `GuidedTour.tsx`), più test.
