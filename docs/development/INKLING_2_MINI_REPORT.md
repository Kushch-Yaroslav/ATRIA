# Inkling 2 Mini — отчет о настройке

Дата: 30 ноября 2026 г.

## Что исправлено

- Обновлен встроенный `llama.cpp` до snapshot b12613 (`362ac929`); добавлена поддержка архитектуры `inkling2_loop` и исправлена обработка loop cache.
- Исправлена обработка мультимодального `mmproj` и современных записей аллокатора `mtmd`, которые использует поиск контекста.
- Добавлено определение thinking-переключателя и `effort_map` из chat template. В UI доступны Thinking On/Off и Effort `Minimal`, `Low`, `Medium`, `High`, `XHigh`, `Max`; состояние `none` соответствует Thinking Off.
- Linux-сборка установлена как `0.4.0~alpha.1` в `/opt/local-ai-desktop`.

## Профиль Inkling 2 Mini

| Параметр | Значение |
| --- | --- |
| GGUF | `/media/yaroslav/01D9B3596C5596B0/LINUX-LLM/Inkling 2 Mini/Inkling-2-Mini-Q4_K_M.gguf` |
| Vision projector | `/media/yaroslav/01D9B3596C5596B0/LINUX-LLM/Inkling 2 Mini/mmproj-Inkling-2-Mini-F16.gguf` |
| GPU offload | `999` слоев (все доступные) |
| Vision | Включен |
| Flash Attention | Включен |
| Speculative decoding | Выключен |
| Рекомендация авто-поиска | KV cache FP16, контекст `32768` токенов |

Метаданные модели сообщают архитектурный предел `1,048,576` токенов; это не означает, что такой контекст помещается в VRAM. На RTX 3090 авто-поиск проверил 18 конфигураций; шесть прошли старт, health-check и inference. KV cache Q8_0 прошел проверку на `36864` токенах, но не выбран автоматически: выигрыш над FP16 составил `4096`, тогда как правило авто-выбора требует не менее `8192`.

Отдельно в интерфейсе был замечен запущенный профиль с контекстом `50000`, KV K/V `q8_0`, Flash Attention и полным GPU offload. Это ручной профиль, а не результат автоматического поиска.

## Сборка и очистка

Сборка и проверка runtime прошли на NVIDIA GeForce RTX 3090, CUDA architecture 86. Установленная сборка содержит тот же `app.asar`, что и актуальный Linux build. Предыдущая установка сохранена в `/media/yaroslav/01D9B3596C5596B0/Linux/Local-AI-Desktop/backups/local-ai-desktop-0.3.0-before-inkling-update-20261130.tar.gz`.

После очистки устаревших Cargo, Windows, llama.cpp и QA-сборок размер проекта сократился примерно с `28` до `7.2` ГБ. Сохранены исходники, актуальная Linux-сборка `ui/desktop/out/Local AI Desktop-linux-x64` и staged runtime `runtime/llama`. Активные процессы приложения и модели при очистке не останавливались.

Подробная сводка GPU-проверки: [`integrated-llama-host-validation.json`](./integrated-llama-host-validation.json); opt-in тест: [`ggufInklingDiscovery.gpu.integration.test.ts`](../../ui/desktop/src/ggufInklingDiscovery.gpu.integration.test.ts).
