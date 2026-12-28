/**
 * Built-in sets of English words that Italian speakers really mix up:
 * look-alikes, false friends and near-neighbours in meaning.
 * Words in the same group are each other's best wrong answers.
 * Used when the AI has not (yet) supplied tailor-made traps for a word.
 */

export interface BankEntry {
  term: string;
  translation: string;
}

type Raw = [string, string];

const GROUPS: Raw[][] = [
  // look-alikes
  [['thorough', 'accurato'], ['through', 'attraverso'], ['though', 'sebbene'], ['thought', 'pensiero'], ['tough', 'duro']],
  [['quite', 'abbastanza'], ['quiet', 'silenzioso'], ['to quit', 'smettere']],
  [['to lose', 'perdere'], ['loose', 'allentato'], ['loss', 'perdita']],
  [['then', 'poi'], ['than', 'di, che'], ['thin', 'sottile']],
  [['to affect', 'influenzare'], ['effect', 'effetto'], ['to effect', 'attuare']],
  [['advice', 'consiglio'], ['to advise', 'consigliare'], ['notice', 'avviso'], ['device', 'dispositivo']],
  [['desert', 'deserto'], ['dessert', 'dolce'], ['to deserve', 'meritare']],
  [['to accept', 'accettare'], ['except', 'tranne'], ['to expect', 'aspettarsi']],
  [['breath', 'respiro'], ['to breathe', 'respirare'], ['breadth', 'larghezza']],
  [['weather', 'tempo atmosferico'], ['whether', 'se'], ['wealth', 'ricchezza']],
  [['price', 'prezzo'], ['prize', 'premio'], ['praise', 'lode']],
  [['to lie', 'mentire'], ['to lay', 'posare'], ['to lie down', 'sdraiarsi']],
  [['to rise', 'sorgere'], ['to raise', 'alzare'], ['to arise', 'presentarsi']],
  [['to borrow', 'prendere in prestito'], ['to lend', 'prestare'], ['to owe', 'dovere'], ['to rent', 'affittare']],
  [['to win', 'vincere'], ['to earn', 'guadagnare'], ['to gain', 'acquisire'], ['to beat', 'battere']],
  [['to wait', 'aspettare'], ['to expect', 'aspettarsi'], ['to hope', 'sperare'], ['to look forward to', 'non vedere l’ora di']],
  [['to miss', 'mancare'], ['to mess up', 'incasinare'], ['to skip', 'saltare'], ['to dismiss', 'congedare']],
  [['to rob', 'rapinare'], ['to steal', 'rubare'], ['to cheat', 'imbrogliare']],
  [['journey', 'viaggio'], ['journal', 'diario'], ['tourney', 'torneo'], ['commute', 'tragitto casa-lavoro']],
  [['job', 'impiego'], ['career', 'carriera'], ['task', 'compito'], ['tax', 'tassa']],
  [['fun', 'divertimento'], ['funny', 'buffo'], ['fund', 'fondo']],
  [['bored', 'annoiato'], ['boring', 'noioso'], ['annoyed', 'infastidito'], ['annoying', 'fastidioso']],
  [['interested', 'interessato'], ['interesting', 'interessante'], ['concerned', 'preoccupato']],
  [['hard', 'difficile'], ['hardly', 'a malapena'], ['harshly', 'duramente']],
  [['late', 'tardi'], ['lately', 'ultimamente'], ['later', 'più tardi'], ['latest', 'più recente']],
  [['near', 'vicino'], ['nearly', 'quasi'], ['neatly', 'ordinatamente']],
  [['beside', 'accanto a'], ['besides', 'inoltre'], ['behind', 'dietro'], ['beyond', 'oltre']],
  [['during', 'durante'], ['while', 'mentre'], ['meanwhile', 'nel frattempo'], ['whenever', 'ogni volta che']],
  [['although', 'sebbene'], ['however', 'tuttavia'], ['therefore', 'quindi'], ['unless', 'a meno che'], ['otherwise', 'altrimenti']],
  [['since', 'da quando'], ['for', 'per'], ['ago', 'fa'], ['until', 'fino a']],
  [['already', 'già'], ['still', 'ancora'], ['just', 'appena'], ['almost', 'quasi']],
  [['each', 'ciascuno'], ['both', 'entrambi'], ['either', 'l’uno o l’altro'], ['neither', 'né l’uno né l’altro']],

  // false friends
  [['actually', 'in realtà'], ['currently', 'attualmente'], ['eventually', 'alla fine'], ['possibly', 'forse'], ['presently', 'tra poco']],
  [['sensible', 'ragionevole'], ['sensitive', 'sensibile'], ['sensitivity', 'sensibilità'], ['senseless', 'insensato']],
  [['library', 'biblioteca'], ['bookshop', 'libreria'], ['bookcase', 'scaffale']],
  [['factory', 'fabbrica'], ['farm', 'fattoria'], ['fabric', 'tessuto'], ['faculty', 'facoltà']],
  [['parents', 'genitori'], ['relatives', 'parenti'], ['siblings', 'fratelli e sorelle']],
  [['to pretend', 'fingere'], ['to claim', 'pretendere'], ['to prevent', 'impedire'], ['to intend', 'avere intenzione']],
  [['to attend', 'frequentare'], ['to wait for', 'attendere'], ['to assist', 'aiutare'], ['to witness', 'assistere a']],
  [['argument', 'discussione'], ['topic', 'argomento'], ['plot', 'trama'], ['agreement', 'accordo']],
  [['educated', 'istruito'], ['polite', 'educato'], ['kind', 'gentile'], ['rude', 'maleducato']],
  [['camera', 'macchina fotografica'], ['room', 'stanza'], ['cabin', 'cabina'], ['chimney', 'camino']],
  [['to realize', 'rendersi conto'], ['to carry out', 'realizzare'], ['to release', 'rilasciare'], ['to fulfil', 'esaudire']],
  [['lecture', 'lezione'], ['reading', 'lettura'], ['speech', 'discorso'], ['lecturer', 'docente']],
  [['magazine', 'rivista'], ['warehouse', 'magazzino'], ['newspaper', 'giornale'], ['store', 'negozio']],
  [['novel', 'romanzo'], ['short story', 'racconto'], ['news', 'notizie'], ['novelty', 'novità']],
  [['terrific', 'fantastico'], ['terrible', 'terribile'], ['terrifying', 'terrificante'], ['terrified', 'terrorizzato']],
  [['comprehensive', 'completo'], ['understanding', 'comprensivo'], ['comprehensible', 'comprensibile'], ['extensive', 'esteso']],
  [['sympathetic', 'solidale'], ['nice', 'simpatico'], ['pathetic', 'patetico'], ['sympathy', 'compassione']],
  [['convenient', 'pratico'], ['cheap', 'conveniente'], ['suitable', 'adatto'], ['convincing', 'convincente']],
  [['firm', 'azienda'], ['signature', 'firma'], ['brand', 'marca'], ['farm', 'fattoria']],
  [['rumour', 'voce di corridoio'], ['noise', 'rumore'], ['sound', 'suono'], ['humour', 'umorismo']],
  [['attitude', 'atteggiamento'], ['aptitude', 'attitudine'], ['altitude', 'altitudine'], ['behaviour', 'comportamento']],
  [['brave', 'coraggioso'], ['good', 'bravo'], ['clever', 'sveglio'], ['grave', 'grave']],
  [['casual', 'informale'], ['random', 'casuale'], ['occasional', 'saltuario'], ['causal', 'causale']],
  [['disposable', 'usa e getta'], ['available', 'disponibile'], ['willing', 'disposto'], ['spare', 'di riserva']],
  [['fastidious', 'pignolo'], ['annoying', 'fastidioso'], ['tedious', 'noioso'], ['tiresome', 'faticoso']],
  [['incident', 'episodio'], ['accident', 'incidente'], ['crash', 'schianto'], ['coincidence', 'coincidenza']],
  [['large', 'grande'], ['wide', 'largo'], ['long', 'lungo'], ['tall', 'alto'], ['thick', 'spesso']],
  [['patent', 'brevetto'], ['driving licence', 'patente'], ['permit', 'permesso'], ['copyright', 'diritto d’autore']],
  [['to retire', 'andare in pensione'], ['to withdraw', 'ritirare'], ['to resign', 'dimettersi'], ['to tire', 'stancare']],
  [['stranger', 'sconosciuto'], ['foreigner', 'straniero'], ['guest', 'ospite'], ['strange', 'strano']],
  [['to support', 'sostenere'], ['to stand', 'sopportare'], ['to supply', 'fornire'], ['to suppose', 'supporre'], ['to suppress', 'reprimere']],
  [['vacancy', 'posto vacante'], ['holiday', 'vacanza'], ['leave', 'congedo'], ['break', 'pausa']],
  [['ultimately', 'in definitiva'], ['lately', 'ultimamente'], ['utterly', 'completamente'], ['unlikely', 'improbabile']],
  [['morbid', 'morboso'], ['soft', 'morbido'], ['smooth', 'liscio'], ['mould', 'muffa']],
  [['cold', 'freddo'], ['hot', 'caldo'], ['warm', 'tiepido'], ['cool', 'fresco']],
  [['estate', 'tenuta'], ['summer', 'estate'], ['state', 'stato'], ['statement', 'dichiarazione']],
  [['confident', 'sicuro di sé'], ['confidential', 'riservato'], ['confidant', 'confidente'], ['self-conscious', 'impacciato']],
  [['reliable', 'affidabile'], ['liable', 'responsabile'], ['relevant', 'pertinente'], ['reluctant', 'riluttante'], ['remarkable', 'notevole']],
  [['to rely on', 'fare affidamento su'], ['to reply to', 'rispondere a'], ['to relate to', 'riferirsi a'], ['to insist on', 'insistere su'], ['to focus on', 'concentrarsi su']],
  [['injury', 'ferita'], ['insult', 'ingiuria'], ['damage', 'danno'], ['jury', 'giuria']],
  [['mansion', 'villa'], ['task', 'mansione'], ['role', 'ruolo'], ['mansard', 'mansarda']],
  [['scholar', 'studioso'], ['pupil', 'scolaro'], ['scholarship', 'borsa di studio'], ['schedule', 'orario']],
  [['luxury', 'lusso'], ['lust', 'lussuria'], ['luck', 'fortuna'], ['luggage', 'bagaglio']],
  [['to annoy', 'infastidire'], ['to bore', 'annoiare'], ['to announce', 'annunciare'], ['to upset', 'turbare']],
  [['to overlook', 'trascurare'], ['to oversee', 'supervisionare'], ['to look over', 'dare un’occhiata a'], ['to look after', 'badare a']],
  [['to postpone', 'rimandare'], ['to cancel', 'annullare'], ['to bring forward', 'anticipare'], ['to propose', 'proporre']],
  [['deadline', 'scadenza'], ['headline', 'titolo'], ['delay', 'ritardo'], ['guideline', 'linea guida']],
  [['outcome', 'esito'], ['income', 'reddito'], ['output', 'produzione'], ['outlook', 'prospettiva']],
  [['to struggle', 'faticare'], ['to stumble', 'inciampare'], ['to strangle', 'strangolare'], ['to smuggle', 'contrabbandare']],
  [['to achieve', 'raggiungere'], ['to archive', 'archiviare'], ['to acquire', 'acquisire'], ['to relieve', 'alleviare'], ['to receive', 'ricevere']],
];

export interface BankGroup {
  entries: BankEntry[];
}

export const CONFUSABLE_GROUPS: BankGroup[] = GROUPS.map((g) => ({
  entries: g.map(([term, translation]) => ({ term, translation })),
}));

export const CONFUSABLE_BANK: BankEntry[] = CONFUSABLE_GROUPS.flatMap((g) => g.entries);
