mod ai;
mod frontmatter;
mod index;
mod models;
mod vault;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use reqwest::Client;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, State, Theme};

use crate::index::IndexDb;
use crate::models::{
    AiDistillResult, AiFeynmanResult, AiRecallResult, AppSettings, MasteryStatus, NoteDocument,
    NoteSummary, SearchResult, UpdateCheckResult, UpdateProgress, VaultStats, WhisperItem,
};

const DEFAULT_OSS_UPDATE_URL: &str =
    "https://tbtparent-me.oss-cn-hangzhou.aliyuncs.com/Download/wisper/releases/latest.json";

struct InnerState {
    settings: AppSettings,
    settings_path: PathBuf,
    app_data_dir: PathBuf,
    db: IndexDb,
    _watcher: Option<RecommendedWatcher>,
}

pub struct AppState {
    inner: Mutex<InnerState>,
    http: Client,
}

fn index_path_for_vault(app_data_dir: &Path, vault_path: &str) -> PathBuf {
    let mut hasher = Sha256::new();
    hasher.update(vault_path.as_bytes());
    let hash = format!("{:x}", hasher.finalize());
    app_data_dir
        .join("indexes")
        .join(format!("{}.sqlite", &hash[..16]))
}

fn start_vault_watcher(app: &AppHandle, vault_path: &Path) -> Option<RecommendedWatcher> {
    let app_handle = app.clone();
    let mut watcher =
        notify::recommended_watcher(move |res: Result<notify::Event, notify::Error>| {
            if let Ok(event) = res {
                let touches_md = event.paths.iter().any(|p| {
                    p.extension().and_then(|e| e.to_str()) == Some("md")
                        && !p
                            .components()
                            .any(|c| c.as_os_str().to_string_lossy().starts_with('.'))
                });
                if touches_md {
                    let _ = app_handle.emit("vault-changed", ());
                }
            }
        })
        .ok()?;

    watcher.watch(vault_path, RecursiveMode::Recursive).ok()?;
    Some(watcher)
}

fn apply_window_theme(app: &AppHandle, theme: &str) {
    if let Some(window) = app.get_webview_window("main") {
        let native_theme = match theme {
            "light" => Some(Theme::Light),
            "dark" => Some(Theme::Dark),
            _ => None,
        };
        let _ = window.set_theme(native_theme);
    }
}

#[tauri::command]
fn get_settings(state: State<AppState>) -> Result<AppSettings, String> {
    let guard = state.inner.lock().map_err(|e| e.to_string())?;
    Ok(guard.settings.clone())
}

#[tauri::command]
fn save_settings(
    app: AppHandle,
    state: State<AppState>,
    new_settings: AppSettings,
) -> Result<AppSettings, String> {
    let mut guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_changed = guard.settings.vault_path != new_settings.vault_path
        && !new_settings.vault_path.trim().is_empty();

    guard.settings = new_settings.clone();

    if let Some(parent) = guard.settings_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(&guard.settings).map_err(|e| e.to_string())?;
    fs::write(&guard.settings_path, json).map_err(|e| e.to_string())?;
    apply_window_theme(&app, &guard.settings.theme);

    if vault_changed {
        let vault_path = PathBuf::from(&guard.settings.vault_path);
        vault::seed_starter_vault_if_empty(&vault_path)?;
        let db_path = index_path_for_vault(&guard.app_data_dir, &guard.settings.vault_path);
        let mut db = IndexDb::open(&db_path)?;
        vault::sync_vault_to_index(&vault_path, &mut db)?;
        guard.db = db;
        guard._watcher = start_vault_watcher(&app, &vault_path);
    }

    Ok(guard.settings.clone())
}

#[tauri::command]
fn sync_and_list_notes(state: State<AppState>) -> Result<Vec<NoteSummary>, String> {
    let mut guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_path = PathBuf::from(&guard.settings.vault_path);
    vault::sync_vault_to_index(&vault_path, &mut guard.db)?;
    guard.db.list_notes()
}

