// Antigravity Wrapped: scans a batch of Antigravity transcript*.jsonl files
// and returns mergeable aggregates. Runs in a worker thread. Read-only.
import { parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  GAP_CAP_MS, categorize, dayKey, inc, newAgg, scorePrompt, scoreReply, unquoteArg,
} from './common.mjs';

const { items, year } = workerData;

const LANGS = {
  ts: 'TypeScript', tsx: 'TypeScript', js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript',
  py: 'Python', ipynb: 'Python', rb: 'Ruby', go: 'Go', rs: 'Rust', java: 'Java', kt: 'Kotlin', swift: 'Swift',
  c: 'C', h: 'C', cpp: 'C++', cc: 'C++', hpp: 'C++', cs: 'C#', php: 'PHP', scala: 'Scala', dart: 'Dart',
  lua: 'Lua', r: 'R', jl: 'Julia', ex: 'Elixir', exs: 'Elixir', sol: 'Solidity', zig: 'Zig', vue: 'Vue', svelte: 'Svelte',
  html: 'HTML', htm: 'HTML', css: 'CSS', scss: 'CSS', sass: 'CSS', less: 'CSS',
  md: 'Markdown', mdx: 'Markdown', txt: 'Plain text', rst: 'Plain text',
  json: 'JSON', jsonl: 'JSON', yaml: 'YAML', yml: 'YAML', toml: 'TOML', xml: 'XML', csv: 'CSV', tsv: 'CSV',
  sql: 'SQL', sh: 'Shell', bash: 'Shell', zsh: 'Shell', ps1: 'PowerShell', bat: 'Shell', dockerfile: 'Docker',
  svg: 'SVG', tf: 'Terraform', prisma: 'Prisma', graphql: 'GraphQL', gql: 'GraphQL',
};

const BUILTIN_SLASH = new Set([
  '/goal', '/compact', '/schedule', '/browser', '/plan', '/grill-me', '/teamwork',
  '/learn', '/boost', '/swarm', '/help', '/clear', '/model', '/status', '/exit',
  '/quit', '/plugin', '/plugins', '/automation',
]);

const TOOL_MAP = {
  run_command: 'Terminal',
  read_file: 'Read',
  view_file: 'Read',
  view_file_outline: 'Read',
  view_code_item: 'Read',
  edit_file: 'Edit',
  replace_file_content: 'Edit',
  multi_replace_file_content: 'Edit',
  write_file: 'Write',
  write_to_file: 'Write',
  call_mcp_tool: 'MCP',
  webview_browser: 'Browser',
  search_web: 'Web Search',
  read_url_content: 'Web Fetch',
  invoke_subagent: 'Subagents',
  manage_task: 'Tasks',
  schedule: 'Schedule',
  find_by_name: 'Search',
  grep_search: 'Search',
  list_dir: 'Search',
  exit_plan_mode: 'Plan Mode',
  enter_plan_mode: 'Plan Mode',
};

const SKIP_UI_TOOLS = new Set(['update_focus', 'update_steps']);
const FILE_TOOLS = new Set([
  'read_file', 'view_file', 'view_file_outline', 'view_code_item',
  'edit_file', 'replace_file_content', 'multi_replace_file_content',
  'write_file', 'write_to_file',
]);
const WRITE_EDIT_TOOLS = new Set([
  'edit_file', 'replace_file_content', 'multi_replace_file_content',
  'write_file', 'write_to_file',
]);

const SKIP_DIR_NAMES = new Set([
  '', '.', '..', '.gemini', '.agents', '.agent', '.git', 'node_modules',
  'downloads', 'desktop', 'documents', 'appdata', 'temp', 'tmp', 'users', 'home',
]);

const HOME_NORM = os.homedir().replace(/\\/g, '/').replace(/\/+$/, '');
const HOME_LOWER = HOME_NORM.toLowerCase();

const A = newAgg();
const YEAR_START = new Date(year, 0, 1).getTime();
const minuteMap = new Uint8Array(367 * 1440);
const markMinutes = (from, to) => {
  const a = Math.max(0, Math.floor((from - YEAR_START) / 60000));
  const b = Math.min(minuteMap.length - 1, Math.floor((to - YEAR_START) / 60000));
  for (let i = a; i <= b; i++) minuteMap[i] = 1;
};

