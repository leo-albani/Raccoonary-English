/**
 * Pairs of English words that differ by one sound, chosen among the ones Italian speakers tend to merge.
 * `a` and `b` are told apart only by ear: the meanings are shown after the answer.
 */
export interface MinimalPair {
  a: string;
  b: string;
  ipaA: string;
  ipaB: string;
  itA: string;
  itB: string;
  /** What to listen for, in Italian. */
  tip: string;
}

const SHORT_LONG_I = 'La prima ha una «i» breve e rilassata, la seconda una «i» lunga e tesa, come in italiano.';
const A_U = 'La prima ha la «a» larga di cat, la seconda un suono breve e centrale, quasi una «a» chiusa.';
const A_E = 'La prima ha la «a» larga, con la bocca più aperta; la seconda una «e».';
const TH_T = 'La prima comincia con la lingua tra i denti, la seconda con una «t» normale.';
const TH_S = 'La prima comincia con la lingua tra i denti, la seconda con una «s».';
const TH_D = 'La prima comincia con la lingua tra i denti e la voce, la seconda con una «d».';
const H = 'La prima comincia con un soffio, la «h»; la seconda parte direttamente dalla vocale.';
const U = 'La prima ha una «u» breve, la seconda una «u» lunga.';
const O = 'La prima ha una «o» lunga e ferma, la seconda scivola da «o» a «u».';
const ER_AR = 'La prima ha il suono centrale di bird, la seconda una «a» lunga e aperta.';
const NG = 'La prima finisce con «n», la seconda con il suono nasale di sing, senza far sentire la «g».';

export const MINIMAL_PAIRS_EN: MinimalPair[] = [
  { a: 'ship', b: 'sheep', ipaA: '/ʃɪp/', ipaB: '/ʃiːp/', itA: 'nave', itB: 'pecora', tip: SHORT_LONG_I },
  { a: 'live', b: 'leave', ipaA: '/lɪv/', ipaB: '/liːv/', itA: 'vivere', itB: 'partire, lasciare', tip: SHORT_LONG_I },
  { a: 'sit', b: 'seat', ipaA: '/sɪt/', ipaB: '/siːt/', itA: 'sedersi', itB: 'posto a sedere', tip: SHORT_LONG_I },
  { a: 'fill', b: 'feel', ipaA: '/fɪl/', ipaB: '/fiːl/', itA: 'riempire', itB: 'sentire, provare', tip: SHORT_LONG_I },
  { a: 'chip', b: 'cheap', ipaA: '/tʃɪp/', ipaB: '/tʃiːp/', itA: 'patatina, scheggia', itB: 'economico', tip: SHORT_LONG_I },
  { a: 'rich', b: 'reach', ipaA: '/rɪtʃ/', ipaB: '/riːtʃ/', itA: 'ricco', itB: 'raggiungere', tip: SHORT_LONG_I },
  { a: 'slip', b: 'sleep', ipaA: '/slɪp/', ipaB: '/sliːp/', itA: 'scivolare', itB: 'dormire', tip: SHORT_LONG_I },
  { a: 'cat', b: 'cut', ipaA: '/kæt/', ipaB: '/kʌt/', itA: 'gatto', itB: 'tagliare', tip: A_U },
  { a: 'hat', b: 'hut', ipaA: '/hæt/', ipaB: '/hʌt/', itA: 'cappello', itB: 'capanna', tip: A_U },
  { a: 'ran', b: 'run', ipaA: '/ræn/', ipaB: '/rʌn/', itA: 'corse (passato)', itB: 'correre', tip: A_U },
  { a: 'bad', b: 'bed', ipaA: '/bæd/', ipaB: '/bed/', itA: 'cattivo', itB: 'letto', tip: A_E },
  { a: 'man', b: 'men', ipaA: '/mæn/', ipaB: '/men/', itA: 'uomo', itB: 'uomini', tip: A_E },
  { a: 'three', b: 'tree', ipaA: '/θriː/', ipaB: '/triː/', itA: 'tre', itB: 'albero', tip: TH_T },
  { a: 'thin', b: 'tin', ipaA: '/θɪn/', ipaB: '/tɪn/', itA: 'magro, sottile', itB: 'latta', tip: TH_T },
  { a: 'think', b: 'sink', ipaA: '/θɪŋk/', ipaB: '/sɪŋk/', itA: 'pensare', itB: 'lavandino, affondare', tip: TH_S },
  { a: 'thick', b: 'sick', ipaA: '/θɪk/', ipaB: '/sɪk/', itA: 'spesso', itB: 'malato', tip: TH_S },
  { a: 'then', b: 'den', ipaA: '/ðen/', ipaB: '/den/', itA: 'poi, allora', itB: 'tana', tip: TH_D },
  { a: 'they', b: 'day', ipaA: '/ðeɪ/', ipaB: '/deɪ/', itA: 'loro', itB: 'giorno', tip: TH_D },
  { a: 'hair', b: 'air', ipaA: '/heə/', ipaB: '/eə/', itA: 'capelli', itB: 'aria', tip: H },
  { a: 'hungry', b: 'angry', ipaA: '/ˈhʌŋɡri/', ipaB: '/ˈæŋɡri/', itA: 'affamato', itB: 'arrabbiato', tip: 'La prima comincia con un soffio, la «h», e ha una vocale più chiusa; la seconda parte dalla «a» larga.' },
  { a: 'heat', b: 'eat', ipaA: '/hiːt/', ipaB: '/iːt/', itA: 'calore', itB: 'mangiare', tip: H },
  { a: 'full', b: 'fool', ipaA: '/fʊl/', ipaB: '/fuːl/', itA: 'pieno', itB: 'sciocco', tip: U },
  { a: 'pull', b: 'pool', ipaA: '/pʊl/', ipaB: '/puːl/', itA: 'tirare', itB: 'piscina', tip: U },
  { a: 'law', b: 'low', ipaA: '/lɔː/', ipaB: '/ləʊ/', itA: 'legge', itB: 'basso', tip: O },
  { a: 'bought', b: 'boat', ipaA: '/bɔːt/', ipaB: '/bəʊt/', itA: 'comprato', itB: 'barca', tip: O },
  { a: 'walk', b: 'woke', ipaA: '/wɔːk/', ipaB: '/wəʊk/', itA: 'camminare', itB: 'si svegliò', tip: O },
  { a: 'hurt', b: 'heart', ipaA: '/hɜːt/', ipaB: '/hɑːt/', itA: 'fare male', itB: 'cuore', tip: ER_AR },
  { a: 'firm', b: 'farm', ipaA: '/fɜːm/', ipaB: '/fɑːm/', itA: 'saldo, azienda', itB: 'fattoria', tip: ER_AR },
  { a: 'work', b: 'walk', ipaA: '/wɜːk/', ipaB: '/wɔːk/', itA: 'lavorare', itB: 'camminare', tip: 'La prima ha il suono centrale di bird, la seconda una «o» lunga. In nessuna delle due si sente la «l» o la «r» come in italiano.' },
  { a: 'thin', b: 'thing', ipaA: '/θɪn/', ipaB: '/θɪŋ/', itA: 'magro, sottile', itB: 'cosa', tip: NG },
  { a: 'ran', b: 'rang', ipaA: '/ræn/', ipaB: '/ræŋ/', itA: 'corse (passato)', itB: 'suonò', tip: NG },
  { a: 'want', b: "won't", ipaA: '/wɒnt/', ipaB: '/wəʊnt/', itA: 'volere', itB: 'non (futuro)', tip: 'La prima ha una «o» breve e aperta, la seconda scivola da «o» a «u».' },
];
