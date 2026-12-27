import type {
  DeviceHealthSnapshot,
  MemoryItem,
  NehaAction,
  NehaTone,
  OfflineAiModelSpec,
  UserProfile,
  WeatherSnapshot,
} from '../types';

export interface OfflineBrainContext {
  profile: UserProfile | null;
  memories: MemoryItem[];
  health: DeviceHealthSnapshot;
  weather: WeatherSnapshot | null;
  isNative: boolean;
  online: boolean;
}

export interface OfflineBrainReply {
  replyText: string;
  tone: NehaTone;
  action?: NehaAction;
  offlineCapabilityWarning?: boolean;
}

interface GkEntry {
  tags: string[];
  answerEn: string;
  answerHi: string;
}

const HINGLISH_RE =
  /\b(kya|kaise|kaisi|kaun|kaha|kahan|kab|kyu|kyun|batao|bata|mera|meri|mere|mujhe|main|mein|tum|aap|yaad|bhul|bhool|hai|hain|hoon|tha|thi|nahi|nahin|aur|par|ko|ka|ki|ke|se|bhi|bohot|bahut|accha|achha|bura|mast|pyar|pyaar|dost|zindagi|samay|tarikh|gussa|rona|hansi|mazak|chutkula)\b/i;

function isHinglish(text: string): boolean {
  return HINGLISH_RE.test(text) || /[\u0900-\u097F]/.test(text);
}

/**
 * Automatically detects personal facts worth storing in NEHA's long-term memory.
 * Skips questions and short greetings so memory stays useful and clean.
 */
export function autoExtractMemoryFromMessage(raw: string): string | null {
  const text = raw.trim();
  if (text.length < 8 || text.length > 220) return null;
  if (text.endsWith('?')) return null;

  // Never auto-save explicit forget/delete/command requests
  if (
    /\b(bhul\s*jao|bhool\s*jao|forget|delete|remove|clear|open|kholo|uninstall|install|update|alarm|reminder|torch|flashlight|camera|screenshot|mute|unmute|swipe|scroll|tap|click)\b/i.test(
      text
    )
  ) {
    return null;
  }

  const patterns: RegExp[] = [
    /\b(my name is|mera naam|i am called)\s+([^,.!?]{2,40})/i,
    /\b(my favorite|mera favourite|mera pasandida|meri pasand|mujhe pasand hai|i like|i love|i prefer|i hate|mujhe .+ pasand nahi)\b/i,
    /\b(i live in|main .+ (?:mein|me) rehta|main .+ (?:mein|me) rehti|i am from|main .+ se hoon)\b/i,
    /\b(my birthday|mera birthday|mera janamdin|i work as|i am a |i study|main .+ padhta|main .+ padhti)\b/i,
    /\b(my (?:mom|mother|dad|father|brother|sister|best friend|girlfriend|boyfriend|wife|husband|phone|email|school|college|office|company|pet|dog|cat|car|bike)\b)/i,
    /\b(yaad rakhna|remember that|save this|note that|always call me|mujhe .+ bulana)\b/i,
    /\b(mera|meri|mere)\s+(?:naam|ghar|birthday|kaam|job|school|college|goal|sapna|dream|number|dost|bhai|behen|maa|papa)\b/i,
  ];

  const matched = patterns.some((re) => re.test(text));
  if (!matched) return null;

  // Strip explicit "remember that / yaad rakhna ki" lead-in for cleaner stored fact
  const cleaned = text
    .replace(/^(?:hey|hi|ok|neha|suno)[\s,]*/i, '')
    .replace(/^(?:remember\s+that|yaad\s+rakhna\s+ki|yaad\s+rakhna|save\s+this|note\s+that)[\s,:-]*/i, '')
    .trim();

  if (cleaned.length < 4) return null;
  return cleaned.slice(0, 200);
}

/**
 * Finds indices of memories matching a natural forget query.
 */
export function findMatchingMemoryIds(memories: MemoryItem[], query: string): string[] {
  const q = query.toLowerCase().trim();
  if (!q) return [];
  const stop = new Set([
    'the', 'is', 'am', 'are', 'my', 'me', 'i', 'that', 'this', 'about', 'please',
    'neha', 'mera', 'meri', 'mere', 'ki', 'ka', 'ke', 'ko', 'se', 'me', 'mein',
    'wali', 'wala', 'baat', 'memory', 'yaad', 'bhul', 'bhool', 'jao', 'forget', 'delete',
  ]);
  const tokens = q
    .replace(/[^a-z0-9\u0900-\u09FF\s]/gi, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !stop.has(t));

  if (tokens.length === 0) {
    return memories
      .filter((m) => m.text.toLowerCase().includes(q))
      .map((m) => m.id);
  }

  return memories
    .filter((m) => {
      const lower = m.text.toLowerCase();
      if (lower.includes(q)) return true;
      const hits = tokens.filter((t) => lower.includes(t)).length;
      return hits >= Math.max(1, Math.ceil(tokens.length * 0.5));
    })
    .map((m) => m.id);
}

/**
 * Safe recursive-descent arithmetic expression parser (zero eval / new Function).
 */
function safeEvaluateArithmetic(expr: string): number | null {
  const cleaned = expr.replace(/\s+/g, '').replace(/×/g, '*').replace(/÷/g, '/');
  if (!cleaned || !/^[0-9+\-*/^().%]+$/.test(cleaned)) return null;

  let pos = 0;
  const peek = () => cleaned[pos];
  const consume = () => cleaned[pos++];

  const parseNumber = (): number | null => {
    const start = pos;
    while (pos < cleaned.length && /[0-9.]/.test(cleaned[pos])) pos++;
    if (pos === start) return null;
    const val = Number(cleaned.slice(start, pos));
    return Number.isFinite(val) ? val : null;
  };

  const parseFactor = (): number | null => {
    if (peek() === '+') {
      consume();
      return parseFactor();
    }
    if (peek() === '-') {
      consume();
      const v = parseFactor();
      return v === null ? null : -v;
    }
    if (peek() === '(') {
      consume();
      const v = parseExpr();
      if (peek() !== ')') return null;
      consume();
      return v;
    }
    return parseNumber();
  };

  const parsePower = (): number | null => {
    const base = parseFactor();
    if (base === null) return null;
    if (peek() === '^') {
      consume();
      const exp = parsePower();
      if (exp === null) return null;
      return Math.pow(base, exp);
    }
    return base;
  };

  const parseTerm = (): number | null => {
    let left = parsePower();
    if (left === null) return null;
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = consume();
      const right = parsePower();
      if (right === null) return null;
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) return null;
        left /= right;
      } else {
        if (right === 0) return null;
        left %= right;
      }
    }
    return left;
  };

  const parseExpr = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const result = parseExpr();
  if (result === null || pos !== cleaned.length || !Number.isFinite(result)) return null;
  return result;
}

