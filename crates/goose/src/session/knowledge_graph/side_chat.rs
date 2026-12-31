// AURVETRA. Read only committed session data. Never enqueue graph work or persist a query.
use super::{automation, current, retrieval, vectors, SessionManager};
use crate::conversation::message::MessageContent;
use anyhow::{Context, Result};
use serde_json::{json, Value};

fn excerpt(text: &str, limit: usize) -> String {
    text.lines()
        .filter(|s| !automation::sensitive(s))
        .flat_map(|line| line.chars().chain(['\n']))
        .take(limit)
        .collect::<String>()
        .trim()
        .to_owned()
}

pub(crate) async fn side_snapshot(manager: &SessionManager, params: Value) -> Result<Value> {
    let session = params["sessionId"].as_str().context("Missing session")?;
    let question: String = params["question"]
        .as_str()
        .context("Missing question")?
        .chars()
        .take(512)
        .collect();
    let pool = manager.storage().pool().await?;
    let mut tx = pool.begin().await?;
    let provider: Option<String> =
        sqlx::query_scalar("SELECT provider_name FROM sessions WHERE id=?")
            .bind(session)
            .fetch_one(&mut *tx)
            .await?;
    // Keep large media and full tool logs out of the snapshot and out of process memory.
    let rows: Vec<(i64,String,String)> = sqlx::query_as(
        "WITH visible AS (SELECT id,role,content_json FROM messages WHERE session_id=? AND
         COALESCE(json_extract(metadata_json,'$.userVisible'),1) != 0 AND length(content_json)<524288),
         chosen AS (SELECT id FROM (SELECT id FROM visible WHERE role='user' ORDER BY id LIMIT 1)
         UNION SELECT id FROM (SELECT id FROM visible ORDER BY id DESC LIMIT 40))
         SELECT id,role,content_json FROM visible JOIN chosen USING(id) ORDER BY id")
        .bind(session).fetch_all(&mut *tx).await?;
    let mut prose = Vec::new();
    let mut tools = Vec::new();
    let words: Vec<_> = question
        .split_whitespace()
        .filter(|s| s.len() > 3)
        .map(str::to_lowercase)
        .take(12)
        .collect();
    for (id, role, data) in rows {
        let Ok(parts) = serde_json::from_str::<Vec<MessageContent>>(&data) else {
            continue;
        };
        for part in parts
            .iter()
            .filter_map(MessageContent::user_visible_content)
        {
            if let Some(text) = part.as_text() {
                let text = excerpt(text, 1300);
                if !text.is_empty() {
                    prose.push((role.clone(), text));
                }
            } else if let Some(output) = part.as_tool_response_text() {
                let text = excerpt(&output, 900);
                let lower = text.to_lowercase();
                let score = words.iter().filter(|w| lower.contains(w.as_str())).count();
                if !text.is_empty() {
                    tools.push((score, id, text));
                }
            }
        }
    }
    let mut fragments = Vec::new();
    if let Some(i) = prose.iter().position(|(r, _)| r == "user") {
        fragments.push(format!("Initial request: {}", prose.remove(i).1));
    }
    if let Some(i) = prose.iter().rposition(|(r, _)| r == "user") {
        fragments.push(format!("Latest user request: {}", prose.remove(i).1));
    }
    if let Some((role, text)) = prose.pop() {
        fragments.push(format!("Latest {role}: {text}"));
    }
    tools.sort_by_key(|(score, id, _)| std::cmp::Reverse((*score, *id)));
    for (_, _, text) in tools.into_iter().take(2) {
        fragments.push(format!("Tool result: {text}"));
    }
    if let Some(graph) = current(&mut tx, session).await? {
        let lexical = retrieval::search(&mut tx, graph, &question, &[], 1, false).await?;
        let belongs = |n: &Value| n["session"].as_str() == Some(session) && n["replaced"].is_null();
        // Reuse an existing embedding of the best local lexical hit as a semantic seed.
        // No remote provider, new embedding process, or query-cache mutation.
        let mut hits = lexical;
        if let Some(seed) = hits
            .iter()
            .find(|n| belongs(n))
            .and_then(|n| n["id"].as_i64())
        {
            let bytes: Option<Vec<u8>> =
                sqlx::query_scalar("SELECT vector FROM graph_vectors WHERE node=?")
                    .bind(seed)
                    .fetch_optional(&mut *tx)
                    .await?;
            if let Some(bytes) = bytes.filter(|b| !b.is_empty() && b.len() % 4 == 0) {
                let vector: Vec<_> = bytes
                    .as_chunks::<4>()
                    .0
                    .iter()
                    .map(|a| f32::from_le_bytes(*a))
                    .collect();
                let semantic: Vec<_> = vectors::nearest(&mut tx, graph, &vector, i64::MAX)
                    .await?
                    .into_iter()
                    .map(|(id, _)| id)
                    .collect();
                hits = retrieval::search(&mut tx, graph, &question, &semantic, 1, false).await?;
            }
        }
        for hit in hits.iter().filter(|n| belongs(n)).take(4) {
            if let Some(text) = hit["content"].as_str() {
                fragments.push(format!("Graph: {}", excerpt(text, 600)));
            }
        }
    }
    for (role, text) in prose.into_iter().rev().take(6) {
        fragments.push(format!("Earlier {role}: {text}"));
    }
    tx.rollback().await?;
    Ok(json!({"provider":provider,"fragments":fragments}))
}
