import "dotenv/config";
import express from "express";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { AsyncLocalStorage } from "node:async_hooks";

const app = express();
const router = express.Router();

// How long each AI request really takes, in the function logs: the numbers the speed work starts from.
router.use((req, res, next) => {
  const started = Date.now();
  res.on("finish", () => {
    if (req.method === "POST") console.log(`[tempo] ${req.path} ${res.statusCode} ${((Date.now() - started) / 1000).toFixed(1)}s`);
  });
  next();
});

/**
 * The pieces of a JSON answer as soon as each one is complete, while the rest is still being written:
 * every value of the root object, every element of an array that sits at the root or directly under a root key.
 * { "theory": "...", "exercises": [ {...}, {...} ] }  ->  {k:"theory", v}, {k:"exercises", i:0, v}, {k:"exercises", i:1, v}
 */
export class JsonParts {
  private stack: string[] = [];
  private inStr = false;
  private esc = false;
  private key = "";
  private keyBuf: string | null = null;
  private expectValue = false;
  private unit: string | null = null;
  private unitDepth = 0;
  private unitKind: "string" | "scalar" | "container" = "container";
  private index = 0;

  constructor(private emit: (part: { k: string; i?: number; v: unknown }) => void) {}

  push(text: string): void {
    for (const ch of text) this.step(ch);
  }

  private step(ch: string): void {
    if (this.unit !== null) {
      if (this.unitKind === "scalar") {
        if (ch === "," || ch === "}" || ch === "]" || /\s/.test(ch)) {
          const text = this.unit;
          this.unit = null;
          this.finish(text);
          if (!/\s/.test(ch)) this.structural(ch);
        } else this.unit += ch;
        return;
      }
      this.unit += ch;
      if (this.inStr) {
        if (this.esc) this.esc = false;
        else if (ch === "\\") this.esc = true;
        else if (ch === '"') {
          this.inStr = false;
          if (this.unitKind === "string") this.close();
        }
        return;
      }
      if (ch === '"') this.inStr = true;
      else if (ch === "{" || ch === "[") this.stack.push(ch);
      else if (ch === "}" || ch === "]") {
        this.stack.pop();
        if (this.stack.length === this.unitDepth) this.close();
      }
      return;
    }
    if (this.inStr) {
      // Only the keys of the root object are read here.
      if (this.esc) {
        this.esc = false;
        this.keyBuf += ch;
      } else if (ch === "\\") this.esc = true;
      else if (ch === '"') {
        this.inStr = false;
        this.key = this.keyBuf || "";
        this.keyBuf = null;
      } else this.keyBuf += ch;
      return;
    }
    this.structural(ch);
  }

  private structural(ch: string): void {
    if (/\s/.test(ch)) return;
    const depth = this.stack.length;
    const top = this.stack[depth - 1];
    if (depth === 0) {
      // Anything before the first bracket (a code fence, a stray word) is skipped.
      if (ch === "{" || ch === "[") {
        this.stack.push(ch);
        this.index = 0;
      }
      return;
    }
    if (depth === 1 && top === "{") {
      if (!this.expectValue) {
        if (ch === '"') {
          this.inStr = true;
          this.keyBuf = "";
        } else if (ch === ":") this.expectValue = true;
        else if (ch === "}") this.stack.pop();
        return;
      }
      this.expectValue = false;
      if (ch === "[") {
        this.stack.push("[");
        this.index = 0;
        return;
      }
      this.open(ch, 1);
      return;
    }
    // Inside a streamed array: at the root, or directly under a root key.
    if (ch === "]") {
      this.stack.pop();
      return;
    }
    if (ch === ",") return;
    this.open(ch, depth);
  }

  private open(ch: string, depth: number): void {
    this.unit = ch;
    this.unitDepth = depth;
    if (ch === '"') {
      this.unitKind = "string";
      this.inStr = true;
    } else if (ch === "{" || ch === "[") {
      this.unitKind = "container";
      this.stack.push(ch);
    } else this.unitKind = "scalar";
  }

  private close(): void {
    const text = this.unit || "";
    this.unit = null;
    this.finish(text);
  }

  private finish(text: string): void {
    let v: unknown;
    try {
      v = JSON.parse(text);
    } catch {
      return;
    }
    const inArray = this.stack[this.stack.length - 1] === "[";
    if (this.stack.length === 1 && inArray) this.emit({ k: "", i: this.index++, v });
    else if (inArray) this.emit({ k: this.key, i: this.index++, v });
    else this.emit({ k: this.key, v });
  }
}

/**
 * Stream mode. A request sent with the header "x-stream: 1" gets its answer as lines of JSON:
 * the pieces the model has finished so far ({t:"part"}), then the endpoint's usual answer ({t:"final"}).
 * The handlers do not change: the AI client below notices the open stream and feeds it.
 */
const liveStream = new AsyncLocalStorage<{ write: (line: unknown) => void }>();

router.use((req, res, next) => {
  if (req.headers["x-stream"] !== "1") return next();
  res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("X-Accel-Buffering", "no");
  const write = (line: unknown) => {
    if (!res.writableEnded) res.write(JSON.stringify(line) + "\n");
  };
  res.json = ((body: unknown) => {
    write({ t: "final", data: body });
    res.end();
    return res;
  }) as typeof res.json;
  write({ t: "open" });
  liveStream.run({ write }, next);
});

app.use(express.json({ limit: "10mb" }));

// Enable CORS for all API requests
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-stream");
  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }
  next();
});

// Initialize Gemini Client lazily or safely
/** How much the model may "think" before answering. The default (medium) is where most of the waiting came from. */
function thinkingFor(model: string, wanted?: string): string {
  // 3.7 Flash refuses MINIMAL.
  if (wanted === "MINIMAL" && !/3\.7|3\.8|gemini-4/.test(model)) return "MINIMAL";
  return "LOW";
}

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY environment variable is not defined on server.");
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });

  const plain = ai.models.generateContent.bind(ai.models);
  const streamed = ai.models.generateContentStream.bind(ai.models);

  const run = async (params: any) => {
    const sink = liveStream.getStore();
    const wantsJson = params?.config?.responseMimeType === "application/json";
    if (!sink || !wantsJson) return plain(params);
    // Same request, read as it is written: each finished piece goes to the waiting screen at once.
    const started = Date.now();
    let first = 0;
    const parts = new JsonParts((part) => {
      if (!first) first = Date.now() - started;
      sink.write({ t: "part", ...part });
    });
    let text = "";
    for await (const chunk of await streamed(params)) {
      const piece = chunk.text || "";
      text += piece;
      parts.push(piece);
    }
    console.log(`[tempo] primo pezzo ${(first / 1000).toFixed(1)}s, tutto ${((Date.now() - started) / 1000).toFixed(1)}s`);
    return { text };
  };

  (ai.models as any).generateContent = async (params: any) => {
    const { thinkingConfig, ...rest } = params?.config || {};
    const level = thinkingFor(String(params?.model || ""), thinkingConfig?.thinkingLevel);
    try {
      return await run({ ...params, config: { ...rest, thinkingConfig: { ...thinkingConfig, thinkingLevel: level } } });
    } catch (err: any) {
      // A model that does not know the setting must not break the lesson: ask again the old way.
      if (/thinking|INVALID_ARGUMENT|400/i.test(String(err?.message || err))) return run({ ...params, config: rest });
      throw err;
    }
  };
  return ai;
}

function cleanJsonOutput(text: string): string {
  let cleaned = text.trim();
  if (cleaned.startsWith("```json")) {
    cleaned = cleaned.replace(/^```json\s*/, "").replace(/\s*```$/, "");
  } else if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```\s*/, "").replace(/\s*```$/, "");
  }
  return cleaned;
}

// API Health Check with configuration info
router.get("/health", (req, res) => {
  const apiKey = process.env.GEMINI_API_KEY;
  const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  res.json({
    status: "ok",
    app: "Raccoonary",
    geminiConfigured: Boolean(apiKey && apiKey.trim().length > 0),
    environment: isVercel ? "vercel" : "node",
    timestamp: new Date().toISOString()
  });
});

// API 0: Generate Shared Content for Language Pair
router.post("/generate-shared-content", async (req, res) => {
  try {
    const { nativeLang = "it", targetLang = "en", nativeName = "Italiano", targetName = "Inglese" } = req.body;

    const ai = getGeminiClient();

    const cefrNote = targetLang === "ja" ? " (usa l'adattamento riconosciuto CEFR-J)" : "";
    const syllabusPrompt = `Genera un syllabus di grammatica per una persona di madrelingua ${nativeName} che impara ${targetName}, organizzato per livello CEFR (base A1-A2, intermedio B1-B2, avanzato C1-C2)${cefrNote}, stesso formato già usato per l'inglese: argomenti grammaticali specifici e realmente rilevanti per ${targetName}, non una traduzione degli argomenti inglesi.
Rispondi SOLO in JSON con la seguente struttura esatta:
{
  "base": [
    {
      "id": "string_univoco",
      "name": "Nome argomento",
      "level": "A1",
      "category": "Base",
      "summary": "Breve sintesi in ${nativeName}",
      "examples": ["1-2 frasi d'esempio in ${targetName}"]
    }
  ],
  "intermedio": [
    {
      "id": "string_univoco",
      "name": "Nome argomento",
      "level": "B1",
      "category": "Intermedio",
      "summary": "Breve sintesi in ${nativeName}",
      "examples": ["1-2 frasi d'esempio in ${targetName}"]
    }
  ],
  "avanzato": [
    {
      "id": "string_univoco",
      "name": "Nome argomento",
      "level": "C1",
      "category": "Avanzato",
      "summary": "Breve sintesi in ${nativeName}",
      "examples": ["1-2 frasi d'esempio in ${targetName}"]
    }
  ]
}`;

    const specialPrompt = `Per una persona di madrelingua ${nativeName} che impara ${targetName}, proponi 2-4 sezioni di approfondimento mirate alle difficoltà tipiche di questa combinazione di lingue (sul modello di "falsi amici" o "phrasal verbs" per l'inglese).
Alcune lingue non hanno equivalenti diretti di questi concetti: proponi solo sezioni realmente rilevanti, anche se sono diverse da quelle usate per l'inglese.
Per ciascuna sezione, genera anche una lista curata di partenza di 20-30 voci, con voce in ${targetName}, significato in ${nativeName}, ed esempio in ${targetName}.
Rispondi SOLO in JSON con la struttura esatta:
{
  "sezioni": [
    {
      "id": "string_univoco",
      "nome": "Nome Sezione in ${nativeName}",
      "voci": [
        { "voce": "...", "significato": "...", "esempio": "..." }
      ]
    }
  ]
}`;

    const irregularPrompt = `Se ${targetName} ha una categoria di verbi o coniugazioni irregolari paragonabile ai verbi irregolari inglesi (utile da imparare a memoria per un principiante), generane una lista dei principali con traduzione in ${nativeName}.
Se il concetto non si applica bene a questa lingua, rispondi con lista vuota e applicabile: false.
Rispondi SOLO in JSON con la seguente struttura esatta:
{
  "applicabile": true,
  "verbi": [
    { "base": "verbo", "pastSimple": "forma1", "pastParticiple": "forma2", "translation": "traduzione in ${nativeName}" }
  ]
}`;

    const [syllabusRes, specialRes, irregularRes] = await Promise.all([
      ai.models.generateContent({
        model: "gemini-3.6-flash",
        contents: syllabusPrompt,
        config: { responseMimeType: "application/json" },
      }),
      ai.models.generateContent({
        model: "gemini-3.6-flash",
        contents: specialPrompt,
        config: { responseMimeType: "application/json" },
      }),
      ai.models.generateContent({
        model: "gemini-3.6-flash",
        contents: irregularPrompt,
        config: { responseMimeType: "application/json" },
      }),
    ]);

    const syllabusData = JSON.parse(cleanJsonOutput(syllabusRes.text || "{}"));
    const specialData = JSON.parse(cleanJsonOutput(specialRes.text || "{}"));
    const irregularData = JSON.parse(cleanJsonOutput(irregularRes.text || "{}"));

    res.json({
      syllabus: {
        base: syllabusData.base || [],
        intermedio: syllabusData.intermedio || [],
        avanzato: syllabusData.avanzato || [],
      },
      specialSections: specialData.sezioni || [],
      irregularVerbsEquivalent: {
        applicabile: irregularData.applicabile ?? false,
        verbi: irregularData.verbi || [],
      },
      generatedAt: Date.now(),
      generatedBy: "gemini",
    });
  } catch (err: any) {
    console.error("Error generating shared content:", err);
    res.status(500).json({ error: err.message || "Failed to generate shared content" });
  }
});

