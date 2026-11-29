use std::collections::{HashMap, HashSet};
use std::path::Path;
use rusqlite::{params, Connection};
use sha2::{Digest, Sha256};

use crate::frontmatter::{chunk_markdown, extract_wikilinks, parse_markdown};
use crate::models::{MasteryStatus, NoteSummary, SearchResult, VaultStats, WhisperItem};

pub struct IndexDb {
    conn: Connection,
}

impl IndexDb {
    pub fn open(db_path: &Path) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let conn = Connection::open(db_path).map_err(|e| e.to_string())?;
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;

            CREATE TABLE IF NOT EXISTS notes (
                path TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                folder TEXT NOT NULL,
                status TEXT NOT NULL,
                tags TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                content_hash TEXT NOT NULL,
                body TEXT NOT NULL
            );

            CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
                path UNINDEXED,
                title,
                body,
                tokenize='unicode61'
            );

            CREATE TABLE IF NOT EXISTS links (
                source_path TEXT NOT NULL,
                target_title TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_links_source ON links(source_path);
            CREATE INDEX IF NOT EXISTS idx_links_target ON links(target_title);

            CREATE TABLE IF NOT EXISTS chunks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                note_path TEXT NOT NULL,
                chunk_index INTEGER NOT NULL,
                text TEXT NOT NULL,
                embedding BLOB
            );
            CREATE INDEX IF NOT EXISTS idx_chunks_note ON chunks(note_path);
            "#,
        )
        .map_err(|e| e.to_string())?;

        Ok(Self { conn })
    }

    /// Incrementally upserts a single Markdown file if its SHA-256 hash changed.
    pub fn upsert_note(
        &mut self,
        rel_path: &str,
        title: &str,
        folder: &str,
        raw: &str,
    ) -> Result<bool, String> {
        let mut hasher = Sha256::new();
        hasher.update(raw.as_bytes());
        let hash = format!("{:x}", hasher.finalize());

        let existing_hash: Option<String> = self
            .conn
            .query_row(
                "SELECT content_hash FROM notes WHERE path = ?1",
                params![rel_path],
                |row| row.get(0),
            )
            .ok();

        if existing_hash.as_deref() == Some(hash.as_str()) {
            return Ok(false);
        }

        let parsed = parse_markdown(raw);
        let tags_json = serde_json::to_string(&parsed.tags).unwrap_or_else(|_| "[]".to_string());
        let links = extract_wikilinks(&parsed.body);
        let chunks = chunk_markdown(&parsed.body);

        let tx = self.conn.transaction().map_err(|e| e.to_string())?;

        tx.execute(
            "INSERT OR REPLACE INTO notes (path, title, folder, status, tags, updated_at, content_hash, body)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                rel_path,
                title,
                folder,
                parsed.status.as_str(),
                tags_json,
                parsed.updated_at,
                hash,
                parsed.body
            ],
        )
        .map_err(|e| e.to_string())?;

        tx.execute("DELETE FROM notes_fts WHERE path = ?1", params![rel_path])
            .map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO notes_fts (path, title, body) VALUES (?1, ?2, ?3)",
            params![rel_path, title, parsed.body],
        )
        .map_err(|e| e.to_string())?;

        tx.execute("DELETE FROM links WHERE source_path = ?1", params![rel_path])
            .map_err(|e| e.to_string())?;
        for target in &links {
            tx.execute(
                "INSERT INTO links (source_path, target_title) VALUES (?1, ?2)",
                params![rel_path, target],
            )
            .map_err(|e| e.to_string())?;
        }

        tx.execute("DELETE FROM chunks WHERE note_path = ?1", params![rel_path])
            .map_err(|e| e.to_string())?;
        for (idx, chunk) in chunks.iter().enumerate() {
            tx.execute(
                "INSERT INTO chunks (note_path, chunk_index, text, embedding) VALUES (?1, ?2, ?3, NULL)",
                params![rel_path, idx as i64, chunk],
            )
            .map_err(|e| e.to_string())?;
        }

        tx.commit().map_err(|e| e.to_string())?;
        Ok(true)
    }

    pub fn remove_missing_notes(&mut self, valid_paths: &HashSet<String>) -> Result<(), String> {
        let mut stmt = self
            .conn
            .prepare("SELECT path FROM notes")
            .map_err(|e| e.to_string())?;
        let existing: Vec<String> = stmt
            .query_map([], |row| row.get(0))
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();
        drop(stmt);

        for path in existing {
            if !valid_paths.contains(&path) {
                self.delete_note_entry(&path)?;
            }
        }
        Ok(())
    }

    pub fn delete_note_entry(&mut self, rel_path: &str) -> Result<(), String> {
        let tx = self.conn.transaction().map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM notes WHERE path = ?1", params![rel_path])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM notes_fts WHERE path = ?1", params![rel_path])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM links WHERE source_path = ?1", params![rel_path])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM chunks WHERE note_path = ?1", params![rel_path])
            .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn delete_folder_entries(&mut self, folder_rel: &str) -> Result<(), String> {
        let prefix = format!("{}/%", folder_rel.trim_matches('/'));
        let tx = self.conn.transaction().map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM notes WHERE path LIKE ?1", params![prefix])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM notes_fts WHERE path LIKE ?1", params![prefix])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM links WHERE source_path LIKE ?1", params![prefix])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM chunks WHERE note_path LIKE ?1", params![prefix])
            .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_notes(&self) -> Result<Vec<NoteSummary>, String> {
        let mut links_map: HashMap<String, Vec<String>> = HashMap::new();
        {
            let mut lstmt = self
                .conn
                .prepare("SELECT source_path, target_title FROM links")
                .map_err(|e| e.to_string())?;
            let rows = lstmt
                .query_map([], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
                })
                .map_err(|e| e.to_string())?;
            for row in rows.flatten() {
                links_map.entry(row.0).or_default().push(row.1);
            }
        }

        let mut stmt = self
            .conn
            .prepare(
                "SELECT path, title, folder, status, tags, updated_at
                 FROM notes
                 ORDER BY folder ASC, title ASC",
            )
            .map_err(|e| e.to_string())?;

        let notes = stmt
            .query_map([], |row| {
                let path: String = row.get(0)?;
                let title: String = row.get(1)?;
                let folder: String = row.get(2)?;
                let status_str: String = row.get(3)?;
                let tags_str: String = row.get(4)?;
                let updated_at: String = row.get(5)?;
                let tags: Vec<String> = serde_json::from_str(&tags_str).unwrap_or_default();
                let links = links_map.get(&path).cloned().unwrap_or_default();
                Ok(NoteSummary {
                    path,
                    title,
                    folder,
                    status: MasteryStatus::from_str_lossy(&status_str),
                    tags,
                    updated_at,
                    links,
                })
            })
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();

        Ok(notes)
    }

    pub fn stats(&self, vault_path: &str) -> Result<VaultStats, String> {
        let note_count: usize = self
            .conn
            .query_row("SELECT COUNT(*) FROM notes", [], |r| r.get::<_, i64>(0))
            .unwrap_or(0) as usize;
        let chunk_count: usize = self
            .conn
            .query_row("SELECT COUNT(*) FROM chunks", [], |r| r.get::<_, i64>(0))
            .unwrap_or(0) as usize;
        let embedded_chunk_count: usize = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM chunks WHERE embedding IS NOT NULL",
                [],
                |r| r.get::<_, i64>(0),
            )
            .unwrap_or(0) as usize;

        Ok(VaultStats {
            vault_path: vault_path.to_string(),
            note_count,
            chunk_count,
            embedded_chunk_count,
        })
    }

    pub fn get_unembedded_chunks(&self, limit: usize) -> Result<Vec<(i64, String)>, String> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, text FROM chunks WHERE embedding IS NULL LIMIT ?1")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![limit as i64], |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
            })
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();
        Ok(rows)
    }

    pub fn save_chunk_embedding(&self, chunk_id: i64, embedding: &[f32]) -> Result<(), String> {
        let bytes = floats_to_bytes(embedding);
        self.conn
            .execute(
                "UPDATE chunks SET embedding = ?1 WHERE id = ?2",
                params![bytes, chunk_id],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn clear_all_embeddings(&self) -> Result<(), String> {
        self.conn
            .execute("UPDATE chunks SET embedding = NULL", [])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    /// Millisecond exact/fuzzy search across titles, folders, tags, and note bodies.
    pub fn search_exact(&self, query: &str, limit: usize) -> Result<Vec<SearchResult>, String> {
        let q = query.trim();
        let mut stmt = self
            .conn
            .prepare("SELECT path, title, folder, status, tags, body FROM notes")
            .map_err(|e| e.to_string())?;

        let rows: Vec<(String, String, String, String, String, String)> = stmt
            .query_map([], |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                ))
            })
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();

        if q.is_empty() {
            return Ok(rows
                .into_iter()
                .take(limit)
                .map(|(path, title, folder, status, _tags, body)| SearchResult {
                    note_path: path,
                    title,
                    folder,
                    status: MasteryStatus::from_str_lossy(&status),
                    snippet: extract_lead_snippet(&body, 72),
                    score: 1.0,
                    match_type: "exact".to_string(),
                    chunk_index: 0,
                })
                .collect());
        }

        let q_lower = q.to_lowercase();
        let terms: Vec<&str> = q_lower.split_whitespace().filter(|s| !s.is_empty()).collect();

        let mut scored: Vec<SearchResult> = Vec::new();
        for (path, title, folder, status, tags, body) in rows {
            let title_lower = title.to_lowercase();
            let folder_lower = folder.to_lowercase();
            let tags_lower = tags.to_lowercase();
            let body_lower = body.to_lowercase();

            let mut score = 0.0f32;
            if title_lower == q_lower {
                score += 120.0;
            } else if title_lower.starts_with(&q_lower) {
                score += 95.0;
            } else if title_lower.contains(&q_lower) {
                score += 80.0;
            } else if fuzzy_subsequence(&q_lower, &title_lower) {
                score += 48.0;
            }

            if folder_lower.contains(&q_lower) || tags_lower.contains(&q_lower) {
                score += 32.0;
            }

            if body_lower.contains(&q_lower) {
                score += 45.0;
            }

            if terms.len() > 1 {
                let mut all_hit = true;
                for t in &terms {
                    if title_lower.contains(t) {
                        score += 20.0;
                    } else if body_lower.contains(t) || tags_lower.contains(t) {
                        score += 12.0;
                    } else {
                        all_hit = false;
                    }
                }
                if all_hit {
                    score += 25.0;
                }
            }

            if score > 0.0 {
                let snippet = extract_match_snippet(&body, &q_lower, 82);
                scored.push(SearchResult {
                    note_path: path,
                    title,
                    folder,
                    status: MasteryStatus::from_str_lossy(&status),
                    snippet,
                    score,
                    match_type: "exact".to_string(),
                    chunk_index: 0,
                });
            }
        }

        scored.sort_by(|a, b| {
            b.score
                .partial_cmp(&a.score)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        scored.truncate(limit);
        Ok(scored)
    }

    /// Semantic chunk search: uses dense vectors if provided & indexed, otherwise CJK-bigram + word cosine similarity.
    pub fn search_semantic(
        &self,
        query: &str,
        query_embedding: Option<&[f32]>,
        exclude_note_path: Option<&str>,
        limit: usize,
    ) -> Result<Vec<SearchResult>, String> {
        let q = query.trim();
        if q.is_empty() {
            return Ok(Vec::new());
        }

        let mut stmt = self
            .conn
            .prepare(
                "SELECT c.note_path, n.title, n.folder, n.status, c.chunk_index, c.text, c.embedding
                 FROM chunks c
                 JOIN notes n ON n.path = c.note_path",
            )
            .map_err(|e| e.to_string())?;

        let rows: Vec<(String, String, String, String, i64, String, Option<Vec<u8>>)> = stmt
            .query_map([], |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                    row.get(6)?,
                ))
            })
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();

        let query_tokens = tokenize_for_similarity(q);
        let mut best_per_note: HashMap<String, SearchResult> = HashMap::new();

        for (note_path, title, folder, status, chunk_index, text, emb_blob) in rows {
            if exclude_note_path == Some(note_path.as_str()) {
                continue;
            }

            let dense_score = match (query_embedding, emb_blob.as_deref()) {
                (Some(qvec), Some(blob)) => {
                    let cvec = bytes_to_floats(blob);
                    if cvec.len() == qvec.len() && !qvec.is_empty() {
                        Some(cosine_similarity(qvec, &cvec).clamp(0.0, 1.0))
                    } else {
                        None
                    }
                }
                _ => None,
            };

            let lexical_score = {
                let combined = format!("{} {}", title, text);
                let chunk_tokens = tokenize_for_similarity(&combined);
                token_cosine(&query_tokens, &chunk_tokens)
            };

            let score = match dense_score {
                Some(ds) => ds * 0.8 + lexical_score * 0.2,
                None => lexical_score,
            };

            if score < 0.04 {
                continue;
            }

            let candidate = SearchResult {
                note_path: note_path.clone(),
                title,
                folder,
                status: MasteryStatus::from_str_lossy(&status),
                snippet: clean_snippet(&text, 92),
                score,
                match_type: "semantic".to_string(),
                chunk_index,
            };

            let replace = match best_per_note.get(&note_path) {
                Some(prev) => candidate.score > prev.score,
                None => true,
            };
            if replace {
                best_per_note.insert(note_path, candidate);
            }
        }

        let mut results: Vec<SearchResult> = best_per_note.into_values().collect();
        results.sort_by(|a, b| {
            b.score
                .partial_cmp(&a.score)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        results.truncate(limit);
        Ok(results)
    }

    pub fn whisper_suggest(
        &self,
        context_text: &str,
        query_embedding: Option<&[f32]>,
        current_note_path: &str,
        limit: usize,
    ) -> Result<Vec<WhisperItem>, String> {
        let hits = self.search_semantic(
            context_text,
            query_embedding,
            Some(current_note_path),
            limit,
        )?;
        Ok(hits
            .into_iter()
            .map(|h| WhisperItem {
                note_path: h.note_path,
                title: h.title,
                folder: h.folder,
                status: h.status,
                excerpt: h.snippet,
                score: h.score,
                chunk_index: h.chunk_index,
            })
            .collect())
    }
}

