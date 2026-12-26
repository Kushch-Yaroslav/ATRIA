# ATRIA

ATRIA is a desktop AI agent for local models, based on the open-source [Goose](https://github.com/aaif-goose/goose) runtime. Use managed GGUF models with llama.cpp and Strata, connect to another provider, or run tools and work with project files in the same session.

[Download ATRIA](https://github.com/Kushch-Yaroslav/ATRIA/releases/latest) · [Desktop guide](docs/ATRIA.md) · [Release notes](docs/releases/v1.0.0.md)

## Workspace

The top bar gives you model selection, context usage, knowledge graphs and Live Browser from the moment you open a new chat. Open a project document beside the conversation to preview or edit it and share the active text with the model.

![ATRIA in the light theme with a project document beside the chat](docs/screenshots/atria-workspace-light.png)

| New chat | Model selection |
| --- | --- |
| ![ATRIA new chat in the light theme](docs/screenshots/atria-home-light.png) | ![ATRIA model picker in the light theme](docs/screenshots/atria-model-light.png) |

## Agent Harness

Version 1.0.0 includes work on prompt composition, long-session context, tool calls, recovery and knowledge retrieval. On the paired benchmark, the tested MoE model completed 8 of 12 attempts after the changes, up from 5 of 12, while using 41,410 tokens across all attempts, down from 75,870. The tested Dense model completed 2 of 12 attempts in both versions and used fewer tokens. See the [audit, test data and limitations](docs/development/AGENT_HARNESS_AUDIT.md).

## Project history and license

ATRIA was previously released as Local AI Desktop. Earlier releases remain available in this repository. ATRIA is independently maintained. See [LICENSE](LICENSE), [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), and [PROJECT_UPSTREAM.md](PROJECT_UPSTREAM.md) for upstream attribution.
