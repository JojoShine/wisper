use reqwest::Client;
use serde_json::{json, Value};

use crate::models::{
    AiDistillResult, AiFeynmanResult, AiRecallQuestion, AiRecallResult, AppSettings, MasteryStatus,
};

/// Generates an embedding vector via local Ollama or OpenAI-compatible cloud endpoint.
pub async fn compute_embedding(
    client: &Client,
    settings: &AppSettings,
    text: &str,
) -> Result<Option<Vec<f32>>, String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }

    match settings.embedding_mode.as_str() {
        "ollama" => {
            let base = settings.ollama_url.trim().trim_end_matches('/');
            if base.is_empty() || settings.embedding_model.trim().is_empty() {
                return Ok(None);
            }
            let url = format!("{}/api/embeddings", base);
            let res = client
                .post(&url)
                .json(&json!({
                    "model": settings.embedding_model.trim(),
                    "prompt": trimmed
                }))
                .timeout(std::time::Duration::from_secs(12))
                .send()
                .await
                .map_err(|e| format!("Ollama Embedding 请求失败: {}", e))?;

            if !res.status().is_success() {
                return Err(format!("Ollama 返回状态码 {}", res.status()));
            }
            let val: Value = res.json().await.map_err(|e| e.to_string())?;
            if let Some(arr) = val.get("embedding").and_then(|v| v.as_array()) {
                let vec: Vec<f32> = arr
                    .iter()
                    .filter_map(|n| n.as_f64().map(|f| f as f32))
                    .collect();
                if !vec.is_empty() {
                    return Ok(Some(vec));
                }
            }
            Ok(None)
        }
        "cloud" => {
            let base = settings.cloud_embedding_url.trim().trim_end_matches('/');
            let key = settings.cloud_embedding_key.trim();
            if base.is_empty() || key.is_empty() || settings.embedding_model.trim().is_empty() {
                return Ok(None);
            }
            let url = format!("{}/embeddings", base);
            let res = client
                .post(&url)
                .bearer_auth(key)
                .json(&json!({
                    "model": settings.embedding_model.trim(),
                    "input": trimmed
                }))
                .timeout(std::time::Duration::from_secs(15))
                .send()
                .await
                .map_err(|e| format!("云端 Embedding 请求失败: {}", e))?;

            if !res.status().is_success() {
                return Err(format!("云端 Embedding 返回状态码 {}", res.status()));
            }
            let val: Value = res.json().await.map_err(|e| e.to_string())?;
            if let Some(arr) = val
                .pointer("/data/0/embedding")
                .and_then(|v| v.as_array())
            {
                let vec: Vec<f32> = arr
                    .iter()
                    .filter_map(|n| n.as_f64().map(|f| f as f32))
                    .collect();
                if !vec.is_empty() {
                    return Ok(Some(vec));
                }
            }
            Ok(None)
        }
        _ => Ok(None),
    }
}