fn fuzzy_subsequence(needle: &str, haystack: &str) -> bool {
    let mut h_chars = haystack.chars();
    for nc in needle.chars().filter(|c| !c.is_whitespace()) {
        let mut found = false;
        for hc in h_chars.by_ref() {
            if hc == nc {
                found = true;
                break;
            }
        }
        if !found {
            return false;
        }
    }
    true
}

fn clean_snippet(text: &str, max_chars: usize) -> String {
    let single_line: String = text
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .map(|l| l.trim_start_matches(['-', '*', '>', ' ']))
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let cleaned = single_line
        .replace("**", "")
        .replace("__", "")
        .replace("~~", "")
        .replace("[[", "")
        .replace("]]", "")
        .replace('`', "");
    truncate_chars(&cleaned, max_chars)
}

fn extract_lead_snippet(body: &str, max_chars: usize) -> String {
    for line in body.lines() {
        let trimmed = line.trim();
        if !trimmed.is_empty() && !trimmed.starts_with('#') {
            return truncate_chars(trimmed, max_chars);
        }
    }
    truncate_chars(body.trim(), max_chars)
}

fn extract_match_snippet(body: &str, q_lower: &str, max_chars: usize) -> String {
    for line in body.lines() {
        let trimmed = line.trim();
        if trimmed.to_lowercase().contains(q_lower) {
            return truncate_chars(trimmed, max_chars);
        }
    }
    extract_lead_snippet(body, max_chars)
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    let chars: Vec<char> = s.chars().collect();
    if chars.len() <= max_chars {
        s.to_string()
    } else {
        let mut out: String = chars[..max_chars].iter().collect();
        out.push('…');
        out
    }
}

