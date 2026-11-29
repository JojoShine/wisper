use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use chrono::Utc;
use walkdir::WalkDir;

use crate::frontmatter::{extract_wikilinks, parse_markdown, serialize_markdown};
use crate::index::IndexDb;
use crate::models::{MasteryStatus, NoteDocument};

/// Normalizes a path relative to the vault root using forward slashes (`/`).
pub fn to_rel_path(vault_root: &Path, full_path: &Path) -> Option<String> {
    let rel = full_path.strip_prefix(vault_root).ok()?;
    let parts: Vec<String> = rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy().to_string())
        .collect();
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}

pub fn resolve_vault_path(vault_root: &Path, rel_path: &str) -> Result<PathBuf, String> {
    let cleaned = rel_path.trim().trim_start_matches('/');
    if cleaned.is_empty() || cleaned.contains("..") {
        return Err("无效的笔记路径".to_string());
    }
    let mut pb = vault_root.to_path_buf();
    for seg in cleaned.split('/') {
        if !seg.is_empty() {
            pb.push(seg);
        }
    }
    Ok(pb)
}

pub fn split_title_and_folder(rel_path: &str) -> (String, String) {
    let without_ext = rel_path.strip_suffix(".md").unwrap_or(rel_path);
    match without_ext.rsplit_once('/') {
        Some((folder, title)) => (title.to_string(), folder.to_string()),
        None => (without_ext.to_string(), String::new()),
    }
}

/// Scans the vault directory and incrementally updates the SQLite index.
pub fn sync_vault_to_index(vault_root: &Path, db: &mut IndexDb) -> Result<usize, String> {
    fs::create_dir_all(vault_root).map_err(|e| e.to_string())?;
    let mut valid_paths = HashSet::new();
    let mut updated = 0usize;

    for entry in WalkDir::new(vault_root)
        .follow_links(true)
        .into_iter()
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            !name.starts_with('.') && name != "assets"
        })
        .flatten()
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("md") {
            continue;
        }
        if let Some(rel) = to_rel_path(vault_root, path) {
            valid_paths.insert(rel.clone());
            if let Ok(raw) = fs::read_to_string(path) {
                let (title, folder) = split_title_and_folder(&rel);
                if db.upsert_note(&rel, &title, &folder, &raw)? {
                    updated += 1;
                }
            }
        }
    }

    db.remove_missing_notes(&valid_paths)?;
    Ok(updated)
}

pub fn read_note_doc(vault_root: &Path, rel_path: &str) -> Result<NoteDocument, String> {
    let full = resolve_vault_path(vault_root, rel_path)?;
    let raw = fs::read_to_string(&full).map_err(|e| format!("读取笔记失败: {}", e))?;
    let parsed = parse_markdown(&raw);
    let (title, folder) = split_title_and_folder(rel_path);
    let links = extract_wikilinks(&parsed.body);

    Ok(NoteDocument {
        path: rel_path.to_string(),
        title,
        folder,
        status: parsed.status,
        tags: parsed.tags,
        updated_at: parsed.updated_at,
        links,
        body: parsed.body,
        raw_content: raw,
    })
}

pub fn save_note_body(
    vault_root: &Path,
    db: &mut IndexDb,
    rel_path: &str,
    new_body: &str,
    new_status: Option<MasteryStatus>,
) -> Result<NoteDocument, String> {
    let full = resolve_vault_path(vault_root, rel_path)?;
    if let Some(parent) = full.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    let existing_raw = fs::read_to_string(&full).unwrap_or_default();
    let parsed = parse_markdown(&existing_raw);
    let status = new_status.unwrap_or(parsed.status);
    let now = Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();

    let serialized = serialize_markdown(
        status,
        &parsed.tags,
        Some(&now),
        &parsed.extra_lines,
        new_body,
    );
    fs::write(&full, &serialized).map_err(|e| format!("写入笔记失败: {}", e))?;

    let (title, folder) = split_title_and_folder(rel_path);
    db.upsert_note(rel_path, &title, &folder, &serialized)?;

    read_note_doc(vault_root, rel_path)
}

