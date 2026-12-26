import type { ActiveDocument } from './artifactContext';
import { useLayoutEffect, type RefObject } from 'react';
import { memo, useState, useEffect, useRef, useMemo } from 'react';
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
import type { Artifact } from '../artifactFiles';
import { getToolRequests, type Message } from '../types/message';
import { useIntl } from '../i18n';
import './artifacts.css';

type Tab = Artifact & { draft: string; preview: boolean; conflict?: boolean; busy?: boolean };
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
const Preview = memo(function Preview({ tab }: { tab: Tab }) {
  const { ext, draft, image, name } = tab;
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
  if (ext === 'json') {
    try {
      return <pre>{JSON.stringify(JSON.parse(draft), null, 2)}</pre>;
    } catch {
      /* Incomplete JSON remains readable. */
    }
  }
  return <pre>{draft}</pre>;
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
type Props = {
  root: string;
  session: string;
  messages: Message[];
  visible: boolean;
  full: boolean;
  selection: RefObject<ActiveDocument | null>;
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
  onFull,
  onClose,
}: Props) {
  const ru = useIntl().locale.startsWith('ru');
  const t = (en: string, rus: string) => (ru ? rus : en);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [active, select] = useState('');
  const [error, report] = useState('');
  const [width, resize] = useState(65);
  const [excluded, exclude] = useState(new Set<string>());
  const [menu, setMenu] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const ids = useRef(new Set<string>());
  const mounted = useRef(false);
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
  const failure = (e: unknown) =>
    report(
      t(
        'Choose a project file. UTF-8 up to 2 MiB: TXT, MD, HTML, CSS, JS/TS, JSON, SVG, CSV/TSV, XML, YAML, TOML, LOG or source code. Images up to 16 MiB: PNG, JPEG, GIF, WebP, AVIF.',
        'Выберите файл проекта. Текст UTF-8 до 2 МиБ — TXT, MD, HTML, CSS, JS/TS, JSON, SVG, CSV/TSV, XML, YAML, TOML, LOG или исходный код. Изображения до 16 МиБ — PNG, JPEG, GIF, WebP, AVIF.'
      ) +
        ' ' +
        String(e).split('Error: ').pop()
    );
  useEffect(() => {
    const openIds = ids.current;
    mounted.current = true;
    let live = true;
    const refresh = async (id: string) => {
      if (!openIds.has(id)) return;
      try {
        const doc = await window.electron.artifact({ ...bridge, op: 'read', id });
        if (live && doc)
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
    return () => {
      mounted.current = false;
      live = false;
      off?.();
      for (const id of openIds) void window.electron.artifact({ ...bridge, op: 'close', id });
      openIds.clear();
    };
  }, [bridge]);
  async function open(hint?: string) {
    try {
      report('');
      setMenu(false);
      const doc = await window.electron.artifact({ ...bridge, op: 'open', hint });
      if (!doc) return;
      if (!mounted.current) {
        void window.electron.artifact({ ...bridge, op: 'close', id: doc.id });
        return;
      }
      ids.current.add(doc.id);
      setTabs((all) =>
        all.some((x) => x.id === doc.id)
          ? all
          : [...all, { ...doc, draft: doc.text, preview: true }]
      );
      select(doc.id);
    } catch (e) {
      failure(e);
    }
  }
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
      if (doc) patch(id, { ...doc, draft: doc.text, conflict: false });
    } catch (e) {
      if (String(e).includes('CONFLICT')) patch(id, { conflict: true });
      else failure(e);
    } finally {
      patch(id, { busy: false });
    }
  }
  function close(tab: Tab) {
    if (
      tab.busy ||
      (tab.draft !== tab.text &&
        !window.confirm(t('Discard unsaved edits?', 'Закрыть без сохранения?')))
    )
      return;
    ids.current.delete(tab.id);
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
      {error && (
        <button role="alert" onClick={() => report('')}>
          {error} ×
        </button>
      )}
      {!current ? (
        <article>
          <small>ATRIA / {t('WORKSPACE', 'МАСТЕРСКАЯ')}</small>
          <h1>{t('Project files', 'Файлы проекта')}</h1>
          <p>
            {t(
              'Open a document, image or source file to work alongside the agent.',
              'Откройте документ, изображение или исходный код для совместной работы с агентом.'
            )}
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
              <div className="flex-1" />
              <button
                disabled={current.busy || current.conflict || current.text === current.draft}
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
              <textarea
                aria-label={current.name}
                spellCheck={false}
                readOnly={current.busy}
                value={current.draft}
                onChange={(e) => patch(current.id, { draft: e.target.value })}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
                    e.preventDefault();
                    if (!current.conflict && !current.busy && current.draft !== current.text)
                      void update(current, true);
                  }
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
