export type TopicLevel = 'Beginner' | 'Intermediate' | 'Advanced';

export type TopicDiagramType =
  | 'concept_map'
  | 'flow_steps'
  | 'comparison'
  | 'cycle'
  | 'formula_card'
  | 'timeline'
  | 'chart_bars';

export interface TopicScene {
  id: string;
  index: number;
  title: string;
  narration: string;
  durationSec: number;
  diagramType: TopicDiagramType;
  nodes: string[];
  highlightWords: string[];
  caption: string;
  checkpointQuestion?: string;
}

export interface TopicQuizItem {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface TopicDoubtEntry {
  id: string;
  sceneIndex: number;
  question: string;
  answer: string;
  createdAt: number;
}

export interface TopicLesson {
  id: string;
  topic: string;
  language: string;
  level: TopicLevel;
  videoQuality: '720p' | '480p';
  videoKind: 'assembled_educational_video';
  overview: string;
  scenes: TopicScene[];
  summary: string;
  keyPoints: string[];
  definitions: Array<{ term: string; meaning: string }>;
  practicalExamples: string[];
  quiz: TopicQuizItem[];
  followUpTopics: string[];
  createdAt: number;
  lastSceneIndex: number;
  completed: boolean;
  doubts: TopicDoubtEntry[];
}

export interface TopicSettings {
  defaultLanguage: string;
  defaultLevel: TopicLevel;
  defaultQuality: '720p' | '480p';
  showSubtitles: boolean;
  autoPauseCheckpoints: boolean;
  narrationSpeed: number;
  autoSpeakNarration: boolean;
}

const LESSONS_KEY = 'neha_topic_lessons_v1';
const SETTINGS_KEY = 'neha_topic_settings_v1';

export const DEFAULT_TOPIC_SETTINGS: TopicSettings = {
  defaultLanguage: 'hi-IN',
  defaultLevel: 'Beginner',
  defaultQuality: '720p',
  showSubtitles: true,
  autoPauseCheckpoints: true,
  narrationSpeed: 1.0,
  autoSpeakNarration: true,
};

export function loadTopicLessons(): TopicLesson[] {
  try {
    const raw = localStorage.getItem(LESSONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as TopicLesson[];
    return Array.isArray(parsed) ? parsed.sort((a, b) => b.createdAt - a.createdAt) : [];
  } catch {
    return [];
  }
}

export function saveTopicLessons(lessons: TopicLesson[]): void {
  try {
    localStorage.setItem(LESSONS_KEY, JSON.stringify(lessons.slice(0, 30)));
  } catch {
    // ignore
  }
}

export function loadTopicSettings(): TopicSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_TOPIC_SETTINGS;
    return { ...DEFAULT_TOPIC_SETTINGS, ...(JSON.parse(raw) as Partial<TopicSettings>) };
  } catch {
    return DEFAULT_TOPIC_SETTINGS;
  }
}

export function saveTopicSettings(settings: TopicSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}
