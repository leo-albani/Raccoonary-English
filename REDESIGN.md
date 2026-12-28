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

## Da fare

- Rifare con gli stessi criteri Grammatica, Letture, Scenari, Percorso, Profilo, Traduttore (oggi hanno colori e caratteri nuovi ma l'impianto vecchio, emoji comprese).
- Le lezioni di vocabolario del Percorso usano ancora il vecchio generatore di opzioni.
- Nuovo tutorial iniziale (il vecchio indicava il menu ad hamburger ed è nascosto).
- Le immagini del procione non sono coerenti tra le pose (in alcune è vestito, in altre no).
- `src/components/Navigation.tsx` non è più usato (resta solo il tipo `NavTab`); `AmbientForestBackground.tsx` è vuoto.
