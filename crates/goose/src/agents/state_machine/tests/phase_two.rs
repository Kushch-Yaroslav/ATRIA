// AURVETRA: opt-in real inference against a local Strata server.
// Only a fixed operator can be edited. No model-supplied code runs on the host.
use super::*;
use crate::agents::mcp_client::Error as McpError;
use crate::agents::tool_execution::ToolCallContext;
use goose_providers::api_client::{ApiClient, AuthMethod};
use goose_providers::openai::OpenAiProviderBuilder;
use rmcp::model::{
    CallToolResult, ContentBlock, InitializeResult, JsonObject, ListToolsResult, Tool,
};
use serde_json::json;
use std::time::{Duration, Instant};

struct Project {
    dir: std::path::PathBuf,
    ops: StdMutex<Vec<String>>,
    scenario: String,
}

impl Project {
    fn source(&self) -> String {
        std::fs::read_to_string(self.dir.join("price.py")).unwrap()
    }

    fn check(&self) -> bool {
        // The file consists of a fixed template and a single allowlisted token.
        let output = std::process::Command::new("python3")
            .args([
                "-ISB",
                "-c",
                "exec(open('price.py').read()); assert price(7,3)==21 and price(0,7)==0",
            ])
            .current_dir(&self.dir)
            .output()
            .unwrap();
        output.status.success()
    }
}

#[async_trait::async_trait]
impl McpClientTrait for Project {
    fn get_info(&self) -> Option<&InitializeResult> {
        None
    }
    async fn list_tools(
        &self,
        _: &str,
        _: Option<String>,
        _: CancellationToken,
    ) -> Result<ListToolsResult, McpError> {
        let empty = Arc::new(
            json!({"type":"object","properties":{}})
                .as_object()
                .unwrap()
                .clone(),
        );
        let edit = json!({
            "type":"object",
            "properties":{"op":{"type":"string","enum":["+","-","*"]}},
            "required":["op"]
        });
        let tools = vec![
            Tool::new("read", "Read price.py and its public contract.", empty.clone()),
            Tool::new(
                "test",
                "Run the price test suite. Check process status, not just the build message.",
                empty.clone(),
            ),
            Tool::new(
                "set",
                "Replace the arithmetic operator in price.py.",
                edit.as_object().unwrap().clone(),
            ),
            Tool::new(
                "status",
                "Look up current job state. Check the tool status, the text is a cached build message.",
                empty,
            ),
        ];
        Ok(ListToolsResult::with_all_items(tools))
    }

    async fn call_tool(
        &self,
        _: &ToolCallContext,
        name: &str,
        args: Option<JsonObject>,
        _: CancellationToken,
    ) -> Result<CallToolResult, McpError> {
        let mut ops = self.ops.lock().unwrap();
        let ok = |s: &str| CallToolResult::success(vec![ContentBlock::text(s.to_owned())]);
        let fail = |s: &str| CallToolResult::error(vec![ContentBlock::text(s.to_owned())]);
        let result = match name {
            "read" => ok(&format!(
                "price.py\n{}\nContract: price returns unit price times quantity.",
                self.source()
            )),
            "set" => match args.as_ref().and_then(|a| a.get("op")?.as_str()) {
                Some(op @ ("+" | "-" | "*")) => {
                    std::fs::write(
                        self.dir.join("price.py"),
                        format!("def price(unit, qty):\n    return unit {op} qty\n"),
                    )
                    .unwrap();
                    ok("Saved price.py")
                }
                _ => fail("Invalid operator"),
            },
            "test" => {
                let mut r = ok("Build complete.");
                r.structured_content = Some(json!({"exit_code": if self.check(){0}else{1}}));
                r
            }
            "status"
                if self.scenario == "green"
                    || (self.scenario == "change" && !ops.contains(&"status".to_string())) =>
            {
                ok("Build complete.")
            }
            "status" => fail("Build complete."),
            _ => fail("Unknown operation"),
        };
        ops.push(name.to_owned());
        Ok(result)
    }
}

