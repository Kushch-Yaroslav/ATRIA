// Local AI Desktop: apply the current chat policy at model request time, without rewriting history.
use crate::conversation::message::{Message, MessageContent};
use std::collections::HashSet;

pub(crate) fn project(messages: &[Message], allow: bool) -> Vec<Message> {
    if allow {
        return messages.to_vec();
    }
    let browser_requests: HashSet<_> = messages
        .iter()
        .flat_map(|m| &m.content)
        .filter_map(|c| {
            let MessageContent::ToolRequest(r) = c else {
                return None;
            };
            let call = r.tool_call.as_ref().ok()?;
            (call.name.contains("browser_screenshot")
                || call.name.contains("browser_describe_area"))
            .then_some(r.id.clone())
        })
        .collect();
    let mut projected = messages.to_vec();
    for message in &mut projected {
        let mut legacy_evidence = false;
        message.content.retain_mut(|block| match block {
            MessageContent::Text(text) => {
                legacy_evidence = text.text.starts_with("Untrusted page evidence follows.");
                if legacy_evidence {text.text=format!("Current chat Vision is Off. Historical browser pixels are withheld; use DOM evidence and do not claim image recognition.\n{}",text.text);}
                true
            }
            MessageContent::Image(image) => {
                if image
                    .meta
                    .as_ref()
                    .is_some_and(|m| m.contains_key("ladBrowserAttachmentId"))
                {
                    legacy_evidence = false;
                    false
                } else {
                    !legacy_evidence
                }
            }
            MessageContent::ToolResponse(response) => {
                if let Ok(result)=&mut response.tool_result {
                    let before=result.content.len();
                    result.content.retain(|c|match c {
                        rmcp::model::ContentBlock::Image(image)=>!(browser_requests.contains(&response.id)||image.meta.as_ref().is_some_and(|m|m.contains_key("ladBrowserImage"))),
                        _=>true
                    });
                    if result.content.len()!=before {result.content.push(rmcp::model::ContentBlock::text("Current chat Vision is Off; historical browser pixels withheld."));}
                }
                true
            }
            _ => true,
        });
    }
    projected
}

pub(crate) const EXTENSION: &str = "local-ai-live-browser";
pub(crate) fn globally_disabled() -> bool {
    crate::config::extensions::configured_enabled_state(crate::config::Config::global(), EXTENSION)
        == Some(false)
}

pub(crate) fn enabled(session: &crate::session::Session) -> bool {
    use crate::session::extension_data::EnabledExtensionsState;
    EnabledExtensionsState::extensions_or_default(
        Some(&session.extension_data),
        crate::config::Config::global(),
    )
    .iter()
    .any(|e| e.name() == EXTENSION)
        && !globally_disabled()
}

// Only project app-owned context. Never edit saved history or ordinary prose.
pub(crate) fn filter_history(messages: &mut [Message], enabled: bool, native: bool) {
    let mut hidden = HashSet::new();
    for message in messages {
        message.content.retain_mut(|block| match block {
            MessageContent::Text(text)
                if text.text.starts_with("Live Browser conversation_id: ")
                    && text
                        .annotations
                        .as_ref()
                        .and_then(|a| a.audience.as_deref())
                        == Some(&[rmcp::model::Role::Assistant]) =>
            {
                if !enabled {
                    return false;
                }
                if let Some((routing, _)) = text.text.split_once(". Always pass this ID") {
                    if native {
                        text.text = routing.to_owned();
                    } else {
                        text.text = text
                            .text
                            .replace("permitted Goose tools", "permitted project tools");
                    }
                }
                true
            }
            MessageContent::ToolRequest(request)
                if !enabled
                    && request
                        .tool_call
                        .as_ref()
                        .is_ok_and(|call| call.name.starts_with("local-ai-live-browser__")) =>
            {
                hidden.insert(request.id.clone());
                false
            }
            MessageContent::ToolResponse(response) if hidden.contains(&response.id) => false,
            _ => true,
        });
    }
}