pub fn create_new_note(
    vault_root: &Path,
    db: &mut IndexDb,
    title: &str,
    folder: &str,
    status: MasteryStatus,
    initial_body: Option<&str>,
) -> Result<NoteDocument, String> {
    // Support quick "Category/Note Title" syntax
    let (derived_folder, raw_title) = match title.trim().rsplit_once('/') {
        Some((f, t)) => {
            let sub: Vec<String> = f
                .split('/')
                .map(sanitize_filename)
                .filter(|s| !s.is_empty())
                .collect();
            let base = folder.trim().trim_matches('/');
            let combined = if base.is_empty() {
                sub.join("/")
            } else if sub.is_empty() {
                base.to_string()
            } else {
                format!("{}/{}", base, sub.join("/"))
            };
            (combined, t)
        }
        None => (folder.trim().trim_matches('/').to_string(), title),
    };

    let clean_title = sanitize_filename(raw_title);
    if clean_title.is_empty() {
        return Err("笔记标题不能为空".to_string());
    }
    let clean_folder = derived_folder.trim().trim_matches('/');
    let rel_path = if clean_folder.is_empty() {
        format!("{}.md", clean_title)
    } else {
        format!("{}/{}.md", clean_folder, clean_title)
    };

    let full = resolve_vault_path(vault_root, &rel_path)?;
    if full.exists() {
        return read_note_doc(vault_root, &rel_path);
    }

    let body = initial_body
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("# {}\n\n", clean_title));

    save_note_body(vault_root, db, &rel_path, &body, Some(status))
}

pub fn list_vault_folders(vault_root: &Path) -> Result<Vec<String>, String> {
    fs::create_dir_all(vault_root).map_err(|e| e.to_string())?;
    let mut folders = Vec::new();

    for entry in WalkDir::new(vault_root)
        .min_depth(1)
        .max_depth(6)
        .follow_links(true)
        .into_iter()
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            !name.starts_with('.') && name != "assets"
        })
        .flatten()
    {
        if entry.file_type().is_dir() {
            if let Some(rel) = to_rel_path(vault_root, entry.path()) {
                folders.push(rel);
            }
        }
    }

    folders.sort();
    Ok(folders)
}

pub fn create_vault_folder(vault_root: &Path, folder_name: &str) -> Result<String, String> {
    let segments: Vec<String> = folder_name
        .trim()
        .split('/')
        .map(sanitize_filename)
        .filter(|s| !s.is_empty())
        .take(6)
        .collect();

    if segments.is_empty() {
        return Err("分类名称不能为空".to_string());
    }

    let rel = segments.join("/");
    let full = resolve_vault_path(vault_root, &rel)?;
    fs::create_dir_all(&full).map_err(|e| format!("创建分类失败: {}", e))?;
    Ok(rel)
}

pub fn delete_vault_folder(
    vault_root: &Path,
    db: &mut IndexDb,
    folder_rel: &str,
) -> Result<(), String> {
    let clean = folder_rel.trim().trim_matches('/');
    if clean.is_empty() {
        return Err("不能删除根目录".to_string());
    }
    let full = resolve_vault_path(vault_root, clean)?;
    if full.exists() {
        fs::remove_dir_all(&full).map_err(|e| format!("删除分类失败: {}", e))?;
    }
    db.delete_folder_entries(clean)?;
    Ok(())
}

pub fn rename_vault_folder(
    vault_root: &Path,
    db: &mut IndexDb,
    old_folder_rel: &str,
    new_name: &str,
) -> Result<String, String> {
    let old_clean = old_folder_rel.trim().trim_matches('/');
    let clean_leaf = sanitize_filename(new_name);
    if old_clean.is_empty() || clean_leaf.is_empty() {
        return Err("分类名称不能为空".to_string());
    }
    let new_rel = match old_clean.rsplit_once('/') {
        Some((parent, _)) => format!("{}/{}", parent, clean_leaf),
        None => clean_leaf,
    };
    if new_rel == old_clean {
        return Ok(new_rel);
    }
    let old_full = resolve_vault_path(vault_root, old_clean)?;
    let new_full = resolve_vault_path(vault_root, &new_rel)?;
    if new_full.exists() {
        return Err("目标分类名已存在".to_string());
    }
    fs::rename(&old_full, &new_full).map_err(|e| format!("重命名分类失败: {}", e))?;
    db.delete_folder_entries(old_clean)?;
    sync_vault_to_index(vault_root, db)?;
    Ok(new_rel)
}