#[tauri::command]
fn get_vault_stats(state: State<AppState>) -> Result<VaultStats, String> {
    let guard = state.inner.lock().map_err(|e| e.to_string())?;
    guard.db.stats(&guard.settings.vault_path)
}

#[tauri::command]
fn read_note(state: State<AppState>, path: String) -> Result<NoteDocument, String> {
    let guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_path = PathBuf::from(&guard.settings.vault_path);
    vault::read_note_doc(&vault_path, &path)
}

#[tauri::command]
fn find_note_by_title(state: State<AppState>, title: String) -> Result<Option<NoteDocument>, String> {
    let guard = state.inner.lock().map_err(|e| e.to_string())?;
    let notes = guard.db.list_notes()?;
    let target_lower = title.trim().to_lowercase();
    let matched = notes
        .into_iter()
        .find(|n| n.title.to_lowercase() == target_lower);
    match matched {
        Some(n) => {
            let vault_path = PathBuf::from(&guard.settings.vault_path);
            Ok(Some(vault::read_note_doc(&vault_path, &n.path)?))
        }
        None => Ok(None),
    }
}

#[tauri::command]
fn save_note(
    state: State<AppState>,
    path: String,
    body: String,
    status: Option<MasteryStatus>,
) -> Result<NoteDocument, String> {
    let mut guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_path = PathBuf::from(&guard.settings.vault_path);
    vault::save_note_body(&vault_path, &mut guard.db, &path, &body, status)
}

#[tauri::command]
fn update_mastery(
    state: State<AppState>,
    path: String,
    status: MasteryStatus,
) -> Result<NoteDocument, String> {
    let mut guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_path = PathBuf::from(&guard.settings.vault_path);
    let doc = vault::read_note_doc(&vault_path, &path)?;
    vault::save_note_body(&vault_path, &mut guard.db, &path, &doc.body, Some(status))
}

#[tauri::command]
fn cycle_mastery(state: State<AppState>, path: String) -> Result<NoteDocument, String> {
    let mut guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_path = PathBuf::from(&guard.settings.vault_path);
    let doc = vault::read_note_doc(&vault_path, &path)?;
    let next_status = doc.status.next();
    vault::save_note_body(
        &vault_path,
        &mut guard.db,
        &path,
        &doc.body,
        Some(next_status),
    )
}

#[tauri::command]
fn create_note(
    state: State<AppState>,
    title: String,
    folder: String,
    status: Option<MasteryStatus>,
    initial_body: Option<String>,
) -> Result<NoteDocument, String> {
    let mut guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_path = PathBuf::from(&guard.settings.vault_path);
    vault::create_new_note(
        &vault_path,
        &mut guard.db,
        &title,
        &folder,
        status.unwrap_or(MasteryStatus::Todo),
        initial_body.as_deref(),
    )
}

#[tauri::command]
fn append_quick_note(
    state: State<AppState>,
    path: String,
    snippet: String,
) -> Result<NoteDocument, String> {
    let mut guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_path = PathBuf::from(&guard.settings.vault_path);
    vault::append_quick_note(&vault_path, &mut guard.db, &path, &snippet)
}

#[tauri::command]
fn delete_note(state: State<AppState>, path: String) -> Result<(), String> {
    let mut guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_path = PathBuf::from(&guard.settings.vault_path);
    vault::delete_note_file(&vault_path, &mut guard.db, &path)
}

#[tauri::command]
fn rename_note(
    state: State<AppState>,
    path: String,
    new_title: String,
) -> Result<NoteDocument, String> {
    let mut guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_path = PathBuf::from(&guard.settings.vault_path);
    vault::rename_note_file(&vault_path, &mut guard.db, &path, &new_title)
}

