// Antigravity Wrapped: shared constants, argument unquoting, and scoring helpers.

export const GAP_CAP_MS = 10 * 60 * 1000; // idle gaps longer than this do not count as active time

// Use-case "genres", scored from the first prompts of each session.
export const CATEGORIES = [
  ['Building apps & sites', /\b(build|app|website|site|landing page|component|frontend|front-end|react|next\.?js|ui|page|feature|implement|dashboard|game|prototype|mvp|extension|fullstack|full-stack|mern)\b/g],
  ['Fixing bugs', /\b(bug|bugs|error|errors|fix|fixing|broken|crash|crashing|failing|fails|doesn'?t work|not working|issue|traceback|exception|stack trace|debug)\b/g],
  ['Automation & agents', /\b(automate|automation|workflow|n8n|zapier|make\.com|agent|agents|cron|schedule|scheduled|webhook|integration|mcp|pipeline|bot|scrape|scraper|subagent)\b/g],
  ['Writing & content', /\b(write|writing|rewrite|script|post|linkedin|email|copy|blog|article|caption|newsletter|youtube|outline|tweet|thread|hook|title|description|proposal|paper|humanize)\b/g],
  ['Data & analysis', /\b(data|analy[sz]e|analysis|csv|spreadsheet|sheet|excel|chart|report|metrics|sql|database|numbers|stats|dashboard|forecast)\b/g],
  ['Research & learning', /\b(research|explain|what is|how does|how do|learn|compare|summari[sz]e|understand|teach|why does|find out|study|lecture|lectures|exam|syllabus|notes|topic|topics)\b/g],
  ['Design & media', /\b(design|logo|thumbnail|image|images|video|animation|animate|color|font|style|brand|branding|figma|render|edit|photo|music|pdf)\b/g],
  ['DevOps & setup', /\b(deploy|deployment|install|setup|set up|config|configure|server|docker|git|github|vercel|netlify|env|ssh|vps|aws|domain|dns|ci|cd)\b/g],
  ['Refactoring & cleanup', /\b(refactor|clean ?up|organi[sz]e|rename|simplify|restructure|reorgani[sz]e|migrate|migration|tidy)\b/g],
  ['Testing & review', /\b(test|tests|testing|review|audit|verify|check|qa|lint|coverage)\b/g],
];

export function categorize(text) {
  if (!text) return 'Everything else';
  const t = text.toLowerCase();
  let cat = null, best = 0;
  for (const [name, re] of CATEGORIES) {
    const m = t.match(re);
    if (m && m.length > best) { best = m.length; cat = name; }
  }
  return cat || 'Everything else';
}

export const pad = n => (n < 10 ? '0' + n : '' + n);
export const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };

export function wordCount(s) {
  if (!s) return 0;
  let n = 0, inWord = false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const ws = c === 32 || c === 10 || c === 9 || c === 13;
    if (!ws && !inWord) { n++; inWord = true; } else if (ws) inWord = false;
  }
  return n;
}

/**
 * Antigravity transcripts store tool_calls[].args values as JSON-encoded strings.
 * Unwraps one layer of JSON encoding when possible; returns raw value on failure.
 */
export function unquoteArg(val) {
  if (typeof val !== 'string') return val;
  try {
    return JSON.parse(val);
  } catch {
    return val;
  }
}

export function newAgg() {
  return {
    files: 0, bytes: 0, subagentFiles: 0,
    models: {},               // model -> { msgs, msgsWithTokens, input, output, cacheRead, cacheWrite }
    convModelMeta: [],
    tools: {}, skills: {}, slash: {}, mcp: {}, agentTypes: {}, langs: {},
    hours: new Array(24).fill(0), weekdays: new Array(7).fill(0),
    days: {},                 // YYYY-MM-DD -> { prompts, msgs, minutes, tokens, sessions, turnsTotal, turnsWithTokens }
    sessions: [],
    prompts: 0, promptWords: 0, slashPrompts: 0,
    turnsTotal: 0, turnsWithTokens: 0,
    please: 0, thanks: 0, sorry: 0, swears: 0, pushback: 0, allCaps: 0, questions: 0, wow: 0,
    swearWords: {}, receiptSamples: {},
    interrupts: 0, toolErrors: 0,
    absolutelyRight: 0, greatQuestion: 0, replyWords: 0, thinkingWords: 0, assistantTurns: 0,
    gitCommits: 0, gitPushes: 0, webSearches: 0, webFetches: 0,
    subagentsSpawned: 0, artifactsCreated: 0, planModeExits: 0, browserActions: 0,
    linesWritten: 0, filesTouched: 0,
    firstPrompt: null, longestPrompt: null, longestChat: null,
  };
}

/**
 * Scores one human prompt into the aggregate: word count, receipts, questions, and ALL CAPS.
 * Returns the prompt's word count.
 */
export function scorePrompt(A, prompt, ts = 0) {
  const words = wordCount(prompt);
  A.promptWords += words;
  const low = prompt.toLowerCase();
  const sample = prompt.replace(/\s+/g, ' ').trim().slice(0, 110);
  const saveSample = cat => {
    if (!sample) return;
    const prev = A.receiptSamples[cat];
    if (!prev || (prev.text.length < 18 && sample.length >= 18) || (ts && (!prev.ts || ts < prev.ts) && prev.text.length >= 18)) {
      A.receiptSamples[cat] = { text: sample, ts: ts || Date.now() };
    }
  };
  if (/\b(please|pls|plz)\b/.test(low)) { A.please++; saveSample('please'); }
  if (/\b(thank you|thanks|thx|ty|appreciate it)\b/.test(low)) { A.thanks++; saveSample('thanks'); }
  if (/\b(sorry|my bad|apologies)\b/.test(low)) { A.sorry++; saveSample('sorry'); }
  const swMatches = low.match(/\b(wtf|wth|ffs|fuck\w*|shit\w*|bullshit|bs|damn\w*|goddamn|crap|hell|asshole|dumbass|stupid|ugh+|bruh)\b/gi);
  if (swMatches) {
    A.swears += swMatches.length;
    for (const w of swMatches) inc(A.swearWords, w.toLowerCase());
    saveSample('swears');
  }
  if (/\b(that'?s wrong|still (not|broken|doesn'?t|isn'?t)|not what i (asked|wanted)|doesn'?t work|try again|you broke|nope)\b/.test(low)) { A.pushback++; saveSample('pushback'); }
  if (/\b(wow|amazing|incredible|perfect|beautiful|love it|nailed it|awesome|insane)\b/.test(low)) { A.wow++; saveSample('wow'); }
  if (prompt.includes('?')) A.questions++;
  const letters = prompt.replace(/[^A-Za-z]/g, '');
  if (letters.length >= 12 && letters.replace(/[^A-Z]/g, '').length / letters.length > 0.75) A.allCaps++;
  return words;
}

/**
 * Scores one model turn's reply and thinking text into the aggregate.
 */
export function scoreReply(A, text, thinking) {
  if (text) {
    A.replyWords += wordCount(text);
    if (/absolutely right/i.test(text)) A.absolutelyRight++;
    if (/great question/i.test(text)) A.greatQuestion++;
  }
  if (thinking) {
    A.thinkingWords += wordCount(thinking);
  }
}
