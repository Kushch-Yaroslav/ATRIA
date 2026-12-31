// AURVETRA: localized presentation for bundled extensions and skills.
const extensions: Record<string, [string, string, string, string]> = {
  developer: [
    'Developer',
    'Инструменты разработки',
    'Read, write, edit and search project files, and run shell commands.',
    'Чтение, запись, правка и поиск файлов проекта, а также выполнение команд оболочки.',
  ],
  computercontroller: [
    'Computer Controller',
    'Управление компьютером',
    'Interact with the desktop and other applications.',
    'Взаимодействие с рабочим столом и приложениями.',
  ],
  autovisualiser: [
    'Auto Visualiser',
    'Визуализация данных',
    'Create charts and visualizations from data.',
    'Построение диаграмм и визуализация данных.',
  ],
  memory: [
    'Memory',
    'Память',
    'Save and recall notes across conversations.',
    'Сохранение и извлечение заметок между чатами.',
  ],
  knowledge: [
    'Knowledge Graphs',
    'Графы знаний',
    'Store and retrieve related project knowledge.',
    'Хранение и поиск связанных сведений о проекте.',
  ],
  tutorial: [
    'Tutorial',
    'Обучение',
    'Examples to help you learn the assistant’s tools.',
    'Примеры использования инструментов ассистента.',
  ],
  analyze: [
    'Analyze',
    'Анализ кода',
    'Inspect directories, source files and symbols with Tree-sitter.',
    'Обзор каталогов, исходников и символов с помощью Tree-sitter.',
  ],
  todo: [
    'To-do List',
    'Список задач',
    'Keep a task list for the current chat.',
    'Ведение списка задач текущего чата.',
  ],
  apps: [
    'Apps',
    'Приложения',
    'Create and manage interactive workspace apps.',
    'Создание и управление интерактивными приложениями.',
  ],
  chatrecall: [
    'Chat Recall',
    'Поиск по чатам',
    'Find information in earlier conversations.',
    'Поиск сведений в предыдущих чатах.',
  ],
  extensionmanager: [
    'Extension Manager',
    'Управление расширениями',
    'Manage the extensions available to the agent.',
    'Управление расширениями, доступными агенту.',
  ],
  scheduler: [
    'Scheduler',
    'Планировщик',
    'Run recipes on a schedule.',
    'Запуск сценариев по расписанию.',
  ],
  summon: [
    'Subagents',
    'Субагенты',
    'Delegate tasks to subagents.',
    'Делегирование задач субагентам.',
  ],
  summarize: [
    'Summarize',
    'Сводка',
    'Summarize long text and tool outputs.',
    'Создание сводок длинных текстов и результатов инструментов.',
  ],
  codeexecution: [
    'Code Mode',
    'Режим кода',
    'Combine tool calls in a JavaScript program.',
    'Объединение вызовов инструментов в программе на JavaScript.',
  ],
  tom: [
    'Top of Mind',
    'Приоритетные заметки',
    'Keep selected notes available in the agent’s context.',
    'Хранение выбранных заметок в контексте агента.',
  ],
  skills: [
    'Skills',
    'Навыки',
    'Find and load instructions from installed skills.',
    'Поиск и загрузка инструкций из установленных навыков.',
  ],
  localaibrowser: [
    'Live Browser',
    'Интерактивный браузер',
    'Inspect and interact with the page open in AURVETRA.',
    'Просмотр и управление страницей, открытой в AURVETRA.',
  ],
};

const skills: Record<string, [string, string]> = {
  'goose-doc-guide': [
    'Справка по AURVETRA',
    'Сверка документации по сценариям, расширениям, сессиям, провайдерам и настройкам.',
  ],
  'runtime-doc-guide': [
    'Справка по AURVETRA',
    'Сверка документации по сценариям, расширениям, сессиям, провайдерам и настройкам.',
  ],
  'web-search': [
    'Веб-поиск',
    'Поиск сведений в интернете доступными инструментами и проверка источников.',
  ],
};

export function extensionLabels(name: string, locale: string, type: string) {
  const id =
    name === 'local-ai-live-browser' ? 'localaibrowser' : name.toLowerCase().replace(/[ _-]/g, '');
  if (type !== 'platform' && type !== 'builtin' && id !== 'localaibrowser') return undefined;
  const entry = extensions[id];
  // Preserve the established English product names and descriptions where supplied.
  if (!entry || !locale.startsWith('ru')) return undefined;
  return { title: entry[1], description: entry[3] };
}

export function skillLabels(name: string, description: string, builtin: boolean, locale: string) {
  const entry = builtin && locale.startsWith('ru') ? skills[name] : undefined;
  const title =
    builtin && (name === 'goose-doc-guide' || name === 'runtime-doc-guide')
      ? 'AURVETRA Documentation Guide'
      : name;
  return { title: entry?.[0] ?? title, description: entry?.[1] ?? description };
}