// API 0.5: Generate UI Translations for Native Language
router.post("/generate-ui-translations", async (req, res) => {
  try {
    const { nativeLang = "en", nativeName = "English", masterTranslations } = req.body;
    const ai = getGeminiClient();

    if (!masterTranslations || typeof masterTranslations !== "object") {
      return res.status(400).json({ error: "masterTranslations object is required" });
    }

    const prompt = `Traduci il seguente dizionario di stringhe UI in lingua ${nativeName} (${nativeLang}).
Le stringhe originali sono in italiano. Mantieni le chiavi ESATTAMENTE invariate e traduci solo i valori.
Preserva i placeholder come {word}, {count}, {name}, {level} e tutte le emoji.
Restituisci SOLO un oggetto JSON con le stesse chiavi e i valori tradotti.

Dizionario:
${JSON.stringify(masterTranslations, null, 2)}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const parsed = JSON.parse(cleanJsonOutput(response.text || "{}"));
    res.json({ translations: parsed });
  } catch (err: any) {
    console.error("Error generating UI translations:", err);
    res.status(500).json({ error: err.message || "Failed to generate UI translations" });
  }
});

// Helper: Tiered Fallback Suggested Vocabulary per CEFR Level
function getFallbackSuggestedVocab(level: string = "A1"): Array<{ termine: string; traduzione: string; esempio: string; esempioTraduzione?: string }> {
  const norm = (level || "A1").toUpperCase().trim();
  const pool: Record<string, Array<{ termine: string; traduzione: string; esempio: string; esempioTraduzione?: string }>> = {
    A1: [
      { termine: "schedule", traduzione: "programma / orario", esempio: "What is your schedule for today?", esempioTraduzione: "Qual è il tuo programma per oggi?" },
      { termine: "neighbor", traduzione: "vicino di casa", esempio: "My neighbor is very friendly.", esempioTraduzione: "Il mio vicino è molto amichevole." },
      { termine: "breakfast", traduzione: "colazione", esempio: "I have breakfast at seven o'clock.", esempioTraduzione: "Faccio colazione alle sette." },
      { termine: "weekend", traduzione: "fine settimana", esempio: "We can meet during the weekend.", esempioTraduzione: "Possiamo vederci durante il fine settimana." },
      { termine: "journey", traduzione: "viaggio / tragitto", esempio: "Have a safe journey!", esempioTraduzione: "Fai un buon viaggio!" },
      { termine: "weather", traduzione: "tempo atmosferico", esempio: "The weather is sunny and warm.", esempioTraduzione: "Il tempo è soleggiato e caldo." },
      { termine: "kitchen", traduzione: "cucina", esempio: "She is cooking in the kitchen.", esempioTraduzione: "Sta cucinando in cucina." },
      { termine: "ticket", traduzione: "biglietto", esempio: "I need a bus ticket to the station.", esempioTraduzione: "Mi serve un biglietto dell'autobus per la stazione." },
      { termine: "market", traduzione: "mercato", esempio: "Let's buy fresh fruit at the market.", esempioTraduzione: "Compriamo frutta fresca al mercato." },
      { termine: "luggage", traduzione: "bagaglio / valigie", esempio: "Please keep your luggage with you.", esempioTraduzione: "Tieni i bagagli con te per favore." },
      { termine: "umbrella", traduzione: "ombrello", esempio: "Take an umbrella because it might rain.", esempioTraduzione: "Prendi un ombrello perché potrebbe piovere." },
      { termine: "address", traduzione: "indirizzo", esempio: "Could you write down your address?", esempioTraduzione: "Potresti annotare il tuo indirizzo?" }
    ],
    A2: [
      { termine: "improve", traduzione: "migliorare", esempio: "I want to improve my speaking skills.", esempioTraduzione: "Voglio migliorare le mie abilità nel parlato." },
      { termine: "advice", traduzione: "consiglio / consigli", esempio: "Can you give me some advice?", esempioTraduzione: "Puoi darmi qualche consiglio?" },
      { termine: "appointment", traduzione: "appuntamento", esempio: "I have a dentist appointment at 3 PM.", esempioTraduzione: "Ho un appuntamento dal dentista alle 15:00." },
      { termine: "borrow", traduzione: "prendere in prestito", esempio: "Can I borrow your pen for a minute?", esempioTraduzione: "Posso prendere in prestito la tua penna per un minuto?" },
      { termine: "opportunity", traduzione: "opportunità", esempio: "This job is a great opportunity.", esempioTraduzione: "Questo lavoro è una grande opportunità." },
      { termine: "describe", traduzione: "descrivere", esempio: "Can you describe the picture?", esempioTraduzione: "Puoi descrivere l'immagine?" },
      { termine: "celebrate", traduzione: "festeggiare / celebrare", esempio: "We celebrate birthdays with cake.", esempioTraduzione: "Festeggiamo i compleanni con una torta." },
      { termine: "customer", traduzione: "cliente", esempio: "The shop assistant helped the customer.", esempioTraduzione: "Il commesso ha aiutato il cliente." },
      { termine: "explain", traduzione: "spiegare", esempio: "Can you explain the rules to me?", esempioTraduzione: "Puoi spiegarmi le regole?" },
      { termine: "invitation", traduzione: "invito", esempio: "Thanks for the party invitation.", esempioTraduzione: "Grazie per l'invito alla festa." },
      { termine: "environment", traduzione: "ambiente", esempio: "We must protect the environment.", esempioTraduzione: "Dobbiamo proteggere l'ambiente." },
      { termine: "passenger", traduzione: "passeggero", esempio: "All passengers must fasten seatbelts.", esempioTraduzione: "Tutti i passeggeri devono allacciare le cinture." }
    ],
    B1: [
      { termine: "reliable", traduzione: "affidabile", esempio: "She is a very reliable teammate.", esempioTraduzione: "È una compagna di squadra molto affidabile." },
      { termine: "achieve", traduzione: "raggiungere / conseguire", esempio: "You can achieve your goals with persistence.", esempioTraduzione: "Puoi raggiungere i tuoi obiettivi con la perseveranza." },
      { termine: "convenient", traduzione: "comodo / pratico", esempio: "The subway station is very convenient.", esempioTraduzione: "La stazione della metro è molto comoda." },
      { termine: "essential", traduzione: "fondamentale / essenziale", esempio: "Water is essential for life.", esempioTraduzione: "L'acqua è essenziale per la vita." },
      { termine: "persuade", traduzione: "persuadere / convincere", esempio: "He tried to persuade them to join.", esempioTraduzione: "Ha cercato di convincerli a partecipare." },
      { termine: "complain", traduzione: "lamentarsi / reclamare", esempio: "Customers rarely complain about our service.", esempioTraduzione: "I clienti raramente si lamentano del nostro servizio." },
      { termine: "encourage", traduzione: "incoraggiare", esempio: "Teachers encourage students to read more.", esempioTraduzione: "Gli insegnanti incoraggiano gli studenti a leggere di più." },
      { termine: "destination", traduzione: "destinazione / meta", esempio: "Our holiday destination was beautiful.", esempioTraduzione: "La meta delle nostre vacanze era bellissima." },
      { termine: "hesitate", traduzione: "esitare / indugiare", esempio: "Do not hesitate to ask questions.", esempioTraduzione: "Non esitare a fare domande." },
      { termine: "solution", traduzione: "soluzione", esempio: "We need a quick solution to the issue.", esempioTraduzione: "Ci serve una soluzione rapida al problema." },
      { termine: "challenging", traduzione: "impegnativo / stimolante", esempio: "The project was difficult but challenging.", esempioTraduzione: "Il progetto era difficile ma stimolante." },
      { termine: "atmosphere", traduzione: "atmosfera / ambiente", esempio: "The café has a cozy atmosphere.", esempioTraduzione: "Il caffè ha un'atmosfera accogliente." }
    ],
    B2: [
      { termine: "overcome", traduzione: "superare / sormontare", esempio: "Together we can overcome any obstacle.", esempioTraduzione: "Insieme possiamo superare qualsiasi ostacolo." },
      { termine: "insight", traduzione: "intuizione / visione profonda", esempio: "Her lecture gave us valuable insights.", esempioTraduzione: "La sua conferenza ci ha dato spunti preziosi." },
      { termine: "reluctant", traduzione: "riluttante / restio", esempio: "He was reluctant to admit his mistake.", esempioTraduzione: "Era restio ad ammettere il suo errore." },
      { termine: "subtle", traduzione: "sottile / impercettibile", esempio: "There is a subtle difference between the two terms.", esempioTraduzione: "C'è una sottile differenza tra i due termini." },
      { termine: "comprehensive", traduzione: "esaustivo / completo", esempio: "They provided a comprehensive guide.", esempioTraduzione: "Hanno fornito una guida esaustiva." },
      { termine: "accurate", traduzione: "accurato / preciso", esempio: "The measurements were completely accurate.", esempioTraduzione: "Le misurazioni erano completamente precise." },
      { termine: "feasible", traduzione: "fattibile / attuabile", esempio: "The proposed timeline is completely feasible.", esempioTraduzione: "La tempistica proposta è del tutto fattibile." },
      { termine: "enhance", traduzione: "potenziare / migliorare", esempio: "This technique enhances overall memory recall.", esempioTraduzione: "Questa tecnica potenzia la memoria complessiva." },
      { termine: "inevitable", traduzione: "inevitabile", esempio: "Technological advancement is inevitable.", esempioTraduzione: "Il progresso tecnologico è inevitabile." },
      { termine: "emphasize", traduzione: "enfatizzare / sottolineare", esempio: "The report emphasizes the need for change.", esempioTraduzione: "Il rapporto sottolinea la necessità di cambiare." },
      { termine: "sustainable", traduzione: "sostenibile", esempio: "We are moving toward sustainable energy sources.", esempioTraduzione: "Ci stiamo muovendo verso fonti di energia sostenibili." },
      { termine: "contradict", traduzione: "contraddire", esempio: "The results contradict previous hypotheses.", esempioTraduzione: "I risultati contraddicono le ipotesi precedenti." }
    ],
    C1: [
      { termine: "inevitable", traduzione: "inevitabile", esempio: "Change is an inevitable part of growth.", esempioTraduzione: "Il cambiamento è una parte inevitabile della crescita." },
      { termine: "nuance", traduzione: "sfumatura / sottigliezza", esempio: "Pay attention to the nuances of native speech.", esempioTraduzione: "Fai attenzione alle sfumature del parlato madrelingua." },
      { termine: "eloquent", traduzione: "eloquente / espressivo", esempio: "He delivered an eloquent presentation.", esempioTraduzione: "Ha tenuto una presentazione eloquente." },
      { termine: "pivotal", traduzione: "fondamentale / cardine", esempio: "This decision marked a pivotal moment.", esempioTraduzione: "Questa decisione ha segnato un momento cardine." },
      { termine: "scrutinize", traduzione: "esaminare attentamente", esempio: "The committee will scrutinize every detail.", esempioTraduzione: "Il comitato esaminerà attentamente ogni dettaglio." },
      { termine: "unprecedented", traduzione: "senza precedenti", esempio: "We are witnessing unprecedented progress.", esempioTraduzione: "Stiamo assistendo a un progresso senza precedenti." },
      { termine: "pragmatic", traduzione: "pragmatico / realistico", esempio: "We need a pragmatic approach to resolve this.", esempioTraduzione: "Ci serve un approccio pragmatico per risolvere la cosa." },
      { termine: "resilience", traduzione: "resilienza / capacità di ripresa", esempio: "The team showed remarkable resilience during crisis.", esempioTraduzione: "La squadra ha mostrato una notevole resilienza durante la crisi." },
      { termine: "ambiguous", traduzione: "ambiguo / equivocabile", esempio: "The wording in the contract was ambiguous.", esempioTraduzione: "La formulazione nel contratto era ambigua." },
      { termine: "pervasive", traduzione: "pervasivo / diffuso", esempio: "Social media has a pervasive influence on society.", esempioTraduzione: "I social media hanno un'influenza pervasiva sulla società." },
      { termine: "scrutiny", traduzione: "attento esame / scrutinio", esempio: "The proposal will come under close scrutiny.", esempioTraduzione: "La proposta sarà sottoposta a un attento esame." },
      { termine: "advocate", traduzione: "sostenere / farsi promotore", esempio: "Scientists advocate for swift climate action.", esempioTraduzione: "Gli scienziati promuovono un'azione climatica tempestiva." }
    ],
    C2: [
      { termine: "ubiquitous", traduzione: "onnipresente / ubiquo", esempio: "Smartphones have become ubiquitous in daily life.", esempioTraduzione: "Gli smartphone sono diventati onnipresenti nella vita quotidiana." },
      { termine: "quintessential", traduzione: "rappresentativo / per eccellenza", esempio: "It is the quintessential example of modern architecture.", esempioTraduzione: "È l'esempio per eccellenza dell'architettura moderna." },
      { termine: "fastidious", traduzione: "meticoloso / pignolo", esempio: "He is fastidious about grammatical precision.", esempioTraduzione: "È pignolo riguardo alla precisione grammaticale." },
      { termine: "ephemeral", traduzione: "effimero / fugace", esempio: "Fame can often be ephemeral.", esempioTraduzione: "La fama spesso può essere effimera." },
      { termine: "juxtaposition", traduzione: "accostamento / contrapposizione", esempio: "The juxtaposition of old and new created a striking effect.", esempioTraduzione: "L'accostamento di antico e nuovo ha creato un effetto sorprendente." },
      { termine: "discombobulate", traduzione: "disorientare / confondere", esempio: "The sudden change of plans discombobulated everyone.", esempioTraduzione: "L'improvviso cambio di piani ha confuso tutti." },
      { termine: "serendipity", traduzione: "serendipità / felice scoperta fortuita", esempio: "Finding this book was sheer serendipity.", esempioTraduzione: "Trovare questo libro è stata pura serendipità." },
      { termine: "obfuscate", traduzione: "offuscare / rendere oscuro", esempio: "They tried to obfuscate the real meaning.", esempioTraduzione: "Hanno cercato di offuscare il significato reale." },
      { termine: "tenacious", traduzione: "tenace / perseverante", esempio: "Her tenacious pursuit of truth inspired many.", esempioTraduzione: "La sua tenace ricerca della verità ha ispirato molti." },
      { termine: "mellifluous", traduzione: "melifluo / soavemente armonico", esempio: "The speaker had a calm, mellifluous tone.", esempioTraduzione: "Il relatore aveva un tono calmo e melodioso." },
      { termine: "magnanimous", traduzione: "magnanimo / generoso d'animo", esempio: "He was magnanimous in victory.", esempioTraduzione: "Fu magnanimo nella vittoria." },
      { termine: "clandestine", traduzione: "clandestino / segreto", esempio: "They held a clandestine gathering at dusk.", esempioTraduzione: "Hanno tenuto un incontro clandestino al tramonto." }
    ]
  };
  return pool[norm] || pool["A1"];
}

// API 0.8: Generate Suggested Vocab according to active CEFR Level
router.post("/generate-suggested-vocab", async (req, res) => {
  try {
    const {
      count = 10,
      level = "A1",
      targetLang = "en",
      nativeLang = "it",
      targetName = "Inglese",
      nativeName = "Italiano",
      existingTerms = [],
      topic = ""
    } = req.body;

    const ai = getGeminiClient();
    const topicLine = typeof topic === "string" && topic.trim() ? ` sul tema "${topic.trim().slice(0, 80)}"` : "";
    const prompt = `Genera ${count} parole o espressioni ${targetName}${topicLine} di difficoltà CEFR ${level} (non parole base per principianti assoluti, a meno che il livello attivo non sia proprio A1), con traduzione ${nativeName} ed esempio d'uso.
${Array.isArray(existingTerms) && existingTerms.length > 0 ? `Non includere queste parole già note all'utente: ${existingTerms.slice(0, 40).join(", ")}.` : ""}
Destinatario: studente di madrelingua ${nativeName} che studia ${targetName}.
Per ogni voce aggiungi "esempioTraduzione": la traduzione in ${nativeName} della frase di esempio.
Rispondi SOLO in JSON: [{"termine": "...", "traduzione": "...", "esempio": "...", "esempioTraduzione": "..."}]`;

    const response = await ai.models.generateContent({
      model: "gemini-3.7-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const parsed = JSON.parse(cleanJsonOutput(response.text || "[]"));
    const validItems = Array.isArray(parsed)
      ? parsed.filter((item: any) => item && typeof item.termine === "string" && item.termine.trim().length > 0 && typeof item.traduzione === "string" && item.traduzione.trim().length > 0)
      : [];

    if (validItems.length > 0) {
      return res.json({ items: validItems });
    }

    res.json({ items: getFallbackSuggestedVocab(level).slice(0, count) });
  } catch (err: any) {
    console.error("Error generating suggested vocab for level:", err);
    res.json({ items: getFallbackSuggestedVocab(req.body.level || "A1").slice(0, req.body.count || 10) });
  }
});

// API 1: Evaluate Answer (Non-rigid Spaced Repetition)
router.post("/evaluate-answer", async (req, res) => {
  try {
    const { term, translation, userAnswer, synonyms = [] } = req.body;

    if (!term || !translation || userAnswer === undefined) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    const ai = getGeminiClient();
    const prompt = `Valuta se la risposta data dall'utente per la traduzione di una parola o frase è semanticamente corretta.
Termine da tradurre: "${term}"
Traduzione di riferimento: "${translation}"
Sinonimi/Alternative accettabili: ${JSON.stringify(synonyms)}
Risposta data dall'utente: "${userAnswer}"

Criteri di valutazione:
- Sii flessibile con piccoli errori di battitura (typo lievi, accenti mancanti, punteggiatura).
- Accetta sinonimi validi e risposte semanticamente corrette anche se non identiche alla parola di riferimento.
- Considera parzialmente corretta se il significato è quasi centrato ma con una sfumatura imprecisa.
- Spiega in una riga gentile in italiano perché è corretta o cosa si poteva migliorare.

Rispondi SOLO in formato JSON con la seguente struttura:
{
  "isCorrect": boolean,
  "score": number (da 0 a 1, es. 1 per perfetto, 0.8 per typo lieve, 0 per errato),
  "feedback": "Spiegazione breve e incoraggiante in italiano",
  "detectedTypo": boolean (true se c'è solo un typo lieve)
}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const rawText = response.text || "{}";
    res.json(JSON.parse(cleanJsonOutput(rawText)));
  } catch (err: any) {
    console.error("Error evaluating answer:", err);
    res.status(500).json({ error: err.message || "Evaluation failed" });
  }
});

// API 1.5: Generate Plausible Distractors for Vocab Quizzes
router.post("/generate-vocab-distractors", async (req, res) => {
  try {
    const { term, translation } = req.body;

    if (!term || !translation) {
      return res.status(400).json({ error: "Missing required fields (term, translation)" });
    }

    const ai = getGeminiClient();
    const prompt = `Genera 3 risposte SBAGLIATE per un quiz a scelta multipla sulla traduzione di "${term}" (risposta corretta: "${translation}").
Devono essere trabocchetti veri, nella stessa lingua e forma della risposta corretta, scelti così:
1. il significato di una parola che si scrive o suona quasi come "${term}";
2. un falso amico (una parola che assomiglia a "${term}" o alla sua traduzione ma vuol dire altro);
3. una parola dello stesso campo che gli studenti scambiano con questa.
Stessa parte del discorso, lunghezza e registro simili alla risposta corretta. Nessuna deve essere un sinonimo o una traduzione accettabile di "${term}": se hai un dubbio, scartala.
Rispondi SOLO in JSON: {"opzioniSbagliate": ["...", "...", "..."]}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const rawText = response.text || "{}";
    const parsed = JSON.parse(cleanJsonOutput(rawText));
    const rawOptions = Array.isArray(parsed.opzioniSbagliate) ? parsed.opzioniSbagliate : [];
    const cleanTranslation = String(translation).trim().toLowerCase();
    const filteredOptions = rawOptions
      .map((opt: any) => (typeof opt === "string" ? opt.trim() : ""))
      .filter((opt: string) => opt.length > 0 && opt.toLowerCase() !== cleanTranslation)
      .slice(0, 3);

    res.json({ opzioniSbagliate: filteredOptions });
  } catch (err: any) {
    console.error("Error generating vocab distractors:", err);
    res.status(500).json({ error: err.message || "Failed to generate distractors", opzioniSbagliate: [] });
  }
});

// Helper: Fallback Grammar Exercises (10 varied questions)
function getFallbackGrammarExercises(topicName: string, level: string = "A1") {
  return [
    {
      id: "ex_1",
      tipo: "multiple_choice",
      type: "multiple_choice",
      domanda: `Completa la frase (${topicName}): "She ___ to work by bus every morning."`,
      question: `Completa la frase (${topicName}): "She ___ to work by bus every morning."`,
      opzioni: ["goes", "go", "going", "gone"],
      options: ["goes", "go", "going", "gone"],
      rispostaCorretta: "goes",
      correctAnswer: "goes",
      spiegazione: "Con la terza persona singolare si usa la desinenza 'goes'.",
      explanation: "Con la terza persona singolare si usa la desinenza 'goes'."
    },
    {
      id: "ex_2",
      tipo: "fill_in_blank",
      type: "fill_in_blank",
      domanda: `Completa la frase (${topicName}): "They ___ (not / see) that film yesterday."`,
      question: `Completa la frase (${topicName}): "They ___ (not / see) that film yesterday."`,
      rispostaCorretta: "did not see",
      correctAnswer: "did not see",
      opzioni: [],
      options: [],
      spiegazione: "Nel passato negativo si usa l'ausiliare 'did not' seguito dalla forma base del verbo.",
      explanation: "Nel passato negativo si usa l'ausiliare 'did not' seguito dalla forma base del verbo."
    },
    {
      id: "ex_3",
      tipo: "multiple_choice",
      type: "multiple_choice",
      domanda: `Scegli l'opzione corretta (${topicName}): "I have ___ finished my homework."`,
      question: `Scegli l'opzione corretta (${topicName}): "I have ___ finished my homework."`,
      opzioni: ["already", "yet", "still", "ever"],
      options: ["already", "yet", "still", "ever"],
      rispostaCorretta: "already",
      correctAnswer: "already",
      spiegazione: "'Already' si colloca tra ausiliare e participio passato nelle frasi affermative.",
      explanation: "'Already' si colloca tra ausiliare e participio passato nelle frasi affermative."
    },
    {
      id: "ex_4",
      tipo: "fill_in_blank",
      type: "fill_in_blank",
      domanda: `Completa la frase (${topicName}): "If it rains tomorrow, we ___ (stay) at home."`,
      question: `Completa la frase (${topicName}): "If it rains tomorrow, we ___ (stay) at home."`,
      rispostaCorretta: "will stay",
      correctAnswer: "will stay",
      opzioni: [],
      options: [],
      spiegazione: "Nel periodo ipotetico di 1° tipo la frase principale usa 'will + verbo'.",
      explanation: "Nel periodo ipotetico di 1° tipo la frase principale usa 'will + verbo'."
    },
    {
      id: "ex_5",
      tipo: "multiple_choice",
      type: "multiple_choice",
      domanda: `Scegli la forma corretta (${topicName}): "This book is ___ than that one."`,
      question: `Scegli la forma corretta (${topicName}): "This book is ___ than that one."`,
      opzioni: ["more interesting", "interestinger", "most interesting", "as interesting"],
      options: ["more interesting", "interestinger", "most interesting", "as interesting"],
      rispostaCorretta: "more interesting",
      correctAnswer: "more interesting",
      spiegazione: "Per gli aggettivi lunghi il comparativo di maggioranza si forma con 'more'.",
      explanation: "Per gli aggettivi lunghi il comparativo di maggioranza si forma con 'more'."
    },
    {
      id: "ex_6",
      tipo: "fill_in_blank",
      type: "fill_in_blank",
      domanda: `Completa la frase (${topicName}): "He ___ (live) in London since 2018."`,
      question: `Completa la frase (${topicName}): "He ___ (live) in London since 2018."`,
      rispostaCorretta: "has lived",
      correctAnswer: "has lived",
      opzioni: [],
      options: [],
      spiegazione: "Con 'since' e un'azione continuativa si usa il Present Perfect ('has lived').",
      explanation: "Con 'since' e un'azione continuativa si usa il Present Perfect ('has lived')."
    },
    {
      id: "ex_7",
      tipo: "multiple_choice",
      type: "multiple_choice",
      domanda: `Quale forma verbale è corretta (${topicName}): "While I ___ the book, the phone rang."`,
      question: `Quale forma verbale è corretta (${topicName}): "While I ___ the book, the phone rang."`,
      opzioni: ["was reading", "read", "have read", "had read"],
      options: ["was reading", "read", "have read", "had read"],
      rispostaCorretta: "was reading",
      correctAnswer: "was reading",
      spiegazione: "Per un'azione in corso interrotta da un evento puntuale si usa il Past Continuous.",
      explanation: "Per un'azione in corso interrotta da un evento puntuale si usa il Past Continuous."
    },
    {
      id: "ex_8",
      tipo: "fill_in_blank",
      type: "fill_in_blank",
      domanda: `Inserisci la preposizione corretta (${topicName}): "We usually meet ___ Friday evening."`,
      question: `Inserisci la preposizione corretta (${topicName}): "We usually meet ___ Friday evening."`,
      rispostaCorretta: "on",
      correctAnswer: "on",
      opzioni: [],
      options: [],
      spiegazione: "Con i giorni della settimana si impiega la preposizione 'on'.",
      explanation: "Con i giorni della settimana si impiega la preposizione 'on'."
    },
    {
      id: "ex_9",
      tipo: "multiple_choice",
      type: "multiple_choice",
      domanda: `Scegli il modale corretto (${topicName}): "You ___ smoke inside the building; it is forbidden."`,
      question: `Scegli il modale corretto (${topicName}): "You ___ smoke inside the building; it is forbidden."`,
      opzioni: ["must not", "don't have to", "might not", "should"],
      options: ["must not", "don't have to", "might not", "should"],
      rispostaCorretta: "must not",
      correctAnswer: "must not",
      spiegazione: "'Must not' esprime divieto categorico.",
      explanation: "'Must not' esprime divieto categorico."
    },
    {
      id: "ex_10",
      tipo: "fill_in_blank",
      type: "fill_in_blank",
      domanda: `Completa la forma passiva (${topicName}): "The letter ___ (send) by express courier yesterday."`,
      question: `Completa la forma passiva (${topicName}): "The letter ___ (send) by express courier yesterday."`,
      rispostaCorretta: "was sent",
      correctAnswer: "was sent",
      opzioni: [],
      options: [],
      spiegazione: "Il passivo passato semplice si compone di 'was' + participio passato 'sent'.",
      explanation: "Il passivo passato semplice si compone di 'was' + participio passato 'sent'."
    }
  ];
}

// API 1.6: Tailor-made wrong answers for a whole review session (one call, results are saved on each word)
router.post("/generate-confusables", async (req, res) => {
  try {
    const { items, targetName = "inglese", nativeName = "italiano" } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "items is required", voci: [] });
    }
    const batch = items
      .filter((i: any) => i && typeof i.id === "string" && typeof i.term === "string" && typeof i.translation === "string")
      .slice(0, 25)
      .map((i: any) => ({ id: i.id, voce: i.term.slice(0, 80), traduzione: i.translation.slice(0, 120) }));

    const ai = getGeminiClient();
    const prompt = `Sei un insegnante di ${targetName} per studenti di madrelingua ${nativeName}. Stai preparando le risposte SBAGLIATE di un quiz a scelta multipla: devono essere trabocchetti veri, non parole a caso.

Per ogni voce proponi 4 "trabocchetti": parole o espressioni in ${targetName} che uno studente ${nativeName} confonde davvero con la voce. Usa, in quest'ordine di preferenza:
1. grafia o suono molto simile (es. thorough / through / though / tough);
2. falsi amici: parole la cui forma ricorda la TRADUZIONE della voce (es. per "sensible" = ragionevole, il trabocchetto è "sensitive" = sensibile);
3. parole dello stesso campo che lo studente scambia ma che significano un'altra cosa (es. borrow / lend, rise / raise).

Regole obbligatorie:
- Stessa parte del discorso e stessa forma della voce (se la voce è un verbo con "to", anche i trabocchetti hanno "to").
- Ogni trabocchetto deve avere un significato CHIARAMENTE DIVERSO: non deve mai essere un sinonimo della voce, né una traduzione accettabile della sua traduzione. Se hai un dubbio, scartalo.
- "traduzione": 1-3 parole in ${nativeName}, stesso registro e lunghezza simile alla traduzione della voce.
- Niente ripetizioni e non ripetere la voce stessa.

Voci:
${JSON.stringify(batch)}

Rispondi SOLO in JSON: {"voci":[{"id":"...","trabocchetti":[{"termine":"...","traduzione":"..."}]}]}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: prompt,
      config: { responseMimeType: "application/json" },
    });

    const parsed = JSON.parse(cleanJsonOutput(response.text || "{}"));
    const rawList = Array.isArray(parsed.voci) ? parsed.voci : [];
    const knownIds = new Set(batch.map((b: any) => b.id));
    const voci = rawList
      .filter((v: any) => v && knownIds.has(v.id))
      .map((v: any) => ({
        id: v.id,
        trabocchetti: (Array.isArray(v.trabocchetti) ? v.trabocchetti : [])
          .map((t: any) => ({
            term: typeof t?.termine === "string" ? t.termine.trim() : "",
            translation: typeof t?.traduzione === "string" ? t.traduzione.trim() : "",
          }))
          .filter((t: any) => t.term && t.translation)
          .slice(0, 5),
      }));
    res.json({ voci });
  } catch (err: any) {
    console.error("Error generating confusables:", err);
    res.status(500).json({ error: err.message || "Failed to generate confusables", voci: [] });
  }
});

// API 1.7: Phonetics and a tip for each word of a pronunciation session
router.post("/pronunciation-pack", async (req, res) => {
  try {
    const { items, targetName = "inglese", nativeName = "italiano" } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "items is required", voci: [] });
    }
    const batch = items
      .filter((i: any) => i && typeof i.id === "string" && typeof i.term === "string")
      .slice(0, 20)
      .map((i: any) => ({ id: i.id, voce: i.term.slice(0, 160) }));

    const ai = getGeminiClient();
    const prompt = `Sei un insegnante di pronuncia di ${targetName} per madrelingua ${nativeName}.
Per ogni voce restituisci:
- "ipa": trascrizione fonetica IPA tra barre (pronuncia standard, es. "/ˈθʌr.ə/"). Per una frase, la trascrizione dell'intera frase.
- "consiglio": UNA frase breve in ${nativeName} sull'errore tipico che un ${nativeName} fa su questa voce e come evitarlo (posizione della lingua, accento della parola, lettere mute, vocali lunghe/corte). Concreto, niente generalità.

Voci:
${JSON.stringify(batch)}

Rispondi SOLO in JSON: {"voci":[{"id":"...","ipa":"/.../","consiglio":"..."}]}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: prompt,
      config: { responseMimeType: "application/json" },
    });
    const parsed = JSON.parse(cleanJsonOutput(response.text || "{}"));
    const knownIds = new Set(batch.map((b: any) => b.id));
    const voci = (Array.isArray(parsed.voci) ? parsed.voci : [])
      .filter((v: any) => v && knownIds.has(v.id))
      .map((v: any) => ({
        id: v.id,
        ipa: typeof v.ipa === "string" ? v.ipa.trim() : "",
        tip: typeof v.consiglio === "string" ? v.consiglio.trim() : "",
      }));
    res.json({ voci });
  } catch (err: any) {
    console.error("Error generating pronunciation pack:", err);
    res.status(500).json({ error: err.message || "Failed to generate pronunciation pack", voci: [] });
  }
});

