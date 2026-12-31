# Расследование субагентов 20261111_7 / _8 / _9

Данные прочитаны через SQLite `mode=ro` из существующего `goose-backend/data/sessions/sessions.db` в Desktop data root `/media/yaroslav/DATA/Local-AI-Desktop/data/goose-dev/`. Пользовательская БД, истории, настройки и логи не изменялись. Книга проверена только по размеру: 969785 байт; содержимое книги в диагностику не копируется.

## Сохранившиеся факты

Все три дочерние сессии принадлежат `20261111_6`. Сохранены сообщения, tool calls, результаты и usage ledger, включая после ручной остановки родителя.

| Сессия | Успешные inference по usage ledger | Shell-чтения | Сохранено сообщений | Последний успешный input / output / total | Compaction |
|---|---:|---:|---:|---:|---:|
| 20261111_7 | 9 | 9 | 22 | 37323 / 77 / 37400 | 0 |
| 20261111_8 | 13 | 13 | 28 | 58763 / 558 / 59321 | 0 |
| 20261111_9 | 12 | 12 | 28 | 49516 / 82 / 49598 | 0 |

Это число **успешно зарегистрированных** inference, не полное число HTTP-попыток: ошибки/отмена могут не иметь usage ledger. У `_7` и `_9` сохранён ErrorContent(kind=other) с `Server error: Context size has been exceeded.`. У `_8` нет сохранённого успешного final_output и нет терминальной ошибки; исторический статус отмены нельзя выдумывать. Старый UI не передавал его отдельно.

Input `_7` рос от 8241 до 37323; `_8` от 8218 до 58763; `_9` от 8305 до 49516. После последних успешных запросов были новые tool results, поэтому это **не** точные размеры prompt ошибочных запросов. Сообщений/ledger с compaction в этих сессиях нет.

Сохранённый provider `custom_qwen27b-3_8___7862b695.json` содержит `X-Local-AI-Managed-Qwen: qwen35-v1`, но не `X-Local-AI-Managed-GGUF`. В прежнем исходном коде именно второй маркер включал managed context lookup и decorator роли. Поэтому считать новую дочернюю политику применённой в том запуске нельзя. Исторический дочерний effective limit не сохранён. Общий лимит/fallback вместо 28672 согласуется с отсутствием proactive compaction: даже 59K ниже стандартного порога 80% от 114688 или 128000.

Runtime override выбранного профиля сохранён как context=114688, cacheK/cacheV=q8_0. В серверном логе этого профиля есть startup `n_slots=4, n_ctx_slot=114688, kv_unified=true`. Это общий unified пул, не четыре независимых пула по 114688.

## Что означает точная ошибка

В vendored llama.cpp `5047748`, `runtime/integrated-llama/source/tools/server/server-context.cpp::decode`, строка `Context size has been exceeded.` создаётся при `n_batch == 1 && ret == 1` после `llama_process`. Это отказ выделения KV, а не предварительная проверка длины отдельного prompt. Ветка отправляет ошибку всем processing slots, вызывает `release()` и `prompt_clear()`, затем бросает исключение. Ошибка одного decode поэтому способна одновременно оборвать несколько запросов; сессия, выполняющая инструмент/ожидающая запрос, может продолжить работу.

Это установленная семантика строки в поставляемой версии. Без корреляции request/session/slot нельзя восстановить точную физическую занятость пула и идентификаторы очищенных слотов именно в том запуске. Нельзя суммировать session usage и объявлять сумму физическим KV. Точный HTTP-статус, размеры ошибочных prompts, число повторов и release каждого запроса не сохранились в достаточном виде. CLI log `20261111_211737.log` фиксирует provider ServerError, но span указывает родительскую сессию, что дополнительно мешает корреляции.

В OpenAI SSE parser любое `error` раньше превращалось в `ProviderError::ServerError`. Затем `MessageErrorKind::from` отображал это в Other, а subagent runner возвращал только имя enum. Штатный reactive compaction запускается для ContextLengthExceeded, поэтому не распознавал этот случай.

## Исправления

