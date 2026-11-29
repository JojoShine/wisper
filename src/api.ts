import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import type {
  AiDistillResult,
  AiFeynmanResult,
  AiRecallResult,
  AppSettings,
  MasteryStatus,
  NoteDocument,
  NoteSummary,
  SearchResult,
  UpdateCheckResult,
  UpdateProgress,
  VaultStats,
  WhisperItem,
} from "./types";

export const isTauriRuntime = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const isMacPlatform = (): boolean =>
  typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform);

export async function getSettings(): Promise<AppSettings> {
  return invoke<AppSettings>("get_settings");
}

export async function saveSettings(newSettings: AppSettings): Promise<AppSettings> {
  return invoke<AppSettings>("save_settings", { newSettings });
}

export async function syncAndListNotes(): Promise<NoteSummary[]> {
  return invoke<NoteSummary[]>("sync_and_list_notes");
}

export async function getVaultStats(): Promise<VaultStats> {
  return invoke<VaultStats>("get_vault_stats");
}

export async function readNote(path: string): Promise<NoteDocument> {
  return invoke<NoteDocument>("read_note", { path });
}

export async function findNoteByTitle(title: string): Promise<NoteDocument | null> {
  return invoke<NoteDocument | null>("find_note_by_title", { title });
}

export async function saveNote(
  path: string,
  body: string,
  status?: MasteryStatus
): Promise<NoteDocument> {
  return invoke<NoteDocument>("save_note", { path, body, status: status ?? null });
}

export async function updateMastery(
  path: string,
  status: MasteryStatus
): Promise<NoteDocument> {
  return invoke<NoteDocument>("update_mastery", { path, status });
}

export async function cycleMastery(path: string): Promise<NoteDocument> {
  return invoke<NoteDocument>("cycle_mastery", { path });
}

export async function createNote(
  title: string,
  folder: string,
  status: MasteryStatus = "todo",
  initialBody?: string
): Promise<NoteDocument> {
  return invoke<NoteDocument>("create_note", {
    title,
    folder,
    status,
    initialBody: initialBody ?? null,
  });
}

export async function appendQuickNote(
  path: string,
  snippet: string
): Promise<NoteDocument> {
  return invoke<NoteDocument>("append_quick_note", { path, snippet });
}

export async function deleteNote(path: string): Promise<void> {
  return invoke<void>("delete_note", { path });
}

export async function renameNote(
  path: string,
  newTitle: string
): Promise<NoteDocument> {
  return invoke<NoteDocument>("rename_note", { path, newTitle });
}

export async function listFolders(): Promise<string[]> {
  return invoke<string[]>("list_folders");
}

export async function createFolder(name: string): Promise<string> {
  return invoke<string>("create_folder", { name });
}

export async function deleteFolder(name: string): Promise<void> {
  return invoke<void>("delete_folder", { name });
}

export async function renameFolder(
  oldName: string,
  newName: string
): Promise<string> {
  return invoke<string>("rename_folder", { oldName, newName });
}

export async function moveNote(
  path: string,
  targetFolder: string
): Promise<NoteDocument> {
  return invoke<NoteDocument>("move_note", { path, targetFolder });
}

export async function searchNotes(
  query: string,
  mode: "exact" | "semantic"
): Promise<SearchResult[]> {
  return invoke<SearchResult[]>("search_notes", { query, mode });
}

export async function whisperSuggest(
  currentPath: string,
  contextText: string
): Promise<WhisperItem[]> {
  return invoke<WhisperItem[]>("whisper_suggest", { currentPath, contextText });
}

export async function rebuildEmbeddings(): Promise<VaultStats> {
  return invoke<VaultStats>("rebuild_embeddings");
}

export async function aiDistill(
  title: string,
  content: string
): Promise<AiDistillResult> {
  return invoke<AiDistillResult>("ai_distill", { title, content });
}

export async function aiFeynmanCheck(
  title: string,
  content: string,
  explanation: string
): Promise<AiFeynmanResult> {
  return invoke<AiFeynmanResult>("ai_feynman_check", {
    title,
    content,
    explanation,
  });
}

export async function aiActiveRecall(
  title: string,
  content: string,
  linkedTitles: string[]
): Promise<AiRecallResult> {
  return invoke<AiRecallResult>("ai_active_recall", {
    title,
    content,
    linkedTitles,
  });
}

export async function testLlmConnection(settings: AppSettings): Promise<string> {
  return invoke<string>("test_llm_connection", { settings });
}

export async function checkForUpdates(
  feedUrl?: string
): Promise<UpdateCheckResult> {
  return invoke<UpdateCheckResult>("check_for_updates", {
    feedUrl: feedUrl?.trim() ? feedUrl.trim() : null,
  });
}

export async function installUpdateAndRestart(
  downloadUrl: string,
  expectedSha256?: string
): Promise<void> {
  return invoke<void>("install_update_and_restart", {
    downloadUrl,
    expectedSha256: expectedSha256?.trim() ? expectedSha256.trim() : null,
  });
}

export async function listenUpdateProgress(
  cb: (progress: UpdateProgress) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<UpdateProgress>("update-progress", (e) => cb(e.payload));
}

export async function pickVaultDirectory(defaultPath?: string): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await openDialog({
    directory: true,
    multiple: false,
    defaultPath: defaultPath || undefined,
    title: "选择本地知识库目录",
  });
  return typeof selected === "string" ? selected : null;
}

export interface AttachmentSavedResult {
  relPath: string;
  fileName: string;
  isImage: boolean;
}

export async function saveAttachmentBytes(
  fileName: string,
  bytes: Uint8Array
): Promise<AttachmentSavedResult> {
  return invoke<AttachmentSavedResult>("save_attachment_bytes", {
    fileName,
    bytes: Array.from(bytes),
  });
}

export async function importAttachmentFile(
  sourcePath: string
): Promise<AttachmentSavedResult> {
  return invoke<AttachmentSavedResult>("import_attachment_file", { sourcePath });
}

export async function pickAttachmentFiles(): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  const selected = await openDialog({
    directory: false,
    multiple: true,
    title: "选择要插入的图片或附件",
  });
  if (!selected) return [];
  return Array.isArray(selected) ? selected : [selected];
}

export async function readVaultAssetDataUrl(
  assetRef: string,
  currentNotePath?: string
): Promise<string> {
  return invoke<string>("read_vault_asset_data_url", {
    assetRef,
    currentNotePath: currentNotePath ?? null,
  });
}

export async function openVaultAttachment(
  assetRef: string,
  currentNotePath?: string
): Promise<void> {
  return invoke<void>("open_vault_attachment", {
    assetRef,
    currentNotePath: currentNotePath ?? null,
  });
}

export async function saveExportDialog(
  defaultName: string,
  filterName: string,
  extensions: string[]
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const path = await saveDialog({
    defaultPath: defaultName,
    filters: [{ name: filterName, extensions }],
  });
  return typeof path === "string" ? path : null;
}

export async function writeExportFile(
  targetPath: string,
  bytes: Uint8Array
): Promise<void> {
  return invoke<void>("write_export_file", {
    targetPath,
    bytes: Array.from(bytes),
  });
}

export async function listenVaultChanged(cb: () => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen("vault-changed", () => cb());
}
