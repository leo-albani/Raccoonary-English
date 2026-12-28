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

## Letture e Scenari (su `main`)

- **Letture** (`screens/Reading.tsx`, `components/reading/ReadingPlayer.tsx`): scelta di livello e argomento, poi testo a tutto schermo. Tocco su una parola = significato, ascolto, salvataggio (`ui/WordLookup.tsx`, condiviso con gli Scenari; le parole chiave arrivate col testo non fanno richieste). Ascolto del testo paragrafo per paragrafo, anche lento. Domande una alla volta su `ExercisePlayer`, con il testo a un tocco. Il vecchio `ReadingSection` non esiste più; anche le lezioni di lettura del Percorso usano `ReadingPlayer`.
- **Scenari** (`screens/Scenarios.tsx`): parole della scena → 4 domande di riscaldamento costruite dal motore sulle parole dello scenario (risposte sbagliate dalla stessa situazione, più i trabocchetti AI se arrivano in tempo) → esercizi AI → dialogo a fumetti → domande. Le frasi intere si compongono toccando le parole, non si scrivono. Nel dialogo ogni personaggio ha una voce (`speak(..., { part })`), si ascolta tutto o una battuta, c'è «Prima solo ascolto» che nasconde le battute.
- Corretto: le parole salvate dagli scenari avevano le lingue invertite e venivano interrogate al contrario (`viewOf` ora le riconosce); per gli ospiti lo stato degli scenari non si caricava mai (errore Firestore non gestito).
- Prompt riscritti: domande di lettura di tipo diverso con opzioni che ingannano chi ha letto in fretta; esercizi di scenario solo di tipi correggibili sul telefono; dialogo di 8-12 battute una per riga.
- **Icona**: il procione guida col dizionario, generata con Higgsfield (2 crediti), servita dall'app (`public/icons`, versione `maskable` con il soggetto nella zona sicura).

## Suoni (su `main`)

- Una web app non vede il silenzioso di Android (spegne la suoneria, non il volume multimediale): lì gli effetti partono spenti. Su iPhone la sessione audio è `ambient`, quindi il tasto silenzioso li spegne e non interrompono la musica.
- Tre interruttori separati in Profilo: effetti, vibrazione, esercizi di ascolto (`services/sound.ts`). «Non posso ascoltare ora» sui dettati li sospende per 15 minuti.

## Niente attese (su `main`)

- **Risposte a pezzi** (`api/index.ts`, `services/live.ts`): con l'intestazione `x-stream: 1` il server legge la risposta del modello mentre viene scritta (`JsonParts`) e manda ogni pezzo finito (parola, paragrafo, esercizio) come riga JSON; alla fine manda la risposta solita. I gestori non cambiano: è il client AI a notare lo stream aperto. Senza intestazione tutto resta com'era.
- **Contenuti che si riempiono** (`Live`, `useLive`, `ui/useGrowing.ts`): letture, scenari, grammatica, lezioni, checkpoint partono dal primo pezzo; gli esercizi già a schermo non si rimescolano.
- **Scorta** (`stock` in `services/live.ts`, `services/content.ts`, `services/ahead.ts`): contenuti preparati in anticipo e tenuti sul dispositivo (24 voci, 21 giorni). Si prepara: la prossima tappa del Percorso all'apertura e dopo ogni lezione, la lettura per la scelta corrente e un'altra dopo ogni lettura, il prossimo giro di esercizi di grammatica, il prossimo argomento non superato.
- **Regola di grammatica** scritta una volta per argomento (`notes`): dalla seconda visita si generano solo gli esercizi.
- **Richieste più leggere**: `thinkingLevel` LOW ovunque (MINIMAL per traduzione, spiegazione parola, divisione frase; 3.7 Flash non accetta MINIMAL), con ripetizione senza l'opzione se il modello la rifiuta. Funzione Vercel a Francoforte (`fra1`).
- **Ripasso**: parte subito; i trabocchetti AI si chiedono all'apertura della schermata e restano sulla parola.
- **Attese residue**: `ui/Waiting.tsx`, una parola della tana da girare.
- Tempi reali nei log delle funzioni: `[tempo] /percorso 200 3.2s` e `[tempo] primo pezzo 0.9s, tutto 4.1s`.

## La banca degli esercizi (su `main`)