// API 1.8: Listen to the learner's recording and judge the pronunciation
router.post("/assess-pronunciation", async (req, res) => {
  try {
    const { audioBase64, mimeType = "audio/wav", text, targetName = "inglese", nativeName = "italiano" } = req.body || {};
    if (!audioBase64 || typeof audioBase64 !== "string" || !text || typeof text !== "string") {
      return res.status(400).json({ error: "audioBase64 and text are required" });
    }
    if (audioBase64.length > 6_000_000) {
      return res.status(413).json({ error: "Recording too long" });
    }

    const ai = getGeminiClient();
    const prompt = `Ascolta la registrazione. Uno studente di madrelingua ${nativeName} sta provando a pronunciare in ${targetName}: "${text.slice(0, 300)}".

Valuta SOLO quello che senti davvero nell'audio, con severità onesta: non essere indulgente e non dare per buona una parola solo perché sai quale doveva essere.
- Se l'audio è vuoto, è solo rumore o non contiene un tentativo riconoscibile, rispondi con "udibile": false e "punteggio": 0.
- "sentito": scrivi quello che lo studente ha detto così come suona (se una parola è storpiata, scrivila come l'hai sentita).
- "punteggio": da 0 a 100. 90+ = quasi madrelingua; 75-89 = chiaro, con accento; 50-74 = comprensibile ma con suoni sbagliati; sotto 50 = difficile da capire o parola sbagliata.
- "parole": per ogni parola del testo atteso, "ok" true/false e, se false, una "nota" brevissima in ${nativeName} sul suono sbagliato (es. "th detto come t", "accento sulla sillaba sbagliata", "i corta detta lunga").
- "consiglio": una sola frase in ${nativeName}, concreta, sulla cosa più importante da correggere. Se è tutto giusto, dillo in poche parole.

Rispondi SOLO in JSON:
{"udibile": true, "sentito": "...", "punteggio": 0, "parole": [{"parola": "...", "ok": true, "nota": ""}], "consiglio": "..."}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.7-flash",
      contents: [
        {
          role: "user",
          parts: [{ inlineData: { mimeType, data: audioBase64 } }, { text: prompt }],
        },
      ],
      config: { responseMimeType: "application/json" },
    });

    const parsed = JSON.parse(cleanJsonOutput(response.text || "{}"));
    const audible = parsed.udibile !== false;
    const rawScore = Number(parsed.punteggio);
    res.json({
      audible,
      heard: typeof parsed.sentito === "string" ? parsed.sentito : "",
      score: audible && Number.isFinite(rawScore) ? Math.max(0, Math.min(100, Math.round(rawScore))) : 0,
      words: (Array.isArray(parsed.parole) ? parsed.parole : [])
        .map((w: any) => ({
          word: typeof w?.parola === "string" ? w.parola : "",
          ok: w?.ok !== false,
          note: typeof w?.nota === "string" ? w.nota : "",
        }))
        .filter((w: any) => w.word),
      tip: typeof parsed.consiglio === "string" ? parsed.consiglio : "",
    });
  } catch (err: any) {
    console.error("Error assessing pronunciation:", err);
    res.status(500).json({ error: err.message || "Assessment failed" });
  }
});

// API 2: Generate Grammar Exercises
router.post("/generate-grammar", async (req, res) => {
  try {
    const { topicName, level = "A1", targetLang = "en", nativeLang = "it", targetName = "Inglese", nativeName = "Italiano", skipTheory = false, count = 10, avoid = [] } = req.body;
    const howMany = Math.max(3, Math.min(10, Number(count) || 10));
    const avoidList = (Array.isArray(avoid) ? avoid : []).filter((x: any) => typeof x === "string" && x.trim()).slice(0, 20).map((x: string) => x.trim().slice(0, 140));
    if (!topicName) {
      return res.status(400).json({ error: "topicName is required" });
    }

    const ai = getGeminiClient();
    const prompt = `Genera una lezione e ${howMany} esercizi di grammatica su: "${topicName}" (livello CEFR ${level}).
Destinatario: studente di madrelingua ${nativeName} (${nativeLang}) che impara ${targetName} (${targetLang}).

1. "theory": spiegazione in ${nativeName}, in Markdown semplice (titoletti con ##, elenchi con -, **grassetto**, al massimo una tabella). Breve e concreta: quando si usa, come si forma, 3-4 esempi in ${targetName} con traduzione, e l'errore tipico che fa un ${nativeName} con la forma giusta accanto.

2. "exercises": ${howMany} esercizi in ordine di difficoltà crescente: prima riconoscere (multiple_choice), poi completare (fill_in_blank), infine costruire (sentence_reorder). Circa 4 + 3 + 3. Frasi tutte diverse, in contesti quotidiani diversi, lessico di livello ${level}.

REGOLE PER TIPO
- "multiple_choice": "question" è una frase in ${targetName} con ___ al posto della parte da scegliere (oppure una domanda breve). "options": 4 opzioni. Le 3 sbagliate devono essere gli errori che uno studente ${nativeName} fa DAVVERO su questo argomento: calco dall'italiano, forma vicina ma sbagliata, tempo o ausiliare confuso. Niente opzioni assurde o di un'altra categoria. UNA sola opzione può essere corretta: nessun'altra deve essere accettabile, nemmeno in un altro registro. Lunghezze simili.
- "fill_in_blank": frase in ${targetName} con un solo ___. Se manca un verbo, metti la forma base tra parentesi subito dopo lo spazio, es. "She ___ (go) to school every day." Il contesto deve rendere possibile una sola risposta. "correctAnswer": solo la parola o le parole mancanti. "acceptedAnswers": tutte le forme equivalenti e corrette (es. ["don't", "do not"]).
- "sentence_reorder": "question" è la traduzione in ${nativeName} della frase da costruire. "correctSentence": la frase in ${targetName} (da 5 a 9 parole). "scrambledWords": esattamente le parole di correctSentence, mescolate, senza punteggiatura finale. "acceptedAnswers": eventuali altri ordini ugualmente corretti.
- "explanation" (in ${nativeName}, 1-2 frasi): perché la risposta è quella e perché l'alternativa più insidiosa è sbagliata.
- Ogni esercizio deve avere "question" e risposta corretta non vuote.

Rispondi SOLO in JSON con questa struttura:
{
  "theory": "...",
  "exercises": [
    {
      "id": "ex_1",
      "type": "multiple_choice" | "fill_in_blank" | "sentence_reorder",
      "instruction": "Consegna breve in ${nativeName}",
      "question": "...",
      "options": ["...", "...", "...", "..."],
      "correctAnswer": "...",
      "acceptedAnswers": ["..."],
      "scrambledWords": ["..."],
      "correctSentence": "...",
      "explanation": "..."
    }
  ]
}${skipTheory ? '\nLa spiegazione esiste già: lascia "theory" come stringa vuota e scrivi solo gli esercizi.' : ""}${avoidList.length ? `\nQuesti esercizi esistono già: scrivine di diversi, con altre frasi e altre situazioni.\n- ${avoidList.join("\n- ")}` : ""}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.7-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const rawText = response.text || "{}";
    const parsed = JSON.parse(cleanJsonOutput(rawText));
    const rawExercises = Array.isArray(parsed.exercises)
      ? parsed.exercises
      : Array.isArray(parsed)
      ? parsed
      : [];

    const validatedExercises = rawExercises
      .map((ex: any, idx: number) => {
        const rawType = ex.tipo || ex.type || "fill_in_blank";
        let rawQuestion = (
          ex.domanda ||
          ex.question ||
          ex.frase ||
          ex.sentence ||
          ex.instruction ||
          ""
        ).trim();

        const rawAnswer = (
          ex.rispostaCorretta ||
          ex.correctAnswer ||
          ex.correctSentence ||
          ""
        ).trim();

        const rawExplanation = (ex.spiegazione || ex.explanation || "").trim();

        const rawOptions = Array.isArray(ex.opzioni)
          ? ex.opzioni.filter((o: any) => typeof o === "string" && o.trim().length > 0)
          : Array.isArray(ex.options)
          ? ex.options.filter((o: any) => typeof o === "string" && o.trim().length > 0)
          : [];

        let rawScrambledWords: string[] = [];
        if (Array.isArray(ex.scrambledWords) && ex.scrambledWords.length > 0) {
          rawScrambledWords = ex.scrambledWords.map((w: any) => String(w).trim()).filter((w: string) => w.length > 0);
        } else if (Array.isArray(ex.parole) && ex.parole.length > 0) {
          rawScrambledWords = ex.parole.map((w: any) => String(w).trim()).filter((w: string) => w.length > 0);
        } else if (Array.isArray(ex.words) && ex.words.length > 0) {
          rawScrambledWords = ex.words.map((w: any) => String(w).trim()).filter((w: string) => w.length > 0);
        }

        // Guaranteed fallback extraction if sentence_reorder lacks words
        if (rawType === "sentence_reorder") {
          if (!rawQuestion) {
            rawQuestion = "Riordina le parole per formare la frase corretta:";
          }
          if (rawScrambledWords.length < 2) {
            const sentenceToSplit = (ex.correctSentence || rawAnswer || "").trim();
            if (sentenceToSplit) {
              const tokens = sentenceToSplit.split(/\s+/).map((w: string) => w.trim()).filter((w: string) => w.length > 0);
              if (tokens.length >= 2) {
                rawScrambledWords = [...tokens].sort(() => 0.5 - Math.random());
              }
            }
          }
        }

        return {
          id: ex.id || `ex_${idx + 1}`,
          tipo: rawType,
          type: rawType,
          domanda: rawQuestion,
          question: rawQuestion,
          rispostaCorretta: rawAnswer,
          correctAnswer: rawAnswer,
          spiegazione: rawExplanation || "Risposta corretta per questo esercizio.",
          explanation: rawExplanation || "Risposta corretta per questo esercizio.",
          opzioni: rawOptions,
          options: rawOptions,
          scrambledWords: rawScrambledWords.length > 0 ? rawScrambledWords : undefined,
          correctSentence: ex.correctSentence || rawAnswer,
          instruction: typeof ex.instruction === "string" ? ex.instruction.trim() : "",
          accepted: (Array.isArray(ex.acceptedAnswers) ? ex.acceptedAnswers : [])
            .filter((a: any) => typeof a === "string" && a.trim().length > 0)
            .map((a: string) => a.trim())
            .slice(0, 6),
        };
      })
      .filter((ex: any) => {
        // STRICT VALIDATION: question/domanda must be at least 3 characters
        if (!ex.domanda || typeof ex.domanda !== "string" || ex.domanda.trim().length < 3) {
          console.warn("Discarding malformed grammar exercise (empty question):", ex);
          return false;
        }
        if (!ex.rispostaCorretta || typeof ex.rispostaCorretta !== "string" || !ex.rispostaCorretta.trim()) {
          console.warn("Discarding malformed grammar exercise (missing answer):", ex);
          return false;
        }
        if (ex.tipo === "multiple_choice" && (!Array.isArray(ex.opzioni) || ex.opzioni.length < 2)) {
          console.warn("Discarding multiple choice exercise with < 2 options:", ex);
          return false;
        }
        if (ex.tipo === "sentence_reorder" && (!Array.isArray(ex.scrambledWords) || ex.scrambledWords.length < 2)) {
          console.warn("Discarding sentence_reorder exercise with < 2 scrambled words:", ex);
          return false;
        }
        return true;
      });

    // If too few valid exercises passed validation, combine with level-appropriate fallbacks
    const fallbackList = getFallbackGrammarExercises(topicName, level);
    // Generic exercises are a last resort only: mixed in with a real set they would test a different topic.
    let finalExercises = validatedExercises;
    const usedFallback = finalExercises.length < 4;
    if (usedFallback) {
      finalExercises = [...finalExercises, ...fallbackList];
    }

    res.json({
      theory: typeof parsed.theory === "string" ? parsed.theory : "",
      exercises: finalExercises,
      fallback: usedFallback,
    });
  } catch (err: any) {
    console.error("Error generating grammar exercises:", err);
    res.json({
      theory: "",
      exercises: getFallbackGrammarExercises(req.body.topicName || "Grammatica", req.body.level || "A1"),
      fallback: true,
    });
  }
});

// API 3: Generate Reading Text & Questions
router.post("/generate-reading", async (req, res) => {
  try {
    const {
      level = "A1",
      genre = "Sorprendimi",
      targetLang = "en",
      nativeLang = "it",
      targetName = "Inglese",
      nativeName = "Italiano"
    } = req.body;

    const wordLengths: Record<string, string> = {
      A1: "120-180 parole",
      A2: "160-220 parole",
      B1: "240-300 parole",
      B2: "300-400 parole",
      C1: "400-520 parole",
      C2: "500-650 parole",
    };
    const wordRange = wordLengths[level] || "180-280 parole";

    const ai = getGeminiClient();
    const genreInstruction = genre && genre !== "Sorprendimi"
      ? `Argomento: genere "${genre}".`
      : 'Argomento: genere "Sorprendimi" (scegli tu un argomento vario, curioso e interessante).';

    const prompt = `Scrivi un testo in ${targetName} (${targetLang}) di livello CEFR ${level}, lunghezza ${wordRange}, stile simile ai testi degli esami Cambridge per quel livello. ${genreInstruction}
La persona che legge è di madrelingua ${nativeName} (${nativeLang}).

Includi:
1. Titolo in ${targetName} e traduzione in ${nativeName}.
2. Testo suddiviso in 3-5 paragrafi ben articolati e piacevoli da leggere.
3. 5 domande di comprensione a scelta multipla (domande e opzioni in ${targetName}, spiegazione in ${nativeName}), di tipo diverso: un dettaglio, l'idea principale, un'inferenza (qualcosa che il testo fa capire senza dirlo), il significato di una parola o espressione nel contesto, l'atteggiamento o lo scopo di chi scrive. Le 3 opzioni sbagliate devono ingannare chi ha letto in fretta: riprendono parole o dettagli che nel testo ci sono ma riferiti ad altro, oppure dicono qualcosa di plausibile che il testo non dice. Non devono essere scartabili col buon senso senza aver letto, e una sola opzione deve essere difendibile col testo. Lunghezze simili. La spiegazione indica il punto del testo che dà la risposta.
4. 5-8 vocaboli chiave evidenziati nel testo con traduzione in ${nativeName}, pronuncia IPA approssimata e contesto d'uso.

Rispondi SOLO in JSON con la struttura esatta:
{
  "title": "Titolo in ${targetName}",
  "titleTranslation": "Titolo in ${nativeName}",
  "level": "${level}",
  "genre": "${genre || 'Sorprendimi'}",
  "targetLanguage": "${targetLang}",
  "paragraphs": ["Paragrafo 1...", "Paragrafo 2..."],
  "vocabulary": [
    {
      "word": "termine in ${targetName}",
      "translation": "traduzione in ${nativeName}",
      "ipa": "/pronuncia/",
      "context": "breve frase di contesto"
    }
  ],
  "questions": [
    {
      "id": "q_1",
      "question": "Domanda in ${targetName}?",
      "options": ["Opzione A", "Opzione B", "Opzione C", "Opzione D"],
      "correctIndex": 0,
      "explanation": "Spiegazione in ${nativeName} del perché è corretta"
    }
  ]
}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const rawText = response.text || "{}";
    res.json(JSON.parse(cleanJsonOutput(rawText)));
  } catch (err: any) {
    console.error("Error generating reading passage:", err);
    res.status(500).json({ error: err.message || "Failed to generate reading passage" });
  }
});

// API 4: Explain highlighted word or phrase in reading
router.post("/explain-word", async (req, res) => {
  try {
    const { word, contextSentence, nativeName = "Italiano", targetName = "Inglese", nativeLang = "it", targetLang = "en" } = req.body;
    if (!word) {
      return res.status(400).json({ error: "Word is required" });
    }

    const hasContext = Boolean(
      contextSentence &&
      contextSentence.trim() &&
      contextSentence.trim().toLowerCase() !== word.trim().toLowerCase() &&
      contextSentence.trim().split(/\s+/).length > 2
    );

    const contextInstruction = hasContext
      ? `CONTESTO DELLA FRASE:
La parola o espressione "${word.trim()}" si trova all'interno della frase: "${contextSentence.trim()}".
Dato che il contesto della frase DISAMBIGUA già il significato:
- Spiega ESCLUSIVAMENTE il significato specifico e pertinente a questa frase.
- NON elencare significati multipli non pertinenti.
- Imposta "significati": null.`
      : `RICERCA SENZA CONTESTO / DISAMBIGUAZIONE SIGNIFICATI:
La parola o espressione "${word.trim()}" è stata cercata DA SOLA, SENZA una frase di contesto.
Se "${word.trim()}" ha più significati chiaramente distinti in ${targetName} (es. phrasal verb come "kicked off", "set up", "run out", "look up", o vocaboli polisemici):
- NON mescolarli in un unico paragrafo confuso.
- Nel campo "significati", elenca separatamente ciascun significato distinto, ciascuno con traduzione in ${nativeName}, contesto d'uso, breve spiegazione, frase d'esempio in ${targetName} ed esempioTraduzione in ${nativeName}.
- Se invece ha un solo significato prevalente o non è ambigua, imposta "significati": null.`;

    const ai = getGeminiClient();
    const prompt = `Spiega la parola o espressione in ${targetName} "${word}" trovata nella frase: "${contextSentence || word}".
L'utente è di madrelingua ${nativeName}.

${contextInstruction}

Fornisci:
- Traduzione principale in ${nativeName}
- Parte del discorso (sostantivo, verbo, aggettivo, ecc.)
- Definizione semplice e chiara in ${nativeName}
- 2 frasi d'esempio con traduzione
- Eventuali sinonimi o falsi amici degni di nota
- Se la parola è una forma coniugata o flessa (es. un tempo verbale come passato o participio, un plurale, un comparativo), identifica anche la forma base (l'infinito per i verbi, il singolare per i nomi) e il tipo di forma cercata (es. "passato semplice di", "participio passato di", "terza persona singolare di", "plurale di", "comparativo di").
- FORME VERBALI E TIPO VERBO:
Se la parola riguarda un verbo (o la sua forma base è un verbo), determina con precisione se è REGOLARE o IRREGOLARE in ${targetName}:
- Se IRREGOLARE: imposta "tipoVerbo": "irregolare", specifica la "formaBase" e genera "formeVerbali" con le tre forme essenziali (presente/forma base, passato semplice, participio passato) con traduzione in ${nativeName}, perché sono tutte diverse e vale la pena impararle singolarmente.
- Se REGOLARE: imposta "tipoVerbo": "regolare", specifica la "formaBase" (es. "to lurch") e imposta "formeVerbali": null (non generare le tre forme separate perché passato e participio coincidono con base + "ed", sarebbe ridondante).
- Se NON È UN VERBO: imposta "tipoVerbo": null e "formeVerbali": null.

Rispondi SOLO in JSON:
{
  "word": "${word}",
  "term": "${word}",
  "translation": "...",
  "partOfSpeech": "...",
  "definition": "...",
  "explanation": "...",
  "exampleSource": "frase d'esempio in ${targetName}",
  "exampleTranslation": "traduzione esempio in ${nativeName}",
  "significati": [
    {
      "traduzione": "...",
      "contesto": "...",
      "spiegazione": "...",
      "esempio": "...",
      "esempioTraduzione": "..."
    }
  ] | null,
  "tipoVerbo": "regolare" | "irregolare" | null,
  "examples": [
    { "target": "frase in ${targetName}", "native": "traduzione in ${nativeName}", "en": "frase in ${targetName}", "it": "traduzione in ${nativeName}" }
  ],
  "formaBase": {
    "parola": "forma base (es. 'draw' per 'drew', 'lurch' per 'lurched', 'book' per 'books')",
    "traduzione": "traduzione della forma base in ${nativeName}",
    "relazione": "tipo di forma cercata (es. passato semplice di, participio passato di, plurale di, comparativo di, forma base)"
  } | null,
  "formeVerbali": {
    "presente": "forma presente/base in ${targetName} (es. 'draw')",
    "traduzionePresente": "traduzione presente in ${nativeName}",
    "passato": "forma passato semplice in ${targetName} (es. 'drew')",
    "traduzionePassato": "traduzione passato in ${nativeName}",
    "participio": "forma participio passato in ${targetName} (es. 'drawn')",
    "traduzioneParticipio": "traduzione participio in ${nativeName}"
  } | null,
  "notes": "eventuale nota utile o falso amico"
}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      },
    });

    const rawText = response.text || "{}";
    const parsed = JSON.parse(cleanJsonOutput(rawText));

    const tipoVerbo = parsed.tipoVerbo === 'regolare' || parsed.tipoVerbo === 'irregolare'
      ? parsed.tipoVerbo
      : (parsed.formeVerbali && (parsed.formeVerbali.presente || parsed.formeVerbali.passato) ? 'irregolare' : null);

    let formaBase = null;
    if (parsed.formaBase) {
      if (typeof parsed.formaBase === 'string') {
        const cleanP = parsed.formaBase.replace(/^to\s+/i, '').trim();
        if (cleanP) {
          formaBase = {
            parola: cleanP,
            traduzione: '',
            relazione: 'forma base',
          };
        }
      } else if (parsed.formaBase.parola) {
        formaBase = {
          parola: parsed.formaBase.parola.replace(/^to\s+/i, '').trim(),
          traduzione: parsed.formaBase.traduzione || '',
          relazione: parsed.formaBase.relazione || 'forma di',
        };
      }
    }

    const significati = Array.isArray(parsed.significati) && parsed.significati.length > 0
      ? parsed.significati.map((s: any) => ({
          traduzione: s.traduzione || s.meaning || s.significato || "",
          contesto: s.contesto || s.context || "",
          spiegazione: s.spiegazione || s.explanation || "",
          esempio: s.esempio || s.example || s.en || s.target || "",
          esempioTraduzione: s.esempioTraduzione || s.exampleTranslation || s.it || s.native || "",
        })).filter((s: any) => s.traduzione || s.esempio)
      : null;
    
    // Normalize format
    const result = {
      word: parsed.word || parsed.term || word,
      term: parsed.term || parsed.word || word,
      translation: parsed.translation || "",
      partOfSpeech: parsed.partOfSpeech || "",
      definition: parsed.definition || parsed.explanation || "",
      explanation: parsed.explanation || parsed.definition || parsed.notes || "",
      exampleSource: parsed.exampleSource || parsed.examples?.[0]?.target || parsed.examples?.[0]?.en || "",
      exampleTranslation: parsed.exampleTranslation || parsed.examples?.[0]?.native || parsed.examples?.[0]?.it || "",
      significati: significati,
      examples: Array.isArray(parsed.examples) ? parsed.examples : [],
      tipoVerbo: tipoVerbo,
      formaBase: formaBase,
      formeVerbali: tipoVerbo === 'irregolare' && parsed.formeVerbali && (parsed.formeVerbali.presente || parsed.formeVerbali.passato) ? {
        presente: parsed.formeVerbali.presente || "",
        traduzionePresente: parsed.formeVerbali.traduzionePresente || "",
        passato: parsed.formeVerbali.passato || "",
        traduzionePassato: parsed.formeVerbali.traduzionePassato || "",
        participio: parsed.formeVerbali.participio || "",
        traduzioneParticipio: parsed.formeVerbali.traduzioneParticipio || "",
      } : null,
      notes: parsed.notes || "",
    };

    res.json(result);
  } catch (err: any) {
    console.error("Error explaining word:", err);
    res.status(500).json({ error: err.message || "Failed to explain word" });
  }
});

