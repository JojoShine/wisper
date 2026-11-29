use chrono::Utc;
use std::collections::HashSet;

use crate::models::MasteryStatus;

#[derive(Debug, Clone)]
pub struct ParsedNote {
    pub status: MasteryStatus,
    pub tags: Vec<String>,
    pub updated_at: String,
    pub extra_lines: Vec<String>,
    pub body: String,
}

/// Parses optional YAML frontmatter (`--- ... ---`) while preserving unknown lines.
pub fn parse_markdown(raw: &str) -> ParsedNote {
    let normalized = raw.replace("\r\n", "\n");
    let mut status = MasteryStatus::Todo;
    let mut tags = Vec::new();
    let mut updated_at = String::new();
    let mut extra_lines = Vec::new();

    if let Some(rest) = normalized.strip_prefix("---\n") {
        if let Some(end_idx) = rest.find("\n---") {
            let fm_block = &rest[..end_idx];
            let after_delim = &rest[end_idx + 4..];
            let body = after_delim
                .strip_prefix('\n')
                .unwrap_or(after_delim)
                .trim_start_matches('\n')
                .to_string();

            let mut in_tags_list = false;
            for line in fm_block.lines() {
                let trimmed = line.trim();
                if in_tags_list {
                    if let Some(item) = trimmed.strip_prefix("- ") {
                        let clean = item.trim().trim_matches('"').trim_matches('\'');
                        if !clean.is_empty() {
                            tags.push(clean.to_string());
                        }
                        continue;
                    } else {
                        in_tags_list = false;
                    }
                }

                if let Some(val) = trimmed.strip_prefix("status:") {
                    status = MasteryStatus::from_str_lossy(val.trim().trim_matches('"').trim_matches('\''));
                } else if let Some(val) = trimmed.strip_prefix("updated_at:") {
                    updated_at = val.trim().trim_matches('"').trim_matches('\'').to_string();
                } else if let Some(val) = trimmed.strip_prefix("tags:") {
                    let v = val.trim();
                    if v.is_empty() {
                        in_tags_list = true;
                    } else if v.starts_with('[') && v.ends_with(']') {
                        for item in v[1..v.len() - 1].split(',') {
                            let clean = item.trim().trim_matches('"').trim_matches('\'');
                            if !clean.is_empty() {
                                tags.push(clean.to_string());
                            }
                        }
                    } else {
                        let clean = v.trim_matches('"').trim_matches('\'');
                        if !clean.is_empty() {
                            tags.push(clean.to_string());
                        }
                    }
                } else if !trimmed.is_empty() {
                    extra_lines.push(line.to_string());
                }
            }

            return ParsedNote {
                status,
                tags,
                updated_at,
                extra_lines,
                body,
            };
        }
    }

    ParsedNote {
        status,
        tags,
        updated_at,
        extra_lines,
        body: normalized,
    }
}

/// Serializes frontmatter + markdown body back to clean standard Markdown.
pub fn serialize_markdown(
    status: MasteryStatus,
    tags: &[String],
    updated_at: Option<&str>,
    extra_lines: &[String],
    body: &str,
) -> String {
    let ts = updated_at
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string());

    let mut out = String::from("---\n");
    out.push_str(&format!("status: {}\n", status.as_str()));
    if !tags.is_empty() {
        let joined = tags.join(", ");
        out.push_str(&format!("tags: [{}]\n", joined));
    }
    out.push_str(&format!("updated_at: {}\n", ts));
    for line in extra_lines {
        out.push_str(line);
        out.push('\n');
    }
    out.push_str("---\n\n");
    out.push_str(body.trim_start_matches('\n'));
    if !out.ends_with('\n') {
        out.push('\n');
    }
    out
}