async fn call_llm_raw(
    client: &Client,
    settings: &AppSettings,
    system_prompt: &str,
    user_prompt: &str,
) -> Result<String, String> {
    let provider = settings.llm_provider.trim().to_lowercase();
    let model = settings.llm_model.trim();
    let api_key = settings.llm_api_key.trim();

    if provider == "ollama" {
        let base = if settings.llm_base_url.trim().is_empty() {
            settings.ollama_url.trim().trim_end_matches('/')
        } else {
            settings.llm_base_url.trim().trim_end_matches('/')
        };
        let url = format!("{}/api/chat", base);
        let res = client
            .post(&url)
            .json(&json!({
                "model": if model.is_empty() { "qwen2.5:7b" } else { model },
                "stream": false,
                "messages": [
                    { "role": "system", "content": system_prompt },
                    { "role": "user", "content": user_prompt }
                ]
            }))
            .timeout(std::time::Duration::from_secs(45))
            .send()
            .await
            .map_err(|e| format!("Ollama 请求失败: {}", e))?;

        if !res.status().is_success() {
            let txt = res.text().await.unwrap_or_default();
            return Err(format!("Ollama 错误: {}", txt));
        }
        let val: Value = res.json().await.map_err(|e| e.to_string())?;
        return val
            .pointer("/message/content")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .ok_or_else(|| "Ollama 未返回有效文本".to_string());
    }

    if api_key.is_empty() {
        return Err("请先在「偏好设置 → AI 与向量模型」中配置 API Key（或切换为本地 Ollama）".to_string());
    }

    if provider == "gemini" {
        let m = if model.is_empty() {
            "gemini-2.5-flash"
        } else {
            model
        };
        let base = if settings.llm_base_url.trim().is_empty() {
            "https://generativelanguage.googleapis.com"
        } else {
            settings.llm_base_url.trim().trim_end_matches('/')
        };
        let url = format!("{}/v1beta/models/{}:generateContent?key={}", base, m, api_key);
        let res = client
            .post(&url)
            .json(&json!({
                "systemInstruction": {
                    "parts": [{ "text": system_prompt }]
                },
                "contents": [{
                    "role": "user",
                    "parts": [{ "text": user_prompt }]
                }],
                "generationConfig": {
                    "temperature": 0.3,
                    "responseMimeType": "application/json"
                }
            }))
            .timeout(std::time::Duration::from_secs(45))
            .send()
            .await
            .map_err(|e| format!("Gemini API 请求失败: {}", e))?;

        if !res.status().is_success() {
            let txt = res.text().await.unwrap_or_default();
            return Err(format!("Gemini API 返回错误: {}", txt));
        }
        let val: Value = res.json().await.map_err(|e| e.to_string())?;
        return val
            .pointer("/candidates/0/content/parts/0/text")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .ok_or_else(|| "Gemini 未返回有效内容".to_string());
    }

    // OpenAI / DeepSeek / OpenAI-compatible
    let base = if !settings.llm_base_url.trim().is_empty() {
        settings.llm_base_url.trim().trim_end_matches('/')
    } else if provider == "deepseek" {
        "https://api.deepseek.com/v1"
    } else {
        "https://api.openai.com/v1"
    };
    let m = if !model.is_empty() {
        model
    } else if provider == "deepseek" {
        "deepseek-chat"
    } else {
        "gpt-4o-mini"
    };
    let url = format!("{}/chat/completions", base);
    let res = client
        .post(&url)
        .bearer_auth(api_key)
        .json(&json!({
            "model": m,
            "temperature": 0.3,
            "messages": [
                { "role": "system", "content": system_prompt },
                { "role": "user", "content": user_prompt }
            ]
        }))
        .timeout(std::time::Duration::from_secs(45))
        .send()
        .await
        .map_err(|e| format!("LLM API 请求失败: {}", e))?;

    if !res.status().is_success() {
        let txt = res.text().await.unwrap_or_default();
        return Err(format!("LLM API 返回错误: {}", txt));
    }
    let val: Value = res.json().await.map_err(|e| e.to_string())?;
    val.pointer("/choices/0/message/content")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .ok_or_else(|| "LLM 未返回有效内容".to_string())
}

fn extract_json_object(raw: &str) -> Result<Value, String> {
    let trimmed = raw.trim();
    if let Ok(v) = serde_json::from_str::<Value>(trimmed) {
        return Ok(v);
    }
    if let (Some(start), Some(end)) = (trimmed.find('{'), trimmed.rfind('}')) {
        if end > start {
            return serde_json::from_str::<Value>(&trimmed[start..=end])
                .map_err(|e| format!("解析 AI 返回的 JSON 失败: {}", e));
        }
    }
    Err("AI 返回格式非有效 JSON".to_string())
}

pub async fn run_distill(
    client: &Client,
    settings: &AppSettings,
    title: &str,
    content: &str,
) -> Result<AiDistillResult, String> {
    let system = "你是 Wisper 个人深度学习助手。严格只返回纯 JSON，不要包含 Markdown 代码块。JSON 格式：{\"points\": [\"核心底层逻辑1\", \"核心底层逻辑2\"], \"prerequisites\": [\"前置概念1\", \"前置概念2\"]}。points 最多 3 条，简洁深刻；prerequisites 为理解该笔记所需的前置概念词条（1~3个短词条，适合作为双链标题）。";
    let user = format!("笔记标题：{}\n\n正文内容：\n{}", title, content);
    let raw = call_llm_raw(client, settings, system, &user).await?;
    let val = extract_json_object(&raw)?;

    let points = val
        .get("points")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.to_string()))
                .take(3)
                .collect()
        })
        .unwrap_or_default();
    let prerequisites = val
        .get("prerequisites")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.to_string()))
                .take(4)
                .collect()
        })
        .unwrap_or_default();

    Ok(AiDistillResult {
        points,
        prerequisites,
    })
}

