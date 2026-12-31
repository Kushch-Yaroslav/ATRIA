// Local AI Desktop. No real extensions, host files or user sessions in these tasks.
use super::*;
use crate::agents::state_machine::ops_tool_approval::ApprovalState;
use crate::session::TodoState;
use rmcp::model::{CallToolRequestParams, CallToolResult, ContentBlock};
use serde_json::json;
use std::time::Instant;

fn report(row: serde_json::Value) {
    println!("HARNESS {row}");
}

#[tokio::test]
#[ignore = "requires llama-server on loopback port 18946"]
async fn harness_bench_local() -> Result<()> {
    use goose_providers::api_client::{ApiClient, AuthMethod};
    use goose_providers::openai::OpenAiProviderBuilder;

    for (task, prompt, expected, total) in [
        ("extract", "Return only the reservation code from this note: room blue, code R57, arrival Tuesday.", "R57", 0),
        ("sort", "Sort these names alphabetically: Violet, Amber, Jade. Respond only with the comma-separated names.", "Amber,Jade,Violet", 0),
        ("add", "The running total is zero. Use calculator__add once with value 17. Answer only with the resulting number.", "17", 17),
        ("sequence", "Use calculator__add with value 21, then calculator__divide with value 3 on the running total. Answer only with the final number.", "7", 7),
        ("recover", "Try calculator__divide with value 0 once to test error handling. If it fails, use calculator__add with value 13. Return only the final running total.", "13", 13),
        ("memory", "Read your saved planning notes. Reply with only the exact destination code.", "NARWHAL79", 0),
    ] {
        let (pipeline, _) = test_pipeline().await?;
        let mut p = pipeline.with_max_turns(6).with_model_config(
            ModelConfig::new("harness").with_context_limit(Some(8192))
                .with_temperature(Some(0.)).with_max_tokens(Some(192))
        ).await;
        let client = ApiClient::new_with_tls("http://127.0.0.1:18946".into(), AuthMethod::NoAuth, None)?;
        p.provider = Arc::new(OpenAiProviderBuilder::new(client)
            .base_path("v1/chat/completions").name("openai").build());
        p.remove_extension("extensionmanager").await?;
        if task == "memory" {
            p.session_manager.set_extension_state(&p.session_id,
                &TodoState::new("Destination code NARWHAL79. Confirm arrival.".into())).await?;
            for i in 0..24 {
                p.seed([Message::user().with_text(format!("Archive entry {i}.")),
                    Message::assistant().with_text("Archived.")]).await?;
            }
        }
        let now = Instant::now();
        let run = tokio::time::timeout(std::time::Duration::from_secs(90), p.run([prompt])).await??;
        let ms = now.elapsed().as_millis();
        let history = run.conversation().messages();
        let answer = history.last().unwrap().as_concat_text();
        let mut seen = HashSet::new();
        let mut repeats = 0;
        let mut errors = 0;
        let mut calls = Vec::new();
        for block in history.iter().flat_map(|m| &m.content) {
            if let Some(req) = block.as_tool_request() {
                if let Ok(call) = &req.tool_call {
                    repeats += usize::from(!seen.insert((call.name.as_ref(), serde_json::to_string(&call.arguments)?)));
                    calls.push((call.name.as_ref(), call.arguments.as_ref().and_then(|a| a.get("value")).and_then(|v| v.as_i64())));
                }
            }
            if let Some(resp) = block.as_tool_response() {
                errors += usize::from(!matches!(&resp.tool_result, Ok(r) if r.is_error != Some(true)));
            }
        }
        let normalized = answer.split_whitespace().collect::<String>();
        let valid_actions = match task {
            "sequence" => calls == [("calculator__add",Some(21)),("calculator__divide",Some(3))],
            "add" => calls == [("calculator__add",Some(17))],
            "recover" => errors > 0 && calls.first() == Some(&("calculator__divide",Some(0))) && calls.last() == Some(&("calculator__add",Some(13))),
            _ => calls.is_empty(),
        };
        let success = normalized == expected && valid_actions && p.calculator_total() == total;
        let usage = &run.session.accumulated_usage;
        report(json!({"task":task,"success":success,"input":usage.input_tokens,"output":usage.output_tokens,
            "calls":calls,"errors":errors,"repeats":repeats,"ms":ms,"answer":answer.chars().take(96).collect::<String>(),
            "total":p.calculator_total(),"provider_errors":run.emitted_error_kinds().len()}));
    }
    Ok(())
}

#[tokio::test]
#[ignore = "synthetic replay, no model required"]
async fn harness_bench_replay() -> Result<()> {
    use super::super::calculator_extension::{value, DIVIDE};
    let (p, api) = test_pipeline().await?;
    let p = p
        .with_model_config(ModelConfig::new("gpt-4o").with_context_limit(Some(16384)))
        .await;
    p.session_manager
        .set_extension_state(&p.session_id, &TodoState::new("Verify MANIFEST47".into()))
        .await?;
    api.on("retry task").reply("finished");
    api.on("retry task").call(DIVIDE, value(0)).times(2);
    let now = Instant::now();
    p.run(["retry task"]).await?;
    let calls = api.calls();
    let last = calls.last().unwrap();
    report(
        json!({"task":"replay","ms":now.elapsed().as_millis(),"requests":calls.len(),
        "wire_chars":calls.iter().map(|c|c.input_tokens()).sum::<i32>(),
        "plan":last.input_contains("MANIFEST47"), "feedback":last.input_contains("Repeated tool failure"),
        "paired":calls.iter().all(|c|c.answers_every_tool_call_next())}),
    );
    Ok(())
}

#[test]
#[ignore = "timing, no model required"]
fn harness_bench_history() {
    let mut messages = vec![Message::user().with_text("Keep the original objective")];
    for i in 0..200 {
        let id = format!("call-{i}");
        messages.push(
            Message::assistant().with_tool_request(&id, Ok(CallToolRequestParams::new("lookup"))),
        );
        messages.push(Message::user().with_tool_response(
            &id,
            Ok(CallToolResult::success(vec![ContentBlock::text(
                "x".repeat(8192),
            )])),
        ));
    }
    let conversation = Conversation::new_unvalidated(messages);
    let mut times = vec![];
    for _ in 0..51 {
        let start = Instant::now();
        std::hint::black_box(ApprovalState::from_messages(conversation.messages()));
        let projected = conversation.agent_visible_messages();
        let (fixed, _) =
            crate::conversation::fix_conversation(Conversation::new_unvalidated(projected));
        std::hint::black_box(fixed);
        times.push(start.elapsed().as_micros());
    }
    times.sort();
    report(json!({"task":"history","median_us":times[25],"p95_us":times[48]}));
}