pub fn move_note_file(
    vault_root: &Path,
    db: &mut IndexDb,
    old_rel_path: &str,
    target_folder: &str,
) -> Result<NoteDocument, String> {
    let (title, _) = split_title_and_folder(old_rel_path);
    let clean_folder = target_folder.trim().trim_matches('/');
    let new_rel_path = if clean_folder.is_empty() {
        format!("{}.md", title)
    } else {
        format!("{}/{}.md", clean_folder, title)
    };

    if old_rel_path == new_rel_path {
        return read_note_doc(vault_root, old_rel_path);
    }

    let old_full = resolve_vault_path(vault_root, old_rel_path)?;
    let new_full = resolve_vault_path(vault_root, &new_rel_path)?;
    if new_full.exists() {
        return Err("目标分类中已存在同名笔记".to_string());
    }
    if let Some(parent) = new_full.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    fs::rename(&old_full, &new_full).map_err(|e| format!("移动笔记失败: {}", e))?;
    db.delete_note_entry(old_rel_path)?;

    let raw = fs::read_to_string(&new_full).map_err(|e| e.to_string())?;
    let (new_title, new_folder) = split_title_and_folder(&new_rel_path);
    db.upsert_note(&new_rel_path, &new_title, &new_folder, &raw)?;
    read_note_doc(vault_root, &new_rel_path)
}

pub fn append_quick_note(
    vault_root: &Path,
    db: &mut IndexDb,
    rel_path: &str,
    snippet: &str,
) -> Result<NoteDocument, String> {
    let doc = read_note_doc(vault_root, rel_path)?;
    let ts = Utc::now().format("%Y-%m-%d %H:%M").to_string();
    let mut new_body = doc.body.trim_end().to_string();
    if !new_body.is_empty() {
        new_body.push_str("\n\n");
    }
    new_body.push_str(&format!("- {} ({})", snippet.trim(), ts));
    save_note_body(vault_root, db, rel_path, &new_body, Some(doc.status))
}

pub fn delete_note_file(
    vault_root: &Path,
    db: &mut IndexDb,
    rel_path: &str,
) -> Result<(), String> {
    let full = resolve_vault_path(vault_root, rel_path)?;
    if full.exists() {
        fs::remove_file(&full).map_err(|e| format!("删除笔记失败: {}", e))?;
    }
    db.delete_note_entry(rel_path)?;
    Ok(())
}

pub fn rename_note_file(
    vault_root: &Path,
    db: &mut IndexDb,
    old_rel_path: &str,
    new_title: &str,
) -> Result<NoteDocument, String> {
    let clean_title = sanitize_filename(new_title);
    if clean_title.is_empty() {
        return Err("新标题不能为空".to_string());
    }
    let (_, folder) = split_title_and_folder(old_rel_path);
    let new_rel_path = if folder.is_empty() {
        format!("{}.md", clean_title)
    } else {
        format!("{}/{}.md", folder, clean_title)
    };

    if old_rel_path == new_rel_path {
        return read_note_doc(vault_root, old_rel_path);
    }

    let old_full = resolve_vault_path(vault_root, old_rel_path)?;
    let new_full = resolve_vault_path(vault_root, &new_rel_path)?;
    if new_full.exists() {
        return Err("目标名称已存在".to_string());
    }

    fs::rename(&old_full, &new_full).map_err(|e| format!("重命名失败: {}", e))?;
    db.delete_note_entry(old_rel_path)?;

    let raw = fs::read_to_string(&new_full).map_err(|e| e.to_string())?;
    let (title, folder) = split_title_and_folder(&new_rel_path);
    db.upsert_note(&new_rel_path, &title, &folder, &raw)?;
    read_note_doc(vault_root, &new_rel_path)
}

