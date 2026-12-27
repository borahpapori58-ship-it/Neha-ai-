import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, Download, Maximize2, Play, Sparkles, Square, Terminal, X } from 'lucide-react';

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
  const [expanded, setExpanded] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [consoleLogs, setConsoleLogs] = useState<string[]>([]);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const lineCount = code.split('\n').length;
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
      try {
        const ta = document.createElement('textarea');
        ta.value = code;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      } catch {
        // Clipboard unavailable
      }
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
    <>
      <div className="neha-3d-card my-2.5 overflow-hidden rounded-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/20 bg-[#070B1E]/70 px-3 py-2 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <span className="font-mono-tabular lowercase text-cyan-300/95">{lang}</span>
            <span className="text-[10px] text-slate-500">{lineCount} lines</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {canRunLive ? (
              <button
                type="button"
                onClick={handleToggleRun}
                className={`inline-flex min-h-[28px] items-center gap-1 rounded-lg px-2.5 py-0.5 text-xs font-semibold ${
                  running ? 'neha-3d-btn-danger' : 'neha-3d-btn-emerald'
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
                className="neha-3d-btn-accent inline-flex min-h-[28px] items-center gap-1 rounded-lg px-2.5 py-0.5 text-xs font-semibold"
              >
                <Sparkles className="h-3 w-3" />
                <span>Trace</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              title={expanded ? 'Collapse code' : 'Expand code'}
              className="neha-3d-btn inline-flex min-h-[28px] items-center rounded-lg px-2 py-0.5 text-xs text-slate-200 hover:text-cyan-200"
            >
              {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => setFullscreen(true)}
              title="Open full-screen code viewer"
              className="neha-3d-btn inline-flex min-h-[28px] items-center rounded-lg px-2 py-0.5 text-xs text-slate-200 hover:text-cyan-200"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={handleDownload}
              title="Download code file"
              className="neha-3d-btn inline-flex min-h-[28px] items-center gap-1 rounded-lg px-2 py-0.5 text-xs text-slate-200 hover:text-cyan-200"
            >
              <Download className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={handleCopy}
              className="neha-3d-btn inline-flex min-h-[28px] items-center gap-1 rounded-lg px-2.5 py-0.5 text-xs text-slate-200 hover:text-cyan-200"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-cyan-300" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>

        {expanded ? (
          <pre className="neha-scroll max-h-80 overflow-auto p-3 text-xs leading-relaxed text-cyan-50 font-mono-tabular">
            <code>{code}</code>
          </pre>
        ) : (
          <div className="px-3 py-2 text-[11px] italic text-slate-400">
            Code collapsed ({lineCount} lines) — tap expand to view.
          </div>
        )}
      </div>

      {fullscreen ? (
        <div className="fixed inset-0 z-[90] flex flex-col bg-[#040612]/95 p-4 backdrop-blur-md">
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-sky-400/25 pb-3">
            <div className="flex items-center gap-2">
              <span className="font-mono-tabular text-sm font-semibold uppercase text-cyan-300">{lang}</span>
              <span className="text-xs text-slate-400">{lineCount} lines</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownload}
                className="neha-3d-btn inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-slate-100"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download</span>
              </button>
              <button
                type="button"
                onClick={handleCopy}
                className="neha-3d-btn-accent inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy All'}</span>
              </button>
              <button
                type="button"
                onClick={() => setFullscreen(false)}
                aria-label="Close code viewer"
                className="neha-3d-btn inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          <pre className="neha-scroll flex-1 overflow-auto rounded-2xl border border-sky-400/20 bg-[#070B1E] p-4 font-mono-tabular text-xs leading-relaxed text-cyan-50 sm:text-sm">
            <code>{code}</code>
          </pre>
        </div>
      ) : null}

      {running && canRunHtml ? (
        <div className="neha-3d-card mt-1 overflow-hidden rounded-xl border border-slate-800/80 bg-white">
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
        <div className="neha-3d-card mt-1 overflow-hidden rounded-xl border border-slate-800/80 bg-[#03060C] px-3 py-2">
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
    </>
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