export function evaluateOfflineMath(input: string): string | null {
  const lower = input.toLowerCase().trim();

  // Percentage: "20% of 500" / "500 ka 20%"
  const pctEn = lower.match(/(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:\.\d+)?)/);
  if (pctEn) {
    const pct = Number(pctEn[1]);
    const total = Number(pctEn[2]);
    return `${pct}% of ${total} = ${Number(((pct / 100) * total).toFixed(4))}`;
  }
  const pctHi = lower.match(/(\d+(?:\.\d+)?)\s*ka\s*(\d+(?:\.\d+)?)\s*(?:%|percent)/);
  if (pctHi) {
    const total = Number(pctHi[1]);
    const pct = Number(pctHi[2]);
    return `${total} ka ${pct}% = ${Number(((pct / 100) * total).toFixed(4))}`;
  }

  // Square root: "sqrt 144" / "square root of 144"
  const sqrtMatch = lower.match(/(?:sqrt|square\s+root(?:\s+of)?)\s*(\d+(?:\.\d+)?)/);
  if (sqrtMatch) {
    const n = Number(sqrtMatch[1]);
    return `√${n} = ${Number(Math.sqrt(n).toFixed(6))}`;
  }

  // Unit conversions
  const unitMatch = lower.match(
    /(-?\d+(?:\.\d+)?)\s*(km|kilometers?|mi|miles?|kg|kilos?|lbs?|pounds?|c|celsius|f|fahrenheit|m|meters?|ft|feet)\s*(?:to|in|mein|me|=)\s*(km|kilometers?|mi|miles?|kg|kilos?|lbs?|pounds?|c|celsius|f|fahrenheit|m|meters?|ft|feet)/
  );
  if (unitMatch) {
    const val = Number(unitMatch[1]);
    const from = unitMatch[2][0];
    const to = unitMatch[3][0];
    const key = `${from}->${to}`;
    const norm = (u: string) => {
      if (u.startsWith('km') || u.startsWith('kilo') && u !== 'kg' && u !== 'kilo' && u !== 'kilos') return 'km';
      if (u.startsWith('mi')) return 'mi';
      if (u.startsWith('kg') || u.startsWith('kilo')) return 'kg';
      if (u.startsWith('lb') || u.startsWith('pound')) return 'lb';
      if (u.startsWith('c')) return 'c';
      if (u.startsWith('f') && !u.startsWith('ft') && !u.startsWith('feet')) return 'f';
      if (u === 'm' || u.startsWith('meter')) return 'm';
      if (u === 'ft' || u.startsWith('feet')) return 'ft';
      return u;
    };
    const f = norm(unitMatch[2]);
    const t = norm(unitMatch[3]);
    let res: number | null = null;
    if (f === 'km' && t === 'mi') res = val * 0.621371;
    else if (f === 'mi' && t === 'km') res = val * 1.60934;
    else if (f === 'kg' && t === 'lb') res = val * 2.20462;
    else if (f === 'lb' && t === 'kg') res = val * 0.453592;
    else if (f === 'c' && t === 'f') res = (val * 9) / 5 + 32;
    else if (f === 'f' && t === 'c') res = ((val - 32) * 5) / 9;
    else if (f === 'm' && t === 'ft') res = val * 3.28084;
    else if (f === 'ft' && t === 'm') res = val * 0.3048;
    void key;
    if (res !== null) {
      return `${val} ${f.toUpperCase()} = ${Number(res.toFixed(3))} ${t.toUpperCase()}`;
    }
  }

  // Extract inline math expression
  const mathPart = lower
    .replace(/^(what is|calculate|calc|solve|kitna hota hai|batao|equals)\s*/i, '')
    .replace(/\b(plus|jodo)\b/gi, '+')
    .replace(/\b(minus|ghatao)\b/gi, '-')
    .replace(/\b(times|multiplied by|into|guna)\b/gi, '*')
    .replace(/\b(divided by|bhaag)\b/gi, '/')
    .replace(/[=?]+$/g, '')
    .trim();

  if (/[0-9]/.test(mathPart) && /[+\-*/^%]/.test(mathPart)) {
    const val = safeEvaluateArithmetic(mathPart);
    if (val !== null) {
      const formatted = Number.isInteger(val) ? String(val) : String(Number(val.toFixed(6)));
      return `${mathPart} = ${formatted}`;
    }
  }

  return null;
}

/**
 * Curated offline General Knowledge World covering India, Assam/NE, World,
 * Science, Space, History, Tech/Coding, Health, Math formulas, and Sports.
 */
