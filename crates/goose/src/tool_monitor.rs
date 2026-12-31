// Modified by AURVETRA: detect serial stalls without blocking or caching calls.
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

// Reconstruct just the serial suffix. Parallel calls, external execution,
// steering and incomplete pairs are boundaries, never independent retries.
#[derive(Debug, PartialEq)]
pub(crate) enum Stall {
    RepeatedFailure(usize),
    FailedAlternatives,
    UnchangedResults,
}

struct Attempt<'a> {
    call: &'a CallToolRequestParams,
    response: &'a crate::conversation::message::ToolResponse,
}

impl Attempt<'_> {
    fn failed(&self) -> bool {
        self.response
            .tool_result
            .as_ref()
            .map_or(true, goose_agent::inference::tool_failed)
    }

    fn same_call(&self, other: &Self) -> bool {
        self.call.name == other.call.name && self.call.arguments == other.call.arguments
    }

    // Compare short plain observations only. A changed structured field, an
    // attachment or an audience restriction makes a match inconclusive.
    fn observation(&self) -> Option<(&str, Option<i64>, bool)> {
        let result = self.response.tool_result.as_ref().ok()?;
        let [rmcp::model::ContentBlock::Text(text)] = result.content.as_slice() else {
            return None;
        };
        if text.annotations.is_some() || text.text.is_empty() || text.text.len() > 4096 {
            return None;
        }
        let code = goose_agent::inference::tool_exit_code(result);
        if let Some(data) = &result.structured_content {
            if code.is_none() || data.as_object()?.len() != 1 {
                return None;
            }
        }
        Some((&text.text, code, result.is_error == Some(true)))
    }
}