// API 5: Parse unstructured file (PDF or raw text) for vocabulary import
router.post("/parse-import", async (req, res) => {
  try {
    const { content, targetLang = "en", nativeLang = "it", targetName = "Inglese", nativeName = "Italiano" } = req.body;
    if (!content) {
      return res.status(400).json({ error: "Content is required" });
    }

    const ai = getGeminiClient();
    const prompt = `Estrai coppie di vocaboli (termine in ${targetName} -> traduzione in ${nativeName}) dal seguente testo non strutturato.
Il testo potrebbe essere una lista di vocaboli, appunti, una tabella testuale o un documento.
Per ogni vocabolo individuato, restituisci:
- term: il termine nella lingua target (${targetName})
- translation: la traduzione nella lingua nativa (${nativeName})
- example: una breve frase d'esempio nella lingua target (se deducibile o generata)
- exampleTranslation: traduzione dell'esempio in lingua nativa
- level: stima del livello CEFR (A1, A2, B1, B2, C1, C2)
- tags: eventuali tag tematici (es. "viaggi", "cibo", "lavoro", "generale")

Testo da analizzare:
"""
${content.slice(0, 15000)}
"""

Rispondi SOLO in JSON con un array di oggetti:
[
  {
    "term": "parola/frase",
    "translation": "traduzione",
    "example": "esempio",
    "exampleTranslation": "traduzione esempio",
    "level": "A1",
    "tags": ["tag1"]
  }
]`;

    const response = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const rawText = response.text || "[]";
    res.json(JSON.parse(cleanJsonOutput(rawText)));
  } catch (err: any) {
    console.error("Error parsing import content:", err);
    res.status(500).json({ error: err.message || "Failed to parse import content" });
  }
});