- `services/bank.ts`: ogni esercizio di grammatica, domanda di checkpoint o mini test, lettura e scenario scritto dall'AI viene tenuto, con un'impronta del contenuto per non salvare due volte la stessa cosa.
- Sul dispositivo: gli elementi e la storia di chi studia con ciascuno (visto, giusto, sbagliato). Condivisa tra chi ha fatto l'accesso: un documento per argomento sotto `sharedContent/bank~…` (le regole Firestore lo permettono già), con i voti di tutti.
- Una sessione di grammatica parte da 6 esercizi salvati (mai visti, poi quelli sbagliati, poi i più vecchi; quelli visti negli ultimi 2 giorni riposano) e chiede all'AI solo i 4 che mancano, dicendole cosa esiste già. Con 40 esercizi salvati per un argomento non si genera più niente.
- Letture: un testo non letto da 14 giorni si riapre subito; finché l'argomento ha meno di 6 testi, ogni lettura ne ordina uno nuovo in sottofondo. Scenari: lo stesso, con 3.
- Voti (`ui/Rate.tsx`): pollice su o giù dopo ogni esercizio e alla fine di letture e scenari. Il pollice giù lo toglie dalla circolazione (subito per tutti se lo dà l'amministratore, altrimenti al secondo voto contrario). Due «Era giusta» sullo stesso esercizio lo mettono da parte.
- Gli esercizi partono quando ce ne sono almeno 3 pronti, non al primo.

## Schermi di ogni misura (su `main`)

Regole di impaginazione in `src/index.css`, da usare al posto di larghezze scritte a mano:

- `.page`: la colonna di una pagina che si sfoglia (36rem, 42rem da 768 px). Le pagine con più colonne aggiungono `lg:max-w-5xl`.
- `.stage`: un esercizio a tutto schermo. Da 768 px l'altezza minima si ferma a 44rem, così le risposte restano vicine alla domanda.
- `.dock-bar`: il pulsante principale sempre in vista, sopra la barra in basso o accanto al menu laterale.
- `--side` e `--dock`: lo spazio occupato dalla navigazione, impostato su `.app-shell.with-nav`.
- Varianti: `short:` (schermo alto meno di 680 px) e `desk:` (schermo largo con mouse).

Navigazione (`components/BottomNav.tsx`): barra in basso sotto i 768 px, colonna di icone a sinistra da 768 px, menu laterale con i nomi da 1280 px.

Da 768 px i fogli (`ui/Sheet.tsx`) diventano finestre al centro; accesso e benvenuto una scheda al centro; le fasce color tela diventano schede. Da 1024 px: Oggi, Profilo, Scenari su due colonne, Traduttore con testo e traduzione affiancati. Con la tastiera: i tasti 1-4 scelgono la risposta, Invio continua.

Regola per non far uscire niente dai bordi: mai una fila di elementi a larghezza fissa dentro una scheda. Si usa una griglia con celle che si restringono (`min-w-0`), o si va a capo.

Controllo: `scratch/audit.py` apre circa 57 schermate a 320, 360, 390, 430, 768, 844×390, 1024, 1280, 1440 px e segnala ciò che esce da una scheda o dallo schermo, il testo tagliato e i pulsanti finiti sotto il bordo. Non è nella repo.

## Schermate rifatte nella fase 3 (su `main`)

- Profilo (righe raggruppate, pannelli dal basso `ui/Sheet.tsx`), elenco parole (`TanaManager`), «Aggiungi parole» (le liste scritte a mano si leggono senza AI: `services/simpleList.ts`), test di livello, accesso, benvenuto, creazione profilo, nuova presentazione sui cinque tab (`components/Tutorial.tsx`).
- Gli ospiti restano dentro tra un'apertura e l'altra.

## Parte di gioco (su `main`)

- `services/stats.ts`: risposte, giuste, parole e sessioni giorno per giorno (dispositivo + profilo Firestore). Obiettivo del giorno 10/20/40 risposte.
- Oggi: anello dell'obiettivo e striscia della settimana; avviso quando si raggiunge un traguardo. Banner in alto al raggiungimento dell'obiettivo.
- `screens/Progress.tsx`: settimana, totali, scatole, traguardi (`services/milestones.ts`).
- Pronuncia: «Coppie», allenamento dell'orecchio su 32 coppie minime difficili per gli italiani (`data/minimalPairs.ts`).

## Tecnica (su `main`)

- Schermate secondarie caricate a richiesta e scaricate in sottofondo all'avvio; React e Firebase in file separati. Primo scaricamento da 465 a 305 KB compressi.
- Via `Navigation`, `GuidedTour`, `AmbientForestBackground`. 17 test.

## Piano

1. ~~Suoni~~ fatto.
2. ~~Niente attese~~ fatto; restano da leggere i tempi reali con Gemini.
3. ~~Profilo, parole, aggiunta parole, test di livello, accesso, tutorial~~ fatto.
4. ~~Obiettivo del giorno, traguardi, statistiche, coppie minime~~ fatto.
5. Procione animato: in attesa del giudizio sulla clip di prova e della decisione sui crediti (3 clip = 105).
6. ~~Bundle a pezzi, codice morto, test~~ fatto. Resta Firebase (723 KB) nel primo scaricamento.

Ancora aperto:
- I testi delle schermate rifatte sono in italiano fisso: la lingua dell'app scelta in Profilo vale solo per le parti vecchie.
- La serie di giorni conta le aperture dell'app, non lo studio (regola originale, non toccata).
- Traduttore: solo la parte alta è stata rifatta.
