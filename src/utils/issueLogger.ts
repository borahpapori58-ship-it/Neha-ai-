export type IssueSeverity = 'error' | 'warning' | 'info';

export interface AppIssueEntry {
  id: string;
  timestamp: string;
  createdAt: number;
  severity: IssueSeverity;
  source: string;
  message: string;
  detail?: string;
}

const STORAGE_KEY = 'neha_ai_issues_v1';
const MAX_ISSUES = 150;

type Listener = (items: AppIssueEntry[]) => void;
const listeners = new Set<Listener>();
let listenersInstalled = false;

function readStored(): AppIssueEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AppIssueEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStored(items: AppIssueEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_ISSUES)));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadIssues(): AppIssueEntry[] {
  return readStored();
}

export function subscribeIssues(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function logIssue(entry: {
  severity: IssueSeverity;
  source: string;
  message: string;
  detail?: string;
}): AppIssueEntry {
  const cleanMsg = (entry.message || 'Unknown issue').slice(0, 600);
  const cleanDetail = entry.detail ? entry.detail.slice(0, 1400) : undefined;
  const now = new Date();
  const item: AppIssueEntry = {
    id: `iss_${now.getTime()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: now.toLocaleString(),
    createdAt: now.getTime(),
    severity: entry.severity,
    source: entry.source || 'App',
    message: cleanMsg,
    detail: cleanDetail,
  };

  const current = readStored();
  // Deduplicate identical consecutive message within 4 seconds
  if (
    current.length > 0 &&
    current[0].source === item.source &&
    current[0].message === item.message &&
    item.createdAt - current[0].createdAt < 4000
  ) {
    return current[0];
  }

  const next = [item, ...current].slice(0, MAX_ISSUES);
  writeStored(next);
  listeners.forEach((fn) => fn(next));
  return item;
}

export function clearIssues(): void {
  writeStored([]);
  listeners.forEach((fn) => fn([]));
}

export function exportIssuesText(): string {
  const items = readStored();
  if (items.length === 0) {
    return 'NEHA AI Issues & Diagnostics Report\nStatus: No errors or issues recorded.';
  }
  const lines = [
    'NEHA AI Issues & Diagnostics Report',
    `Generated: ${new Date().toLocaleString()}`,
    `Total entries: ${items.length}`,
    '----------------------------------------',
  ];
  for (const item of items) {
    lines.push(
      `[${item.severity.toUpperCase()}] ${item.timestamp} | ${item.source}\n  ${item.message}${
        item.detail ? `\n  Detail: ${item.detail}` : ''
      }`
    );
  }
  return lines.join('\n\n');
}

export function installGlobalIssueListeners(): void {
  if (listenersInstalled || typeof window === 'undefined') return;
  listenersInstalled = true;

  window.addEventListener('error', (event) => {
    const msg = event.message || 'Unhandled runtime error';
    // Ignore noisy HMR WebSocket / benign resize observer messages
    if (/ResizeObserver loop/i.test(msg) || /WebSocket/i.test(msg)) return;
    logIssue({
      severity: 'error',
      source: event.filename ? event.filename.split('/').pop() || 'Runtime' : 'Runtime',
      message: msg,
      detail: event.error?.stack ? String(event.error.stack).slice(0, 800) : undefined,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = reason instanceof Error ? reason.message : String(reason ?? 'Unhandled promise rejection');
    if (/WebSocket|AbortError|aborted/i.test(msg)) return;
    logIssue({
      severity: 'error',
      source: 'Async Task',
      message: msg,
      detail: reason instanceof Error && reason.stack ? reason.stack.slice(0, 800) : undefined,
    });
  });
}
