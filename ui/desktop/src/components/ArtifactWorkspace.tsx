// Modified for AURVETRA: report actionable file selection errors.
// Modified for AURVETRA: carry open documents from a new-chat draft into its session.
import type { ActiveDocument } from './artifactContext';
import { useLayoutEffect, type RefObject } from 'react';
import { memo, useCallback, useState, useEffect, useRef, useMemo, useImperativeHandle } from 'react';
import {
  PanelLeftClose,
  Expand,
  Shrink,
  FolderOpen,
  X,
  Save,
  FileText,
  Code2,
  BookOpen,
} from 'lucide-react';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';
import Papa from 'papaparse';
import type { Artifact, ArtifactFolderOffer } from '../artifactFiles';
import { ArtifactSourceEditor, canFormatArtifact, formatArtifact } from './ArtifactSourceEditor';
import { getToolRequests, type Message } from '../types/message';
import { useIntl } from '../i18n';
import './artifacts.css';

type Tab = Artifact & { draft: string; preview: boolean; conflict?: boolean; busy?: boolean };

export type ArtifactDraft = {
  scope: string;
  root: string;
  tabs: Tab[];
  active: string;
  excluded: Set<string>;
  width: number;
  visible: boolean;
  full: boolean;
};

// Keep the handoff in memory. Document contents and file grants must not go in
// router history or persistent browser storage.
export const pendingArtifactDrafts = new Map<string, ArtifactDraft>();

export function staticHtml(text: string) {
  const template = document.createElement('template');
  template.innerHTML = text;
  for (const node of template.content.querySelectorAll('*')) {
    if (
      node.namespaceURI !== 'http://www.w3.org/1999/xhtml' ||
      /^(script|noscript|base|meta|link|object|embed|iframe|frame|template|form|portal|video|audio|source)$/i.test(
        node.tagName
      )
    ) {
      node.remove();
      continue;
    }
    for (const attr of Array.from(node.attributes))
      if (
        !/^(class|id|style|title|alt|colspan|rowspan|width|height|dir|lang)$/i.test(attr.name) &&
        !(
          node.tagName === 'IMG' &&
          attr.name === 'src' &&
          /^data:image\/(png|jpeg|webp|gif);base64,/i.test(attr.value)
        )
      )
        node.removeAttribute(attr.name);
  }
  return (
    "<!doctype html><meta charset=utf-8><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'\"><style>body{margin:5%;overflow-wrap:anywhere}img{max-width:100%}</style>" +
    template.innerHTML
  );
}
const ignoreSourceChanges = () => {};