pub fn sanitize_filename(name: &str) -> String {
    name.trim()
        .chars()
        .filter(|c| !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
        .collect::<String>()
        .trim()
        .to_string()
}

pub fn save_attachment_bytes(
    vault_root: &Path,
    original_name: &str,
    bytes: &[u8],
) -> Result<String, String> {
    let assets_dir = vault_root.join("assets");
    fs::create_dir_all(&assets_dir).map_err(|e| format!("创建资源目录失败: {}", e))?;

    let clean = sanitize_filename(original_name);
    let clean = if clean.is_empty() {
        "attachment.bin".to_string()
    } else {
        clean
    };
    let ts = Utc::now().format("%Y%m%d-%H%M%S").to_string();
    let mut candidate = format!("{}-{}", ts, clean);
    let mut full = assets_dir.join(&candidate);
    let mut seq = 1usize;
    while full.exists() {
        candidate = format!("{}-{}-{}", ts, seq, clean);
        full = assets_dir.join(&candidate);
        seq += 1;
    }

    fs::write(&full, bytes).map_err(|e| format!("保存资源文件失败: {}", e))?;
    Ok(format!("assets/{}", candidate))
}

pub fn import_attachment_file(
    vault_root: &Path,
    source_path: &str,
) -> Result<(String, String, bool), String> {
    let src = PathBuf::from(source_path);
    if !src.exists() || !src.is_file() {
        return Err("源文件不存在".to_string());
    }
    let file_name = src
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "attachment".to_string());
    let bytes = fs::read(&src).map_err(|e| format!("读取源文件失败: {}", e))?;
    let rel_path = save_attachment_bytes(vault_root, &file_name, &bytes)?;
    let ext = src
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    let is_image = matches!(
        ext.as_str(),
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "bmp" | "avif"
    );
    Ok((rel_path, file_name, is_image))
}

/// Resolves an image/attachment path relative to the current note, vault root, `assets/`, or anywhere in the vault.
pub fn locate_vault_asset(
    vault_root: &Path,
    current_note_rel: Option<&str>,
    asset_ref: &str,
) -> Option<PathBuf> {
    let cleaned = asset_ref.trim().trim_start_matches("./");
    if cleaned.is_empty() || cleaned.contains("..") {
        return None;
    }

    // 1. Direct relative to vault root (e.g. `assets/foo.png`)
    if let Ok(direct) = resolve_vault_path(vault_root, cleaned) {
        if direct.is_file() {
            return Some(direct);
        }
    }

    // 2. Relative to current note's parent folder
    if let Some(note_rel) = current_note_rel {
        let (_, folder) = split_title_and_folder(note_rel);
        if !folder.is_empty() {
            let joined = format!("{}/{}", folder, cleaned);
            if let Ok(p) = resolve_vault_path(vault_root, &joined) {
                if p.is_file() {
                    return Some(p);
                }
            }
        }
    }

    // 3. Inside `<vault>/assets/<name>`
    let in_assets = vault_root.join("assets").join(cleaned);
    if in_assets.is_file() {
        return Some(in_assets);
    }

    // 4. Fallback filename search across vault (supports Obsidian `![[Pasted image.png]]`)
    let target_name = Path::new(cleaned).file_name()?.to_string_lossy().to_lowercase();
    for entry in WalkDir::new(vault_root)
        .follow_links(true)
        .into_iter()
        .filter_entry(|e| !e.file_name().to_string_lossy().starts_with('.'))
        .flatten()
    {
        if entry.file_type().is_file()
            && entry.file_name().to_string_lossy().to_lowercase() == target_name
        {
            return Some(entry.path().to_path_buf());
        }
    }

    None
}

pub fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((input.len() + 2) / 3 * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((n >> 6) & 63) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(n & 63) as usize] as char
        } else {
            '='
        });
    }
    out
}

pub fn guess_image_mime(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase()
        .as_str()
    {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        _ => "application/octet-stream",
    }
}