#[tauri::command]
fn list_folders(state: State<AppState>) -> Result<Vec<String>, String> {
    let guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_path = PathBuf::from(&guard.settings.vault_path);
    vault::list_vault_folders(&vault_path)
}

#[tauri::command]
fn create_folder(state: State<AppState>, name: String) -> Result<String, String> {
    let guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_path = PathBuf::from(&guard.settings.vault_path);
    vault::create_vault_folder(&vault_path, &name)
}

#[tauri::command]
fn delete_folder(state: State<AppState>, name: String) -> Result<(), String> {
    let mut guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_path = PathBuf::from(&guard.settings.vault_path);
    vault::delete_vault_folder(&vault_path, &mut guard.db, &name)
}

#[tauri::command]
fn rename_folder(
    state: State<AppState>,
    old_name: String,
    new_name: String,
) -> Result<String, String> {
    let mut guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_path = PathBuf::from(&guard.settings.vault_path);
    vault::rename_vault_folder(&vault_path, &mut guard.db, &old_name, &new_name)
}

#[tauri::command]
fn move_note(
    state: State<AppState>,
    path: String,
    target_folder: String,
) -> Result<NoteDocument, String> {
    let mut guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_path = PathBuf::from(&guard.settings.vault_path);
    vault::move_note_file(&vault_path, &mut guard.db, &path, &target_folder)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AttachmentSavedResult {
    rel_path: String,
    file_name: String,
    is_image: bool,
}

#[tauri::command]
fn save_attachment_bytes(
    state: State<AppState>,
    file_name: String,
    bytes: Vec<u8>,
) -> Result<AttachmentSavedResult, String> {
    let guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_path = PathBuf::from(&guard.settings.vault_path);
    let rel_path = vault::save_attachment_bytes(&vault_path, &file_name, &bytes)?;
    let ext = Path::new(&file_name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    let is_image = matches!(
        ext.as_str(),
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "bmp" | "avif"
    );
    Ok(AttachmentSavedResult {
        rel_path,
        file_name,
        is_image,
    })
}

#[tauri::command]
fn import_attachment_file(
    state: State<AppState>,
    source_path: String,
) -> Result<AttachmentSavedResult, String> {
    let guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_path = PathBuf::from(&guard.settings.vault_path);
    let (rel_path, file_name, is_image) = vault::import_attachment_file(&vault_path, &source_path)?;
    Ok(AttachmentSavedResult {
        rel_path,
        file_name,
        is_image,
    })
}

#[tauri::command]
fn read_vault_asset_data_url(
    state: State<AppState>,
    asset_ref: String,
    current_note_path: Option<String>,
) -> Result<String, String> {
    let guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_path = PathBuf::from(&guard.settings.vault_path);
    let full = vault::locate_vault_asset(&vault_path, current_note_path.as_deref(), &asset_ref)
        .ok_or_else(|| format!("未找到资源文件: {}", asset_ref))?;
    let bytes = fs::read(&full).map_err(|e| format!("读取资源失败: {}", e))?;
    if bytes.len() > 20 * 1024 * 1024 {
        return Err("图片超过 20MB 限制".to_string());
    }
    let mime = vault::guess_image_mime(&full);
    let b64 = vault::encode_base64(&bytes);
    Ok(format!("data:{};base64,{}", mime, b64))
}

#[tauri::command]
fn open_vault_attachment(
    state: State<AppState>,
    asset_ref: String,
    current_note_path: Option<String>,
) -> Result<(), String> {
    let guard = state.inner.lock().map_err(|e| e.to_string())?;
    let vault_path = PathBuf::from(&guard.settings.vault_path);
    let full = vault::locate_vault_asset(&vault_path, current_note_path.as_deref(), &asset_ref)
        .ok_or_else(|| format!("未找到附件: {}", asset_ref))?;
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("/usr/bin/open")
            .arg(&full)
            .spawn()
            .map_err(|e| format!("打开附件失败: {}", e))?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &full.to_string_lossy()])
            .spawn()
            .map_err(|e| format!("打开附件失败: {}", e))?;
    }
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&full)
            .spawn()
            .map_err(|e| format!("打开附件失败: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
fn write_export_file(target_path: String, bytes: Vec<u8>) -> Result<(), String> {
    let path = PathBuf::from(target_path.trim());
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(&path, bytes).map_err(|e| format!("导出文件失败: {}", e))?;
    Ok(())
}

#[tauri::command]
async fn search_notes(
    state: State<'_, AppState>,
    query: String,
    mode: String,
) -> Result<Vec<SearchResult>, String> {
    let (settings, is_semantic, clean_query) = {
        let guard = state.inner.lock().map_err(|e| e.to_string())?;
        let trimmed = query.trim();
        let (sem, q) = if let Some(rest) = trimmed.strip_prefix('?').or_else(|| trimmed.strip_prefix('？')) {
            (true, rest.trim().to_string())
        } else {
            (mode == "semantic", trimmed.to_string())
        };
        (guard.settings.clone(), sem, q)
    };

    if !is_semantic {
        let guard = state.inner.lock().map_err(|e| e.to_string())?;
        return guard.db.search_exact(&clean_query, 12);
    }

    let query_vec = ai::compute_embedding(&state.http, &settings, &clean_query)
        .await
        .ok()
        .flatten();

    let guard = state.inner.lock().map_err(|e| e.to_string())?;
    guard
        .db
        .search_semantic(&clean_query, query_vec.as_deref(), None, 8)
}

#[tauri::command]
async fn whisper_suggest(
    state: State<'_, AppState>,
    current_path: String,
    context_text: String,
) -> Result<Vec<WhisperItem>, String> {
    let settings = {
        let guard = state.inner.lock().map_err(|e| e.to_string())?;
        if !guard.settings.whisper_enabled {
            return Ok(Vec::new());
        }
        guard.settings.clone()
    };

    if context_text.trim().chars().count() < 6 {
        return Ok(Vec::new());
    }

    let query_vec = ai::compute_embedding(&state.http, &settings, &context_text)
        .await
        .ok()
        .flatten();

    let guard = state.inner.lock().map_err(|e| e.to_string())?;
    guard
        .db
        .whisper_suggest(&context_text, query_vec.as_deref(), &current_path, 3)
}

#[tauri::command]
async fn rebuild_embeddings(state: State<'_, AppState>) -> Result<VaultStats, String> {
    let (settings, chunks) = {
        let mut guard = state.inner.lock().map_err(|e| e.to_string())?;
        let vault_path = PathBuf::from(&guard.settings.vault_path);
        vault::sync_vault_to_index(&vault_path, &mut guard.db)?;
        guard.db.clear_all_embeddings()?;
        let chunks = guard.db.get_unembedded_chunks(500)?;
        (guard.settings.clone(), chunks)
    };

    for (chunk_id, text) in chunks {
        match ai::compute_embedding(&state.http, &settings, &text).await {
            Ok(Some(vec)) => {
                let guard = state.inner.lock().map_err(|e| e.to_string())?;
                guard.db.save_chunk_embedding(chunk_id, &vec)?;
            }
            Ok(None) => break,
            Err(err) => return Err(err),
        }
    }

    let guard = state.inner.lock().map_err(|e| e.to_string())?;
    guard.db.stats(&guard.settings.vault_path)
}

#[tauri::command]
async fn ai_distill(
    state: State<'_, AppState>,
    title: String,
    content: String,
) -> Result<AiDistillResult, String> {
    let settings = {
        let guard = state.inner.lock().map_err(|e| e.to_string())?;
        guard.settings.clone()
    };
    ai::run_distill(&state.http, &settings, &title, &content).await
}

#[tauri::command]
async fn ai_feynman_check(
    state: State<'_, AppState>,
    title: String,
    content: String,
    explanation: String,
) -> Result<AiFeynmanResult, String> {
    let settings = {
        let guard = state.inner.lock().map_err(|e| e.to_string())?;
        guard.settings.clone()
    };
    ai::run_feynman_check(&state.http, &settings, &title, &content, &explanation).await
}

#[tauri::command]
async fn ai_active_recall(
    state: State<'_, AppState>,
    title: String,
    content: String,
    linked_titles: Vec<String>,
) -> Result<AiRecallResult, String> {
    let (settings, linked_context) = {
        let guard = state.inner.lock().map_err(|e| e.to_string())?;
        let vault_path = PathBuf::from(&guard.settings.vault_path);
        let notes = guard.db.list_notes().unwrap_or_default();
        let mut ctx_parts = Vec::new();
        for lt in linked_titles.iter().take(3) {
            let lower = lt.to_lowercase();
            if let Some(n) = notes.iter().find(|n| n.title.to_lowercase() == lower) {
                if let Ok(doc) = vault::read_note_doc(&vault_path, &n.path) {
                    ctx_parts.push(format!("## {}\n{}", doc.title, doc.body));
                }
            }
        }
        (guard.settings.clone(), ctx_parts.join("\n\n"))
    };

    ai::run_active_recall(&state.http, &settings, &title, &content, &linked_context).await
}

#[tauri::command]
async fn test_llm_connection(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<String, String> {
    ai::test_connection(&state.http, &settings).await
}

fn parse_semver_tuple(v: &str) -> (u64, u64, u64) {
    let clean = v.trim().trim_start_matches('v').trim_start_matches('V');
    let mut parts = clean.split('.').map(|p| {
        p.chars()
            .take_while(|c| c.is_ascii_digit())
            .collect::<String>()
            .parse::<u64>()
            .unwrap_or(0)
    });
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

#[tauri::command]
async fn check_for_updates(
    state: State<'_, AppState>,
    feed_url: Option<String>,
) -> Result<UpdateCheckResult, String> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let os_name = std::env::consts::OS;
    let arch_name = std::env::consts::ARCH;
    let platform = format!("{} ({})", os_name, arch_name);
    let checked_at = chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string();

    let effective_url = feed_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| {
            state
                .inner
                .lock()
                .ok()
                .map(|g| g.settings.update_feed_url.trim().to_string())
                .filter(|s| !s.is_empty())
        })
        .or_else(|| {
            option_env!("WISPER_UPDATE_URL")
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
        })
        .unwrap_or_else(|| DEFAULT_OSS_UPDATE_URL.to_string());

    match state
        .http
        .get(&effective_url)
        .header("User-Agent", format!("Wisper/{}", current))
        .timeout(std::time::Duration::from_secs(10))
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => {
            if let Ok(val) = resp.json::<serde_json::Value>().await {
                let latest = val
                    .get("tag_name")
                    .or_else(|| val.get("version"))
                    .and_then(|v| v.as_str())
                    .unwrap_or(&current)
                    .trim_start_matches('v')
                    .to_string();
                let notes = val
                    .get("body")
                    .or_else(|| val.get("notes"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();

                let matched_asset = val
                    .get("assets")
                    .and_then(|v| v.as_array())
                    .and_then(|arr| {
                        arr.iter()
                            .find(|a| {
                                a.get("platform").and_then(|p| p.as_str()) == Some(os_name)
                                    && a.get("arch").and_then(|c| c.as_str()) == Some(arch_name)
                            })
                            .or_else(|| {
                                arr.iter().find(|a| {
                                    a.get("platform").and_then(|p| p.as_str()) == Some(os_name)
                                })
                            })
                    });

                let download_url = matched_asset
                    .and_then(|a| a.get("url").and_then(|u| u.as_str()))
                    .or_else(|| val.get("html_url").and_then(|v| v.as_str()))
                    .or_else(|| val.get("url").and_then(|v| v.as_str()))
                    .unwrap_or("")
                    .to_string();
                let download_sha256 = matched_asset
                    .and_then(|a| a.get("sha256").and_then(|s| s.as_str()))
                    .unwrap_or("")
                    .to_string();
                let download_size = matched_asset
                    .and_then(|a| a.get("size").and_then(|s| s.as_u64()))
                    .unwrap_or(0);

                let has_update = parse_semver_tuple(&latest) > parse_semver_tuple(&current);
                let status_message = if has_update {
                    format!("发现新版本 v{}", latest)
                } else {
                    format!("当前已是最新版本（v{}）", current)
                };
                return Ok(UpdateCheckResult {
                    current_version: current,
                    latest_version: latest,
                    has_update,
                    release_notes: notes,
                    download_url,
                    download_sha256,
                    download_size,
                    checked_at,
                    platform,
                    status_message,
                });
            }
        }
        Ok(resp) => {
            return Err(format!("更新源返回状态码 {}", resp.status()));
        }
        Err(e) => {
            return Err(format!("无法连接更新源：{}", e));
        }
    }

    Ok(UpdateCheckResult {
        current_version: current.clone(),
        latest_version: current,
        has_update: false,
        release_notes: String::new(),
        download_url: String::new(),
        download_sha256: String::new(),
        download_size: 0,
        checked_at,
        platform,
        status_message: "更新清单格式无效".to_string(),
    })
}

fn emit_update_progress(app: &AppHandle, stage: &str, percent: u8, message: impl Into<String>) {
    let _ = app.emit(
        "update-progress",
        UpdateProgress {
            stage: stage.to_string(),
            percent,
            message: message.into(),
        },
    );
}

#[tauri::command]
async fn install_update_and_restart(
    app: AppHandle,
    state: State<'_, AppState>,
    download_url: String,
    expected_sha256: Option<String>,
) -> Result<(), String> {
    use std::io::Write;

    let url = download_url.trim();
    if url.is_empty() || (!url.starts_with("https://") && !url.starts_with("http://")) {
        return Err("无效的更新包下载地址".to_string());
    }

    emit_update_progress(&app, "downloading", 2, "正在连接 OSS 下载更新包…");

    let mut resp = state
        .http
        .get(url)
        .header("User-Agent", format!("Wisper/{}", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(300))
        .send()
        .await
        .map_err(|e| format!("下载更新包失败：{}", e))?;

    if !resp.status().is_success() {
        return Err(format!("更新包下载返回状态码 {}", resp.status()));
    }

    let total_size = resp.content_length().unwrap_or(0);
    let tmp_dir = std::env::temp_dir().join(format!(
        "wisper-update-{}",
        chrono::Utc::now().timestamp_millis()
    ));
    fs::create_dir_all(&tmp_dir).map_err(|e| format!("创建临时目录失败：{}", e))?;

    let ext = if cfg!(target_os = "macos") {
        "dmg"
    } else if cfg!(target_os = "windows") {
        "exe"
    } else {
        "bin"
    };
    let installer_path = tmp_dir.join(format!("WisperUpdate.{}", ext));
    let mut file =
        fs::File::create(&installer_path).map_err(|e| format!("写入临时文件失败：{}", e))?;

    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    let mut last_pct: u8 = 2;

    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("读取下载流失败：{}", e))?
    {
        file.write_all(&chunk)
            .map_err(|e| format!("保存更新包失败：{}", e))?;
        hasher.update(&chunk);
        downloaded += chunk.len() as u64;

        let pct = if total_size > 0 {
            ((downloaded as f64 / total_size as f64) * 80.0).min(82.0) as u8 + 2
        } else {
            50
        };
        if pct >= last_pct + 2 || pct >= 82 {
            last_pct = pct;
            let mb = downloaded as f64 / (1024.0 * 1024.0);
            emit_update_progress(
                &app,
                "downloading",
                pct,
                format!("正在下载更新包（{:.1} MB）…", mb),
            );
        }
    }
    file.flush().map_err(|e| e.to_string())?;
    drop(file);

    emit_update_progress(&app, "verifying", 86, "正在校验安装包 SHA-256 完整性…");
    let actual_sha = format!("{:x}", hasher.finalize());
    if let Some(expected) = expected_sha256
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if !actual_sha.eq_ignore_ascii_case(expected) {
            let _ = fs::remove_dir_all(&tmp_dir);
            return Err("安装包 SHA-256 校验不匹配，已中止更新".to_string());
        }
    }

    #[cfg(target_os = "macos")]
    {
        use std::process::Command;

        emit_update_progress(&app, "installing", 92, "正在挂载并准备本地覆盖安装…");
        let mount_dir = tmp_dir.join("mnt");
        fs::create_dir_all(&mount_dir).map_err(|e| e.to_string())?;

        let attach = Command::new("/usr/bin/hdiutil")
            .args([
                "attach",
                installer_path.to_str().unwrap_or_default(),
                "-nobrowse",
                "-quiet",
                "-mountpoint",
                mount_dir.to_str().unwrap_or_default(),
            ])
            .status()
            .map_err(|e| format!("挂载 DMG 失败：{}", e))?;

        if !attach.success() {
            let _ = fs::remove_dir_all(&tmp_dir);
            return Err("无法挂载下载的 DMG 安装包".to_string());
        }

        let source_app = mount_dir.join("Wisper.app");
        if !source_app.exists() {
            let _ = Command::new("/usr/bin/hdiutil")
                .args(["detach", mount_dir.to_str().unwrap_or_default(), "-quiet"])
                .status();
            let _ = fs::remove_dir_all(&tmp_dir);
            return Err("DMG 中未找到 Wisper.app".to_string());
        }

        // Determine target .app path (current running bundle if installed as .app, else /Applications/Wisper.app)
        let target_app = std::env::current_exe()
            .ok()
            .and_then(|exe| {
                exe.ancestors()
                    .find(|p| p.extension().and_then(|e| e.to_str()) == Some("app"))
                    .map(|p| p.to_path_buf())
            })
            .unwrap_or_else(|| PathBuf::from("/Applications/Wisper.app"));

        let staged_app = tmp_dir.join("Wisper.app");
        let copy_status = Command::new("/usr/bin/ditto")
            .args([
                source_app.to_str().unwrap_or_default(),
                staged_app.to_str().unwrap_or_default(),
            ])
            .status()
            .map_err(|e| format!("复制新版本失败：{}", e))?;

        let _ = Command::new("/usr/bin/hdiutil")
            .args(["detach", mount_dir.to_str().unwrap_or_default(), "-quiet"])
            .status();

        if !copy_status.success() {
            let _ = fs::remove_dir_all(&tmp_dir);
            return Err("解压新版本 Wisper.app 失败".to_string());
        }

        let _ = Command::new("/usr/bin/xattr")
            .args(["-cr", staged_app.to_str().unwrap_or_default()])
            .status();

        emit_update_progress(&app, "restarting", 98, "即将覆盖安装并自动重启…");

        // Detached helper waits for current PID to exit, swaps bundle in place, and relaunches
        let pid = std::process::id();
        let helper_script = tmp_dir.join("apply_update.sh");
        let script_body = format!(
            r#"#!/bin/sh
PID="{pid}"
STAGED="{staged}"
TARGET="{target}"
TMPDIR="{tmp}"
i=0
while kill -0 "$PID" 2>/dev/null && [ "$i" -lt 50 ]; do
  sleep 0.2
  i=$((i + 1))
done
rm -rf "$TARGET"
if ditto "$STAGED" "$TARGET"; then
  xattr -cr "$TARGET" 2>/dev/null || true
  open -a "$TARGET"
fi
rm -rf "$TMPDIR"
"#,
            pid = pid,
            staged = staged_app.to_string_lossy(),
            target = target_app.to_string_lossy(),
            tmp = tmp_dir.to_string_lossy(),
        );
        fs::write(&helper_script, script_body).map_err(|e| e.to_string())?;

        Command::new("/bin/sh")
            .arg(&helper_script)
            .spawn()
            .map_err(|e| format!("启动覆盖安装脚本失败：{}", e))?;

        let app_handle = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(350)).await;
            app_handle.exit(0);
        });
        return Ok(());
    }

    #[cfg(target_os = "windows")]
    {
        use std::process::Command;

        emit_update_progress(&app, "restarting", 96, "正在启动静默覆盖安装并重启…");
        Command::new(&installer_path)
            .arg("/S")
            .spawn()
            .map_err(|e| format!("启动 Windows 安装程序失败：{}", e))?;

        let app_handle = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(450)).await;
            app_handle.exit(0);
        });
        return Ok(());
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = tmp_dir;
        Err("当前平台暂不支持应用内自动覆盖安装，请手动下载更新包".to_string())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("wisper"));
            fs::create_dir_all(&app_data_dir)?;

            let settings_path = app_data_dir.join("settings.json");
            let mut settings: AppSettings = fs::read_to_string(&settings_path)
                .ok()
                .and_then(|s| serde_json::from_str(&s).ok())
                .unwrap_or_default();

            if settings.vault_path.trim().is_empty() {
                let default_vault = app
                    .path()
                    .document_dir()
                    .unwrap_or_else(|_| app_data_dir.clone())
                    .join("WisperVault");
                settings.vault_path = default_vault.to_string_lossy().to_string();
                let _ = fs::write(
                    &settings_path,
                    serde_json::to_string_pretty(&settings).unwrap_or_default(),
                );
            }

            let vault_path = PathBuf::from(&settings.vault_path);
            let _ = vault::seed_starter_vault_if_empty(&vault_path);

            let db_path = index_path_for_vault(&app_data_dir, &settings.vault_path);
            let mut db = IndexDb::open(&db_path).expect("failed to open SQLite index");
            let _ = vault::sync_vault_to_index(&vault_path, &mut db);

            let initial_theme = settings.theme.clone();
            let watcher = start_vault_watcher(app.handle(), &vault_path);

            app.manage(AppState {
                inner: Mutex::new(InnerState {
                    settings,
                    settings_path,
                    app_data_dir,
                    db,
                    _watcher: watcher,
                }),
                http: Client::new(),
            });

            // Sync native window appearance & apply macOS vibrancy / Windows Mica
            apply_window_theme(app.handle(), &initial_theme);
            if let Some(window) = app.get_webview_window("main") {
                #[cfg(target_os = "macos")]
                {
                    use tauri::window::{Effect, EffectState, EffectsBuilder};
                    let _ = window.set_effects(
                        EffectsBuilder::new()
                            .effect(Effect::Sidebar)
                            .state(EffectState::Active)
                            .build(),
                    );
                }
                #[cfg(target_os = "windows")]
                {
                    use tauri::window::{Effect, EffectsBuilder};
                    let _ = window.set_effects(EffectsBuilder::new().effect(Effect::Mica).build());
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            save_settings,
            sync_and_list_notes,
            get_vault_stats,
            read_note,
            find_note_by_title,
            save_note,
            update_mastery,
            cycle_mastery,
            create_note,
            append_quick_note,
            delete_note,
            rename_note,
            list_folders,
            create_folder,
            delete_folder,
            rename_folder,
            move_note,
            save_attachment_bytes,
            import_attachment_file,
            read_vault_asset_data_url,
            open_vault_attachment,
            write_export_file,
            search_notes,
            whisper_suggest,
            rebuild_embeddings,
            ai_distill,
            ai_feynman_check,
            ai_active_recall,
            test_llm_connection,
            check_for_updates,
            install_update_and_restart,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Wisper");
}