/// Generates hybrid CJK bigrams + ASCII lowercase word frequencies for fast local similarity.
fn tokenize_for_similarity(text: &str) -> HashMap<String, f32> {
    let mut freqs: HashMap<String, f32> = HashMap::new();
    let mut ascii_buf = String::new();
    let mut cjk_chars: Vec<char> = Vec::new();

    for ch in text.chars() {
        if ch.is_ascii_alphanumeric() {
            if !cjk_chars.is_empty() {
                add_cjk_ngrams(&cjk_chars, &mut freqs);
                cjk_chars.clear();
            }
            ascii_buf.push(ch.to_ascii_lowercase());
        } else if is_cjk(ch) {
            if ascii_buf.len() >= 2 {
                *freqs.entry(std::mem::take(&mut ascii_buf)).or_insert(0.0) += 1.5;
            } else {
                ascii_buf.clear();
            }
            cjk_chars.push(ch);
        } else {
            if ascii_buf.len() >= 2 {
                *freqs.entry(std::mem::take(&mut ascii_buf)).or_insert(0.0) += 1.5;
            } else {
                ascii_buf.clear();
            }
            if !cjk_chars.is_empty() {
                add_cjk_ngrams(&cjk_chars, &mut freqs);
                cjk_chars.clear();
            }
        }
    }

    if ascii_buf.len() >= 2 {
        *freqs.entry(ascii_buf).or_insert(0.0) += 1.5;
    }
    if !cjk_chars.is_empty() {
        add_cjk_ngrams(&cjk_chars, &mut freqs);
    }

    freqs
}

