import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, Play, Sparkles, Square, Terminal } from 'lucide-react';

interface MessageContentProps {
  text: string;
  onAskNeha?: (prompt: string) => void;
}

interface ParsedSegment {
  type: 'text' | 'code';
  content: string;
  lang?: string;
}

function parseSegments(raw: string): ParsedSegment[] {
  const cleaned = raw
    .replace(/\[\[NEHA_ACTION:[\s\S]*?\]\]/gi, '')
    .replace(/\[\[NEHA_TONE:[\s\S]*?\]\]/gi, '')
    .trim();
  const segments: ParsedSegment[] = [];
  const regex = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(cleaned)) !== null) {
    if (match.index > lastIndex) {
      const before = cleaned.slice(lastIndex, match.index).trim();
      if (before) segments.push({ type: 'text', content: before });
    }
    segments.push({
      type: 'code',
      lang: (match[1] || 'code').toLowerCase(),
      content: (match[2] || '').replace(/\n$/, ''),
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < cleaned.length) {
    const tail = cleaned.slice(lastIndex).trim();
    if (tail) segments.push({ type: 'text', content: tail });
  }

  return segments.length > 0 ? segments : [{ type: 'text', content: cleaned }];
}

const EXT_MAP: Record<string, string> = {
  javascript: 'js',
  js: 'js',
  mjs: 'js',
  typescript: 'ts',
  ts: 'ts',
  html: 'html',
  htm: 'html',
  css: 'css',
  svg: 'svg',
  python: 'py',
  py: 'py',
  java: 'java',
  kotlin: 'kt',
  c: 'c',
  cpp: 'cpp',
  'c++': 'cpp',
  sql: 'sql',
  json: 'json',
  xml: 'xml',
  bash: 'sh',
  sh: 'sh',
  php: 'php',
  rust: 'rs',
  go: 'go',
};

function isHtmlRunnable(lang: string): boolean {
  return lang === 'html' || lang === 'htm' || lang === 'svg' || lang === 'xml';
}

function isJsRunnable(lang: string): boolean {
  return lang === 'js' || lang === 'javascript' || lang === 'mjs';
}

function escapeScriptClose(code: string): string {
  return code.replace(/<\/script>/gi, '<\\/script>');
}

function CodeBlock({
  code,
  lang,
  onAskNeha,
}: {
  code: string;
  lang: string;
  onAskNeha?: (prompt: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [running, setRunning] = useState(false);
  const [consoleLogs, setConsoleLogs] = useState<string[]>([]);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const runNonce = useMemo(
    () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    // Regenerate when toggled on/off or code changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [running, code]
  );

  const canRunHtml = isHtmlRunnable(lang);
  const canRunJs = isJsRunnable(lang);
  const canRunLive = canRunHtml || canRunJs;

  useEffect(() => {
    if (!running || !canRunJs) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as { nonce?: string; kind?: string; text?: string } | null;
      if (!data || data.nonce !== runNonce) return;
      if (typeof data.text === 'string') {
        const prefix = data.kind === 'error' ? '[error] ' : data.kind === 'warn' ? '[warn] ' : '';
        setConsoleLogs((prev) => [...prev.slice(-60), `${prefix}${data.text}`]);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [running, canRunJs, runNonce]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownload = () => {
    const ext = EXT_MAP[lang] || 'txt';
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `neha-code.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleToggleRun = () => {
    if (running) {
      setRunning(false);
      setConsoleLogs([]);
    } else {
      setConsoleLogs([]);
      setRunning(true);
    }
  };

  const jsRunnerDoc = canRunJs
    ? `<!doctype html><html><body style="background:#05080F;color:#E2E8F0;font-family:monospace;font-size:12px;margin:0;padding:8px;"><script>
(function(){
  const nonce = ${JSON.stringify(runNonce)};
  function fmt(args){
    return Array.from(args).map(function(a){
      if (a instanceof Error) return a.message;
      if (typeof a === 'object' && a !== null) { try { return JSON.stringify(a, null, 2); } catch { return String(a); } }
      return String(a);
    }).join(' ');
  }
  function send(kind, args){
    try { parent.postMessage({ nonce: nonce, kind: kind, text: fmt(args) }, '*'); } catch {}
  }
  console.log = function(){ send('log', arguments); };
  console.warn = function(){ send('warn', arguments); };
  console.error = function(){ send('error', arguments); };
  window.onerror = function(msg){ send('error', [msg]); };
  try {
    ${escapeScriptClose(code)}
  } catch (err) {
    send('error', [err && err.message ? err.message : String(err)]);
  }
})();
<\/script></body></html>`
    : '';

  const htmlRunnerDoc = canRunHtml
    ? lang === 'svg'
      ? `<!doctype html><html><body style="margin:0;padding:12px;background:#fff;display:flex;align-items:center;justify-content:center;">${code}</body></html>`
      : code
    : '';

  return (
    <div className="my-2.5 overflow-hidden rounded-xl border border-slate-700/60 bg-[#05080F]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-3 py-1.5 text-xs text-slate-400">
        <span className="font-mono-tabular lowercase text-cyan-300/90">{lang}</span>
        <div className="flex flex-wrap items-center gap-1">
          {canRunLive ? (
            <button
              type="button"
              onClick={handleToggleRun}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold transition-colors ${
                running
                  ? 'bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
                  : 'bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
              }`}
            >
              {running ? <Square className="h-3 w-3 fill-current" /> : <Play className="h-3 w-3 fill-current" />}
              <span>{running ? 'Stop' : 'Run'}</span>
            </button>
          ) : onAskNeha ? (
            <button
              type="button"
              onClick={() =>
                onAskNeha(
                  `Please trace this ${lang} code step by step, show its exact expected output, and mention any bugs or improvements:\n\`\`\`${lang}\n${code}\n\`\`\``
                )
              }
              className="inline-flex items-center gap-1 rounded bg-fuchsia-500/20 px-2 py-0.5 text-xs font-medium text-fuchsia-200 transition-colors hover:bg-fuchsia-500/30"
            >
              <Sparkles className="h-3 w-3" />
              <span>Trace Output</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={handleDownload}
            title="Download code file"
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs text-slate-300 transition-colors hover:bg-slate-800/80 hover:text-cyan-300"
          >
            <Download className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs text-slate-300 transition-colors hover:bg-slate-800/80 hover:text-cyan-300"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-cyan-300" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>

      <pre className="neha-scroll overflow-x-auto p-3 text-xs leading-relaxed text-cyan-50 font-mono-tabular">
        <code>{code}</code>
      </pre>

      {running && canRunHtml ? (
        <div className="border-t border-slate-800/80 bg-white">
          <div className="flex items-center gap-1.5 bg-slate-900 px-3 py-1 text-[11px] font-medium text-emerald-300">
            <Terminal className="h-3 w-3" />
            <span>Live Sandboxed Preview</span>
          </div>
          <iframe
            ref={iframeRef}
            title={`Live ${lang} preview`}
            sandbox="allow-scripts"
            srcDoc={htmlRunnerDoc}
            className="h-56 w-full border-0 bg-white"
          />
        </div>
      ) : null}

      {running && canRunJs ? (
        <div className="border-t border-slate-800/80 bg-[#03060C] px-3 py-2">
          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-emerald-300">
            <Terminal className="h-3 w-3" />
            <span>Sandboxed Console Output</span>
          </div>
          <iframe
            ref={iframeRef}
            title="Sandboxed JS runner"
            sandbox="allow-scripts"
            srcDoc={jsRunnerDoc}
            className="hidden"
          />
          <pre className="neha-scroll max-h-40 overflow-y-auto font-mono-tabular text-xs leading-relaxed text-slate-200 whitespace-pre-wrap">
            {consoleLogs.length > 0
              ? consoleLogs.join('\n')
              : '(Finished with no console output — use console.log(...) to print values.)'}
          </pre>
        </div>
      ) : null}
    </div>
  );
}

export function MessageContent({ text, onAskNeha }: MessageContentProps) {
  const segments = parseSegments(text);

  return (
    <div className="space-y-2 text-sm leading-relaxed text-slate-200 whitespace-pre-wrap break-words">
      {segments.map((seg, idx) =>
        seg.type === 'code' ? (
          <CodeBlock key={idx} code={seg.content} lang={seg.lang || 'code'} onAskNeha={onAskNeha} />
        ) : (
          <p key={idx}>{seg.content}</p>
        )
      )}
    </div>
  );
}