/// Seeds a brand-new (non-existent) vault directory once; never resurrects deleted starter notes.
pub fn seed_starter_vault_if_empty(vault_root: &Path) -> Result<(), String> {
    if vault_root.exists() {
        return Ok(());
    }
    fs::create_dir_all(vault_root).map_err(|e| e.to_string())?;

    let starter_notes: &[(&str, &str)] = &[
        (
            "分布式系统/分布式锁与并发控制.md",
            r#"---
status: learning
tags: [分布式, 并发控制]
updated_at: 2026-11-29T06:00:00Z
---

# 分布式锁与并发控制

在高并发写入场景下，单机互斥锁无法跨节点生效，需要借助共识协议如 [[Raft 共识算法]] 或基于租约的协调服务来保证互斥性与活性。

为了避免客户端 GC 停顿导致租约过期后的锁误写，锁服务通常会签发单调递增的 Fencing Token，并由底层存储结合 [[MVCC 多版本并发控制]] 或版本号校验拒绝过期请求。

在网络分区（Partition）发生时，基于异步主从复制的锁服务可能丢失已授予的锁，这本质上是 [[CAP 定理的工程权衡]] 在并发协调场景下的具体体现。
"#,
        ),
        (
            "分布式系统/Raft 共识算法.md",
            r#"---
status: mastered
tags: [分布式, 共识算法]
updated_at: 2026-11-29T05:30:00Z
---

# Raft 共识算法

- **Leader Election**：通过随机选举超时避免活锁与脑裂。
- **Log Replication**：多数派（Quorum）持久化确认后才提交状态机。
- **Term 任期号**：单调递增的逻辑时钟，用于识别过期领导者。

日志的顺序持久化通常依赖本地 [[WAL 预写日志机制]] 保证节点崩溃后状态可恢复。
"#,
        ),
        (
            "分布式系统/MVCC 多版本并发控制.md",
            r#"---
status: todo
tags: [数据库, 并发控制]
updated_at: 2026-11-29T05:00:00Z
---

# MVCC 多版本并发控制

通过维护行级历史版本链与 ReadView 快照，实现读不阻塞写、写不阻塞读的无锁并发读取。

需要进一步结合 [[事务隔离级别与幻读]] 梳理快照读（Snapshot Read）与当前读（Current Read）的边界差异。
"#,
        ),
        (
            "分布式系统/CAP 定理的工程权衡.md",
            r#"---
status: mastered
tags: [分布式, 架构设计]
updated_at: 2026-11-29T04:30:00Z
---

# CAP 定理的工程权衡

网络分区发生时，系统必须在强一致性（CP）与高可用性（AP）之间做明确取舍。

在基于租约的 [[分布式锁与并发控制]] 场景中，时钟漂移和网络分区会导致租约提前过期，因此关键写入链路往往选择 CP 协调服务（如 etcd / ZooKeeper）。
"#,
        ),
        (
            "数据库内核/B+ 树索引结构.md",
            r#"---
status: mastered
tags: [数据库, 存储引擎]
updated_at: 2026-11-29T04:00:00Z
---

# B+ 树索引结构

非叶子节点仅存路由键值以最大化单页扇出（Fan-out），所有数据记录按主键有序存放在叶子节点并以双向链表相连，天然适配磁盘页预读与范围扫描。
"#,
        ),
        (
            "数据库内核/WAL 预写日志机制.md",
            r#"---
status: learning
tags: [数据库, 持久性]
updated_at: 2026-11-29T03:30:00Z
---

# WAL 预写日志机制

先顺序追加落盘日志（Write-Ahead Log）再异步刷新脏页，将随机磁盘写转化为顺序写，保证事务原子性与崩溃恢复时的幂等重放能力。

在分布式存储中，WAL 也是 [[Raft 共识算法]] 复制状态机的基础载体。
"#,
        ),
        (
            "数据库内核/事务隔离级别与幻读.md",
            r#"---
status: todo
tags: [数据库, 事务]
updated_at: 2026-11-29T03:00:00Z
---

# 事务隔离级别与幻读

高并发读写场景下，乐观锁通过版本号校验避免悲观锁阻塞，降低死锁概率；而在可重复读（Repeatable Read）隔离级别下，InnoDB 通过间隙锁（Gap Lock）与临键锁（Next-Key Lock）防止当前读出现幻读。
"#,
        ),
        (
            "认知与方法论/费曼学习法闭环.md",
            r#"---
status: mastered
tags: [方法论, 主动回忆]
updated_at: 2026-11-29T02:00:00Z
---

# 费曼学习法闭环

1. **提炼底层逻辑**：拒绝囤积百科式长文，只保留 3 条以内的核心机制与边界条件。
2. **大白话复述**：脱稿向初学者解释，暴露模糊的隐含假设。
3. **追踪前置盲区**：将卡壳的概念拆分为 `○ 待掌握` 的双链节点逐一击破。
"#,
        ),
    ];

    for (rel, content) in starter_notes {
        let full = resolve_vault_path(vault_root, rel)?;
        if let Some(parent) = full.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        fs::write(&full, content).map_err(|e| e.to_string())?;
    }

    Ok(())
}