// API 6: Translate sentence or word (Native <-> Target)
router.post("/translate", async (req, res) => {
  try {
    const { text, nativeName = "Italiano", targetName = "Inglese", nativeLang = "it", targetLang = "en" } = req.body;
    if (!text || !text.trim()) {
      return res.status(400).json({ error: "Text is required." });
    }

    const ai = getGeminiClient();
    const prompt = `Traduci il seguente testo: "${text.trim()}".
Le lingue di riferimento sono:
- Lingua Nativa: ${nativeName} (${nativeLang})
- Lingua Target: ${targetName} (${targetLang})

Rileva automaticamente se il testo inserito è in ${nativeName} o in ${targetName}:
- Se è in ${nativeName}, traducilo in ${targetName}.
- Se è in ${targetName}, traducilo in ${nativeName}.

RAGGRUPPAMENTO UNITÀ DI SIGNIFICATO:
Analizza la frase/testo di ricerca "${text.trim()}":
Suddividila in unità tappabili per l'approfondimento linguistico:
- Le espressioni composte, i phrasal verb, le locuzioni e le collocazioni fisse vanno raggruppati come un'unica unità (es. "made his way", "kicked off", "look forward to", "run out of", "as well as", "in spite of", non spezzati parola per parola).
- Le parole singole senza legami speciali restano unità a sé stanti.
- Mantieni l'ordine sequenziale esatto del testo originale.

Fornisci:
1. "lingua_origine": codice della lingua rilevata ('${nativeLang}' oppure '${targetLang}').
2. "traduzione_principale": la traduzione più naturale e accurata.
3. "alternative": array di 1-3 traduzioni alternative o sfumature di significato (se presenti).
4. "unita": array con le unità di significato identificate (es. ["he", "made his way", "up", "to", "bed"]).

Rispondi SOLO in JSON con la struttura esatta:
{
  "lingua_origine": "...",
  "traduzione_principale": "...",
  "alternative": ["...", "..."],
  "unita": ["..."]
}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      },
    });

    const rawText = response.text || "{}";
    const parsed = JSON.parse(cleanJsonOutput(rawText));

    const unita = Array.isArray(parsed.unita) && parsed.unita.length > 0
      ? parsed.unita
      : text.trim().split(/\s+/).filter(Boolean);

    res.json({
      lingua_origine: parsed.lingua_origine || targetLang,
      traduzione_principale: parsed.traduzione_principale || "",
      alternative: Array.isArray(parsed.alternative) ? parsed.alternative : [],
      unita: unita,
    });
  } catch (err: any) {
    console.error("Error translating text:", err);
    res.status(500).json({ error: err.message || "Failed to translate text" });
  }
});

// API 6.5: Tokenize sentence into semantic units (grouping phrasal verbs & idioms)
router.post("/tokenize-sentence", async (req, res) => {
  try {
    const { sentence, targetName = "Inglese", targetLang = "en" } = req.body;
    if (!sentence || !sentence.trim()) {
      return res.json({ unita: [] });
    }

    const trimmed = sentence.trim();
    if (!trimmed.includes(" ")) {
      return res.json({ unita: [trimmed] });
    }

    const ai = getGeminiClient();
    const prompt = `Analizza questa frase in ${targetName} (${targetLang}): "${trimmed}".
Suddividila in unità tappabili per l'approfondimento linguistico:
- Le espressioni composte, i phrasal verb, le locuzioni idiomatiche e le collocazioni fisse vanno raggruppate come un'unica unità (es. "made his way", "kicked off", "look forward to", "run out of", "as well as", non spezzate parola per parola).
- Le parole singole senza legami speciali restano unità a sé stanti.
- Mantieni l'ordine sequenziale esatto di tutte le parole della frase.

Rispondi SOLO in JSON:
{
  "unita": ["..."]
}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      },
    });

    const rawText = response.text || "{}";
    const parsed = JSON.parse(cleanJsonOutput(rawText));
    const unita = Array.isArray(parsed.unita) && parsed.unita.length > 0
      ? parsed.unita
      : trimmed.split(/\s+/).filter(Boolean);

    res.json({ unita });
  } catch (err: any) {
    console.error("Error tokenizing sentence:", err);
    res.json({ unita: (req.body.sentence || "").trim().split(/\s+/).filter(Boolean) });
  }
});

// API 7: Word Deep Dive for individual word in context
router.post("/deep-dive", async (req, res) => {
  try {
    const { word, contextSentence = "", nativeName = "Italiano", targetName = "Inglese", nativeLang = "it", targetLang = "en" } = req.body;
    if (!word || !word.trim()) {
      return res.status(400).json({ error: "Word is required." });
    }

    const hasContext = Boolean(
      contextSentence &&
      contextSentence.trim() &&
      contextSentence.trim().toLowerCase() !== word.trim().toLowerCase() &&
      contextSentence.trim().split(/\s+/).length > 2
    );

    const contextInstruction = hasContext
      ? `CONTESTO DELLA FRASE:
La parola o espressione "${word.trim()}" si trova all'interno della frase: "${contextSentence.trim()}".
Dato che il contesto della frase DISAMBIGUA già il significato:
- Spiega ESCLUSIVAMENTE il significato specifico e pertinente a questa frase.
- NON elencare significati multipli non pertinenti.
- Imposta "significati": null.`
      : `RICERCA SENZA CONTESTO / DISAMBIGUAZIONE SIGNIFICATI:
La parola o espressione "${word.trim()}" è stata cercata DA SOLA, SENZA una frase di contesto.
Se "${word.trim()}" ha più significati chiaramente distinti in ${targetName} (es. phrasal verb come "kicked off", "set up", "run out", "look up", "take off", o vocaboli polisemici):
- NON mescolarli in un unico paragrafo confuso.
- Nel campo "significati", elenca separatamente ciascun significato distinto, ciascuno con:
  * "traduzione": traduzione chiara in ${nativeName} per quel significato specifico
  * "contesto": breve ambito d'uso o etichetta (es. "sport / eventi", "colloquiale / litigi", "espulsione / licenziamento", "senso letterale")
  * "spiegazione": breve chiarimento di 1 frase su come/quando si usa quel significato
  * "esempio": frase d'esempio in ${targetName} specifica per quel significato
  * "esempioTraduzione": traduzione della frase d'esempio in ${nativeName}
- Se invece "${word.trim()}" ha un solo significato prevalente (o non è ambigua), imposta "significati": null.`;

    const ai = getGeminiClient();
    const prompt = `Fornisci un approfondimento linguistico completo per la parola o espressione in ${targetName} (${targetLang}) "${word.trim()}".
La spiegazione deve essere rivolta a una persona di madrelingua ${nativeName} (${nativeLang}).

${contextInstruction}

Includi:
1. "ipa": trascrizione fonetica IPA.
2. "livello": stima CEFR (A1, A2, B1, B2, C1, C2).
3. "significato" o "definizione": spiegazione chiara del significato principale in ${nativeName}.
4. "sfumature" o "nota_uso": spiegazione di quando e come si usa, registro (formale/colloquiale/slang), differenze con parole simili.
5. "collocazioni": 3-4 espressioni o collocazioni tipiche con questa parola (con traduzione in ${nativeName}).
6. "falsi_amici": se rilevante per chi parla ${nativeName}, altrimenti null.
7. "esempi": 2-3 frasi d'esempio con proprietà "en" (target) e "it" (native).
8. "formaBase": Se la parola è una forma coniugata o flessa (es. un tempo verbale come passato semplice, participio passato, terza persona singolare, gerundio, un plurale, un comparativo o superlativo), identifica anche la forma base (l'infinito per i verbi, il singolare per i nomi, l'aggettivo semplice per i comparativi) e il tipo di forma cercata (es. "passato semplice di", "participio passato di", "terza persona singolare di", "plurale di", "comparativo di").
9. FORME VERBALI E TIPO VERBO:
Se la parola riguarda un verbo (o la sua forma base è un verbo), determina con precisione se è REGOLARE o IRREGOLARE in ${targetName}:
- Se IRREGOLARE: imposta "tipoVerbo": "irregolare", specifica la "formaBase" e genera "formeVerbali" con le tre forme essenziali (presente/forma base, passato semplice, participio passato) con traduzione in ${nativeName} per ciascuna, perché sono tutte diverse e vale la pena impararle singolarmente.
- Se REGOLARE: imposta "tipoVerbo": "regolare", specifica la "formaBase" (es. "to lurch") e imposta "formeVerbali": null (non generare le tre forme separate perché passato e participio coincidono con base + "ed", sarebbe ridondante).
- Se NON È UN VERBO: imposta "tipoVerbo": null e "formeVerbali": null.

Rispondi SOLO in JSON con la struttura esatta:
{
  "definizione": "...",
  "significato": "...",
  "nota_uso": "...",
  "sfumature": "...",
  "ipa": "/.../",
  "livello": "B1",
  "tipoVerbo": "regolare" | "irregolare" | null,
  "significati": [
    {
      "traduzione": "...",
      "contesto": "...",
      "spiegazione": "...",
      "esempio": "...",
      "esempioTraduzione": "..."
    }
  ] | null,
  "collocazioni": [
    { "target": "...", "native": "..." }
  ],
  "falsi_amici": null,
  "esempi": [
    { "en": "...", "it": "..." }
  ],
  "formaBase": {
    "parola": "forma base (es. 'draw' per 'drew', 'lurch' per 'lurched', 'book' per 'books')",
    "traduzione": "traduzione della forma base in ${nativeName}",
    "relazione": "es. 'passato semplice di', 'participio passato di', 'terza persona singolare di', 'plurale di', 'comparativo di', 'forma base'"
  } | null,
  "formeVerbali": {
    "presente": "forma presente/base in ${targetName} (es. 'draw')",
    "traduzionePresente": "traduzione presente in ${nativeName}",
    "passato": "forma passato semplice in ${targetName} (es. 'drew')",
    "traduzionePassato": "traduzione passato in ${nativeName}",
    "participio": "forma participio passato in ${targetName} (es. 'drawn')",
    "traduzioneParticipio": "traduzione participio in ${nativeName}"
  } | null
}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const rawText = response.text || "{}";
    const parsed = JSON.parse(cleanJsonOutput(rawText));

    const normalizedExamples = (Array.isArray(parsed.esempi) ? parsed.esempi : []).map((ex: any) => ({
      en: ex.en || ex.target || "",
      it: ex.it || ex.native || "",
      target: ex.target || ex.en || "",
      native: ex.native || ex.it || "",
    }));

    const tipoVerbo = parsed.tipoVerbo === 'regolare' || parsed.tipoVerbo === 'irregolare'
      ? parsed.tipoVerbo
      : (parsed.formeVerbali && (parsed.formeVerbali.presente || parsed.formeVerbali.passato) ? 'irregolare' : null);

    let formaBase = null;
    if (parsed.formaBase) {
      if (typeof parsed.formaBase === 'string') {
        const cleanP = parsed.formaBase.replace(/^to\s+/i, '').trim();
        if (cleanP) {
          formaBase = {
            parola: cleanP,
            traduzione: '',
            relazione: 'forma base',
          };
        }
      } else if (parsed.formaBase.parola) {
        formaBase = {
          parola: parsed.formaBase.parola.replace(/^to\s+/i, '').trim(),
          traduzione: parsed.formaBase.traduzione || '',
          relazione: parsed.formaBase.relazione || 'forma di',
        };
      }
    }

    const significati = Array.isArray(parsed.significati) && parsed.significati.length > 0
      ? parsed.significati.map((s: any) => ({
          traduzione: s.traduzione || s.meaning || s.significato || "",
          contesto: s.contesto || s.context || "",
          spiegazione: s.spiegazione || s.explanation || "",
          esempio: s.esempio || s.example || s.en || s.target || "",
          esempioTraduzione: s.esempioTraduzione || s.exampleTranslation || s.it || s.native || "",
        })).filter((s: any) => s.traduzione || s.esempio)
      : null;

    const result = {
      definizione: parsed.definizione || parsed.significato || "",
      significato: parsed.significato || parsed.definizione || "",
      nota_uso: parsed.nota_uso || parsed.sfumature || "",
      sfumature: parsed.sfumature || parsed.nota_uso || "",
      ipa: parsed.ipa || "",
      livello: parsed.livello || "A2",
      tipoVerbo: tipoVerbo,
      significati: significati,
      collocazioni: Array.isArray(parsed.collocazioni) ? parsed.collocazioni : [],
      falsi_amici: parsed.falsi_amici || null,
      esempi: normalizedExamples,
      formaBase: formaBase,
      formeVerbali: tipoVerbo === 'irregolare' && parsed.formeVerbali && (parsed.formeVerbali.presente || parsed.formeVerbali.passato) ? {
        presente: parsed.formeVerbali.presente || "",
        traduzionePresente: parsed.formeVerbali.traduzionePresente || "",
        passato: parsed.formeVerbali.passato || "",
        traduzionePassato: parsed.formeVerbali.traduzionePassato || "",
        participio: parsed.formeVerbali.participio || "",
        traduzioneParticipio: parsed.formeVerbali.traduzioneParticipio || "",
      } : null,
    };

    res.json(result);
  } catch (err: any) {
    console.error("Error getting word deep dive:", err);
    res.status(500).json({ error: err.message || "Failed to get deep dive" });
  }
});

// API 8: Deep Dive Phrase
router.post("/deep-dive-phrase", async (req, res) => {
  try {
    const { phrase, nativeName = "Italiano", targetName = "Inglese", nativeLang = "it", targetLang = "en" } = req.body;
    if (!phrase || !phrase.trim()) {
      return res.status(400).json({ error: "Phrase is required." });
    }

    const ai = getGeminiClient();
    const prompt = `Fornisci un approfondimento sulla frase/espressione in ${targetName} (${targetLang}) "${phrase.trim()}".
Se è un'espressione idiomatica o un modo di dire, spiegalo chiaramente in ${nativeName}: non si traduce parola per parola, indica il significato reale d'uso. Se invece è una frase letterale, indicalo comunque.
Includi: quando si usa (contesto/registro tipico), 2-3 frasi di esempio in ${targetName} con traduzione in ${nativeName} che mostrano l'uso reale dell'espressione.
Rispondi SOLO in JSON:
{"tipo": "idiomatico|letterale", "quando_si_usa": "...", "esempi": [{"en": "...", "it": "..."}]}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.7-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const rawText = response.text || "{}";
    res.json(JSON.parse(cleanJsonOutput(rawText)));
  } catch (err: any) {
    console.error("Error getting phrase deep dive:", err);
    const phrase = (req.body.phrase || "").trim();
    res.json({
      tipo: "idiomatico",
      quando_si_usa: `Espressione "${phrase}": utilizzata in contesti colloquiali o quotidiani.`,
      esempi: [
        { en: phrase, it: `Uso reale per "${phrase}"` }
      ],
    });
  }
});

