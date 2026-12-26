// Modified for Local AI Desktop: detect failed call cycles within a turn.
use crate::config::GooseMode;
use crate::conversation::message::{Message, ToolRequest};
use crate::tool_inspection::{InspectionAction, InspectionResult, ToolInspector};
use anyhow::Result;
use async_trait::async_trait;
use rmcp::model::CallToolRequestParams;
use serde_json::Value;
use std::collections::HashMap;

// Helper struct for internal tracking
#[derive(Debug, Clone)]
struct InternalToolCall {
    name: String,
    parameters: Value,
}

impl InternalToolCall {
    fn matches(&self, other: &InternalToolCall) -> bool {
        self.name == other.name && self.parameters == other.parameters
    }

    fn from_tool_call(tool_call: &CallToolRequestParams) -> Self {
        let name = tool_call.name.to_string();
        let parameters = tool_call
            .arguments
            .as_ref()
            .map(|obj| Value::Object(obj.clone()))
            .unwrap_or(Value::Null);
        Self { name, parameters }
    }
}

#[derive(Debug)]
pub struct RepetitionInspector {
    max_repetitions: Option<u32>,
    last_call: Option<InternalToolCall>,
    repeat_count: u32,
    call_counts: HashMap<String, u32>,
}

impl RepetitionInspector {
    pub fn new(max_repetitions: Option<u32>) -> Self {
        Self {
            max_repetitions,
            last_call: None,
            repeat_count: 0,
            call_counts: HashMap::new(),
        }
    }

    pub fn check_tool_call(&mut self, tool_call: CallToolRequestParams) -> bool {
        let internal_call = InternalToolCall::from_tool_call(&tool_call);
        let total_calls = self
            .call_counts
            .entry(internal_call.name.clone())
            .or_insert(0);
        *total_calls += 1;

        if self.max_repetitions.is_none() {
            self.last_call = Some(internal_call);
            self.repeat_count = 1;
            return true;
        }

        if let Some(last) = &self.last_call {
            if last.matches(&internal_call) {
                self.repeat_count += 1;
                if self.repeat_count > self.max_repetitions.unwrap() {
                    return false;
                }
            } else {
                self.repeat_count = 1;
            }
        } else {
            self.repeat_count = 1;
        }

        self.last_call = Some(internal_call);
        true
    }

    pub fn reset(&mut self) {
        self.last_call = None;
        self.repeat_count = 0;
        self.call_counts.clear();
    }
}

#[async_trait]
impl ToolInspector for RepetitionInspector {
    fn name(&self) -> &'static str {
        "repetition"
    }

    fn as_any(&self) -> &dyn std::any::Any {
        self
    }

    async fn inspect(
        &self,
        _session_id: &str,
        tool_requests: &[ToolRequest],
        _messages: &[Message],
        _goose_mode: GooseMode,
    ) -> Result<Vec<InspectionResult>> {
        if self.max_repetitions.is_none() {
            return Ok(Vec::new());
        }
        let mut results = Vec::new();

        // One simulation per batch. State from other sessions must not leak.
        let mut temp_inspector = RepetitionInspector::new(self.max_repetitions);
        temp_inspector.last_call = self.last_call.clone();
        temp_inspector.repeat_count = self.repeat_count;
        for tool_request in tool_requests {
            if let Ok(tool_call) = &tool_request.tool_call {
                if !temp_inspector.check_tool_call(tool_call.clone()) {
                    results.push(InspectionResult {
                        tool_request_id: tool_request.id.clone(),
                        action: InspectionAction::Deny,
                        reason: format!(
                            "Tool '{}' has exceeded maximum repetitions",
                            tool_call.name
                        ),
                        confidence: 1.0,
                        inspector_name: "repetition".to_string(),
                        finding_id: Some("REP-001".to_string()),
                    });
                }
            }
        }

        Ok(results)
    }
}

// Reconstruct the failed suffix on each request. No state escapes a turn or
// survives a change of session, and parallel batches are never serial retries.
pub(crate) fn failed_cycle(turn: &[Message]) -> Option<usize> {
    use crate::conversation::message::MessageContent;
    use rmcp::model::Role;
    let mut recent = turn
        .iter()
        .rev()
        .take(24)
        .filter(|m| m.is_agent_visible() && !m.is_turn_context());
    let mut calls = Vec::with_capacity(4);
    for _ in 0..4 {
        let response = recent.next()?;
        let [MessageContent::ToolResponse(answer)] = response.content.as_slice() else {
            return None;
        };
        if response.role != Role::User
            || answer.tool_result.as_ref().is_ok_and(|r| {
                r.is_error != Some(true)
                    && !r
                        .structured_content
                        .as_ref()
                        .and_then(|data| data.get("exit_code")?.as_i64())
                        .is_some_and(|code| code != 0)
            })
        {
            return None;
        }
        let message = recent.next()?;
        let mut requests = message
            .content
            .iter()
            .filter_map(MessageContent::as_tool_request);
        let request = requests.next()?;
        if message.role != Role::Assistant
            || request.id != answer.id
            || requests.next().is_some()
            || request.was_executed_externally()
        {
            return None;
        }
        let call = request.tool_call.as_ref().ok()?;
        calls.push((&call.name, &call.arguments));
        if calls.len() == 2 && calls[0] == calls[1] {
            return Some(1);
        }
    }
    (calls[..2] == calls[2..]).then_some(2)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rmcp::model::{CallToolResult, ContentBlock, ErrorData};

    fn pair(id: &str, name: &'static str, arg: i64) -> [Message; 2] {
        let call = CallToolRequestParams::new(name)
            .with_arguments(serde_json::json!({"n":arg}).as_object().unwrap().clone());
        [
            Message::assistant().with_tool_request(id, Ok(call)),
            Message::user().with_tool_response(
                id,
                Ok(CallToolResult::error(vec![ContentBlock::text("failed")])),
            ),
        ]
    }

    #[test]
    fn only_consecutive_matched_failures_count() {
        let mut turn = pair("1", "find", 1).to_vec();
        turn.extend(pair("2", "find", 1));
        assert_eq!(failed_cycle(&turn), Some(1));
        turn[3] =
            Message::user().with_tool_response("2", Err(ErrorData::invalid_params("bad", None)));
        assert_eq!(failed_cycle(&turn), Some(1));
        turn[3] = Message::user().with_tool_response("2", Ok(CallToolResult::success(vec![])));
        assert_eq!(failed_cycle(&turn), None);
        turn[3] = pair("other", "find", 1)[1].clone();
        assert_eq!(failed_cycle(&turn), None);
        turn[3] = pair("2", "find", 1)[1].clone();
        turn[2]
            .content
            .push(pair("3", "find", 1)[0].content[0].clone());
        assert_eq!(failed_cycle(&turn), None);
    }

    #[test]
    fn changed_arguments_and_progress_break_a_cycle() {
        let mut turn = pair("1", "find", 1).to_vec();
        turn.extend(pair("2", "find", 2));
        assert_eq!(failed_cycle(&turn), None);
        turn.extend(pair("3", "find", 1));
        turn.extend(pair("4", "find", 2));
        assert_eq!(failed_cycle(&turn), Some(2));
        turn.insert(4, Message::user().with_text("new direction"));
        assert_eq!(failed_cycle(&turn), None);
    }
}