pub(crate) fn stall(turn: &[Message], tools: &[rmcp::model::Tool]) -> Option<Stall> {
    use crate::conversation::message::MessageContent;
    use rmcp::model::Role;
    let mut recent = turn
        .iter()
        .rev()
        .take(24)
        .filter(|m| m.is_agent_visible() && !m.is_turn_context());
    let mut next = || {
        let response = recent.next()?;
        let [MessageContent::ToolResponse(answer)] = response.content.as_slice() else {
            return None;
        };
        let message = recent.next()?;
        let mut requests = message
            .content
            .iter()
            .filter_map(MessageContent::as_tool_request);
        let request = requests.next()?;
        if response.role != Role::User
            || message.role != Role::Assistant
            || request.id != answer.id
            || requests.next().is_some()
            || request.was_executed_externally()
        {
            return None;
        }
        Some(Attempt {
            call: request.tool_call.as_ref().ok()?,
            response: answer,
        })
    };

    let a = next()?;
    let b = next()?;
    if a.failed() && b.failed() && a.same_call(&b) {
        return Some(Stall::RepeatedFailure(1));
    }
    let c = next()?;
    let d = next();
    if a.failed() && b.failed() && c.failed() {
        if a.same_call(&c) && d.as_ref().is_some_and(|d| d.failed() && b.same_call(d)) {
            return Some(Stall::RepeatedFailure(2));
        }
        return Some(Stall::FailedAlternatives);
    }
    let d = d?;
    let first = a.observation()?;
    let second = b.observation()?;
    if c.observation()? != first || d.observation()? != second {
        return None;
    }
    // A successful intermediate call can mask a recurring failure. For
    // successful lookups require varied queries and explicit read-only tools.
    if a.failed() || b.failed() {
        return (a.same_call(&c) && b.same_call(&d)).then_some(Stall::UnchangedResults);
    }
    let read_only = |attempt: &Attempt<'_>| {
        tools.iter().any(|tool| {
            tool.name == attempt.call.name
                && tool.annotations.as_ref().and_then(|a| a.read_only_hint) == Some(true)
        })
    };
    (first == second
        && [&b, &c, &d].iter().any(|item| !a.same_call(item))
        && [&a, &b, &c, &d].into_iter().all(read_only))
    .then_some(Stall::UnchangedResults)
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
        assert_eq!(stall(&turn, &[]), Some(Stall::RepeatedFailure(1)));
        turn[3] =
            Message::user().with_tool_response("2", Err(ErrorData::invalid_params("bad", None)));
        assert_eq!(stall(&turn, &[]), Some(Stall::RepeatedFailure(1)));
        turn[3] = Message::user().with_tool_response("2", Ok(CallToolResult::success(vec![])));
        assert_eq!(stall(&turn, &[]), None);
        turn[3] = pair("other", "find", 1)[1].clone();
        assert_eq!(stall(&turn, &[]), None);
        turn[3] = pair("2", "find", 1)[1].clone();
        turn[2]
            .content
            .push(pair("3", "find", 1)[0].content[0].clone());
        assert_eq!(stall(&turn, &[]), None);
    }

    #[test]
    fn changed_arguments_and_progress_break_a_cycle() {
        let mut turn = pair("1", "find", 1).to_vec();
        turn.extend(pair("2", "find", 2));
        assert_eq!(stall(&turn, &[]), None);
        turn.extend(pair("3", "find", 1));
        turn.extend(pair("4", "find", 2));
        assert_eq!(stall(&turn, &[]), Some(Stall::RepeatedFailure(2)));
        turn.insert(4, Message::user().with_text("new direction"));
        assert_eq!(stall(&turn, &[]), None);
    }

    fn observation(id: &str, arg: i64, text: &str) -> [Message; 2] {
        let [request, _] = pair(id, "find", arg);
        [
            request,
            Message::user().with_tool_response(
                id,
                Ok(CallToolResult::success(vec![ContentBlock::text(
                    text.to_owned(),
                )])),
            ),
        ]
    }

    #[test]
    fn varied_read_only_queries_need_identical_observations() {
        use rmcp::model::{Tool, ToolAnnotations};
        let tools = [Tool::new("find", "Lookup", rmcp::model::JsonObject::new())
            .with_annotations(ToolAnnotations::default().read_only(true))];
        let mut turn: Vec<_> = (0..4)
            .flat_map(|i| observation(&i.to_string(), i, "empty"))
            .collect();
        assert_eq!(stall(&turn, &tools), Some(Stall::UnchangedResults));
        assert_eq!(stall(&turn, &[]), None);
        turn[7] = observation("3", 3, "new information")[1].clone();
        assert_eq!(stall(&turn, &tools), None);
        let polling: Vec<_> = (0..4)
            .flat_map(|i| observation(&i.to_string(), 1, "pending"))
            .collect();
        assert_eq!(stall(&polling, &tools), None);
    }

    #[test]
    fn a_success_between_two_failures_can_mask_a_cycle() {
        let mut turn = pair("1", "check", 1).to_vec();
        turn.extend(observation("2", 2, "same"));
        turn.extend(pair("3", "check", 1));
        turn.extend(observation("4", 2, "same"));
        assert_eq!(stall(&turn, &[]), Some(Stall::UnchangedResults));
        turn[7] = observation("4", 2, "changed")[1].clone();
        assert_eq!(stall(&turn, &[]), None);
    }

    #[test]
    fn hidden_or_structurally_distinct_results_do_not_match() {
        use rmcp::model::{Annotations, Role, TextContent};
        let mut turn = pair("1", "check", 1).to_vec();
        turn.extend(observation("2", 2, "same"));
        turn.extend(pair("3", "check", 1));
        let [req, _] = observation("4", 2, "same");
        turn.push(req);
        let mut result = CallToolResult::success(vec![ContentBlock::text("same")]);
        result.structured_content = Some(serde_json::json!({"revision":42}));
        turn.push(Message::user().with_tool_response("4", Ok(result)));
        assert_eq!(stall(&turn, &[]), None);
        let private = TextContent::new("same")
            .with_annotations(Annotations::default().with_audience(vec![Role::User]));
        turn[7] = Message::user().with_tool_response(
            "4",
            Ok(CallToolResult::success(vec![ContentBlock::Text(private)])),
        );
        assert_eq!(stall(&turn, &[]), None);
    }

    #[test]
    #[ignore = "timing only, no model"]
    fn phase_two_stall_cost() {
        let mut turn = pair("1", "check", 1).to_vec();
        turn.extend(observation("2", 2, "same"));
        turn.extend(pair("3", "check", 1));
        turn.extend(observation("4", 2, "same"));
        let mut samples = Vec::new();
        for _ in 0..51 {
            let start = std::time::Instant::now();
            for _ in 0..1000 {
                std::hint::black_box(stall(std::hint::black_box(&turn), &[]));
            }
            samples.push(start.elapsed().as_nanos() / 1000);
        }
        samples.sort();
        println!(
            "stall ns per call median={} p95={}",
            samples[25], samples[48]
        );
    }
}