const GK_ENTRIES: GkEntry[] = [
  // India
  { tags: ['capital india', 'india capital', 'bharat rajdhani', 'bharat ki rajdhani'], answerEn: 'The capital of India is New Delhi.', answerHi: 'Bharat ki rajdhani New Delhi hai.' },
  { tags: ['independence day india', 'azadi divas', '15 august', 'when india got independence'], answerEn: 'India gained independence on 15 August 1947.', answerHi: 'Bharat 15 August 1947 ko azaad hua tha.' },
  { tags: ['republic day india', '26 january', 'gantantra divas'], answerEn: 'India celebrates Republic Day on 26 January because the Constitution came into effect on 26 January 1950.', answerHi: '26 January 1950 ko Bharat ka Samvidhan lagu hua tha, isliye har saal 26 January ko Republic Day manate hain.' },
  { tags: ['father of nation india', 'mahatma gandhi', 'bapu'], answerEn: 'Mahatma Gandhi (Mohandas Karamchand Gandhi) is honored as the Father of the Nation in India.', answerHi: 'Mahatma Gandhi ji ko Rashtrapita (Father of the Nation) kaha jata hai.' },
  { tags: ['father of constitution', 'ambedkar', 'samvidhan kisne likha'], answerEn: 'Dr. B. R. Ambedkar is known as the Father of the Indian Constitution.', answerHi: 'Dr. B. R. Ambedkar ko Bhartiya Samvidhan ka janak kaha jata hai.' },
  { tags: ['national anthem india', 'jana gana mana', 'rashtra gaan'], answerEn: 'India’s national anthem is "Jana Gana Mana", written by Rabindranath Tagore.', answerHi: 'Bharat ka rashtra gaan "Jana Gana Mana" hai, jise Rabindranath Tagore ji ne likha tha.' },
  { tags: ['national song india', 'vande mataram', 'rashtra geet'], answerEn: 'India’s national song is "Vande Mataram", written by Bankim Chandra Chatterjee.', answerHi: 'Bharat ka rashtra geet "Vande Mataram" hai, jise Bankim Chandra Chatterjee ji ne likha tha.' },
  { tags: ['national animal india', 'tiger', 'rashtriya pashu'], answerEn: 'The Bengal Tiger is the national animal of India.', answerHi: 'Bharat ka rashtriya pashu Bengal Tiger (Bagh) hai.' },
  { tags: ['national bird india', 'peacock', 'rashtriya pakshi'], answerEn: 'The Indian Peacock is the national bird of India.', answerHi: 'Bharat ka rashtriya pakshi Mor (Peacock) hai.' },
  { tags: ['national flower india', 'lotus', 'kamal'], answerEn: 'The Lotus (Kamal) is the national flower of India.', answerHi: 'Bharat ka rashtriya phool Kamal (Lotus) hai.' },
  { tags: ['how many states india', 'states union territories india', 'bharat me kitne rajya'], answerEn: 'India has 28 states and 8 Union Territories.', answerHi: 'Bharat mein 28 rajya (states) aur 8 kendra shasit pradesh (Union Territories) hain.' },
  { tags: ['currency india', 'indian rupee', 'rupee symbol'], answerEn: 'India’s currency is the Indian Rupee (INR, ₹).', answerHi: 'Bharat ki mudra (currency) Indian Rupee (₹) hai.' },
  { tags: ['longest river india', 'ganga river', 'bharat ki sabse lambi nadi'], answerEn: 'The Ganges (Ganga) is the longest river flowing primarily through India (~2,525 km).', answerHi: 'Ganga Bharat ki sabse lambi pramukh nadi hai (lagbhag 2,525 km).' },
  { tags: ['taj mahal', 'who built taj mahal', 'shah jahan'], answerEn: 'The Taj Mahal in Agra was built by Mughal Emperor Shah Jahan in memory of Mumtaz Mahal.', answerHi: 'Taj Mahal Agra mein hai aur ise Shah Jahan ne Mumtaz Mahal ki yaad mein banwaya tha.' },
  { tags: ['isro', 'indian space agency', 'chandrayaan'], answerEn: 'ISRO (Indian Space Research Organisation) is India’s space agency, headquartered in Bengaluru. Chandrayaan-3 successfully landed near the Moon’s south pole in August 2023.', answerHi: 'ISRO Bharat ki space agency hai (headquarter Bengaluru). Chandrayaan-3 August 2023 mein chaand ke south pole ke paas safaltapoorvak utara tha.' },
  { tags: ['first pm india', 'jawaharlal nehru', 'first prime minister'], answerEn: 'Pandit Jawaharlal Nehru was the first Prime Minister of India.', answerHi: 'Pandit Jawaharlal Nehru Bharat ke pehle Pradhan Mantri the.' },
  { tags: ['first president india', 'rajendra prasad'], answerEn: 'Dr. Rajendra Prasad was the first President of India.', answerHi: 'Dr. Rajendra Prasad Bharat ke pehle Rashtrapati the.' },
  { tags: ['missile man india', 'apj abdul kalam', 'kalam'], answerEn: 'Dr. A. P. J. Abdul Kalam is known as the Missile Man of India and served as the 11th President.', answerHi: 'Dr. A. P. J. Abdul Kalam ko Missile Man of India kaha jata hai.' },

  // Assam & North-East India
  { tags: ['capital assam', 'assam rajdhani', 'dispur', 'guwahati'], answerEn: 'The capital of Assam is Dispur (part of Guwahati city).', answerHi: 'Assam ki rajdhani Dispur hai (Guwahati ke paas).' },
  { tags: ['kaziranga', 'one horned rhino', 'assam national park'], answerEn: 'Kaziranga National Park in Assam is a UNESCO World Heritage Site famous for the Indian one-horned rhinoceros.', answerHi: 'Assam ka Kaziranga National Park ek sing wale gende (one-horned rhino) ke liye puri duniya mein mashhoor hai.' },
  { tags: ['bihu', 'assam festival', 'rongali bihu'], answerEn: 'Bihu is the major cultural festival of Assam, celebrated thrice a year: Bohag (Rongali), Kati (Kongali), and Magh (Bhogali) Bihu.', answerHi: 'Bihu Assam ka mukhya tyohar hai, jo saal mein teen baar manaya jata hai: Bohag, Kati aur Magh Bihu.' },
  { tags: ['brahmaputra', 'assam river'], answerEn: 'The Brahmaputra is the mighty river flowing through Assam, known as Yarlung Tsangpo in Tibet.', answerHi: 'Brahmaputra Assam ki sabse badi aur pavitra nadi hai.' },
  { tags: ['majuli', 'largest river island'], answerEn: 'Majuli in Assam is the largest river island in India, located in the Brahmaputra River.', answerHi: 'Assam ka Majuli Bharat ka sabse bada river island hai.' },
  { tags: ['kamakhya', 'kamakhya temple'], answerEn: 'Kamakhya Temple is a revered Shakti Peeth located on Nilachal Hill in Guwahati, Assam.', answerHi: 'Maa Kamakhya Mandir Guwahati, Assam ke Nilachal parvat par sthit hai.' },
  { tags: ['seven sisters', 'north east states india'], answerEn: 'The Seven Sister states of Northeast India are Arunachal Pradesh, Assam, Manipur, Meghalaya, Mizoram, Nagaland, and Tripura.', answerHi: 'Northeast India ke Seven Sisters hain: Arunachal Pradesh, Assam, Manipur, Meghalaya, Mizoram, Nagaland aur Tripura.' },

  // World Geography & Capitals
  { tags: ['largest continent', 'asia', 'how many continents'], answerEn: 'There are 7 continents: Asia, Africa, North America, South America, Antarctica, Europe, and Australia. Asia is the largest.', answerHi: 'Duniya mein 7 mahadeep (continents) hain aur Asia sabse bada hai.' },
  { tags: ['largest ocean', 'pacific ocean', 'how many oceans'], answerEn: 'There are 5 oceans: Pacific, Atlantic, Indian, Southern, and Arctic. The Pacific Ocean is the largest and deepest.', answerHi: 'Duniya mein 5 mahasagar hain aur Pacific Ocean sabse bada aur gehra hai.' },
  { tags: ['highest mountain', 'mount everest', 'tallest peak'], answerEn: 'Mount Everest (8,848.86 meters) in the Himalayas is the highest mountain peak above sea level.', answerHi: 'Mount Everest (8,848.86 meter) duniya ki sabse unchi choti hai.' },
  { tags: ['longest river world', 'nile', 'amazon river'], answerEn: 'The Nile River in Africa (~6,650 km) is traditionally considered the longest river, while the Amazon carries the most water.', answerHi: 'Nile nadi ko sabse lambi nadi mana jata hai, jabki Amazon mein sabse zyada paani behta hai.' },
  { tags: ['largest desert', 'sahara', 'antarctica desert'], answerEn: 'Antarctica is the largest cold desert, and the Sahara in Africa is the largest hot desert.', answerHi: 'Sahara sabse bada garam registan (hot desert) hai aur Antarctica sabse bada thanda registan hai.' },
  { tags: ['largest country', 'russia', 'smallest country', 'vatican'], answerEn: 'Russia is the largest country by land area, and Vatican City is the smallest.', answerHi: 'Area ke hisaab se Russia sabse bada desh hai aur Vatican City sabse chota.' },
  { tags: ['capital japan', 'tokyo'], answerEn: 'The capital of Japan is Tokyo.', answerHi: 'Japan ki rajdhani Tokyo hai.' },
  { tags: ['capital usa', 'america capital', 'washington dc'], answerEn: 'The capital of the United States is Washington, D.C.', answerHi: 'USA ki rajdhani Washington, D.C. hai.' },
  { tags: ['capital uk', 'london', 'england capital'], answerEn: 'The capital of the United Kingdom is London.', answerHi: 'UK ki rajdhani London hai.' },
  { tags: ['capital france', 'paris'], answerEn: 'The capital of France is Paris.', answerHi: 'France ki rajdhani Paris hai.' },
  { tags: ['capital china', 'beijing'], answerEn: 'The capital of China is Beijing.', answerHi: 'China ki rajdhani Beijing hai.' },
  { tags: ['capital nepal', 'kathmandu'], answerEn: 'The capital of Nepal is Kathmandu.', answerHi: 'Nepal ki rajdhani Kathmandu hai.' },
  { tags: ['capital bangladesh', 'dhaka'], answerEn: 'The capital of Bangladesh is Dhaka.', answerHi: 'Bangladesh ki rajdhani Dhaka hai.' },
  { tags: ['capital bhutan', 'thimphu'], answerEn: 'The capital of Bhutan is Thimphu.', answerHi: 'Bhutan ki rajdhani Thimphu hai.' },
  { tags: ['capital pakistan', 'islamabad'], answerEn: 'The capital of Pakistan is Islamabad.', answerHi: 'Pakistan ki rajdhani Islamabad hai.' },
  { tags: ['capital australia', 'canberra'], answerEn: 'The capital of Australia is Canberra (not Sydney).', answerHi: 'Australia ki rajdhani Canberra hai.' },
  { tags: ['capital germany', 'berlin'], answerEn: 'The capital of Germany is Berlin.', answerHi: 'Germany ki rajdhani Berlin hai.' },
  { tags: ['capital russia', 'moscow'], answerEn: 'The capital of Russia is Moscow.', answerHi: 'Russia ki rajdhani Moscow hai.' },
  { tags: ['capital uae', 'dubai', 'abu dhabi'], answerEn: 'The capital of the UAE is Abu Dhabi (Dubai is its largest city).', answerHi: 'UAE ki rajdhani Abu Dhabi hai.' },
  { tags: ['capital sri lanka', 'colombo', 'sri jayawardenepura'], answerEn: 'Sri Lanka’s official capital is Sri Jayawardenepura Kotte, and Colombo is its commercial capital.', answerHi: 'Sri Lanka ki rajdhani Sri Jayawardenepura Kotte aur commercial capital Colombo hai.' },

  // Science & Space
  { tags: ['planets solar system', 'how many planets', 'grah'], answerEn: 'Our Solar System has 8 planets: Mercury, Venus, Earth, Mars, Jupiter, Saturn, Uranus, and Neptune.', answerHi: 'Solar system mein 8 grah hain: Mercury, Venus, Earth, Mars, Jupiter, Saturn, Uranus aur Neptune.' },
  { tags: ['largest planet', 'jupiter', 'smallest planet', 'mercury'], answerEn: 'Jupiter is the largest planet in our Solar System, and Mercury is the smallest.', answerHi: 'Jupiter sabse bada grah hai aur Mercury sabse chota.' },
  { tags: ['red planet', 'mars', 'laal grah'], answerEn: 'Mars is called the Red Planet because of iron oxide (rust) on its surface.', answerHi: 'Mars (Mangal) ko Red Planet kaha jata hai kyunki iski mitti mein iron oxide hota hai.' },
  { tags: ['hottest planet', 'venus', 'brightest planet', 'morning star'], answerEn: 'Venus is the hottest and brightest planet because of its thick greenhouse atmosphere.', answerHi: 'Venus (Shukra) sabse garam aur sabse chamkila grah hai.' },
  { tags: ['speed of light', 'light speed', 'prakash ki gati'], answerEn: 'The speed of light in a vacuum is approximately 299,792 km per second (~3 × 10⁸ m/s).', answerHi: 'Prakash ki gati (speed of light) lagbhag 3 lakh km per second hoti hai.' },
  { tags: ['gravity', 'newton', 'who discovered gravity'], answerEn: 'Gravity is the force that attracts objects with mass toward each other. Isaac Newton formulated the law of universal gravitation (Earth g ≈ 9.8 m/s²).', answerHi: 'Isaac Newton ne gravity ka niyam diya tha. Dharti par gravity lagbhag 9.8 m/s² hoti hai.' },
  { tags: ['water formula', 'h2o', 'chemical formula water'], answerEn: 'The chemical formula of water is H₂O (two hydrogen atoms and one oxygen atom).', answerHi: 'Paani ka rasayanik formula H₂O hota hai.' },
  { tags: ['photosynthesis', 'how plants make food'], answerEn: 'Photosynthesis is the process where green plants use sunlight, water, and CO₂ with chlorophyll to make glucose and release oxygen.', answerHi: 'Photosynthesis se paudhe dhoop, paani aur CO₂ ki madad se apna khana banate hain aur oxygen chhodte hain.' },
  { tags: ['human bones', 'how many bones', 'haddi'], answerEn: 'An adult human body has 206 bones (babies are born with about 300).', answerHi: 'Ek adult insaan ke sharir mein 206 haddiyan hoti hain.' },
  { tags: ['universal donor', 'blood group', 'universal recipient'], answerEn: 'O negative (O−) is the universal red blood cell donor, and AB positive (AB+) is the universal recipient.', answerHi: 'O negative universal donor hota hai aur AB positive universal recipient.' },
  { tags: ['dna', 'full form dna'], answerEn: 'DNA stands for Deoxyribonucleic Acid. It carries the genetic instructions for all living organisms.', answerHi: 'DNA ka full form Deoxyribonucleic Acid hai, jo living beings ka genetic code rakhta hai.' },
  { tags: ['largest organ', 'skin', 'heart chambers'], answerEn: 'The skin is the largest organ of the human body. The human heart has 4 chambers.', answerHi: 'Skin insaan ke sharir ka sabse bada organ hai aur dil (heart) mein 4 chambers hote hain.' },
  { tags: ['boiling point water', 'freezing point water'], answerEn: 'At standard pressure, water freezes at 0°C (32°F) and boils at 100°C (212°F).', answerHi: 'Paani 0°C par jamta hai aur 100°C par ubalta hai.' },
  { tags: ['ohm law', 'voltage current resistance'], answerEn: 'Ohm’s Law states V = I × R (Voltage = Current × Resistance).', answerHi: 'Ohm’s Law ke mutabik V = I × R hota hai (Voltage = Current × Resistance).' },
  { tags: ['newton laws', 'three laws motion'], answerEn: 'Newton’s 3 Laws: (1) Inertia, (2) F = m × a, (3) Every action has an equal and opposite reaction.', answerHi: 'Newton ke 3 niyam: 1) Inertia, 2) F = m × a, 3) Har action ka equal aur opposite reaction hota hai.' },
  { tags: ['oxygen air', 'nitrogen atmosphere', 'gas in air'], answerEn: 'Earth’s atmosphere is roughly 78% nitrogen, 21% oxygen, and 1% argon, CO₂, and other gases.', answerHi: 'Hawa mein lagbhag 78% nitrogen, 21% oxygen aur 1% baaki gases hoti hain.' },
  { tags: ['atom', 'electron proton neutron'], answerEn: 'Atoms are made of protons (+ charge) and neutrons (neutral) in the nucleus, surrounded by electrons (− charge).', answerHi: 'Atom ke nucleus mein proton (+) aur neutron hote hain aur bahar electron (−) ghoomte hain.' },
  { tags: ['vitamin c', 'vitamin d', 'vitamin a'], answerEn: 'Vitamin A helps vision, Vitamin C (citrus) boosts immunity, and Vitamin D (sunlight) strengthens bones.', answerHi: 'Vitamin A aankhon ke liye, Vitamin C immunity ke liye aur Vitamin D (dhoop) haddiyon ke liye zaroori hai.' },
  { tags: ['normal body temperature', 'fever temp'], answerEn: 'Normal human body temperature is around 37°C (98.6°F). Above 38°C (100.4°F) is generally considered a fever.', answerHi: 'Normal human body temperature lagbhag 37°C (98.6°F) hota hai.' },
  { tags: ['einstein', 'relativity', 'e mc2'], answerEn: 'Albert Einstein developed the Theory of Relativity and the famous equation E = mc².', answerHi: 'Albert Einstein ne Relativity ka siddhant aur E = mc² formula diya tha.' },
  { tags: ['black hole'], answerEn: 'A black hole is a region of space where gravity is so intense that nothing—not even light—can escape.', answerHi: 'Black hole space ki woh jagah hai jahan gravity itni zyada hoti hai ki light bhi bahar nahi nikal sakti.' },
  { tags: ['nearest star', 'sun distance', 'light year'], answerEn: 'The Sun is the nearest star to Earth (~150 million km, ~8 light-minutes away). Next closest is Proxima Centauri (~4.24 light-years).', answerHi: 'Suraj (Sun) Earth ke sabse paas ka sitara hai (lagbhag 15 crore km door). Light ko wahan se aane mein ~8 minute lagte hain.' },

  // Technology, Computers & Coding
  { tags: ['cpu full form', 'ram full form', 'rom full form'], answerEn: 'CPU = Central Processing Unit (brain of the computer). RAM = Random Access Memory (fast temporary memory). ROM = Read-Only Memory.', answerHi: 'CPU computer ka dimaag hota hai. RAM fast temporary memory hai aur ROM Read-Only Memory hoti hai.' },
  { tags: ['html full form', 'css full form', 'javascript'], answerEn: 'HTML structures web pages, CSS styles them, and JavaScript adds interactivity and logic.', answerHi: 'HTML webpage ka structure banata hai, CSS design deta hai aur JavaScript logic chalata hai.' },
  { tags: ['ai full form', 'artificial intelligence', 'machine learning'], answerEn: 'AI (Artificial Intelligence) enables machines to perform tasks requiring human-like reasoning. Machine Learning lets computers learn patterns from data.', answerHi: 'AI (Artificial Intelligence) computers ko insaan jaisa sochne aur seekhne ki kshamta deta hai.' },
  { tags: ['http https', 'difference http https'], answerEn: 'HTTPS is the secure, encrypted version of HTTP using TLS/SSL to protect your data online.', answerHi: 'HTTPS, HTTP ka safe aur encrypted version hai jo aapke data ko surakshit rakhta hai.' },
  { tags: ['api full form', 'what is api'], answerEn: 'API (Application Programming Interface) lets two software apps talk and exchange data safely.', answerHi: 'API do apps ya software ko aapas mein data share karne ka raasta deti hai.' },
  { tags: ['python language', 'who invented python'], answerEn: 'Python is a beginner-friendly, powerful programming language created by Guido van Rossum in 1991.', answerHi: 'Python ek aasaan aur powerful programming language hai jise Guido van Rossum ne 1991 mein banaya tha.' },
  { tags: ['android', 'who made android', 'apk full form'], answerEn: 'Android is Google’s mobile OS based on Linux. APK stands for Android Package Kit, and AAB stands for Android App Bundle.', answerHi: 'Android Google ka mobile OS hai. APK ka full form Android Package Kit aur AAB ka Android App Bundle hota hai.' },
  { tags: ['pdf full form', 'usb full form', 'gps full form', 'wifi full form'], answerEn: 'PDF = Portable Document Format, USB = Universal Serial Bus, GPS = Global Positioning System, Wi-Fi = Wireless Fidelity (brand name).', answerHi: 'PDF = Portable Document Format, USB = Universal Serial Bus, GPS = Global Positioning System.' },
  { tags: ['binary', 'bits bytes', '1 kb mb gb'], answerEn: 'Computers store data in binary (0s and 1s). 8 bits = 1 byte, 1024 bytes = 1 KB, 1024 KB = 1 MB, 1024 MB = 1 GB.', answerHi: 'Computer 0 aur 1 (binary) mein kaam karta hai. 8 bits = 1 byte, 1024 MB = 1 GB.' },
  { tags: ['who invented computer', 'charles babbage', 'internet'], answerEn: 'Charles Babbage is called the Father of the Computer. Tim Berners-Lee invented the World Wide Web in 1989.', answerHi: 'Charles Babbage ko Father of Computer kaha jata hai aur Tim Berners-Lee ne World Wide Web banaya tha.' },
  { tags: ['sql', 'database'], answerEn: 'SQL (Structured Query Language) is used to create, query, and manage relational databases.', answerHi: 'SQL ka use relational databases mein data store aur search karne ke liye hota hai.' },

  // Math Formulas
  { tags: ['pythagoras theorem', 'right triangle'], answerEn: 'Pythagoras Theorem: in a right triangle, a² + b² = c² (where c is the hypotenuse).', answerHi: 'Pythagoras Theorem: right triangle mein a² + b² = c² hota hai.' },
  { tags: ['area of circle', 'circumference circle'], answerEn: 'Area of a circle = πr², and circumference = 2πr (π ≈ 3.14159).', answerHi: 'Circle ka area = πr² aur circumference = 2πr hota hai (π ≈ 3.14159).' },
  { tags: ['quadratic formula'], answerEn: 'For ax² + bx + c = 0, x = (−b ± √(b² − 4ac)) / (2a).', answerHi: 'Quadratic formula: x = (−b ± √(b² − 4ac)) / (2a).' },
  { tags: ['simple interest', 'compound interest'], answerEn: 'Simple Interest = (P × R × T) / 100. Compound Amount = P × (1 + R/100)ᵀ.', answerHi: 'Simple Interest = (P × R × T) / 100. Compound Amount = P × (1 + R/100)ᵀ.' },
  { tags: ['prime number', 'smallest prime'], answerEn: 'A prime number is greater than 1 with only two factors (1 and itself). 2 is the smallest and only even prime number.', answerHi: 'Prime number sirf 1 aur khud se katta hai. 2 sabse chota aur akela even prime number hai.' },

  // World History & Organizations
  { tags: ['world war 1', 'world war 2', 'ww2'], answerEn: 'World War I lasted from 1914 to 1918. World War II lasted from 1939 to 1945.', answerHi: 'World War 1: 1914–1918 tak chala tha. World War 2: 1939–1945 tak chala tha.' },
  { tags: ['un full form', 'united nations', 'who full form', 'unesco'], answerEn: 'UN = United Nations (founded 1945, HQ New York). WHO = World Health Organization (HQ Geneva). UNESCO is headquartered in Paris.', answerHi: 'UN = United Nations (1945, HQ New York). WHO = World Health Organization (HQ Geneva).' },
  { tags: ['indus valley', 'harappa', 'mohenjo daro'], answerEn: 'The Indus Valley Civilization (Harappa & Mohenjo-daro) flourished around 2500 BCE with advanced urban planning and drainage.', answerHi: 'Indus Valley Civilization (Harappa & Mohenjo-daro) lagbhag 2500 BCE ki duniya ki sabse purani shahri sabhyata thi.' },

  // Health & First Aid
  { tags: ['first aid burn', 'burn treatment', 'jal gaya'], answerEn: 'For minor burns, cool the area under running cool (not icy) water for 10–20 minutes, cover loosely with a clean cloth, and never apply butter or toothpaste. Seek medical help for severe burns.', answerHi: 'Halki jalan par 10–20 minute saaf thanda paani daalein aur saaf kapda rakhein. Toothpaste ya makkhan mat lagaiye. Zyada jalne par doctor ko dikhayein.' },
  { tags: ['ors', 'dehydration', 'dast'], answerEn: 'For mild dehydration, mix clean water with ORS packet (or 1 litre boiled-cooled water + 6 tsp sugar + ½ tsp salt) and sip slowly. See a doctor if symptoms persist.', answerHi: 'Dehydration mein ORS ka ghol ya 1 litre saaf paani + 6 chammach cheeni + aadha chammach namak milakar thoda-thoda piyein.' },
  { tags: ['how much sleep', 'healthy sleep'], answerEn: 'Adults generally need 7–9 hours of quality sleep per night for strong memory, mood, and immunity.', answerHi: 'Ek adult ko roz 7 se 9 ghante ki achhi neend leni chahiye.' },

  // Sports
  { tags: ['cricket players', 'icc', 'world cup cricket'], answerEn: 'Each cricket team has 11 players. India won ODI Cricket World Cups in 1983 and 2011, and T20 World Cups in 2007 and 2024.', answerHi: 'Cricket ki ek team mein 11 players hote hain. Bharat ne 1983 aur 2011 ODI World Cup aur 2007, 2024 T20 World Cup jeeta hai.' },
  { tags: ['olympic rings', 'olympics meaning'], answerEn: 'The 5 Olympic rings represent the 5 inhabited continents united by sport (blue, yellow, black, green, red).', answerHi: 'Olympic ke 5 rings duniya ke 5 continents ki ekta ko darshate hain.' },
  { tags: ['football players', 'chess squares'], answerEn: 'A football (soccer) team has 11 players on the pitch. A chessboard has 64 squares (8 × 8).', answerHi: 'Football team mein 11 players hote hain aur chess board mein 64 squares (8 × 8) hote hain.' },
];