fn add_cjk_ngrams(chars: &[char], freqs: &mut HashMap<String, f32>) {
    for &c in chars {
        *freqs.entry(c.to_string()).or_insert(0.0) += 0.35;
    }
    for win in chars.windows(2) {
        let bi: String = win.iter().collect();
        *freqs.entry(bi).or_insert(0.0) += 1.4;
    }
}

fn is_cjk(c: char) -> bool {
    matches!(c as u32, 0x4E00..=0x9FFF | 0x3400..=0x4DBF)
}

fn token_cosine(a: &HashMap<String, f32>, b: &HashMap<String, f32>) -> f32 {
    if a.is_empty() || b.is_empty() {
        return 0.0;
    }
    let mut dot = 0.0f32;
    let mut norm_a = 0.0f32;
    let mut norm_b = 0.0f32;

    for (k, va) in a {
        norm_a += va * va;
        if let Some(vb) = b.get(k) {
            dot += va * vb;
        }
    }
    for vb in b.values() {
        norm_b += vb * vb;
    }
    if norm_a == 0.0 || norm_b == 0.0 {
        0.0
    } else {
        dot / (norm_a.sqrt() * norm_b.sqrt())
    }
}

fn floats_to_bytes(floats: &[f32]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(floats.len() * 4);
    for &f in floats {
        bytes.extend_from_slice(&f.to_le_bytes());
    }
    bytes
}

