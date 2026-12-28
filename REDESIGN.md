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

## Piano

1. ~~Lezioni del Percorso, checkpoint, mini test~~ fatto.
2. ~~Letture e Scenari a tutto schermo, con ascolto dei dialoghi~~ fatto.
3. **Niente attese** (studio + realizzazione). Oggi ogni contenuto è una sola richiesta grande, senza streaming, senza cache e senza niente preparato in anticipo: finché non arriva tutto, l'utente guarda il procione. Da studiare e misurare (i tempi reali sono ora nei log delle funzioni, righe `[tempo]`):
   - *Partire subito*: il primo esercizio lo costruisce il motore locale dalle parole della tana, mentre l'AI lavora; richieste spezzate (prima 1-2 esercizi, poi il resto) o risposta in streaming, mostrando ogni esercizio appena è completo.
   - *Preparare prima*: mentre l'utente fa un esercizio si genera il successivo; alla fine di una lezione si prepara già la prossima tappa del Percorso; all'apertura dell'app si preparano ripasso del giorno e prossima lezione.
   - *Non rifare*: scorta di contenuti già pronti per livello e argomento (Firestore, condivisa tra utenti) da cui pescare all'istante e che si riempie in sottofondo; cache sul dispositivo; teoria di grammatica salvata una volta per argomento.
   - *Richieste più leggere*: «thinking» del modello spento o al minimo dove non serve, modello più rapido per i compiti semplici, schema di risposta, limite di token, prompt più corti, richieste in parallelo invece che in fila.
   - *Attesa che non pesa*: quando proprio si aspetta, schermata con qualcosa da fare (ripasso lampo di 2-3 parole) invece della rotellina.
   - Obiettivo: primo esercizio sullo schermo entro 1-2 secondi ovunque, mai più di 5.
4. Profilo, lista parole, «Aggiungi parole», test di livello, accesso, nuovo tutorial.
5. Parte di gioco: obiettivo del giorno, serie, traguardi, statistiche; coppie minime nella pronuncia.
6. Procione animato (in attesa del giudizio sulla clip di prova; 3 clip = 105 crediti) e set di pose coerente con l'icona.
7. Tecnica: bundle a pezzi, codice morto, altri test.