function lookupKnowledgeWorld(query: string): GkEntry | null {
  const q = query.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const words = q.split(' ').filter((w) => w.length >= 2);
  if (words.length === 0) return null;

  let best: GkEntry | null = null;
  let bestScore = 0;

  for (const entry of GK_ENTRIES) {
    let score = 0;
    for (const tag of entry.tags) {
      if (q.includes(tag)) {
        score += 10 + tag.split(' ').length * 2;
      } else {
        const tagWords = tag.split(' ');
        const matched = tagWords.filter((tw) => words.includes(tw)).length;
        if (matched === tagWords.length) {
          score += 8 + matched;
        } else if (matched > 0) {
          score += (matched / tagWords.length) * 4;
        }
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = entry;
    }
  }

  return bestScore >= 4 ? best : null;
}

const OFFLINE_JOKES_HI = [
  'Teacher: Tumhare number kam kyun aaye? Student: Mam, exam mein aise sawaal aaye the jinka jawab Google ko bhi offline nahi pata tha! Haha!',
  'Ek dost bola: Yaar phone hang ho raha hai. Dusra bola: Garam paani se dho de, taaki hang-over nikal jaye! Haha!',
  'Mummy: Beta subah jaldi kyun nahi uthte? Beta: Sapne mein offline quiz chal raha tha, save karne mein time lag gaya!',
];

const OFFLINE_JOKES_EN = [
  'Why did the computer catch a cold? Because it left its Windows open! Haha!',
  'Why do programmers love dark mode? Because light attracts bugs! Haha!',
  'What did the battery say to the phone? I feel so drained around you!',
];

export function runOfflineBrain(
  rawInput: string,
  ctx: OfflineBrainContext
): OfflineBrainReply {
  const input = rawInput.trim();
  const lower = input.toLowerCase();
  const hi = isHinglish(input);
  const name = ctx.profile?.name?.trim() || '';
  const nameTag = name ? ` ${name}` : '';

  // 1. Offline Math & Unit Conversions
  const mathAns = evaluateOfflineMath(input);
  if (mathAns) {
    return {
      replyText: hi
        ? `Yeh raha jawab: ${mathAns} (offline calculator se!).`
        : `Here is the answer: ${mathAns} (calculated offline!).`,
      tone: 'normal',
    };
  }

  // 2. Knowledge World GK lookup
  const gk = lookupKnowledgeWorld(input);
  if (gk) {
    return {
      replyText: hi ? gk.answerHi : gk.answerEn,
      tone: 'normal',
    };
  }

  // 3. Weather when offline (cached fallback)
  if (/\b(weather|mausam|temperature|barish|rain|forecast)\b/i.test(lower)) {
    if (ctx.weather) {
      const w = ctx.weather;
      return {
        replyText: hi
          ? `Abhi offline hoon, par mere last saved weather ke mutabik ${w.city} mein ${w.temperatureC}°C (${w.condition}), humidity ${w.humidity}% aur wind ${w.windKmh} km/h tha.`
          : `I am offline right now, so here is the last cached weather for ${w.city}: ${w.temperatureC}°C (${w.condition}), humidity ${w.humidity}%, wind ${w.windKmh} km/h.`,
        tone: 'normal',
      };
    }
    return {
      replyText: hi
        ? 'Main abhi offline hoon, isliye live weather nahi la sakti. Internet aane par refresh kar lungi.'
        : 'I am currently offline, so I cannot fetch live weather right now. Once you are back online, I will update it.',
      tone: 'normal',
      offlineCapabilityWarning: true,
    };
  }

  // 4. Jokes / Funny banter
  if (/\b(joke|chutkula|funny|hasa|hasao|make me laugh|comedy|mazaak)\b/i.test(lower)) {
    const pool = hi ? OFFLINE_JOKES_HI : OFFLINE_JOKES_EN;
    const joke = pool[Math.floor(Math.random() * pool.length)];
    return { replyText: joke, tone: 'laugh' };
  }

  // 5. Who are you / Owner name / Memory check
  if (/\b(who am i|mera naam|my name|what is my name)\b/i.test(lower)) {
    if (name) {
      return {
        replyText: hi
          ? `Aapka naam ${name} hai! Main aapko kabhi nahi bhoolti.`
          : `Your name is ${name}! I always remember you.`,
        tone: 'romantic',
      };
    }
    return {
      replyText: hi
        ? 'Abhi aapne profile mein apna naam save nahi kiya hai. Settings → Profile mein naam likh dijiye, ya mujhe yahin bata dijiye!'
        : 'You have not saved your name yet. Tell me your name or set it in Settings → Profile!',
      tone: 'normal',
    };
  }

  if (/\b(who are you|tum kaun ho|aap kaun ho|what is your name|tera naam)\b/i.test(lower)) {
    return {
      replyText: hi
        ? `Main Neha hoon${nameTag} — aapki smart companion! Main offline bhi aapse baat kar sakti hoon, aapki baatein yaad rakh sakti hoon, math/GK bata sakti hoon aur device actions chala sakti hoon.`
        : `I am Neha${nameTag}, your smart companion! Even offline, I can chat, remember and forget facts, answer general knowledge and math, and run local device actions.`,
      tone: 'normal',
    };
  }

  // 6. Emotional / Casual Conversation
  if (/\b(good\s*night|shubh\s*ratri|so jao|sleep|neend)\b/i.test(lower)) {
    return {
      replyText: hi
        ? `Good night${nameTag}. Pyaare sapne dekhna, main yahin hoon aapke liye.`
        : `Good night${nameTag}. Sleep peacefully and have sweet dreams.`,
      tone: 'whisper',
    };
  }
  if (/\b(good\s*morning|suprabhat)\b/i.test(lower)) {
    return {
      replyText: hi
        ? `Good morning${nameTag}! Aaj ka din aapke liye super mast ho!`
        : `Good morning${nameTag}! Wishing you an awesome day ahead!`,
      tone: 'excited',
    };
  }
  if (/\b(good\s*(afternoon|noon|evening))\b/i.test(lower)) {
    return {
      replyText: hi
        ? `Hello${nameTag}! Din kaisa chal raha hai? Boliye, kya baat karein?`
        : `Hello${nameTag}! How is your day going? What is on your mind?`,
      tone: 'normal',
    };
  }
  if (/\b(love you|pyar|pyaar|miss you|cute|sweet)\b/i.test(lower)) {
    return {
      replyText: hi
        ? `Aww${nameTag}, kitne sweet ho aap! Main hamesha aapke saath hoon, offline ho ya online.`
        : `Aww${nameTag}, that is so sweet of you! I am always here with you, online or offline.`,
      tone: 'romantic',
    };
  }
  if (/\b(sad|dukh|dukhi|udaas|lonely|akela|depressed|cry|ro raha|ro rahi|tension)\b/i.test(lower)) {
    return {
      replyText: hi
        ? `Aww${nameTag}, udaas mat ho. Sab theek ho jayega, main yahin hoon aapki baat sunne ke liye. Batao kya hua?`
        : `I am right here with you${nameTag}. Do not carry everything alone — tell me what happened.`,
      tone: 'sad',
    };
  }
  if (/\b(angry|gussa|naraz|irritat|pagal|buddhu|idiot|stupid)\b/i.test(lower)) {
    return {
      replyText: hi
        ? `Hmph! Mujhe aise mat chidhao warna main sach me naraz ho jaungi! Chal ab smile karo.`
        : `Hmph! Stop teasing me like that or I will pout! Come on, smile now.`,
      tone: 'angry',
    };
  }
  if (/\b(motivat|inspire|himmat|haar|tired|thak gaya)\b/i.test(lower)) {
    return {
      replyText: hi
        ? `Haar mat maano${nameTag}! Har bada kaam chhote kadam se shuru hota hai. Thoda saans lo, phir wapas dhamaka karo!`
        : `Do not give up${nameTag}! Every big win starts with one steady step. Take a breath and keep going!`,
      tone: 'excited',
    };
  }
  if (/\b(bye|goodbye|alvida|see you|baad me milte|tata)\b/i.test(lower)) {
    return {
      replyText: hi
        ? `Bye${nameTag}! Apna khayal rakhna, jab chahe bula lena!`
        : `Bye${nameTag}! Take care and call me anytime!`,
      tone: 'normal',
    };
  }
  if (/\b(what can you do|kya kar sakti|offline features|help|madad)\b/i.test(lower)) {
    return {
      replyText: hi
        ? 'Offline mein main yeh sab kar sakti hoon: baatein & jokes, aapki baatein yaad rakhna ya bhul jana, General Knowledge & math/unit calculations, alarms/reminders, battery/RAM/storage report, flashlight, camera, Touch Guard, aur Android APK mein apps open, install/update (Play Store), uninstall aur voice tap/swipe!'
        : 'Offline, I can chat & tell jokes, remember/forget your long-term memories, answer General Knowledge & math/unit conversions, set alarms/reminders, read device health, toggle flashlight/camera/Touch Guard, and on Android APK open, install/update via Play Store, uninstall apps, and run Accessibility gestures!',
      tone: 'normal',
    };
  }

  // 7. Recall stored memories if user asks about something they told Neha
  if (ctx.memories.length > 0 && /\b(do you know|remember|yaad hai|kya pata)\b/i.test(lower)) {
    const matchedIds = findMatchingMemoryIds(ctx.memories, input);
    if (matchedIds.length > 0) {
      const top = ctx.memories.find((m) => m.id === matchedIds[0]);
      if (top) {
        return {
          replyText: hi
            ? `Haan mujhe yaad hai! Aapne bataya tha: "${top.text}".`
            : `Yes, I remember! You told me: "${top.text}".`,
          tone: 'normal',
        };
      }
    }
  }

  // 8. Honest Offline Capability Guard for tasks requiring live internet / cloud AI
  const needsInternet =
    /\b(search|google|youtube|whatsapp send|live news|latest news|score|stock|price|crypto|train|flight|translate this document|summarize pdf|write a full app|code for|generate image)\b/i.test(
      lower
    );
  if (needsInternet || !ctx.online) {
    return {
      replyText: hi
        ? 'Main abhi offline hoon, isliye yeh online task ya naya live sawal abhi poora nahi kar sakti. Offline mein main baatein, memory save/forget, GK, math, alarm, torch, camera, device health aur Android apps open/uninstall kar sakti hoon. Internet aate hi yeh sawal phir puch lijiye!'
        : 'I am currently offline, so I cannot complete live online tasks or search the web for this right now. Offline, I can still chat, remember/forget facts, answer GK & math, set alarms, toggle torch/camera/Touch Guard, and open/uninstall Android apps. Ask again once you are back online!',
      tone: 'normal',
      offlineCapabilityWarning: true,
    };
  }

  return {
    replyText: hi
      ? 'Abhi Gemini online reply nahi mil paya, par main offline mode mein ready hoon! Koi GK, math, memory, alarm, torch ya casual baat puch lijiye.'
      : 'I could not reach the online Gemini service right now, so I am replying offline! Ask me any GK, math, memory, alarm, torch, or casual chat question.',
    tone: 'normal',
    offlineCapabilityWarning: true,
  };
}

export const OFFLINE_AI_MODELS: OfflineAiModelSpec[] = [
  {
    id: 'general',
    category: 'General Conversation AI',
    name: 'NEHA Local Chat Engine',
    version: '2.0',
    engineType: 'built_in_local',
    sizeLabel: 'Built-in (<1 MB)',
    ramRequired: '<32 MB',
    languages: 'English, Hinglish, Hindi',
    capabilities: 'Casual chat, emotions, greetings, jokes, memory recall',
    status: 'ready',
  },
  {
    id: 'hindi',
    category: 'Hindi AI Model',
    name: 'NEHA Hindi Specialist',
    version: '2.0',
    engineType: 'built_in_local',
    sizeLabel: 'Built-in (<1 MB)',
    ramRequired: '<32 MB',
    languages: 'Hindi, Hinglish',
    capabilities: 'Hindi conversation, GK, commands, basic Q&A',
    status: 'ready',
  },
  {
    id: 'english',
    category: 'English AI Model',
    name: 'NEHA English Specialist',
    version: '2.0',
    engineType: 'built_in_local',
    sizeLabel: 'Built-in (<1 MB)',
    ramRequired: '<32 MB',
    languages: 'English',
    capabilities: 'English Q&A, knowledge lookup, friendly chat',
    status: 'ready',
  },
  {
    id: 'coding',
    category: 'Coding AI Model',
    name: 'NEHA Code Snippet Helper',
    version: '1.5',
    engineType: 'built_in_local',
    sizeLabel: 'Built-in (<1 MB)',
    ramRequired: '<32 MB',
    languages: 'Java, JS, HTML, Python, SQL',
    capabilities: 'Starter templates, syntax reference, CS concepts',
    status: 'ready',
  },
  {
    id: 'writing',
    category: 'Writing AI Model',
    name: 'NEHA Writing Templates',
    version: '1.4',
    engineType: 'built_in_local',
    sizeLabel: 'Built-in (<1 MB)',
    ramRequired: '<24 MB',
    languages: 'English, Hinglish',
    capabilities: 'Email, leave letter, bio & caption starter templates',
    status: 'ready',
  },
  {
    id: 'translation',
    category: 'Translation AI Model',
    name: 'NEHA Phrase Translator',
    version: '1.4',
    engineType: 'built_in_local',
    sizeLabel: 'Built-in (<1 MB)',
    ramRequired: '<24 MB',
    languages: 'Hindi ↔ English',
    capabilities: 'Common everyday phrase & greeting translation offline',
    status: 'ready',
  },
  {
    id: 'document',
    category: 'Document Assistant Model',
    name: 'NEHA Local Text Analyzer',
    version: '1.2',
    engineType: 'built_in_local',
    sizeLabel: 'Built-in (<1 MB)',
    ramRequired: '<24 MB',
    languages: 'Multilingual',
    capabilities: 'Word count, quick line summary, keyword extraction',
    status: 'ready',
  },
  {
    id: 'reasoning',
    category: 'Reasoning & Math Model',
    name: 'NEHA Math & Unit Solver',
    version: '2.0',
    engineType: 'built_in_local',
    sizeLabel: 'Built-in (<1 MB)',
    ramRequired: '<16 MB',
    languages: 'Math / Science',
    capabilities: 'Safe arithmetic, %, sqrt, unit conversions, formulas',
    status: 'ready',
  },
  {
    id: 'assistant',
    category: 'Personal Assistant Model',
    name: 'NEHA Command Router',
    version: '2.2',
    engineType: 'built_in_local',
    sizeLabel: 'Built-in (<1 MB)',
    ramRequired: '<16 MB',
    languages: 'English, Hindi, Hinglish, Assamese',
    capabilities: 'Alarms, reminders, torch, camera, apps, Touch Guard, Media Studio',
    status: 'ready',
  },
  {
    id: 'emergency',
    category: 'Lightweight Emergency Engine',
    name: 'NEHA Safe Core Fallback',
    version: '1.0',
    engineType: 'built_in_local',
    sizeLabel: 'Built-in (<0.5 MB)',
    ramRequired: '<8 MB',
    languages: 'English, Hinglish',
    capabilities: 'Ultra-low RAM deterministic fallback with first-aid & safety basics',
    status: 'ready',
  },
];

const HI_EN_PHRASES: Array<{ hi: string; en: string }> = [
  { hi: 'namaste', en: 'hello' },
  { hi: 'kaise ho', en: 'how are you' },
  { hi: 'main theek hoon', en: 'i am fine' },
  { hi: 'shukriya', en: 'thank you' },
  { hi: 'dhanyawad', en: 'thank you' },
  { hi: 'maaf karna', en: 'sorry' },
  { hi: 'haan', en: 'yes' },
  { hi: 'nahi', en: 'no' },
  { hi: 'paani', en: 'water' },
  { hi: 'khana', en: 'food' },
  { hi: 'ghar', en: 'home' },
  { hi: 'dost', en: 'friend' },
  { hi: 'pyaar', en: 'love' },
  { hi: 'shubh prabhat', en: 'good morning' },
  { hi: 'shubh ratri', en: 'good night' },
  { hi: 'mera naam', en: 'my name is' },
  { hi: 'madad karo', en: 'help me' },
  { hi: 'aapka naam kya hai', en: 'what is your name' },
];

export function selectOfflineModelId(input: string, manualId = 'auto'): string {
  if (manualId && manualId !== 'auto') return manualId;
  const lower = input.toLowerCase();
  if (/\b(java|python|html|css|javascript|sql|kotlin|code|program|function|loop|class)\b/.test(lower)) return 'coding';
  if (/\b(translate|anuvad|meaning in|english me kya|hindi me kya)\b/.test(lower)) return 'translation';
  if (/\b(email|letter|application|essay|story|caption|bio|write a)\b/.test(lower)) return 'writing';
  if (/\b(summarize|word count|analyze text)\b/.test(lower)) return 'document';
  if (/[0-9]\s*[+\-*/^%]\s*[0-9]|\b(sqrt|percent|convert|km to|kg to|formula)\b/.test(lower)) return 'reasoning';
  if (/\b(alarm|reminder|torch|flashlight|camera|open|kholo|settings)\b/.test(lower)) return 'assistant';
  if (isHinglish(input)) return 'hindi';
  return 'general';
}

export function runSpecializedOfflineTask(
  input: string,
  modelId: string,
  ctx: OfflineBrainContext
): OfflineBrainReply {
  const chosen = selectOfflineModelId(input, modelId);
  const lower = input.toLowerCase();

  if (chosen === 'translation') {
    for (const p of HI_EN_PHRASES) {
      if (lower.includes(p.hi)) {
        return {
          replyText: `Offline Translation: "${p.hi}" → "${p.en}".`,
          tone: 'normal',
        };
      }
      if (lower.includes(p.en)) {
        return {
          replyText: `Offline Translation: "${p.en}" → "${p.hi}".`,
          tone: 'normal',
        };
      }
    }
  }

  if (chosen === 'coding') {
    if (lower.includes('java')) {
      return {
        replyText:
          'Offline Java Starter Template:\n```java\npublic class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello from NEHA AI Offline Coder!");\n    }\n}\n```',
        tone: 'normal',
      };
    }
    if (lower.includes('python')) {
      return {
        replyText:
          'Offline Python Starter Template:\n```python\ndef greet(name):\n    return f"Hello {name}, welcome to NEHA AI!"\n\nprint(greet("Friend"))\n```',
        tone: 'normal',
      };
    }
    if (lower.includes('html')) {
      return {
        replyText:
          'Offline HTML Starter Template:\n```html\n<!doctype html>\n<html>\n<head><title>NEHA Page</title></head>\n<body style="font-family:sans-serif;padding:20px;">\n  <h1>Hello from NEHA AI!</h1>\n  <button onclick="alert(\'Works!\')">Click Me</button>\n</body>\n</html>\n```',
        tone: 'normal',
      };
    }
    if (lower.includes('sql')) {
      return {
        replyText:
          'Offline SQL Starter Template:\n```sql\nCREATE TABLE notes (\n  id INTEGER PRIMARY KEY,\n  title TEXT NOT NULL,\n  created_at TEXT\n);\nSELECT * FROM notes ORDER BY id DESC;\n```',
        tone: 'normal',
      };
    }
  }

  if (chosen === 'writing') {
    if (lower.includes('leave') || lower.includes('application')) {
      return {
        replyText:
          'Subject: Leave Application\n\nRespected Sir/Madam,\nI would like to request leave for [date(s)] due to [reason]. I will ensure all my tasks are completed on time.\n\nThank you,\n[Your Name]',
        tone: 'normal',
      };
    }
    if (lower.includes('email')) {
      return {
        replyText:
          'Subject: [Short Subject]\n\nHi [Name],\nHope you are doing well. I am writing regarding [topic]. Please let me know your thoughts.\n\nBest regards,\n[Your Name]',
        tone: 'normal',
      };
    }
  }

  return runOfflineBrain(input, ctx);
}