- Legacy managed Qwen marker включает те же свежие capabilities и роль, что новый marker, без переписывания пользовательской конфигурации. Нулевой дочерний лимит отклоняется явно.
- Structured SSE/HTTP context errors классифицируются как ContextLengthExceeded. Allocator message сохраняется с уточнением `KV pool capacity exceeded`; родитель различает `kv_capacity_exceeded` и `context_exceeded`, сохраняя исходную причину.
- Используется существующий `CompactionOperation` → `context_mgmt::compact_messages` → `goose_context_management::summarize`. Proactive threshold получает дочерний effective limit. Суммаризация выполняется через тот же provider внутри task-local дочерней роли и проходит gateway/scheduler как отдельный запрос. Lease относится к HTTP-запросу, а не всему агентному циклу.
- Существующие пять вариантов удаления tool responses и лимит reactive compactions сохранены. Добавлена остановка с понятной ошибкой, если результат автоматического compaction не уменьшился ниже effective threshold. История архивируется существующими visibility flags; assignment и дальнейший final_output используют прежнюю инфраструктуру.
- Состояния waiting/running/compacting/completed/failed/cancelled сохраняются в session extension_data и публикуются через стандартный ACP session_info_update. Истории не дублируются. При отсутствии исторического terminal event показывается saved history/unknown.
- Sidebar показывает вложенные дочерние сессии. Их существующий read-only viewer обновляется по событиям, включая отложенное обновление после текущей загрузки. Context Xray переключает настоящие отчёты сессий и показывает last-reported usage, статусы и время compaction. История/usage не выдаются за физический KV/VRAM.
- ACP load для дочерней истории выполняет только replay: не меняет cwd, provider, MCP extensions и не возобновляет выполнение. Ожидание admission отображается по событиям scheduler через существующий Electron IPC. Активный статус от предыдущего backend-процесса после перезапуска становится unknown, а не вымышленным running.
- Ошибка admission возвращает числовые effectiveLimit/promptTokens и понятное сообщение, а не один код. Дополнительные детали разрешены только для собственного типизированного budget error; произвольные transport errors не копируются в новые логи.
- Новый append-only файл `gguf-inference-YYYY-MM-DD.jsonl` пишет session/request ID, admission, slot, reservation, prompt count, HTTP status, first_output/output_finished, errors и release. Ни prompt/response text, ни tool arguments, ни ключи туда не записываются. `first_output` — получение реального SSE output, не измерение GPU occupancy. Существующие исторические логи не перезаписываются.

## Реальная проверка и границы доказательств

Проверены `runtime/llama/llama-server --version` (commit 5047748) и реальные CLI flags через `--help`. Процессов `llama-server` и `goose` на момент проверки нет. Тяжёлая модель не запускалась; пользовательская GPU-сессия не перезапускалась. Полное чтение книги тремя агентами на GPU остаётся непроверенным.

Выполняемые тесты разделяют слои: настоящий Goose delegate/compaction с mock inference, gateway с синтетическим серверным процессом и UI/ACP события. Они не подменяют GPU-проверку. Для применения исходных изменений нужна пересборка Desktop/backend; изменения в рабочем дереве сами по себе не обновляют уже собранный старый app artifact.

## Выполненные проверки

- Gateway, scheduler, очередь, runtime context/diagnostics и SSE observation: 62 теста прошли. Дополнительный вариант SSE `object:error` прошёл в UI/ACP наборе ниже.
- UI/ACP, переключение context report, sidebar, event refresh, ожидание scheduler, cleanup подписок: 53 теста прошли.
- Штатный compaction: 19 тестов; subagent regressions: 23; настоящие delegate/final_output трёх дочерних сессий: 1; остановка родителя с сохранением cancelled: 1. Эти наборы частично пересекаются.
- ACP load: 7 тестов, включая read-only child replay без изменения cwd/provider/extensions/history.
- OpenAI/Responses formats: 203 теста; managed provider capabilities и legacy marker: 4 теста.
- TypeScript typecheck, targeted ESLint, Rust clippy для goose/goose-providers/goose-provider-types с `-D warnings`, Rust fmt, Prettier выбранных файлов, `git diff --check`, i18n extraction check/compile и ru validation прошли.
- Общий locale validator остаётся красным: по 256 ранее отсутствовавших ключей `gguf.*` в других локалях. Сравнение с HEAD для de/es подтвердило отсутствие новых пропусков; ru имеет 0 пропусков. Новые monitor keys добавлены во все локали, ru переведены.

Наличие legacy marker и ветка исходников устанавливают дефекты совместимости и классификации. Они не доказывают, что исторически запущенный packaged artifact содержал именно текущую версию gateway/scheduler: бинарник Desktop в ходе работы не пересобирался и не подменялся.