const Preview = memo(function Preview({ tab }: { tab: Tab }) {
  const { ext, draft, image, name } = tab;
  const ru = useIntl().locale.startsWith('ru');
  if (image || ext === 'svg')
    return (
      <img
        alt={name}
        src={image ? draft : 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(draft)}
      />
    );
  if (/^html?$/.test(ext))
    return (
      <iframe sandbox="" title={name} referrerPolicy="no-referrer" srcDoc={staticHtml(draft)} />
    );
  if (/^md|^markdown$/.test(ext) && draft.length < 250000)
    return (
      <article>
        <Markdown
          remarkPlugins={[gfm]}
          components={{
            img: ({ alt }) => <em>{alt}</em>,
            a: ({ children }) => <span>{children}</span>,
          }}
        >
          {draft}
        </Markdown>
      </article>
    );
  if (ext === 'csv' || ext === 'tsv') {
    const limit = 200;
    const columns = 32;
    const parsed = Papa.parse<string[]>(draft, {
      delimiter: ext === 'tsv' ? '\t' : ',',
      preview: limit + 1,
      skipEmptyLines: true,
    });
    if (!parsed.errors.length && parsed.data.length) {
      const clipped =
        parsed.meta.truncated ||
        parsed.data.length > limit ||
        parsed.data.some((row) => row.length > columns);
      return (
        <div className="aw-data-preview">
          {clipped && (
            <small>{ru ? 'Первые 200 строк и 32 столбца' : 'First 200 rows and 32 columns'}</small>
          )}
          <table aria-label={name}>
            <tbody>
              {parsed.data.slice(0, limit).map((row, index) => (
                <tr key={index}>
                  <th scope="row">{index + 1}</th>
                  {row.slice(0, columns).map((cell, column) => (
                    <td key={column}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
  }
  return (
    <ArtifactSourceEditor
      name={name}
      ext={ext}
      value={draft}
      readOnly
      onChange={ignoreSourceChanges}
      onSave={ignoreSourceChanges}
    />
  );
});
function suggestions(messages: Message[]) {
  const paths = new Set<string>();
  for (const msg of messages.slice(-80).reverse())
    for (const { toolCall } of getToolRequests(msg)) {
      const call = toolCall.value as
        { name?: string; arguments?: Record<string, unknown> } | undefined;
      const args = call?.arguments;
      if (
        !args ||
        !/write|edit|create|save|replace|append|patch/i.test(
          String(call?.name) + ' ' + String(args.command)
        )
      )
        continue;
      const file = args.path ?? args.file_path ?? args.filename;
      if (typeof file === 'string' && file.length < 1024 && /\.[a-z0-9]{1,8}$/i.test(file))
        paths.add(file);
    }
  return [...paths].slice(0, 8);
}
export function artifactError(error: unknown, root: string, ru: boolean) {
  const t = (en: string, rus: string) => (ru ? rus : en);
  // Electron prefixes errors returned by the main process with the IPC channel.
  const message = error instanceof Error ? error.message : String(error);
  const code = message.split('Error: ').at(-1)?.trim();
  const formats = t(
    'Supported formats: UTF-8 text or code (TXT, MD, HTML, CSS, JS/TS, JSON, SVG, CSV/TSV, XML, YAML, TOML, LOG) up to 2 MB, and images (PNG, JPEG, GIF, WebP, AVIF) up to 16 MB.',
    'Поддерживаются текст UTF-8 и исходный код до 2 МБ (TXT, MD, HTML, CSS, JS/TS, JSON, SVG, CSV/TSV, XML, YAML, TOML, LOG), а также изображения до 16 МБ (PNG, JPEG, GIF, WebP, AVIF).'
  );
  switch (code) {
    case 'OUTSIDE_PROJECT':
      return t(
        `This file is outside the current project folder (${root}). Use the folder button next to the chat input to select the folder containing the file, then open it again.`,
        `Файл находится за пределами текущей папки проекта (${root}). Нажмите кнопку с папкой у поля ввода, выберите папку с файлом и откройте его снова.`
      );
    case 'UNSAFE_PATH':
    case 'UNSAFE_FILE':
      return t(
        'Choose an ordinary project file. Hidden files and paths with links are unavailable.',
        'Выберите обычный файл проекта. Скрытые файлы и пути со ссылками недоступны.'
      );
    case 'UNSUPPORTED':
      return (
        t('This file format is unsupported. ', 'Этот формат файла не поддерживается. ') + formats
      );
    case 'TOO_LARGE':
      return t('The file exceeds the size limit. ', 'Файл превышает допустимый размер. ') + formats;
    case 'BINARY':
    case 'INVALID_TEXT':
      return t(
        'The document must be UTF-8 text up to 2 MB.',
        'Нужен текст в кодировке UTF-8 размером до 2 МБ.'
      );
    case 'TAB_LIMIT':
      return t(
        'Close a document before opening another one.',
        'Закройте один из документов перед открытием нового.'
      );
    default:
      return t(
        'Could not access the file. Check that it is still in the project folder and try again.',
        'Не удалось получить доступ к файлу. Проверьте, что он находится в папке проекта, и повторите попытку.'
      );
  }
}

type Props = {
  root: string;
  session: string;
  messages: Message[];
  visible: boolean;
  full: boolean;
  selection: RefObject<ActiveDocument | null>;
  initialDraft?: ArtifactDraft;
  handoffRef?: RefObject<(() => ArtifactDraft | undefined) | null>;
  requestedArtifact?: { path?: string; ticket?: string };
  onSwitchFolder?: (offer: ArtifactFolderOffer) => Promise<void>;
  onFull: () => void;
  onClose: () => void;
};
export default function ArtifactWorkspace({
  root,
  session,
  messages,
  visible,
  full,
  selection,
  initialDraft,
  handoffRef,
  requestedArtifact,
  onSwitchFolder,
  onFull,
  onClose,
}: Props) {
  const ru = useIntl().locale.startsWith('ru');
  const t = (en: string, rus: string) => (ru ? rus : en);
  const [tabs, setTabs] = useState<Tab[]>(() => initialDraft?.tabs ?? []);
  const [active, select] = useState(initialDraft?.active ?? '');
  const [error, report] = useState('');
  const [offer, offerFolder] = useState<ArtifactFolderOffer>();
  const [switching, setSwitching] = useState(false);
  const [formatting, setFormatting] = useState(false);
  const [width, resize] = useState(initialDraft?.width ?? 65);
  const [excluded, exclude] = useState(() => initialDraft?.excluded ?? new Set<string>());
  const [menu, setMenu] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const [openIds] = useState(() => new Set(initialDraft?.tabs.map((tab) => tab.id)));
  const mounted = useRef(false);
  const transferred = useRef(false);
  useImperativeHandle(
    handoffRef,
    () => () => {
      if (!visible && !tabs.length) return;
      transferred.current = true;
      return {
        scope: session,
        root,
        tabs: tabs.map((tab) => (tab.busy ? { ...tab, busy: false } : tab)),
        active,
        excluded,
        width,
        visible,
        full,
      };
    },
    [session, root, tabs, active, excluded, width, visible, full]
  );
  const dirty = tabs.some((tab) => tab.draft !== tab.text);
  useEffect(() => {
    if (!dirty) return;
    const preventLoss = (event: Event) => event.preventDefault();
    window.addEventListener('beforeunload', preventLoss);
    return () => window.removeEventListener('beforeunload', preventLoss);
  }, [dirty]);
  const current = tabs.find((x) => x.id === active) ?? tabs[0];
  const shared = !!current && !current.image && !excluded.has(current.id);
  useLayoutEffect(() => {
    selection.current =
      visible && shared && current
        ? {
            name: current.name,
            draft: current.draft,
            unsaved: current.draft !== current.text,
            conflict: !!current.conflict,
          }
        : null;
    return () => {
      selection.current = null;
    };
  }, [selection, visible, current, shared]);
  const files = useMemo(() => (visible ? suggestions(messages) : []), [visible, messages]);
  const bridge = useMemo(() => ({ root, session }), [root, session]);
  const patch = (id: string, change: Partial<Tab>) =>
    setTabs((all) => all.map((x) => (x.id === id ? { ...x, ...change } : x)));
  const failure = useCallback(
    (error: unknown) => report(artifactError(error, root, ru)),
    [root, ru]
  );
  useEffect(() => {
    mounted.current = true;
    let live = true;
    const refresh = async (id: string) => {
      if (!openIds.has(id)) return;
      try {
        const doc = await window.electron.artifact({ ...bridge, op: 'read', id });
        if (live && doc && 'id' in doc)
          setTabs((all) =>
            all.map((x) =>
              x.id !== id || doc.version === x.version
                ? x
                : x.text !== x.draft || x.busy
                  ? { ...x, conflict: true }
                  : { ...x, ...doc, draft: doc.text, conflict: false }
            )
          );
      } catch {
        if (live) patch(id, { conflict: true });
      }
    };
    const off = window.electron.onArtifactChange?.(refresh);
    // Reconcile changes that arrived while the draft and session were switching.
    for (const id of openIds) void refresh(id);
    return () => {
      mounted.current = false;
      live = false;
      off?.();
      queueMicrotask(() => {
        if (mounted.current || transferred.current) return;
        for (const id of openIds) void window.electron.artifact({ ...bridge, op: 'close', id });
        openIds.clear();
      });
    };
  }, [bridge, openIds]);
  const open = useCallback(
    async (hint?: string, ticket?: string) => {
      try {
        report('');
        setMenu(false);
        offerFolder(undefined);
        const doc = await window.electron.artifact(
          ticket ? { ...bridge, op: 'openPicked', ticket } : { ...bridge, op: 'open', hint }
        );
        if (!doc) return;
        if ('ticket' in doc) {
          if (mounted.current) offerFolder(doc);
          return;
        }
        if (!mounted.current) {
          void window.electron.artifact({ ...bridge, op: 'close', id: doc.id });
          return;
        }
        openIds.add(doc.id);
        setTabs((all) =>
          all.some((x) => x.id === doc.id)
            ? all
            : [...all, { ...doc, draft: doc.text, preview: true }]
        );
        select(doc.id);
      } catch (e) {
        failure(e);
      }
    },
    [bridge, failure, openIds]
  );
  const openedRequest = useRef<typeof requestedArtifact>(undefined);
  useEffect(() => {
    if (!visible || !requestedArtifact || openedRequest.current === requestedArtifact) return;
    openedRequest.current = requestedArtifact;
    void open(requestedArtifact.path, requestedArtifact.ticket);
  }, [open, requestedArtifact, visible]);
  async function update(tab: Tab, save: boolean) {
    const { id, version, draft } = tab;
    if (
      !save &&
      draft !== tab.text &&
      !window.confirm(t('Discard edits and reload?', 'Отменить свои изменения и перечитать файл?'))
    )
      return;
    report('');
    patch(id, { busy: true });
    try {
      const doc = await window.electron.artifact(
        save ? { ...bridge, op: 'save', id, version, text: draft } : { ...bridge, op: 'read', id }
      );
      if (doc && 'id' in doc) patch(id, { ...doc, draft: doc.text, conflict: false });
    } catch (e) {
      if (String(e).includes('CONFLICT')) patch(id, { conflict: true });
      else failure(e);
    } finally {
      patch(id, { busy: false });
    }
  }
  async function switchFolder() {
    if (!offer || !onSwitchFolder || switching) return;
    if (
      dirty &&
      !window.confirm(
        t(
          'Changing folders will close the open documents and discard their unsaved edits. Continue?',
          'При смене папки открытые документы закроются, а несохранённые правки будут потеряны. Продолжить?'
        )
      )
    )
      return;
    setSwitching(true);
    report('');
    try {
      await onSwitchFolder(offer);
    } catch {
      report(t('Could not change the project folder.', 'Не удалось переключить папку проекта.'));
    } finally {
      setSwitching(false);
    }
  }
  async function formatSource(tab: Tab) {
    setFormatting(true);
    report('');
    try {
      const formatted = await formatArtifact(tab.ext, tab.draft);
      setTabs((all) =>
        all.map((item) =>
          item.id === tab.id && item.draft === tab.draft ? { ...item, draft: formatted } : item
        )
      );
    } catch {
      report(
        t(
          'Could not format the source. Check its syntax.',
          'Не удалось отформатировать исходник. Проверьте синтаксис.'
        )
      );
    } finally {
      setFormatting(false);
    }
  }

  function close(tab: Tab) {
    if (
      tab.busy ||
      (tab.draft !== tab.text &&
        !window.confirm(t('Discard unsaved edits?', 'Закрыть без сохранения?')))
    )
      return;
    openIds.delete(tab.id);
    setTabs((all) => all.filter((x) => x.id !== tab.id));
    void window.electron.artifact({ ...bridge, op: 'close', id: tab.id });
  }
  return (
    <section
      className="artifacts no-drag"
      hidden={!visible}
      ref={panel}
      style={{ width: full ? '100%' : 'clamp(310px,' + width + '%,100% - 355px)' }}
      data-full={full}
    >
      <header>
        {current && (
          <strong className="aw-caption">
            <FileText />
            <span>{current.name.split(/[\\/]/).pop()}</span>
            {current.image && (
              <button onClick={() => close(current)}>
                <X />
              </button>
            )}
          </strong>
        )}
        <button onClick={() => open()}>
          <FolderOpen />
          {t('Open', 'Открыть')}
        </button>
        {files.length > 0 && (
          <button onClick={() => setMenu(!menu)} aria-pressed={menu}>
            {t('From agent', 'От агента')} · {files.length}
          </button>
        )}
        <div className="flex-1" />
        <button title={t('Expand / restore', 'Развернуть / восстановить')} onClick={onFull}>
          {full ? <Shrink /> : <Expand />}
        </button>
        <button title={t('Back to chat', 'К чату')} onClick={onClose}>
          <PanelLeftClose />
        </button>
      </header>
      {menu && (
        <nav>
          {files.map((file) => (
            <button key={file} onClick={() => open(file)}>
              {file}
            </button>
          ))}
        </nav>
      )}
      {offer && (
        <div className="aw-folder-offer">
          <div role="status">
            {t(
              'The selected file is in a different folder',
              'Выбранный файл находится в другой папке'
            )}
            <div className="break-all">
              {offer.folder} · {offer.fileName}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button disabled={!onSwitchFolder || switching} onClick={() => void switchFolder()}>
              <FolderOpen />
              {t(
                'Switch to this folder and open the file',
                'Переключиться в эту папку и открыть файл'
              )}
            </button>
            <button disabled={switching} onClick={() => offerFolder(undefined)}>
              {t('Cancel', 'Отмена')}
            </button>
          </div>
          {!onSwitchFolder && (
            <small>
              {t(
                'Folder changes are available when the chat is idle.',
                'Папку можно сменить после завершения работы агента.'
              )}
            </small>
          )}
        </div>
      )}
      {error && (
        <button role="alert" onClick={() => report('')}>
          {error} ×
        </button>
      )}
      {!current ? (
        <article>
          <small>AURVETRA / {t('WORKSPACE', 'МАСТЕРСКАЯ')}</small>
          <h1>{t('Project files', 'Файлы проекта')}</h1>
          <p>
            {t(
              'Open a document, image or source file to work alongside the agent.',
              'Откройте документ, изображение или исходный код для совместной работы с агентом.'
            )}
          </p>
          <dl className="aw-formats">
            <dt>{t('Text and data · up to 2 MB', 'Текст и данные · до 2 МБ')}</dt>
            <dd>TXT, LOG, MD, MARKDOWN, JSON, JSONL, CSV, TSV, XML, YAML, YML, TOML</dd>
            <dt>{t('Web and source code · up to 2 MB', 'Веб и исходники · до 2 МБ')}</dt>
            <dd>
              HTML, HTM, CSS, LESS, SCSS, JS, JSX, TS, TSX, MJS, CJS, MTS, CTS, MJSX, CJSX, MTSX,
              CTSX, VUE, SVELTE, SVG, RS, PY, RB, PHP, JAVA, KT, SH, GO, SWIFT, C, CPP, H, HPP, SQL,
              TEX
            </dd>
            <dt>{t('Images · up to 16 MB', 'Изображения · до 16 МБ')}</dt>
            <dd>PNG, JPG, JPEG, GIF, WebP, AVIF</dd>
          </dl>
          <p className="break-all" title={root}>
            {t('Current project folder', 'Текущая папка проекта')} · {root}
          </p>
          <button onClick={() => open()}>
            <FolderOpen />
            {t('Choose file', 'Выбрать файл')}
          </button>
          {files.map((file) => (
            <button key={file} onClick={() => open(file)}>
              {file}
            </button>
          ))}
        </article>
      ) : (
        <>
          {tabs.length > 1 && (
            <div className="aw-tabs">
              {tabs.map((x) => (
                <div key={x.id}>
                  <button title={x.name} aria-pressed={current === x} onClick={() => select(x.id)}>
                    {x.conflict ? '! ' : x.draft !== x.text ? '● ' : ''}
                    {x.name.split(/[\\/]/).pop()}
                  </button>
                  <button onClick={() => close(x)} title={t('Close', 'Закрыть')}>
                    <X />
                  </button>
                </div>
              ))}
            </div>
          )}
          {!current.image && (
            <header>
              {tabs.length === 1 && (
                <button onClick={() => close(current)} title={t('Close file', 'Закрыть файл')}>
                  <X />
                </button>
              )}
              <button
                aria-pressed={current.preview}
                onClick={() => patch(current.id, { preview: true })}
              >
                <BookOpen />
                {t('Preview', 'Просмотр')}
              </button>
              <button
                aria-pressed={!current.preview}
                onClick={() => patch(current.id, { preview: false })}
              >
                <Code2 />
                {t('Source', 'Исходник')}
              </button>
              {!current.preview && canFormatArtifact(current.ext) && (
                <button
                  disabled={current.busy || current.conflict || formatting || switching}
                  onClick={() => void formatSource(current)}
                >
                  {t('Format', 'Форматировать')}
                </button>
              )}
              <div className="flex-1" />
              <button
                disabled={
                  current.busy ||
                  current.conflict ||
                  formatting ||
                  switching ||
                  current.text === current.draft
                }
                onClick={() => update(current, true)}
              >
                <Save />
                {t('Save', 'Сохранить')}
              </button>
            </header>
          )}
          {current.conflict && (
            <div role="alert">
              {t('Changed or removed on disk.', 'Файл изменён или удалён на диске.')}{' '}
              {!current.image && (
                <button onClick={() => navigator.clipboard.writeText(current.draft)}>
                  {t('Copy draft', 'Копировать черновик')}
                </button>
              )}
              <button disabled={current.busy} onClick={() => update(current, false)}>
                {t('Reload', 'Перечитать')}
              </button>
            </div>
          )}
          <div className="aw-sheet" key={current.id}>
            {current.preview ? (
              <Preview tab={current} />
            ) : (
              <ArtifactSourceEditor
                name={current.name}
                ext={current.ext}
                value={current.draft}
                readOnly={!!current.busy || formatting || switching}
                onChange={(draft) => patch(current.id, { draft })}
                onSave={() => {
                  if (
                    !current.conflict &&
                    !current.busy &&
                    !formatting &&
                    !switching &&
                    current.draft !== current.text
                  )
                    void update(current, true);
                }}
              />
            )}
          </div>
          <footer>
            <span title={current.name}>
              {current.name} · {current.ext.toUpperCase()}
            </span>
            {!current.image && (
              <label
                title={t(
                  'Include the current text or a bounded excerpt with the next message, including unsaved edits.',
                  'С сообщением отправляется текст или фрагмент активной вкладки, включая несохранённые правки.'
                )}
              >
                <input
                  type="checkbox"
                  checked={shared}
                  onChange={() =>
                    exclude((previous) => {
                      const next = new Set(previous);
                      if (shared) next.add(current.id);
                      else next.delete(current.id);
                      return next;
                    })
                  }
                />
                {t('Send with message', 'В контексте чата')}
                {current.draft !== current.text ? ' · ' + t('draft', 'черновик') : ''}
              </label>
            )}
          </footer>
        </>
      )}
      {!full && (
        <div
          className="aw-resize"
          role="separator"
          aria-orientation="vertical"
          aria-label={t('Panel width', 'Ширина панели')}
          tabIndex={0}
          aria-valuenow={Math.round(width)}
          aria-valuemin={25}
          aria-valuemax={85}
          onDoubleClick={() => resize(65)}
          onKeyDown={(e) => {
            if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
              e.preventDefault();
              resize((w) => Math.max(25, Math.min(85, w + (e.key === 'ArrowLeft' ? -2 : 2))));
            }
          }}
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              const box = panel.current!.parentElement!.getBoundingClientRect();
              resize(
                Math.max(
                  25,
                  Math.min(
                    85,
                    (Math.max(310, Math.min(box.width - 355, e.clientX - box.left)) * 100) /
                      box.width
                  )
                )
              );
            }
          }}
        />
      )}
    </section>
  );
}