const fileSet = new Set();
const day = k => (A.days[k] ||= { prompts: 0, msgs: 0, minutes: 0, tokens: 0, sessions: 0, turnsTotal: 0, turnsWithTokens: 0 });

function cleanModelChoice(raw) {
  const mName = String(raw || '').trim().replace(/\.$/, '').trim();
  if (!mName || mName.length < 3 || /^gemini$/i.test(mName) || /["<>]/.test(mName)) return null;
  return mName;
}

function addModelStats(modelName, stats) {
  const mm = (A.models[modelName] ||= { msgs: 0, msgsWithTokens: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
  mm.msgs += stats.msgs || 0;
  mm.msgsWithTokens += stats.msgsWithTokens || 0;
  mm.input += stats.input || 0;
  mm.output += stats.output || 0;
  mm.cacheRead += stats.cacheRead || 0;
  mm.cacheWrite += stats.cacheWrite || 0;
}

function zeroStats(s) {
  s.msgs = 0; s.msgsWithTokens = 0; s.input = 0; s.output = 0; s.cacheRead = 0; s.cacheWrite = 0;
}

function isInternalPath(fp) {
  return /[\\/]\.gemini[\\/]antigravity[\\/]brain[\\/]/i.test(fp)
    || /[\\/]\.system_generated[\\/]/i.test(fp)
    || /[\\/]AppData[\\/]Local[\\/]Temp[\\/]/i.test(fp);
}

function inferProjectCandidate(fp) {
  const norm = fp.replace(/\\/g, '/');
  const rootMatch = norm.match(/\/(?:projects|repos|code|workspace|workspaces)\/([^/]+)/i);
  if (rootMatch && !SKIP_DIR_NAMES.has(rootMatch[1].toLowerCase())) {
    return rootMatch[1];
  }
  if (norm.toLowerCase().startsWith(HOME_LOWER + '/')) {
    const rest = norm.slice(HOME_NORM.length + 1).split('/');
    if (rest.length >= 2 && !SKIP_DIR_NAMES.has(rest[0].toLowerCase())) {
      return rest[0];
    }
  }
  return null;
}

function countLinesWritten(name, args) {
  let text = null;
  if (name === 'write_file') text = unquoteArg(args.Content);
  else if (name === 'write_to_file') text = unquoteArg(args.CodeContent);
  else if (name === 'edit_file') text = unquoteArg(args.Replacement);
  else if (name === 'replace_file_content') text = unquoteArg(args.ReplacementContent);
  else if (name === 'multi_replace_file_content') {
    const chunks = unquoteArg(args.ReplacementChunks);
    if (Array.isArray(chunks)) {
      let total = 0;
      for (const ch of chunks) {
        if (ch && typeof ch.ReplacementContent === 'string') {
          total += ch.ReplacementContent.split('\n').length;
        }
      }
      return total;
    }
  }
  return typeof text === 'string' && text.length ? text.split('\n').length : 0;
}

function extractUserPrompt(raw) {
  const s = String(raw || '');
  const req = s.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i);
  if (req) return req[1].trim();
  return s
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '')
    .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/gi, '')
    .trim();
}

function processConversation({ convId, file, meta, surface }) {
  let stat;
  try { stat = fs.statSync(file); } catch { return; }
  A.files++;
  A.bytes += stat.size;
  const isSubKnown = Boolean(meta?.isSubagent);
  if (isSubKnown) A.subagentFiles++;

  const S = {
    id: convId,
    surface: surface || 'app',
    project: meta?.projectName || null,
    title: meta?.title || null,
    isSub: isSubKnown,
    sawUserInput: false,
    firstStepType: null,
    currentModel: null,
    lastKnownModel: null,
    modelResolved: false,
    preModel: { msgs: 0, msgsWithTokens: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    firstPromptSnippet: null,
    start: 0,
    end: 0,
    activeMs: 0,
    prompts: 0,
    msgs: 0,
    steps: 0,
    tokens: 0,
    text: '',
    textPrompts: 0,
    last: 0,
    days: new Set(),
    dayMinutes: {},
    dayMsgs: {},
    minuteRanges: [],
    dirVotes: new Map(),
  };

  const touch = (ts, kind) => {
    if (!ts) return false;
    const d = new Date(ts);
    if (d.getFullYear() !== year) return false;
    if (!S.start || ts < S.start) S.start = ts;
    if (ts > S.end) S.end = ts;
    if (S.last && ts > S.last) {
      const add = Math.min(ts - S.last, GAP_CAP_MS);
      S.activeMs += add;
      const dk = dayKey(d);
      S.dayMinutes[dk] = (S.dayMinutes[dk] || 0) + add / 60000;
      S.minuteRanges.push([ts - add, ts]);
    } else {
      S.minuteRanges.push([ts, ts]);
    }
    if (ts > S.last) S.last = ts;
    if (kind) S.days.add(dayKey(d));
    return true;
  };

  const handleLine = buf => {
    const line = buf.toString('utf8').trim();
    if (!line) return;
    let o;
    try { o = JSON.parse(line); } catch { return; }

    if (!S.firstStepType && o.type) S.firstStepType = o.type;

    const ts = Date.parse(o.created_at);
    if (!ts) return;
    const kind = o.type === 'USER_INPUT' ? 'prompt' : o.type === 'PLANNER_RESPONSE' ? 'msg' : null;
    if (!touch(ts, kind)) return;

    S.steps++;
    const d = new Date(ts);
    const dk = dayKey(d);

    if (o.type === 'USER_INPUT' && o.source === 'USER_EXPLICIT') {
      S.sawUserInput = true;
      const content = String(o.content || '');
      const sel = content.match(/changed setting `Model Selection` from ([^\n]+?) to ([^\n]+?)(?:\.\s+No need|\.\s*$|\s*<\/USER_SETTINGS_CHANGE>|$)/i);
      if (sel) {
        const fromName = cleanModelChoice(sel[1]);
        const toName = cleanModelChoice(sel[2]);
        if (!S.modelResolved && S.preModel.msgs > 0 && fromName && !/^none$/i.test(fromName)) {
          addModelStats(fromName, S.preModel);
          zeroStats(S.preModel);
        }
        if (toName) {
          S.currentModel = toName;
          S.lastKnownModel = toName;
          S.modelResolved = true;
        }
      }

      if (S.isSub) return;
      const prompt = extractUserPrompt(content);
      if (!prompt) return;

      if (!S.firstPromptSnippet) {
        const firstLine = prompt.split(/\r?\n/).map(l => l.trim()).find(Boolean) || prompt;
        const cleanLine = firstLine.replace(/\s+/g, ' ').trim();
        if (cleanLine) S.firstPromptSnippet = cleanLine.length > 64 ? cleanLine.slice(0, 61) + '...' : cleanLine;
      }

      const sl = prompt.match(/^\/([a-zA-Z0-9_-]+)/);
      if (sl) {
        const cmd = '/' + sl[1].toLowerCase();
        A.slashPrompts++;
        if (!BUILTIN_SLASH.has(cmd)) inc(A.slash, cmd.slice(1));
      }

      A.prompts++;
      S.prompts++;
      day(dk).prompts++;
      A.hours[d.getHours()]++;
      A.weekdays[d.getDay()]++;

      const words = scorePrompt(A, prompt, ts);
      if (S.textPrompts < 3) {
        S.text += ' ' + prompt.slice(0, 1500);
        S.textPrompts++;
      }
      const snippet = prompt.replace(/\s+/g, ' ').slice(0, 160);
      if (!A.firstPrompt || ts < A.firstPrompt.ts) {
        A.firstPrompt = { ts, text: snippet, project: S.project, convId };
      }
      if (!A.longestPrompt || words > A.longestPrompt.words) {
        A.longestPrompt = { ts, words };
      }
      return;
    }

    if (o.type === 'PLANNER_RESPONSE' && o.source === 'MODEL') {
      const inTok = o.input_tokens || 0;
      const outTok = o.output_tokens || 0;
      const crTok = o.cache_read_tokens || 0;
      const cwTok = o.cache_write_tokens || 0;
      const tok = inTok + outTok + crTok + cwTok;
      const hasTok = tok > 0;

      A.turnsTotal++;
      day(dk).turnsTotal++;
      if (hasTok) {
        A.turnsWithTokens++;
        day(dk).turnsWithTokens++;
      }

      if (o.model) {
        if (!S.modelResolved && S.preModel.msgs > 0) {
          addModelStats(o.model, S.preModel);
          zeroStats(S.preModel);
        }
        S.currentModel = o.model;
        S.lastKnownModel = o.model;
        S.modelResolved = true;
      }

      const turnStats = {
        msgs: 1,
        msgsWithTokens: hasTok ? 1 : 0,
        input: inTok,
        output: outTok,
        cacheRead: crTok,
        cacheWrite: cwTok,
      };
      if (S.currentModel) {
        addModelStats(S.currentModel, turnStats);
      } else {
        S.preModel.msgs += 1;
        S.preModel.msgsWithTokens += hasTok ? 1 : 0;
        S.preModel.input += inTok;
        S.preModel.output += outTok;
        S.preModel.cacheRead += crTok;
        S.preModel.cacheWrite += cwTok;
      }

      S.tokens += tok;
      day(dk).tokens += tok;
      S.msgs++;
      S.dayMsgs[dk] = (S.dayMsgs[dk] || 0) + 1;

      scoreReply(A, o.content || '', o.thinking || '');

      if (Array.isArray(o.tool_calls)) {
        for (const tc of o.tool_calls) {
          if (!tc || !tc.name) continue;
          const rawName = tc.name;
          const args = tc.args || {};

          if (!SKIP_UI_TOOLS.has(rawName)) {
            const normName = TOOL_MAP[rawName] || rawName;
            inc(A.tools, normName);
          }

          if (rawName === 'call_mcp_tool') {
            const srv = String(unquoteArg(args.ServerName) || '').trim();
            if (srv) inc(A.mcp, srv);
          } else if (rawName === 'webview_browser') {
            A.browserActions++;
          } else if (rawName === 'search_web') {
            A.webSearches++;
          } else if (rawName === 'read_url_content') {
            A.webFetches++;
          } else if (rawName === 'invoke_subagent') {
            A.subagentsSpawned++;
            const tn = String(unquoteArg(args.TypeName) || unquoteArg(args.Role) || 'subagent').trim();
            inc(A.agentTypes, tn || 'subagent');
          } else if (rawName === 'exit_plan_mode') {
            A.planModeExits++;
          } else if ((rawName === 'write_file' || rawName === 'write_to_file') && args.ArtifactMetadata) {
            A.artifactsCreated++;
          } else if (rawName === 'run_command' && args.CommandLine) {
            const cmd = String(unquoteArg(args.CommandLine) || '');
            if (/\bgit\b[^\n]*\bcommit\b/.test(cmd)) A.gitCommits++;
            if (/\bgit\b[^\n]*\bpush\b/.test(cmd)) A.gitPushes++;
          }

          if (rawName === 'read_file' || rawName === 'view_file') {
            const sp = String(unquoteArg(args.Path ?? args.AbsolutePath ?? '') || '');
            const sm = sp.match(/skills[\\/]+([^\\/]+)[\\/]+SKILL\.md$/i);
            if (sm) inc(A.skills, sm[1]);
          }

          if (FILE_TOOLS.has(rawName)) {
            const fp = String(unquoteArg(args.Path ?? args.AbsolutePath ?? args.TargetFile ?? '') || '');
            if (fp && !isInternalPath(fp)) {
              const base = path.basename(fp).toLowerCase();
              const ext = base === 'dockerfile' ? 'dockerfile' : base.includes('.') ? base.split('.').pop() : '';
              const lang = LANGS[ext];
              if (lang) inc(A.langs, lang, WRITE_EDIT_TOOLS.has(rawName) ? 3 : 1);
              if (WRITE_EDIT_TOOLS.has(rawName) && fileSet.size < 200000) fileSet.add(fp);
              if (!S.project) {
                const cand = inferProjectCandidate(fp);
                if (cand) S.dirVotes.set(cand, (S.dirVotes.get(cand) || 0) + 1);
              }
            }
          }

          if (WRITE_EDIT_TOOLS.has(rawName)) {
            A.linesWritten += countLinesWritten(rawName, args);
          }
        }
      }
      return;
    }

    if (o.type === 'CHECKPOINT') {
      const inTok = o.input_tokens || 0;
      const outTok = o.output_tokens || 0;
      const crTok = o.cache_read_tokens || 0;
      const cwTok = o.cache_write_tokens || 0;
      const tok = inTok + outTok + crTok + cwTok;
      if (tok > 0) {
        if (S.currentModel) {
          addModelStats(S.currentModel, { msgs: 0, msgsWithTokens: 0, input: inTok, output: outTok, cacheRead: crTok, cacheWrite: cwTok });
        } else {
          S.preModel.input += inTok;
          S.preModel.output += outTok;
          S.preModel.cacheRead += crTok;
          S.preModel.cacheWrite += cwTok;
        }
        S.tokens += tok;
        day(dk).tokens += tok;
      }
      return;
    }

    if (o.type === 'GENERIC' || o.type === 'ERROR_MESSAGE') {
      if (o.status === 'ERROR' || o.type === 'ERROR_MESSAGE') A.toolErrors++;
      if (typeof o.content === 'string' && /(interrupted by user|cancelled by user|canceled by user|Request interrupted)/i.test(o.content)) {
        A.interrupts++;
      }
    }
  };

  const fd = fs.openSync(file, 'r');
  const CHUNK = 1 << 22; // 4 MB
  const buf = Buffer.allocUnsafe(CHUNK);
  let carry = null;
  let pos = 0;
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, CHUNK, pos);
      if (n <= 0) break;
      pos += n;
      let data = buf.subarray(0, n);
      if (carry) {
        data = Buffer.concat([carry, data]);
        carry = null;
      }
      let start = 0;
      for (;;) {
        const nl = data.indexOf(10, start);
        if (nl === -1) {
          carry = Buffer.from(data.subarray(start));
          break;
        }
        if (nl > start) handleLine(data.subarray(start, nl));
        start = nl + 1;
      }
    }
    if (carry && carry.length) handleLine(carry);
  } finally {
    fs.closeSync(fd);
  }

  // Auto-detect subagents when metadata lacked parent info
  if (!S.isSub && S.prompts === 0 && S.firstStepType === 'SYSTEM_MESSAGE') {
    S.isSub = true;
    A.subagentFiles++;
  }

  if (S.preModel.msgs > 0 || S.preModel.input > 0 || S.preModel.output > 0 || S.preModel.cacheRead > 0) {
    addModelStats('unknown', S.preModel);
    A.convModelMeta.push({
      convId,
      start: S.start,
      end: S.end,
      isSub: S.isSub,
      parentId: meta?.parentId || null,
      lastKnownModel: S.lastKnownModel,
      unknownStats: { ...S.preModel },
    });
  } else if (S.lastKnownModel && S.start) {
    A.convModelMeta.push({
      convId,
      start: S.start,
      end: S.end,
      isSub: S.isSub,
      parentId: meta?.parentId || null,
      lastKnownModel: S.lastKnownModel,
      unknownStats: null,
    });
  }

  if (S.isSub || !S.start || S.prompts === 0) return;

  // Commit main-session wall-clock minutes and message counts
  for (const [from, to] of S.minuteRanges) markMinutes(from, to);
  for (const [dk, mins] of Object.entries(S.dayMinutes)) day(dk).minutes += mins;
  for (const [dk, mc] of Object.entries(S.dayMsgs)) {
    A.assistantTurns += mc;
    day(dk).msgs += mc;
  }
  for (const k of S.days) day(k).sessions++;

  if (!S.project && S.dirVotes.size > 0) {
    let best = null, bestN = 0;
    for (const [dir, count] of S.dirVotes.entries()) {
      if (count > bestN) { bestN = count; best = dir; }
    }
    S.project = best;
  }

  if (A.firstPrompt && A.firstPrompt.convId === convId && !A.firstPrompt.project && S.project) {
    A.firstPrompt.project = S.project;
  }

  const sd = new Date(S.start);
  A.sessions.push({
    surface: S.surface,
    project: S.project || null,
    start: S.start,
    end: S.end,
    activeMin: Math.round(S.activeMs / 60000),
    prompts: S.prompts,
    msgs: S.msgs,
    steps: S.steps,
    tokens: S.tokens,
    hasTokens: S.tokens > 0,
    cat: categorize(S.text),
    weekday: sd.getDay(),
  });

  if (!A.longestChat || S.steps > A.longestChat.steps) {
    A.longestChat = {
      title: S.title || S.firstPromptSnippet || (S.project ? `Session in ${S.project}` : 'Untitled session'),
      steps: S.steps,
      prompts: S.prompts,
      msgs: S.msgs,
      date: dayKey(sd),
    };
  }
}

for (const item of items) {
  try { processConversation(item); } catch { /* skip unreadable file */ }
  parentPort.postMessage({ progress: 1 });
}

if (A.firstPrompt) delete A.firstPrompt.convId;
A.filesTouched = fileSet.size;
parentPort.postMessage({ done: A, minuteMap });