fn bytes_to_floats(bytes: &[u8]) -> Vec<f32> {
    bytes
        .chunks_exact(4)
        .map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]]))
        .collect()
}

fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
    let mut dot = 0.0f32;
    let mut na = 0.0f32;
    let mut nb = 0.0f32;
    for (x, y) in a.iter().zip(b.iter()) {
        dot += x * y;
        na += x * x;
        nb += y * y;
    }
    if na == 0.0 || nb == 0.0 {
        0.0
    } else {
        dot / (na.sqrt() * nb.sqrt())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_and_semantic_search_work_on_cjk() {
        let mut db = IndexDb::open(Path::new(":memory:")).unwrap();
        db.upsert_note(
            "分布式系统/分布式锁与并发控制.md",
            "分布式锁与并发控制",
            "分布式系统",
            "---\nstatus: learning\n---\n\n为了防止并发写入冲突，锁服务签发单调递增的 Fencing Token。",
        )
        .unwrap();
        db.upsert_note(
            "分布式系统/Raft 共识算法.md",
            "Raft 共识算法",
            "分布式系统",
            "---\nstatus: mastered\n---\n\n通过随机选举超时和多数派日志复制保证共识安全性。",
        )
        .unwrap();

        let exact = db.search_exact("分布式锁", 10).unwrap();
        assert_eq!(exact[0].title, "分布式锁与并发控制");

        let semantic = db
            .search_semantic("防止并发冲突的锁机制", None, None, 5)
            .unwrap();
        assert_eq!(semantic[0].title, "分布式锁与并发控制");
    }
}