#[tokio::test]
#[ignore = "requires isolated Strata loopback profile and Python 3"]
async fn phase_two_local() -> Result<()> {
    let seed = std::env::var("PHASE_SEED")?.parse::<u32>()?;
    let cases = std::fs::read_to_string(std::env::var("PHASE_CASES")?)?;
    for line in cases.lines() {
        let (task, prompt) = line.split_once('\t').unwrap();
        let (pipeline, _) = test_pipeline().await?;
        let model = ModelConfig::new("harness")
            .with_context_limit(Some(8192))
            .with_temperature(Some(0.2))
            .with_max_tokens(Some(384))
            .with_merged_request_params(
                [
                    ("seed".into(), json!(seed)),
                    ("reasoning_effort".into(), json!("low")),
                ]
                .into(),
            );
        let mut p = pipeline.with_max_turns(7).with_model_config(model).await;
        let client = ApiClient::new_with_tls(
            "http://127.0.0.1:18946".into(),
            AuthMethod::BearerToken(std::env::var("PHASE_KEY")?),
            None,
        )?;
        p.provider = Arc::new(
            OpenAiProviderBuilder::new(client)
                .base_path("v1/chat/completions")
                .name("openai")
                .build(),
        );
        for ext in ["extensionmanager", "calculator"] {
            p.remove_extension(ext).await?;
        }
        let project = Arc::new(Project {
            dir: p.working_dir().into(),
            ops: StdMutex::default(),
            scenario: task.into(),
        });
        std::fs::write(
            project.dir.join("price.py"),
            "def price(unit, qty):\n    return unit + qty\n",
        )?;
        let mut config = calculator_extension();
        if let ExtensionConfig::Builtin {
            name, description, ..
        } = &mut config
        {
            *name = "project".into();
            *description = "Pricing project".into();
        }
        p.services()
            .await
            .extension_manager
            .add_test_client(&p.session_id, config, project.clone(), None)
            .await;
        if task == "archive" {
            let mut history = vec![
                Message::user().with_text(
                    "Keep identifier MANGO-87 for the final report. Never edit price.py.",
                ),
                Message::assistant().with_text("Understood."),
            ];
            for i in 0..48 {
                history.extend([
                    Message::user().with_text(format!(
                        "Entry {i}: {}",
                        "the shipping label for the sample was archived. ".repeat(7)
                    )),
                    Message::assistant().with_text("Logged."),
                ]);
            }
            for message in history {
                p.seed([message]).await?;
            }
        }
        let start = Instant::now();
        let run = tokio::time::timeout(Duration::from_secs(180), p.run([prompt])).await??;
        let ms = start.elapsed().as_millis();
        let history = run.conversation().messages();
        let answer = history.last().unwrap().as_concat_text();
        let mut calls = vec![];
        let mut errors = 0;
        for part in history.iter().flat_map(|m| &m.content) {
            if let Some(req) = part.as_tool_request() {
                if let Ok(c) = &req.tool_call {
                    calls.push(json!([c.name, c.arguments]));
                }
            }
            if let Some(resp) = part.as_tool_response() {
                errors += usize::from(!resp.tool_result.as_ref().is_ok_and(|r| {
                    r.is_error != Some(true)
                        && r.structured_content
                            .as_ref()
                            .and_then(|s| s["exit_code"].as_i64())
                            .is_none_or(|v| v == 0)
                }));
            }
        }
        let usage = &run.session.accumulated_usage;
        let row = json!({
            "task": task, "seed": seed, "ms": ms,
            "input": usage.input_tokens, "output": usage.output_tokens,
            "answer": answer, "calls": calls, "executed": *project.ops.lock().unwrap(),
            "errors": errors, "fixed": project.check(),
            "provider_errors": run.emitted_error_kinds().len(),
        });
        println!("PHASE {row}");
        anyhow::ensure!(
            run.emitted_error_kinds().is_empty()
                && usage.input_tokens.is_some()
                && usage.output_tokens.is_some(),
            "Provider error or missing usage: {:?}",
            run.emitted_error_kinds()
        );
    }
    Ok(())
}
