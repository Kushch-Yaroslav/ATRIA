# AURVETRA

[English](#english) · [Русский](#русский) · [Download / Скачать](https://github.com/Kushch-Yaroslav/AURVETRA/releases/tag/v1.0.0)

![AURVETRA in the light theme / AURVETRA в светлой теме](docs/screenshots/aurvetra-home-light.png)

## English

**AURVETRA is a desktop workspace for AI agents.** Use a language model to investigate a topic, work with project files, or carry a task across several sessions. Keep the chat, model controls, project documents and browser in one window. Run a model on your computer or connect to an API provider.

### What you can do

| Feature | How it helps |
| --- | --- |
| **Local models and providers** | Open a GGUF model with the native runtime or a managed `llama-server`. AURVETRA has dedicated profiles and diagnostics for **llama.cpp** and compatible **Strata** builds. You can also connect to Ollama, an OpenAI-compatible endpoint or a supported cloud provider. |
| **Knowledge graphs and local embeddings** | Save findings as linked notes and attach a graph to a chat. A local embedding model indexes the notes so the agent can find related information by meaning as well as by keywords. Start indexing from **Memory** before running the chat model. |
| **Artifacts and apps** | Open and edit project files before the first message or during a chat. Preview Markdown, source code, tables or images, and choose whether to include the current text file in your next message. Reopen files and agent-created apps using links in the conversation where they were created. |
| **Live Browser** | Open a page beside the conversation and let an enabled browser extension interact with it. Turn off the extension in **Extensions** to remove its tools from subsequent requests. |
| **Generation and context controls** | See how much context the session uses and inspect what fills it. Set a context limit and adjust sampling, Thinking, Effort and other controls when the selected model and runtime support them. |
| **Projects and long-running tasks** | Return to previous chats, use tools approved for the task and keep reusable findings in a graph. The agent harness manages long histories, tool calls and recovery after tool errors. |

For compatible local runtimes, GGUF profiles also expose GPU offload, KV cache, vision and draft-model controls. The interface shows which options the selected runtime reports as available.

### Install and start

The **1.0.0** release includes a **Linux x86-64 `.deb`** for Debian and Ubuntu. Download the package and `SHA256SUMS` from the release page, then run the following in the download folder. [Release assets](https://github.com/Kushch-Yaroslav/AURVETRA/releases/tag/v1.0.0)

```sh
sha256sum -c SHA256SUMS
sudo apt install ./local-ai-desktop_1.0.0_amd64.deb
```

Open **AURVETRA** from your application menu. Use the model selector in the top bar to choose a provider or configure a local model. Chat model weights are separate downloads. Available controls and acceleration depend on your model, hardware and runtime. When you use a remote provider, it receives the chat context and any files or browser content you choose to send.

## Русский

**AURVETRA — настольное приложение для работы с ИИ-агентами.** Попросите модель изучить тему, поработать с файлами проекта или продолжить задачу из прошлого чата. Диалог, настройки модели, документы и браузер доступны в одном окне. Модель можно запустить на своём компьютере или подключить по API.

### Что умеет приложение

| Возможность | Как она помогает |
| --- | --- |
| **Локальные модели и провайдеры** | Запускайте GGUF-модели во встроенном режиме или через управляемый `llama-server`. Для **llama.cpp** и совместимых сборок **Strata** доступны профили запуска и диагностика. Можно также подключить Ollama, OpenAI-совместимый сервер или поддерживаемого облачного провайдера. |
| **Графы знаний и локальные эмбеддинги** | Сохраняйте выводы в виде связанных заметок и подключайте граф к чату. Локальная модель эмбеддингов индексирует заметки, чтобы агент находил нужное и по смыслу, и по словам. Индексацию можно запустить из **Памяти** до загрузки основной модели. |
| **Артефакты и приложения** | Открывайте и редактируйте файлы проекта до первого сообщения или во время диалога. Просматривайте Markdown, код, таблицы и изображения и выбирайте, передавать ли активный текстовый файл с ближайшим сообщением. Файлы и приложения, созданные агентом, можно снова открыть по ссылкам в исходном чате. |
| **Live Browser** | Откройте страницу рядом с диалогом и разрешите агенту взаимодействовать с ней через расширение. Если отключить расширение в настройках, его инструменты исключаются из следующих запросов к модели. |
| **Контекст и настройки генерации** | Смотрите, сколько контекста занято и чем. Задавайте лимит контекста и меняйте параметры семплирования, Thinking и Effort, если они поддерживаются моделью и движком. |
| **Проекты и длинные задачи** | Возвращайтесь к прошлым чатам, используйте разрешённые инструменты, сохраняйте полезные выводы в графе. Агентное ядро управляет длинной историей, обработкой вызовов инструментов и восстановлением после ошибок. |

Для совместимых локальных движков в профилях GGUF есть перенос слоёв на GPU, настройки KV-кэша, распознавание изображений и выбор черновой модели. Интерфейс показывает, какие параметры доступны для выбранного движка.

### Установка и первый запуск

В релизе **1.0.0** доступен **`.deb` для Linux x86-64** на Debian и Ubuntu. Скачайте пакет и `SHA256SUMS` со страницы релиза. Выполните команды из раздела выше в папке загрузок. [Файлы релиза](https://github.com/Kushch-Yaroslav/AURVETRA/releases/tag/v1.0.0)

Откройте **AURVETRA** из меню приложений. В верхней панели выберите провайдера или настройте локальную модель. Веса моделей для чата загружаются отдельно. Доступные параметры и ускорение зависят от модели, оборудования и движка. При работе через удалённого провайдера ему передаётся контекст чата и те файлы или данные браузера, которые вы решили отправить. [Руководство по приложению](docs/AURVETRA.md)

## Screenshots / Скриншоты

| Model picker / Выбор модели | Knowledge graph and indexing / Граф знаний и индексация |
| --- | --- |
| ![Model picker / Выбор модели](docs/screenshots/aurvetra-model-light.png) | ![Knowledge graph / Граф знаний](docs/screenshots/aurvetra-memory-light.png) |

| Artifact before the first message / Артефакт до первого сообщения | Artifact beside the chat / Артефакт рядом с чатом |
| --- | --- |
| ![An open Markdown file before the first message / Markdown-файл открыт до первого сообщения](docs/screenshots/aurvetra-artifacts-draft-light.png) | ![The file stays open after the first reply / Файл остаётся открытым после первого ответа](docs/screenshots/aurvetra-workspace-light.png) |

![Live Browser next to a conversation / Live Browser рядом с диалогом](docs/screenshots/aurvetra-browser-light.png)

| Generation settings / Настройки генерации | Context breakdown / Состав контекста |
| --- | --- |
| ![Generation settings / Настройки генерации](docs/screenshots/aurvetra-generation-light.png) | ![Context breakdown / Состав контекста](docs/screenshots/aurvetra-context-light.png) |

## Release notes and license / Релиз и лицензия

AURVETRA is independently maintained and builds on the Apache-2.0 [Goose](https://github.com/aaif-goose/goose) runtime. AURVETRA развивается как самостоятельный проект на базе открытого ядра Goose.

[Release notes / Что изменилось](docs/releases/v1.0.0.md) · [Agent harness audit / Аудит агентного ядра](docs/development/AGENT_HARNESS_AUDIT.md) · [License / Лицензия](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
