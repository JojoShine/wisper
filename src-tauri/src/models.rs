use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum MasteryStatus {
    #[default]
    Todo,
    Learning,
    Mastered,
}

impl MasteryStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            MasteryStatus::Todo => "todo",
            MasteryStatus::Learning => "learning",
            MasteryStatus::Mastered => "mastered",
        }
    }

    pub fn from_str_lossy(s: &str) -> Self {
        match s.trim().to_lowercase().as_str() {
            "learning" | "in_progress" | "fuzzy" => MasteryStatus::Learning,
            "mastered" | "done" => MasteryStatus::Mastered,
            _ => MasteryStatus::Todo,
        }
    }

    pub fn next(&self) -> Self {
        match self {
            MasteryStatus::Todo => MasteryStatus::Learning,
            MasteryStatus::Learning => MasteryStatus::Mastered,
            MasteryStatus::Mastered => MasteryStatus::Todo,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteSummary {
    pub path: String,
    pub title: String,
    pub folder: String,
    pub status: MasteryStatus,
    pub tags: Vec<String>,
    pub updated_at: String,
    pub links: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteDocument {
    pub path: String,
    pub title: String,
    pub folder: String,
    pub status: MasteryStatus,
    pub tags: Vec<String>,
    pub updated_at: String,
    pub links: Vec<String>,
    pub body: String,
    pub raw_content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub note_path: String,
    pub title: String,
    pub folder: String,
    pub status: MasteryStatus,
    pub snippet: String,
    pub score: f32,
    pub match_type: String,
    pub chunk_index: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WhisperItem {
    pub note_path: String,
    pub title: String,
    pub folder: String,
    pub status: MasteryStatus,
    pub excerpt: String,
    pub score: f32,
    pub chunk_index: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultStats {
    pub vault_path: String,
    pub note_count: usize,
    pub chunk_count: usize,
    pub embedded_chunk_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub vault_path: String,
    pub theme: String,
    pub accent_color: String,
    pub embedding_mode: String,
    pub ollama_url: String,
    pub embedding_model: String,
    pub cloud_embedding_url: String,
    pub cloud_embedding_key: String,
    pub llm_provider: String,
    pub llm_model: String,
    pub llm_api_key: String,
    pub llm_base_url: String,
    pub whisper_enabled: bool,
    pub whisper_debounce_ms: u64,
    #[serde(default)]
    pub update_feed_url: String,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            vault_path: String::new(),
            theme: "system".to_string(),
            accent_color: "mono".to_string(),
            embedding_mode: "ollama".to_string(),
            ollama_url: "http://localhost:11434".to_string(),
            embedding_model: "nomic-embed-text".to_string(),
            cloud_embedding_url: "https://api.openai.com/v1".to_string(),
            cloud_embedding_key: String::new(),
            llm_provider: "gemini".to_string(),
            llm_model: "gemini-2.5-flash".to_string(),
            llm_api_key: String::new(),
            llm_base_url: String::new(),
            whisper_enabled: true,
            whisper_debounce_ms: 800,
            update_feed_url: option_env!("WISPER_UPDATE_URL")
                .unwrap_or("")
                .to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiDistillResult {
    pub points: Vec<String>,
    pub prerequisites: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiFeynmanResult {
    pub strengths: String,
    pub gaps: String,
    pub prerequisites: Vec<String>,
    pub suggested_status: MasteryStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRecallQuestion {
    pub question: String,
    pub options: Vec<String>,
    pub correct_index: usize,
    pub explanation: String,
    pub related_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRecallResult {
    pub questions: Vec<AiRecallQuestion>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_notes: String,
    pub download_url: String,
    pub download_sha256: String,
    pub download_size: u64,
    pub checked_at: String,
    pub platform: String,
    pub status_message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    pub stage: String,
    pub percent: u8,
    pub message: String,
}