// API 8.5: Generate Scenario Mini-Gym
router.post("/generate-scenario", async (req, res) => {
  try {
    const {
      scenarioContext = "Viaggio e vacanze",
      scenarioId = "travel",
      level = "A2",
      nativeLang = "it",
      targetLang = "en",
      nativeName = "Italiano",
      targetName = "Inglese",
    } = req.body;

    const ai = getGeminiClient();

    const prompt = `Sei un tutor esperto di ${targetName} per studenti di madrelingua ${nativeName}.
Crea una palestra a tema pratico (Scenario) ambientata nel contesto reale: "${scenarioContext}".
Livello CEFR di riferimento dello studente: ${level}.

Requisiti:
1. "scenarioTitle": un titolo breve, chiaro e pulito in ${nativeName} per questo scenario (es. "Al Ristorante", "All'Aeroporto", "Intervista di Lavoro"). Se l'utente ha scritto una frase lunga o colloquiale (es. "vorrei comprare un vestito per una festa a Londra"), genera un titolo sintetico elegante (es. "Shopping di Vestiti a Londra").
2. "vocabulary": esattamente 10-15 parole o espressioni chiave in ${targetName} tipiche per il contesto "${scenarioContext}", livello CEFR ${level}, con traduzione in ${nativeName} ed esempio d'uso breve e naturale per ciascuna.
3. "exercises": esattamente 6 esercizi che usano PROPRIO quelle parole in frasi realistiche della situazione, ognuno su una parola diversa. Tipi ammessi, alternati:
   - "multiple_choice": frase in ${targetName} con un solo ___ e 4 opzioni. Le 3 sbagliate devono far venire il dubbio: altre parole della stessa situazione che in quella frase non vanno, parole che un madrelingua ${nativeName} confonde con quella giusta (falsi amici, parole simili), collocazioni sbagliate. Mai opzioni assurde o di un altro argomento. Una sola opzione corretta.
   - "fill_in_blank": frase in ${targetName} con un solo ___; il contesto rende possibile una sola parola. "rispostaCorretta": solo la parola o espressione mancante. "acceptedAnswers": altre forme ugualmente corrette (forma contratta, variante britannica/americana), oppure [].
   - "sentence_reorder": "domanda" è la frase in ${nativeName} da dire nella situazione; "correctSentence" e "rispostaCorretta" sono la stessa frase in ${targetName}, da 5 a 9 parole.
   Ogni esercizio ha: "id" ("ex_1"..."ex_6"), "tipo", "domanda", "opzioni" (4 per multiple_choice, [] per gli altri), "rispostaCorretta", "spiegazione" (in ${nativeName}, una frase: perché quella è giusta e, per la scelta multipla, perché la più insidiosa è sbagliata).
4. "dialogue": un dialogo realistico di 8-12 battute ambientato nella situazione, che usa in modo naturale il vocabolario visto, con il ritmo del parlato vero (frasi brevi, domande, risposte, un piccolo imprevisto).
   - "title": titolo della scena in ${nativeName}
   - "context": una frase in ${nativeName} che dice chi parla e dove
   - "text": una battuta per riga nel formato "Nome: battuta", senza virgolette e senza didascalie. Due o tre personaggi con nomi o ruoli in ${targetName} (es. "Waiter", "Anna").
   - "speakers": i nomi dei personaggi
   - "questions": 3 domande di comprensione in ${nativeName} con 3-4 opzioni in ${nativeName}: un dettaglio, il motivo di qualcosa, che cosa succede dopo o che cosa intende un personaggio. Le opzioni sbagliate riprendono cose dette nel dialogo ma riferite ad altro. Ogni domanda ha "id", "domanda", "opzioni", "rispostaCorretta" (identica a una delle opzioni), "spiegazione".

Rispondi RIGOROSAMENTE SOLO in JSON con questa struttura:
{
  "scenarioTitle": "...",
  "vocabulary": [
    { "termine": "...", "traduzione": "...", "esempio": "..." }
  ],
  "exercises": [
    {
      "id": "ex_1",
      "tipo": "multiple_choice",
      "domanda": "...",
      "opzioni": ["...", "...", "...", "..."],
      "rispostaCorretta": "...",
      "correctSentence": "...",
      "acceptedAnswers": ["..."],
      "spiegazione": "..."
    }
  ],
  "dialogue": {
    "title": "...",
    "context": "...",
    "text": "...",
    "speakers": ["...", "..."],
    "questions": [
      {
        "id": "q_1",
        "domanda": "...",
        "opzioni": ["...", "...", "..."],
        "rispostaCorretta": "...",
        "spiegazione": "..."
      }
    ]
  }
}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.7-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const rawParsed = JSON.parse(cleanJsonOutput(response.text || "{}"));
    const validExercises = Array.isArray(rawParsed.exercises)
      ? rawParsed.exercises
          .map((ex: any, idx: number) => {
            const q = (ex.domanda || ex.question || "").trim();
            const a = (ex.rispostaCorretta || ex.correctAnswer || "").trim();
            const opts = Array.isArray(ex.opzioni)
              ? ex.opzioni.filter((o: any) => typeof o === "string" && o.trim().length > 0)
              : Array.isArray(ex.options)
              ? ex.options.filter((o: any) => typeof o === "string" && o.trim().length > 0)
              : [];
            return {
              id: ex.id || `ex_${idx + 1}`,
              tipo: ex.tipo || ex.type || "multiple_choice",
              type: ex.tipo || ex.type || "multiple_choice",
              domanda: q,
              question: q,
              opzioni: opts,
              options: opts,
              rispostaCorretta: a,
              correctAnswer: a,
              spiegazione: ex.spiegazione || ex.explanation || "",
              explanation: ex.spiegazione || ex.explanation || "",
              ...(typeof ex.correctSentence === "string" && ex.correctSentence.trim() ? { correctSentence: ex.correctSentence.trim() } : {}),
              accepted: (Array.isArray(ex.acceptedAnswers) ? ex.acceptedAnswers : [])
                .map((x: any) => String(x).trim())
                .filter((x: string) => x.length > 0),
            };
          })
          .filter((ex: any) => ex.domanda.length >= 3 && ex.rispostaCorretta.length >= 1)
      : [];

    const validDialogueQuestions = Array.isArray(rawParsed.dialogue?.questions)
      ? rawParsed.dialogue.questions
          .map((dq: any, idx: number) => {
            const q = (dq.domanda || dq.question || "").trim();
            const a = (dq.rispostaCorretta || dq.correctAnswer || "").trim();
            return {
              id: dq.id || `dq_${idx + 1}`,
              domanda: q,
              question: q,
              opzioni: Array.isArray(dq.opzioni) ? dq.opzioni : Array.isArray(dq.options) ? dq.options : [],
              options: Array.isArray(dq.opzioni) ? dq.opzioni : Array.isArray(dq.options) ? dq.options : [],
              rispostaCorretta: a,
              correctAnswer: a,
              spiegazione: dq.spiegazione || dq.explanation || "",
              explanation: dq.spiegazione || dq.explanation || "",
            };
          })
          .filter((dq: any) => dq.domanda.length >= 3 && dq.rispostaCorretta.length >= 1)
      : [];

    res.json({
      scenarioId,
      scenarioTitle: rawParsed.scenarioTitle || scenarioContext,
      vocabulary: Array.isArray(rawParsed.vocabulary) ? rawParsed.vocabulary : [],
      exercises: validExercises,
      dialogue: {
        title: rawParsed.dialogue?.title || rawParsed.scenarioTitle || scenarioContext,
        context: rawParsed.dialogue?.context || scenarioContext,
        text: rawParsed.dialogue?.text || "",
        speakers: Array.isArray(rawParsed.dialogue?.speakers) ? rawParsed.dialogue.speakers : [],
        questions: validDialogueQuestions,
      },
    });
  } catch (err: any) {
    console.error("Error generating scenario:", err);
    res.status(500).json({ error: err.message || "Failed to generate scenario" });
  }
});


// API 9: Generate Level Placement Test
router.post("/generate-level-test", async (req, res) => {
  try {
    const { targetLang = "en", nativeLang = "it", targetName = "Inglese", nativeName = "Italiano" } = req.body;
    const ai = getGeminiClient();

    const levelPrompts = [
      {
        level: "A1",
        count: 6,
        prompt: `Genera esattamente 6 domande di livello CEFR A1 per verificare la competenza nella lingua ${targetName} (${targetLang}) rivolte ad una persona madrelingua ${nativeName} (${nativeLang}).
Tipi ammessi: "multiple_choice" o "fill_in_blank".
Domande e opzioni devono essere in ${targetName} con istruzioni chiare in ${nativeName}.
Rispondi SOLO in JSON con un array di 6 oggetti con struttura esatta:
[
  {
    "level": "A1",
    "tipo": "multiple_choice" | "fill_in_blank",
    "domanda": "testo della domanda in ${targetName}",
    "opzioni": ["A", "B", "C", "D"],
    "rispostaCorretta": "risposta esatta in ${targetName}"
  }
]`
      },
      {
        level: "A2",
        count: 6,
        prompt: `Genera esattamente 6 domande di livello CEFR A2 per verificare la competenza nella lingua ${targetName} (${targetLang}) rivolte ad una persona madrelingua ${nativeName} (${nativeLang}).
Tipi ammessi: "multiple_choice" o "fill_in_blank".
Domande e opzioni devono essere in ${targetName} con istruzioni chiare in ${nativeName}.
Rispondi SOLO in JSON con un array di 6 oggetti con struttura esatta:
[
  {
    "level": "A2",
    "tipo": "multiple_choice" | "fill_in_blank",
    "domanda": "testo della domanda in ${targetName}",
    "opzioni": ["A", "B", "C", "D"],
    "rispostaCorretta": "risposta esatta in ${targetName}"
  }
]`
      },
      {
        level: "B1",
        count: 6,
        prompt: `Genera esattamente 6 domande di livello CEFR B1 per verificare la competenza nella lingua ${targetName} (${targetLang}) rivolte ad una persona madrelingua ${nativeName} (${nativeLang}).
Tipi ammessi: "multiple_choice", "fill_in_blank", "sentence_transformation".
Per "sentence_transformation", indica la frase di partenza e la parte da completare/riformulare.
Rispondi SOLO in JSON con un array di 6 oggetti con struttura esatta:
[
  {
    "level": "B1",
    "tipo": "multiple_choice" | "fill_in_blank" | "sentence_transformation",
    "domanda": "testo della domanda in ${targetName}",
    "opzioni": ["A", "B", "C", "D"],
    "rispostaCorretta": "risposta esatta in ${targetName}"
  }
]`
      },
      {
        level: "B2",
        count: 6,
        prompt: `Genera esattamente 6 domande di livello CEFR B2 per verificare la competenza nella lingua ${targetName} (${targetLang}) rivolte ad una persona madrelingua ${nativeName} (${nativeLang}).
Tipi ammessi: "multiple_choice", "sentence_transformation", oppure 1 breve testo di comprensione con 2 domande "reading_comprehension" (includi il brano in ${targetName} nel campo "testo_contesto").
Rispondi SOLO in JSON con un array di 6 oggetti con struttura esatta:
[
  {
    "level": "B2",
    "tipo": "multiple_choice" | "sentence_transformation" | "reading_comprehension",
    "testo_contesto": "...",
    "domanda": "testo della domanda in ${targetName}",
    "opzioni": ["A", "B", "C", "D"],
    "rispostaCorretta": "risposta esatta in ${targetName}"
  }
]`
      },
      {
        level: "C1",
        count: 6,
        prompt: `Genera esattamente 6 domande di livello CEFR C1 per verificare la competenza nella lingua ${targetName} (${targetLang}) rivolte ad una persona madrelingua ${nativeName} (${nativeLang}).
Tipi ammessi: "multiple_choice", "sentence_transformation", oppure 1 breve testo di comprensione con 2 domande "reading_comprehension" (includi il brano in ${targetName} nel campo "testo_contesto").
Rispondi SOLO in JSON con un array di 6 oggetti con struttura esatta:
[
  {
    "level": "C1",
    "tipo": "multiple_choice" | "sentence_transformation" | "reading_comprehension",
    "testo_contesto": "...",
    "domanda": "testo della domanda in ${targetName}",
    "opzioni": ["A", "B", "C", "D"],
    "rispostaCorretta": "risposta esatta in ${targetName}"
  }
]`
      },
      {
        level: "C2",
        count: 6,
        prompt: `Genera esattamente 6 domande di livello CEFR C2 per verificare la competenza nella lingua ${targetName} (${targetLang}) rivolte ad una persona madrelingua ${nativeName} (${nativeLang}).
Tipi ammessi: "multiple_choice", "sentence_transformation", oppure 1 breve testo di comprensione con 2 domande "reading_comprehension" (includi il brano in ${targetName} nel campo "testo_contesto").
Rispondi SOLO in JSON con un array di 6 oggetti con struttura esatta:
[
  {
    "level": "C2",
    "tipo": "multiple_choice" | "sentence_transformation" | "reading_comprehension",
    "testo_contesto": "...",
    "domanda": "testo della domanda in ${targetName}",
    "opzioni": ["A", "B", "C", "D"],
    "rispostaCorretta": "risposta esatta in ${targetName}"
  }
]`
      }
    ];

    const responses = await Promise.all(
      levelPrompts.map((item) =>
        ai.models
          .generateContent({
            model: "gemini-3.6-flash",
            contents: item.prompt,
            config: {
              responseMimeType: "application/json",
            },
          })
          .catch((err) => {
            console.error(`Error generating level test for level ${item.level}:`, err);
            return null;
          })
      )
    );

    let allQuestions: any[] = [];
    let qIndex = 1;

    responses.forEach((resp, i) => {
      const cfg = levelPrompts[i];
      if (!resp || !resp.text) return;
      try {
        const parsed = JSON.parse(cleanJsonOutput(resp.text));
        if (Array.isArray(parsed)) {
          parsed.forEach((q: any) => {
            allQuestions.push({
              ...q,
              id: `q${qIndex++}`,
              level: q.level || cfg.level,
            });
          });
        }
      } catch (e) {
        console.error(`Error parsing JSON for level ${cfg.level}:`, e);
      }
    });

    if (allQuestions.length < 24) {
      console.warn("Generated fewer questions than minimum threshold, returning fallback level test.");
      return res.json({ questions: getFallbackLevelTestQuestions() });
    }

    res.json({ questions: allQuestions });
  } catch (err: any) {
    console.error("Error generating level test:", err);
    res.json({ questions: getFallbackLevelTestQuestions() });
  }
});

function getFallbackLevelTestQuestions() {
  return [
    // A1 (6)
    { id: "q1", level: "A1", tipo: "multiple_choice", domanda: "She ___ from Italy.", opzioni: ["is", "are", "am", "be"], rispostaCorretta: "is" },
    { id: "q2", level: "A1", tipo: "fill_in_blank", domanda: "I have two ___ (dog).", rispostaCorretta: "dogs" },
    { id: "q3", level: "A1", tipo: "multiple_choice", domanda: "What time ___ you get up in the morning?", opzioni: ["do", "does", "are", "have"], rispostaCorretta: "do" },
    { id: "q4", level: "A1", tipo: "multiple_choice", domanda: "There isn't ___ milk left in the fridge.", opzioni: ["any", "some", "a", "many"], rispostaCorretta: "any" },
    { id: "q5", level: "A1", tipo: "fill_in_blank", domanda: "My birthday is ___ July.", rispostaCorretta: "in" },
    { id: "q6", level: "A1", tipo: "multiple_choice", domanda: "They ___ English and Italian.", opzioni: ["speak", "speaks", "speaking", "are speak"], rispostaCorretta: "speak" },

    // A2 (6)
    { id: "q7", level: "A2", tipo: "multiple_choice", domanda: "Yesterday I ___ to the cinema with my friends.", opzioni: ["went", "go", "gone", "was going"], rispostaCorretta: "went" },
    { id: "q8", level: "A2", tipo: "multiple_choice", domanda: "This car is ___ than that one.", opzioni: ["more expensive", "expensiver", "most expensive", "as expensive"], rispostaCorretta: "more expensive" },
    { id: "q9", level: "A2", tipo: "fill_in_blank", domanda: "While I was studying, the phone ___ (ring).", rispostaCorretta: "rang" },
    { id: "q10", level: "A2", tipo: "multiple_choice", domanda: "You ___ wear a helmet when riding a motorbike. It's the law.", opzioni: ["must", "can", "might", "would"], rispostaCorretta: "must" },
    { id: "q11", level: "A2", tipo: "fill_in_blank", domanda: "Have you ever ___ (be) to Paris?", rispostaCorretta: "been" },
    { id: "q12", level: "A2", tipo: "fill_in_blank", domanda: "I usually go to work ___ bus.", rispostaCorretta: "by" },

    // B1 (6)
    { id: "q13", level: "B1", tipo: "multiple_choice", domanda: "I've been living in London ___ three years.", opzioni: ["for", "since", "during", "from"], rispostaCorretta: "for" },
    { id: "q14", level: "B1", tipo: "sentence_transformation", domanda: "Complete: If it rains tomorrow, we ___ (stay) inside.", rispostaCorretta: "will stay" },
    { id: "q15", level: "B1", tipo: "multiple_choice", domanda: "The girl ___ won the prize is my cousin.", opzioni: ["who", "which", "whose", "whom"], rispostaCorretta: "who" },
    { id: "q16", level: "B1", tipo: "fill_in_blank", domanda: "I am really looking forward to ___ (meet) you.", rispostaCorretta: "meeting" },
    { id: "q17", level: "B1", tipo: "multiple_choice", domanda: "If I won the lottery, I ___ buy a big house.", opzioni: ["would", "will", "must", "can"], rispostaCorretta: "would" },
    { id: "q18", level: "B1", tipo: "sentence_transformation", domanda: "Transform into reported speech: 'I am tired,' he said. -> He said that he ___ tired.", rispostaCorretta: "was" },

    // B2 (6)
    { id: "q19", level: "B2", tipo: "multiple_choice", domanda: "The new bridge ___ next year.", opzioni: ["will be built", "will build", "is building", "built"], rispostaCorretta: "will be built" },
    { id: "q20", level: "B2", tipo: "sentence_transformation", domanda: "Complete with phrasal verb: Don't ___ (surrender/quit) even when it gets tough.", rispostaCorretta: "give up" },
    { id: "q21", level: "B2", tipo: "multiple_choice", domanda: "He succeeded ___ passing the exam despite the difficulty.", opzioni: ["in", "on", "at", "to"], rispostaCorretta: "in" },
    { id: "q22", level: "B2", tipo: "sentence_transformation", domanda: "It's a pity I didn't study harder. -> I wish I ___ harder.", rispostaCorretta: "had studied" },
    {
      id: "q23", level: "B2", tipo: "reading_comprehension",
      testo_contesto: "Urban green spaces provide environmental and health benefits. Recent studies show that city dwellers living near parks experience lower stress levels and improved cardiovascular health.",
      domanda: "According to the passage, what effect do urban parks have on residents?",
      opzioni: ["They lower stress and improve heart health.", "They increase noise levels.", "They make housing expensive.", "They have no noticeable effect."],
      rispostaCorretta: "They lower stress and improve heart health."
    },
    {
      id: "q24", level: "B2", tipo: "reading_comprehension",
      testo_contesto: "Urban green spaces provide environmental and health benefits. Recent studies show that city dwellers living near parks experience lower stress levels and improved cardiovascular health.",
      domanda: "Who benefits from these green spaces?",
      opzioni: ["City dwellers living near parks", "Only athletes", "Suburban commuters", "Farmers"],
      rispostaCorretta: "City dwellers living near parks"
    },

    // C1 (6)
    { id: "q25", level: "C1", tipo: "multiple_choice", domanda: "She didn't answer the phone; she ___ have been sleeping.", opzioni: ["must", "should", "would", "can"], rispostaCorretta: "must" },
    { id: "q26", level: "C1", tipo: "sentence_transformation", domanda: "Complete 3rd conditional: If I had known about the traffic, I ___ (leave) earlier.", rispostaCorretta: "would have left" },
    { id: "q27", level: "C1", tipo: "multiple_choice", domanda: "The project was cancelled owing ___ a lack of funding.", opzioni: ["to", "of", "for", "with"], rispostaCorretta: "to" },
    { id: "q28", level: "C1", tipo: "sentence_transformation", domanda: "Rephrase with inversion: I have rarely seen such dedication. -> Rarely ___ such dedication.", rispostaCorretta: "have I seen" },
    {
      id: "q29", level: "C1", tipo: "reading_comprehension",
      testo_contesto: "Artificial Intelligence has transitioned from theoretical speculation to a ubiquitous force reshaping industries. While automation enhances productivity, ethical dilemmas regarding bias and labor displacement demand robust regulatory frameworks.",
      domanda: "What main concern is highlighted regarding AI deployment?",
      opzioni: ["Ethical issues such as bias and labor displacement", "Its inability to boost productivity", "High hardware manufacturing costs", "Lack of interest from tech companies"],
      rispostaCorretta: "Ethical issues such as bias and labor displacement"
    },
    {
      id: "q30", level: "C1", tipo: "reading_comprehension",
      testo_contesto: "Artificial Intelligence has transitioned from theoretical speculation to a ubiquitous force reshaping industries. While automation enhances productivity, ethical dilemmas regarding bias and labor displacement demand robust regulatory frameworks.",
      domanda: "What solution does the text advocate for these AI challenges?",
      opzioni: ["Robust regulatory frameworks", "Banning all AI research", "Ignoring ethical dilemmas", "Promoting unmonitored automation"],
      rispostaCorretta: "Robust regulatory frameworks"
    },

    // C2 (6)
    { id: "q31", level: "C2", tipo: "multiple_choice", domanda: "Little ___ that the decision would alter the course of history.", opzioni: ["did he know", "he knew", "he was knowing", "knew he"], rispostaCorretta: "did he know" },
    { id: "q32", level: "C2", tipo: "sentence_transformation", domanda: "Complete idiom meaning 'to face a difficult situation with courage': You just have to bite the ___.", rispostaCorretta: "bullet" },
    { id: "q33", level: "C2", tipo: "multiple_choice", domanda: "Had I known about the consequences, I ___ taken the risk.", opzioni: ["would never have", "will never have", "had never", "should never"], rispostaCorretta: "would never have" },
    { id: "q34", level: "C2", tipo: "sentence_transformation", domanda: "Inversion: He not only completed the marathon, but he also broke the record. -> Not only ___ the marathon, but he also broke the record.", rispostaCorretta: "did he complete" },
    {
      id: "q35", level: "C2", tipo: "reading_comprehension",
      testo_contesto: "The nuance of literary translation lies not merely in verbatim rendition, but in capturing the subtext, cadence, and cultural resonance of the source material. A literal translation frequently stifles the aesthetic vitality of prose.",
      domanda: "Why is literal translation discouraged for literary works?",
      opzioni: ["It stifles the aesthetic vitality of the prose.", "It is too fast to produce.", "It enhances the cultural resonance too much.", "It is strictly illegal."],
      rispostaCorretta: "It stifles the aesthetic vitality of the prose."
    },
    {
      id: "q36", level: "C2", tipo: "reading_comprehension",
      testo_contesto: "The nuance of literary translation lies not merely in verbatim rendition, but in capturing the subtext, cadence, and cultural resonance of the source material. A literal translation frequently stifles the aesthetic vitality of prose.",
      domanda: "What key elements must a literary translator capture beyond words?",
      opzioni: ["Subtext, cadence, and cultural resonance", "Only grammatical punctuation", "The translator's personal memoirs", "Word count equivalence"],
      rispostaCorretta: "Subtext, cadence, and cultural resonance"
    }
  ];
}

// API 10: Generate Checkpoint (10 questions covering 8 guided lessons)
router.post("/generate-checkpoint", async (req, res) => {
  try {
    const {
      targetLang = "en",
      nativeLang = "it",
      targetName = "Inglese",
      nativeName = "Italiano",
      level = "A1",
      topicsSummary = [],
    } = req.body;

    const ai = getGeminiClient();

    const topicsText = Array.isArray(topicsSummary) && topicsSummary.length > 0
      ? `Argomenti affrontati nelle 8 lezioni: ${topicsSummary.join(", ")}.`
      : `Percorso di livello CEFR ${level}.`;

    const prompt = `Sei un esaminatore esperto di ${targetName} per studenti madrelingua ${nativeName}.
Genera un Checkpoint finale di 10 domande per verificare l'apprendimento al livello CEFR ${level}.
${topicsText}

Requisiti:
1. Genera esattamente 10 domande:
   - 4 domande di Vocabolario (significato, sinonimi, completamento in contesto)
   - 4 domande di Grammatica (regole, tempi verbali, concordanza, trasformazione)
   - 2 domande di Lettura / Comprensione breve (includi un brevissimo testo di 2 frasi nel campo della domanda o come premessa)
2. Tipi ammessi per ogni domanda: "multiple_choice" (con 4 opzioni plausibili) o "fill_in_blank".
3. Istruzioni e spiegazioni in ${nativeName}. Domande e opzioni nella lingua target (${targetName}).
4. Ogni domanda deve avere:
   - "id": "cp_1" ... "cp_10"
   - "tipo": "multiple_choice" | "fill_in_blank"
   - "lezioneTipo": "vocabolario" | "grammatica" | "lettura"
   - "domanda": testo chiaro della domanda
   - "opzioni": array di 4 opzioni per multiple_choice, oppure array vuoto [] se fill_in_blank
   - "rispostaCorretta": la risposta corretta esatta
   - "spiegazione": breve e amichevole spiegazione della risposta esatta in ${nativeName}

Rispondi RIGOROSAMENTE SOLO in JSON con questo array di 10 oggetti:
[
  {
    "id": "cp_1",
    "tipo": "multiple_choice",
    "lezioneTipo": "vocabolario",
    "domanda": "...",
    "opzioni": ["A", "B", "C", "D"],
    "rispostaCorretta": "...",
    "spiegazione": "..."
  }
]`;

    const response = await ai.models.generateContent({
      model: "gemini-3.7-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const rawParsed = JSON.parse(cleanJsonOutput(response.text || "[]"));
    const validQuestions = Array.isArray(rawParsed)
      ? rawParsed
          .map((q: any, idx: number) => {
            const text = (q.domanda || q.question || "").trim();
            const ans = (q.rispostaCorretta || q.correctAnswer || "").trim();
            return {
              id: q.id || `cp_${idx + 1}`,
              tipo: q.tipo || q.type || "multiple_choice",
              type: q.tipo || q.type || "multiple_choice",
              lezioneTipo: q.lezioneTipo || "vocabolario",
              domanda: text,
              question: text,
              opzioni: Array.isArray(q.opzioni) ? q.opzioni : Array.isArray(q.options) ? q.options : [],
              options: Array.isArray(q.opzioni) ? q.opzioni : Array.isArray(q.options) ? q.options : [],
              rispostaCorretta: ans,
              correctAnswer: ans,
              spiegazione: q.spiegazione || q.explanation || "Risposta corretta.",
              explanation: q.spiegazione || q.explanation || "Risposta corretta.",
            };
          })
          .filter((q: any) => q.domanda.length >= 3 && q.rispostaCorretta.length >= 1)
      : [];

    if (validQuestions.length >= 8) {
      return res.json({ questions: validQuestions.slice(0, 10) });
    }

    res.json({ questions: getFallbackCheckpointQuestions(level) });
  } catch (err: any) {
    console.error("Error generating checkpoint:", err);
    res.json({ questions: getFallbackCheckpointQuestions(req.body.level || "A1") });
  }
});

function getFallbackCheckpointQuestions(level: string) {
  return [
    {
      id: "cp_1",
      tipo: "multiple_choice",
      lezioneTipo: "vocabolario",
      domanda: "Qual è il significato del termine 'Everyday'?",
      opzioni: ["Quotidiano", "Domani", "Mai", "Raramente"],
      rispostaCorretta: "Quotidiano",
      spiegazione: "'Everyday' indica qualcosa di comune o quotidiano."
    },
    {
      id: "cp_2",
      tipo: "multiple_choice",
      lezioneTipo: "grammatica",
      domanda: "Scegli la forma corretta: 'She ___ coffee every morning.'",
      opzioni: ["drinks", "drink", "drinking", "is drink"],
      rispostaCorretta: "drinks",
      spiegazione: "Alla terza persona singolare del Present Simple si aggiunge la 's'."
    },
    {
      id: "cp_3",
      tipo: "fill_in_blank",
      lezioneTipo: "vocabolario",
      domanda: "Completa con il plurale di 'child': 'They have three ___.'",
      rispostaCorretta: "children",
      spiegazione: "'Children' è il plurale irregolare di 'child'."
    },
    {
      id: "cp_4",
      tipo: "multiple_choice",
      lezioneTipo: "grammatica",
      domanda: "Scegli l'opzione corretta: 'They ___ at home yesterday.'",
      opzioni: ["were", "was", "are", "been"],
      rispostaCorretta: "were",
      spiegazione: "Per 'they' al Past Simple del verbo to be si usa 'were'."
    },
    {
      id: "cp_5",
      tipo: "multiple_choice",
      lezioneTipo: "lettura",
      domanda: "Leggi: 'Marco woke up at 7:00 and immediately had breakfast before going to the station.' A che ora si è svegliato Marco?",
      opzioni: ["Alle 7:00", "Alle 8:00", "A mezzogiorno", "Non è specificato"],
      rispostaCorretta: "Alle 7:00",
      spiegazione: "Il testo specifica 'woke up at 7:00'."
    },
    {
      id: "cp_6",
      tipo: "multiple_choice",
      lezioneTipo: "vocabolario",
      domanda: "Cosa significa l'espressione 'Looking forward to'?",
      opzioni: ["Non vedere l'ora di", "Guardare indietro", "Cercare qualcosa", "Voltarsi"],
      rispostaCorretta: "Non vedere l'ora di",
      spiegazione: "'Look forward to' significa attendere con impazienza/entusiasmo."
    },
    {
      id: "cp_7",
      tipo: "fill_in_blank",
      lezioneTipo: "grammatica",
      domanda: "Inserisci la preposizione corretta: 'I will see you ___ Monday.'",
      rispostaCorretta: "on",
      spiegazione: "Con i giorni della settimana in inglese si usa la preposizione 'on'."
    },
    {
      id: "cp_8",
      tipo: "multiple_choice",
      lezioneTipo: "grammatica",
      domanda: "Qual è la forma corretta? 'This book is ___ than that one.'",
      opzioni: ["better", "gooder", "more good", "best"],
      rispostaCorretta: "better",
      spiegazione: "'Better' è il comparativo irregolare di 'good'."
    },
    {
      id: "cp_9",
      tipo: "multiple_choice",
      lezioneTipo: "lettura",
      domanda: "Leggi: 'The library is open from Monday to Friday, but closed on weekends.' Quando è chiusa la biblioteca?",
      opzioni: ["Nel fine settimana", "Il lunedì", "Tutti i giorni", "Mai"],
      rispostaCorretta: "Nel fine settimana",
      spiegazione: "'Closed on weekends' significa chiusa il sabato e la domenica."
    },
    {
      id: "cp_10",
      tipo: "fill_in_blank",
      lezioneTipo: "vocabolario",
      domanda: "Completa con il contrario di 'difficult': 'The test was very ___ (facile)'.",
      rispostaCorretta: "easy",
      spiegazione: "L'opposto di 'difficult' è 'easy'."
    }
  ];
}

// API 11: Generate Mini-Test (10 questions at next level for level jump assessment)
router.post("/generate-mini-test", async (req, res) => {
  try {
    const {
      targetLang = "en",
      nativeLang = "it",
      targetName = "Inglese",
      nativeName = "Italiano",
      currentLevel = "A1",
      nextLevel = "A2",
    } = req.body;

    const ai = getGeminiClient();

    const prompt = `Sei un esaminatore esperto di ${targetName} per studenti madrelingua ${nativeName}.
Lo studente sta completando il livello ${currentLevel} e vuole verificare se è pronto a salire al livello CEFR ${nextLevel}.
Genera un Mini-Test rapido di esattamente 10 domande mirate al livello ${nextLevel}.

Requisiti:
1. Esattamente 10 domande focalizzate sulle competenze chiave richieste nel livello ${nextLevel} (grammatica, vocabolario pratico, comprensione).
2. Tipi ammessi: "multiple_choice" (4 opzioni) o "fill_in_blank".
3. Domande e opzioni in ${targetName}, istruzioni e spiegazioni in ${nativeName}.
4. Ogni domanda deve avere:
   - "id": "mt_1" ... "mt_10"
   - "tipo": "multiple_choice" | "fill_in_blank"
   - "domanda": testo chiaro della domanda
   - "opzioni": array di 4 opzioni per multiple_choice o []
   - "rispostaCorretta": risposta esatta
   - "spiegazione": spiegazione incoraggiante in ${nativeName}

Rispondi RIGOROSAMENTE SOLO in JSON con questo array di 10 oggetti:
[
  {
    "id": "mt_1",
    "tipo": "multiple_choice",
    "domanda": "...",
    "opzioni": ["A", "B", "C", "D"],
    "rispostaCorretta": "...",
    "spiegazione": "..."
  }
]`;

    const response = await ai.models.generateContent({
      model: "gemini-3.7-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const rawParsed = JSON.parse(cleanJsonOutput(response.text || "[]"));
    const validQuestions = Array.isArray(rawParsed)
      ? rawParsed
          .map((q: any, idx: number) => {
            const text = (q.domanda || q.question || "").trim();
            const ans = (q.rispostaCorretta || q.correctAnswer || "").trim();
            return {
              id: q.id || `mt_${idx + 1}`,
              tipo: q.tipo || q.type || "multiple_choice",
              type: q.tipo || q.type || "multiple_choice",
              domanda: text,
              question: text,
              opzioni: Array.isArray(q.opzioni) ? q.opzioni : Array.isArray(q.options) ? q.options : [],
              options: Array.isArray(q.opzioni) ? q.opzioni : Array.isArray(q.options) ? q.options : [],
              rispostaCorretta: ans,
              correctAnswer: ans,
              spiegazione: q.spiegazione || q.explanation || "Risposta corretta.",
              explanation: q.spiegazione || q.explanation || "Risposta corretta.",
            };
          })
          .filter((q: any) => q.domanda.length >= 3 && q.rispostaCorretta.length >= 1)
      : [];

    if (validQuestions.length >= 8) {
      return res.json({ targetLevel: nextLevel, questions: validQuestions.slice(0, 10) });
    }

    res.json({ targetLevel: nextLevel, questions: getFallbackMiniTestQuestions(nextLevel) });
  } catch (err: any) {
    console.error("Error generating mini-test:", err);
    res.json({ targetLevel: req.body.nextLevel || "A2", questions: getFallbackMiniTestQuestions(req.body.nextLevel || "A2") });
  }
});

function getFallbackMiniTestQuestions(level: string) {
  return [
    {
      id: "mt_1",
      tipo: "multiple_choice",
      domanda: "Yesterday we ___ to a great Italian restaurant.",
      opzioni: ["went", "go", "gone", "was going"],
      rispostaCorretta: "went",
      spiegazione: "Il past simple del verbo irregolare 'to go' è 'went'."
    },
    {
      id: "mt_2",
      tipo: "multiple_choice",
      domanda: "Have you ever ___ sushi?",
      opzioni: ["eaten", "ate", "eat", "eating"],
      rispostaCorretta: "eaten",
      spiegazione: "Con il Present Perfect si usa il participio passato 'eaten'."
    },
    {
      id: "mt_3",
      tipo: "fill_in_blank",
      domanda: "She is much ___ (tall) than her sister.",
      rispostaCorretta: "taller",
      spiegazione: "Il comparativo di maggioranza di 'tall' è 'taller'."
    },
    {
      id: "mt_4",
      tipo: "multiple_choice",
      domanda: "You ___ not smoke here, it is forbidden.",
      opzioni: ["must", "can", "should", "would"],
      rispostaCorretta: "must",
      spiegazione: "'Must not' esprime una proibizione formale."
    },
    {
      id: "mt_5",
      tipo: "multiple_choice",
      domanda: "If it rains tomorrow, we ___ at home.",
      opzioni: ["will stay", "stayed", "would stay", "staying"],
      rispostaCorretta: "will stay",
      spiegazione: "Nel primo periodo ipotetico si usa 'will + forma base' nella proposizione principale."
    },
    {
      id: "mt_6",
      tipo: "fill_in_blank",
      domanda: "I haven't seen him ___ three weeks. (for / since)",
      rispostaCorretta: "for",
      spiegazione: "'For' si usa con una durata di tempo ('three weeks')."
    },
    {
      id: "mt_7",
      tipo: "multiple_choice",
      domanda: "The person ___ helped me was very kind.",
      opzioni: ["who", "which", "where", "whose"],
      rispostaCorretta: "who",
      spiegazione: "'Who' è il pronome relativo per le persone."
    },
    {
      id: "mt_8",
      tipo: "fill_in_blank",
      domanda: "He gave ___ smoking last year (smise / phrasal verb: give ___).",
      rispostaCorretta: "up",
      spiegazione: "'Give up' significa smettere / abbandonare un'abitudine."
    },
    {
      id: "mt_9",
      tipo: "multiple_choice",
      domanda: "I would travel around the world if I ___ more time.",
      opzioni: ["had", "have", "will have", "would have"],
      rispostaCorretta: "had",
      spiegazione: "Nel secondo condizionale si usa il Past Simple ('had') dopo 'if'."
    },
    {
      id: "mt_10",
      tipo: "multiple_choice",
      domanda: "The museum was ___ by thousands of tourists last summer.",
      opzioni: ["visited", "visiting", "visit", "visits"],
      rispostaCorretta: "visited",
      spiegazione: "Forma passiva al passato: 'was + participio passato (visited)'."
    }
  ];
}

// Cron Endpoint: Daily Push Notification Reminders
// Invoked hourly by GitHub Actions or scheduled crons
router.all("/cron/send-reminders", async (req, res) => {
  try {
    // 1. Authenticate with CRON_SECRET if defined
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.substring(7).trim()
      : ((req.query.secret as string) || "").trim();

    const expectedSecret = (process.env.CRON_SECRET || "").trim();
    if (expectedSecret && token !== expectedSecret) {
      return res.status(401).json({
        error: "Unauthorized",
        message: "Authorization: Bearer CRON_SECRET required",
      });
    }

    // 2. Determine current time (using Europe/Rome timezone as base)
    const now = new Date();
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Rome",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    const parts = formatter.formatToParts(now);
    const partMap: Record<string, string> = {};
    parts.forEach((p) => {
      partMap[p.type] = p.value;
    });

    const todayStr = `${partMap.year}-${partMap.month}-${partMap.day}`;
    const currentHour = parseInt(partMap.hour || "0", 10);

    const projectId = process.env.FIREBASE_PROJECT_ID || "gen-lang-client-0939401223";
    const apiKey = process.env.FIREBASE_API_KEY || "AIzaSyAFxfsquFnviXy77UJrqnghISyN_gxvUUc";

    let processedProfiles = 0;
    let notificationsSent = 0;
    const notifiedUsers: Array<{ userId: string; profileId: string; time: string }> = [];

    // 3. Query users from Firestore REST API
    const firestoreUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/users?pageSize=300&key=${apiKey}`;
    const usersResp = await fetch(firestoreUrl);

    if (usersResp.ok) {
      const usersData: any = await usersResp.json();
      const documents: any[] = usersData.documents || [];

      for (const doc of documents) {
        const docName: string = doc.name || "";
        const userId = docName.split("/").pop() || "";
        if (!userId || userId.startsWith("local_user_")) continue;

        const fields = doc.fields || {};
        const rootActiveProfileId = fields.activeProfileId?.stringValue || "en";

        // Query profiles subcollection for this user
        const profilesUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/users/${userId}/profiles?key=${apiKey}`;
        let profileDocs: any[] = [];
        try {
          const profResp = await fetch(profilesUrl);
          if (profResp.ok) {
            const profData: any = await profResp.json();
            profileDocs = profData.documents || [];
          }
        } catch (profErr) {
          console.warn(`Could not fetch profiles for ${userId}:`, profErr);
        }

        // If no profiles subcollection found, use root doc fields
        if (profileDocs.length === 0) {
          profileDocs = [
            {
              name: `${docName}/profiles/${rootActiveProfileId}`,
              fields: {
                reminderEnabled: fields.reminderEnabled,
                reminderTime: fields.reminderTime,
                lastActiveDate: fields.lastActiveDate,
                lastReminderSentDate: fields.lastReminderSentDate,
                fcmToken: fields.fcmToken,
                fcmTokens: fields.fcmTokens,
              },
            },
          ];
        }

        for (const pDoc of profileDocs) {
          processedProfiles++;
          const pFields = pDoc.fields || {};
          const profileId = (pDoc.name || "").split("/").pop() || rootActiveProfileId;

          const reminderEnabled = Boolean(
            pFields.reminderEnabled?.booleanValue ?? fields.reminderEnabled?.booleanValue ?? false
          );
          if (!reminderEnabled) continue;

          const reminderTime =
            pFields.reminderTime?.stringValue || fields.reminderTime?.stringValue || "20:00";
          const lastActiveDate =
            pFields.lastActiveDate?.stringValue || fields.lastActiveDate?.stringValue || null;
          const lastReminderSentDate =
            pFields.lastReminderSentDate?.stringValue || fields.lastReminderSentDate?.stringValue || null;

          // Parse reminder hour
          const [hourStr] = reminderTime.split(":");
          const reminderHour = parseInt(hourStr || "20", 10);

          // Check hour match with 1 hour tolerance
          const hourDiff = Math.abs(currentHour - reminderHour);
          const isTimeMatch = hourDiff <= 1 || hourDiff >= 23;

          // Check if user has NOT studied today
          const hasNotStudiedToday = lastActiveDate !== todayStr;

          // Check if notification has NOT already been sent today (max 1 per day)
          const notYetNotifiedToday = lastReminderSentDate !== todayStr;

          if (isTimeMatch && hasNotStudiedToday && notYetNotifiedToday) {
            // Collect target tokens
            const tokens: string[] = [];
            if (pFields.fcmToken?.stringValue) tokens.push(pFields.fcmToken.stringValue);
            if (fields.fcmToken?.stringValue) tokens.push(fields.fcmToken.stringValue);
            if (pFields.fcmTokens?.arrayValue?.values) {
              pFields.fcmTokens.arrayValue.values.forEach((v: any) => {
                if (v.stringValue) tokens.push(v.stringValue);
              });
            }
            if (fields.fcmTokens?.arrayValue?.values) {
              fields.fcmTokens.arrayValue.values.forEach((v: any) => {
                if (v.stringValue) tokens.push(v.stringValue);
              });
            }
            const uniqueTokens = Array.from(new Set(tokens.filter(Boolean)));

            // Rocky's friendly reminder text
            const title = "🦝 Raccoonary";
            const body = "Le tue parole ti aspettano in tana";

            // Dispatch push notification to tokens if available
            for (const t of uniqueTokens) {
              try {
                if (t.startsWith("http")) {
                  await fetch(t, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ title, body, icon: "/icon.png" }),
                  });
                } else if (!t.startsWith("web_push_")) {
                  await fetch("https://fcm.googleapis.com/fcm/send", {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      Authorization: `key=${process.env.FCM_SERVER_KEY || apiKey}`,
                    },
                    body: JSON.stringify({
                      to: t,
                      notification: { title, body, icon: "/icon.png" },
                      data: { title, body, url: "/" },
                    }),
                  });
                }
              } catch (pushErr) {
                console.warn(`Push dispatch error for token:`, pushErr);
              }
            }

            // Update lastReminderSentDate on profile document
            try {
              const patchUrl = `https://firestore.googleapis.com/v1/${pDoc.name}?updateMask.fieldPaths=lastReminderSentDate&key=${apiKey}`;
              await fetch(patchUrl, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  fields: {
                    ...pFields,
                    lastReminderSentDate: { stringValue: todayStr },
                  },
                }),
              });
            } catch (patchErr) {
              console.warn(`Could not update lastReminderSentDate for ${pDoc.name}:`, patchErr);
            }

            notificationsSent++;
            notifiedUsers.push({ userId, profileId, time: reminderTime });
          }
        }
      }
    }

    return res.status(200).json({
      success: true,
      status: "completed",
      currentHour,
      todayStr,
      processedProfiles,
      notificationsSent,
      notifiedUsers,
      timestamp: now.toISOString(),
    });
  } catch (error: any) {
    console.error("Cron reminders error:", error);
    return res.status(500).json({
      success: false,
      error: error.message || "Failed to process reminder cron job",
    });
  }
});

// Mount router on both /api (standard) and root / (in case serverless rewrites strip the prefix)
app.use("/api", router);
app.use("/", router);

// Default export compatible with Vercel Serverless Function and Express
export { app, router };
export default app;