/// Extracts unique `[[WikiLink]]` targets (supporting `[[Target|Alias]]`).
pub fn extract_wikilinks(body: &str) -> Vec<String> {
    let mut links = Vec::new();
    let mut seen = HashSet::new();
    let bytes = body.as_bytes();
    let mut i = 0;

    while i + 1 < bytes.len() {
        if bytes[i] == b'[' && bytes[i + 1] == b'[' {
            let start = i + 2;
            if let Some(rel_end) = body[start..].find("]]") {
                let inner = &body[start..start + rel_end];
                if !inner.contains('\n') && !inner.trim().is_empty() {
                    let target = inner.split('|').next().unwrap_or("").trim();
                    let target = target.split('#').next().unwrap_or("").trim();
                    if !target.is_empty() && seen.insert(target.to_string()) {
                        links.push(target.to_string());
                    }
                }
                i = start + rel_end + 2;
                continue;
            }
        }
        i += 1;
    }

    links
}

/// Splits Markdown body into meaningful paragraph chunks for block-anchor search & Whisper.
pub fn chunk_markdown(body: &str) -> Vec<String> {
    let mut chunks = Vec::new();
    let mut current = String::new();
    let mut in_code_fence = false;

    let push_if_meaningful = |buf: &str, out: &mut Vec<String>| {
        let block = buf.trim();
        if block.chars().count() < 8 {
            return;
        }
        // Skip chunks that are solely a single Markdown H1/H2 title line
        let non_heading_lines = block
            .lines()
            .filter(|l| !l.trim().is_empty() && !l.trim().starts_with('#'))
            .count();
        if non_heading_lines > 0 {
            out.push(block.to_string());
        }
    };

    for line in body.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("```") {
            in_code_fence = !in_code_fence;
            if !current.is_empty() {
                current.push('\n');
            }
            current.push_str(line);
            continue;
        }

        if !in_code_fence && trimmed.is_empty() {
            push_if_meaningful(&current, &mut chunks);
            current.clear();
            continue;
        }

        if !in_code_fence && trimmed.starts_with('#') && !current.trim().is_empty() {
            push_if_meaningful(&current, &mut chunks);
            current.clear();
        }

        if !current.is_empty() {
            current.push('\n');
        }
        current.push_str(line);
    }

    push_if_meaningful(&current, &mut chunks);

    if chunks.is_empty() {
        let fallback = body.trim();
        if !fallback.is_empty() {
            chunks.push(fallback.to_string());
        }
    }

    chunks
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_preserves_frontmatter() {
        let raw = "---\nstatus: learning\ntags: [分布式, 锁]\nupdated_at: 2026-11-29T00:00:00Z\ncustom_key: keep_me\n---\n\n# 分布式锁\n\n配合 [[Raft 共识算法]] 和 [[MVCC|多版本]] 使用。";
        let parsed = parse_markdown(raw);
        assert_eq!(parsed.status, MasteryStatus::Learning);
        assert_eq!(parsed.tags, vec!["分布式", "锁"]);
        assert_eq!(parsed.extra_lines, vec!["custom_key: keep_me"]);

        let links = extract_wikilinks(&parsed.body);
        assert_eq!(links, vec!["Raft 共识算法", "MVCC"]);

        let serialized = serialize_markdown(
            MasteryStatus::Mastered,
            &parsed.tags,
            Some(&parsed.updated_at),
            &parsed.extra_lines,
            &parsed.body,
        );
        assert!(serialized.contains("status: mastered"));
        assert!(serialized.contains("custom_key: keep_me"));
        assert!(serialized.contains("[[Raft 共识算法]]"));
    }

    #[test]
    fn chunks_paragraphs_cleanly() {
        let body = "# Title\n\nFirst meaningful paragraph with enough content.\n\nSecond paragraph explaining distributed consensus protocols.";
        let chunks = chunk_markdown(body);
        assert_eq!(chunks.len(), 2);
        assert!(chunks[0].contains("First meaningful"));
        assert!(chunks[1].contains("Second paragraph"));
    }
}
