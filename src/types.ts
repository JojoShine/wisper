export type MasteryStatus = "todo" | "learning" | "mastered";

export interface NoteSummary {
  path: string;
  title: string;
  folder: string;
  status: MasteryStatus;
  tags: string[];
  updatedAt: string;
  links: string[];
}

export interface NoteDocument extends NoteSummary {
  body: string;
  rawContent: string;
}

export interface SearchResult {
  notePath: string;
  title: string;
  folder: string;
  status: MasteryStatus;
  snippet: string;
  score: number;
  matchType: "exact" | "semantic" | string;
  chunkIndex: number;
}

export interface WhisperItem {
  notePath: string;
  title: string;
  folder: string;
  status: MasteryStatus;
  excerpt: string;
  score: number;
  chunkIndex: number;
}

export interface VaultStats {
  vaultPath: string;
  noteCount: number;
  chunkCount: number;
  embeddedChunkCount: number;
}

export interface AppSettings {
  vaultPath: string;
  theme: "system" | "light" | "dark" | string;
  accentColor: string;
  embeddingMode: "ollama" | "cloud" | "local_fallback" | string;
  ollamaUrl: string;
  embeddingModel: string;
  cloudEmbeddingUrl: string;
  cloudEmbeddingKey: string;
  llmProvider: "gemini" | "openai" | "deepseek" | "ollama" | string;
  llmModel: string;
  llmApiKey: string;
  llmBaseUrl: string;
  whisperEnabled: boolean;
  whisperDebounceMs: number;
  updateFeedUrl?: string;
}

export interface AiDistillResult {
  points: string[];
  prerequisites: string[];
}

export interface AiFeynmanResult {
  strengths: string;
  gaps: string;
  prerequisites: string[];
  suggestedStatus: MasteryStatus;
}

export interface AiRecallQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  relatedNote: string;
}

export interface AiRecallResult {
  questions: AiRecallQuestion[];
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseNotes: string;
  downloadUrl: string;
  downloadSha256: string;
  downloadSize: number;
  checkedAt: string;
  platform: string;
  statusMessage: string;
}

export interface UpdateProgress {
  stage: string;
  percent: number;
  message: string;
}

export type RightPanelTab = "whisper" | "outline" | "review";
export type AiSubMode = "distill" | "feynman" | "recall";