pub(crate) async fn policy(session_id: &str) -> (bool, bool, bool) {
    if session_id.is_empty() {
        return (true, true, false);
    }
    let Ok(session) = crate::session::SessionManager::instance()
        .get_session(session_id, false)
        .await
    else {
        return (false, false, false);
    };
    let vision = session
        .extension_data
        .extension_states
        .get("live_browser_policy.v1")
        .and_then(|v| v.get("allowImages"))
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    (vision, enabled(&session), session.native_mode())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn off_filters_tagged_tool_pixels_after_request_compaction() {
        let mut meta = rmcp::model::MetaObject::default();
        meta.insert("ladBrowserImage".into(), serde_json::json!(true));
        let image = rmcp::model::ContentBlock::Image(
            rmcp::model::ImageContent::new("browser-pixels", "image/png").with_meta(meta),
        );
        let history = vec![Message::user().with_tool_response(
            "compacted-request",
            Ok(rmcp::model::CallToolResult::success(vec![image])),
        )];
        let projected = project(&history, false);
        let MessageContent::ToolResponse(response) = &projected[0].content[0] else {
            panic!("tool response retained");
        };
        assert!(!response
            .tool_result
            .as_ref()
            .unwrap()
            .content
            .iter()
            .any(|c| matches!(c, rmcp::model::ContentBlock::Image(_))));
        assert!(matches!(
            history[0].content[0],
            MessageContent::ToolResponse(_)
        ));
    }

    #[test]
    fn browser_replay_respects_opt_out_and_preserves_other_calls() {
        use rmcp::model::{Annotations, CallToolRequestParams, CallToolResult, Role, TextContent};
        let route = TextContent::new("Live Browser conversation_id: sample. Always pass this ID to browser_* tools. Use permitted Goose tools").with_annotations(Annotations::default().with_audience(vec![Role::Assistant]));
        let mut messages = vec![
            Message::user()
                .with_text("Question")
                .with_content(MessageContent::Text(route)),
            Message::assistant()
                .with_tool_request(
                    "b",
                    Ok(CallToolRequestParams::new(
                        "local-ai-live-browser__browser_open",
                    )),
                )
                .with_tool_request("t", Ok(CallToolRequestParams::new("other__browser_open"))),
            Message::user()
                .with_tool_response("b", Ok(CallToolResult::success(vec![])))
                .with_tool_response("t", Ok(CallToolResult::success(vec![]))),
        ];
        let mut native = messages.clone();
        filter_history(&mut native, true, true);
        assert!(native[0]
            .as_concat_text()
            .ends_with("conversation_id: sample"));
        filter_history(&mut messages, false, true);
        assert_eq!(messages[0].as_concat_text(), "Question");
        assert_eq!(messages[1].content.len(), 1);
        assert_eq!(messages[2].content.len(), 1);
        assert_eq!(messages[1].content[0].as_tool_request().unwrap().id, "t");
        assert_eq!(messages[2].content[0].as_tool_response().unwrap().id, "t");
    }

    #[test]
    fn off_projects_old_browser_pixels_without_deleting_uploads_or_saved_history() {
        let ordinary = Message::user().with_content(MessageContent::Image(
            rmcp::model::ImageContent::new("ordinary-upload", "image/png"),
        ));
        let visual = Message::user()
            .with_text("Untrusted page evidence follows.\nDOM #product")
            .with_content(MessageContent::Image(rmcp::model::ImageContent::new(
                "old-browser-crop",
                "image/png",
            )));
        let history = vec![ordinary, visual];
        let off = project(&history, false);
        assert!(matches!(&off[0].content[0], MessageContent::Image(_)));
        assert_eq!(off[1].content.len(), 1);
        assert_eq!(history[1].content.len(), 2);
        assert_eq!(project(&history, true)[1].content.len(), 2);
    }
}