pub async fn run_feynman_check(
    client: &Client,
    settings: &AppSettings,
    title: &str,
    content: &str,
    explanation: &str,
) -> Result<AiFeynmanResult, String> {
    let system = "你是 Wisper 费曼检验教练。对比用户的口语复述与原始笔记，严格只返回纯 JSON：{\"strengths\": \"准确理解的部分\", \"gaps\": \"逻辑漏洞或遗漏的关键点\", \"prerequisites\": [\"建议补齐的前置概念短标题\"], \"suggestedStatus\": \"todo|learning|mastered\"}。语言克制精准、直指本质。";
    let user = format!(
        "笔记标题：{}\n\n原始笔记：\n{}\n\n用户的大白话复述：\n{}",
        title, content, explanation
    );
    let raw = call_llm_raw(client, settings, system, &user).await?;
    let val = extract_json_object(&raw)?;

    Ok(AiFeynmanResult {
        strengths: val
            .get("strengths")
            .and_then(|v| v.as_str())
            .unwrap_or("已抓住基本方向。")
            .to_string(),
        gaps: val
            .get("gaps")
            .and_then(|v| v.as_str())
            .unwrap_or("暂无明显漏洞。")
            .to_string(),
        prerequisites: val
            .get("prerequisites")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|x| x.as_str().map(|s| s.to_string()))
                    .take(3)
                    .collect()
            })
            .unwrap_or_default(),
        suggested_status: val
            .get("suggestedStatus")
            .and_then(|v| v.as_str())
            .map(MasteryStatus::from_str_lossy)
            .unwrap_or(MasteryStatus::Learning),
    })
}

pub async fn run_active_recall(
    client: &Client,
    settings: &AppSettings,
    title: &str,
    content: &str,
    linked_context: &str,
) -> Result<AiRecallResult, String> {
    let system = "你是 Wisper 主动回忆出题教练。基于当前笔记与关联知识，出 2 道高质量辨析或实战应用单选题，严格只返回纯 JSON：{\"questions\": [{\"question\": \"题干\", \"options\": [\"选项A\", \"选项B\", \"选项C\"], \"correctIndex\": 0, \"explanation\": \"简明解析\", \"relatedNote\": \"关联概念标题\"}]}。选项不带 A./B. 前缀，语言精炼。";
    let user = format!(
        "当前笔记：{}\n\n正文：\n{}\n\n关联双链参考：\n{}",
        title, content, linked_context
    );
    let raw = call_llm_raw(client, settings, system, &user).await?;
    let val = extract_json_object(&raw)?;

    let questions = val
        .get("questions")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|q| {
                    let question = q.get("question")?.as_str()?.to_string();
                    let options: Vec<String> = q
                        .get("options")?
                        .as_array()?
                        .iter()
                        .filter_map(|o| o.as_str().map(|s| s.to_string()))
                        .collect();
                    let correct_index = q
                        .get("correctIndex")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0) as usize;
                    let explanation = q
                        .get("explanation")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    let related_note = q
                        .get("relatedNote")
                        .and_then(|v| v.as_str())
                        .unwrap_or(title)
                        .to_string();
                    if options.len() >= 2 {
                        let clamped_index = correct_index.min(options.len() - 1);
                        Some(AiRecallQuestion {
                            question,
                            options,
                            correct_index: clamped_index,
                            explanation,
                            related_note,
                        })
                    } else {
                        None
                    }
                })
                .take(3)
                .collect()
        })
        .unwrap_or_default();

    Ok(AiRecallResult { questions })
}

pub async fn test_connection(client: &Client, settings: &AppSettings) -> Result<String, String> {
    let raw = call_llm_raw(
        client,
        settings,
        "Reply strictly with JSON: {\"status\": \"ok\"}",
        "ping",
    )
    .await?;
    let _ = extract_json_object(&raw)?;
    Ok("连接成功".to_string())
}
