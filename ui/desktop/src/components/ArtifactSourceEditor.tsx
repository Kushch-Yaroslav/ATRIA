// AURVETRA: a local editor for project source files.
import { useEffect, useRef } from 'react';
import { basicSetup } from 'codemirror';
import { Annotation, Compartment, EditorState, Transaction } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import {
  HighlightStyle,
  LanguageDescription,
  StreamLanguage,
  syntaxHighlighting,
} from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { tags } from '@lezer/highlight';

const syncFromFile = Annotation.define<boolean>();
const theme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--aurvetra-paper)',
    color: 'var(--color-text-primary)',
  },
  '.cm-scroller': { fontFamily: 'ui-monospace, monospace', fontSize: '13px', lineHeight: '1.65' },
  '.cm-content': { padding: '10px 0', caretColor: 'var(--color-text-primary)' },
  '.cm-gutters': {
    backgroundColor: 'var(--aurvetra-wash)',
    color: 'var(--color-text-secondary)',
    borderRight: '1px solid var(--aurvetra-line)',
  },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--aurvetra-tint)' },
  '.cm-line': { paddingInline: '12px' },
});
const highlights = syntaxHighlighting(
  HighlightStyle.define([
    {
      tag: [tags.keyword, tags.modifier, tags.tagName, tags.heading],
      color: 'var(--aw-code-keyword)',
    },
    { tag: [tags.string, tags.regexp, tags.inserted], color: 'var(--aw-code-string)' },
    { tag: [tags.number, tags.bool, tags.atom], color: 'var(--aw-code-value)' },
    { tag: [tags.attributeName, tags.propertyName, tags.typeName], color: 'var(--aw-code-field)' },
    { tag: [tags.comment, tags.meta], color: 'var(--color-text-secondary)', fontStyle: 'italic' },
    { tag: tags.strong, fontWeight: 'bold' },
    { tag: tags.emphasis, fontStyle: 'italic' },
  ])
);

export function artifactLanguage(ext: string) {
  const canonical =
    ext === 'jsonl' ? 'json' : ext === 'svelte' ? 'html' : ext.replace(/^[cm]([jt]sx)$/, '$1');
  return LanguageDescription.matchFilename(languages, `source.${canonical}`);
}
function structuredText(ext: string) {
  return StreamLanguage.define({
    token(stream) {
      if (ext === 'log') {
        if (stream.match(/^(?:\[)?(?:ERROR|FATAL|WARN)\b/)) return 'keyword';
        if (stream.match(/^(?:\[)?(?:INFO|DEBUG|TRACE)\b/)) return 'meta';
        if (stream.match(/^\d{4}-\d{2}-\d{2}(?:[ T][\d:.+-]+Z?)?/)) return 'number';
      } else {
        if (stream.eat(ext === 'tsv' ? '\t' : ',')) return 'punctuation';
        if (stream.match(/^"(?:[^"]|"")*"/)) return 'string';
        if (stream.match(/^-?\d+(?:\.\d+)?(?=[,\t]|$)/)) return 'number';
      }
      stream.next();
      return null;
    },
  });
}

const parsers: Record<string, string> = {
  htm: 'html',
  html: 'html',
  vue: 'vue',
  json: 'json-stringify',
  js: 'babel',
  jsx: 'babel',
  cjsx: 'babel',
  mjsx: 'babel',
  mjs: 'babel',
  cjs: 'babel',
  ts: 'typescript',
  tsx: 'typescript',
  ctsx: 'typescript',
  mtsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  css: 'css',
  less: 'less',
  scss: 'scss',
  md: 'markdown',
  markdown: 'markdown',
  yml: 'yaml',
  yaml: 'yaml',
};
export function canFormatArtifact(ext: string) {
  return Object.hasOwn(parsers, ext);
}

export async function formatArtifact(ext: string, text: string) {
  if (!canFormatArtifact(ext)) return text;
  const parser = parsers[ext];
  const { format } = await import('prettier/standalone');
  const plugins = await (['html', 'vue'].includes(parser)
    ? Promise.all([
        import('prettier/plugins/html'),
        import('prettier/plugins/postcss'),
        import('prettier/plugins/babel'),
        import('prettier/plugins/estree'),
        import('prettier/plugins/typescript'),
      ])
    : ['json-stringify', 'babel'].includes(parser)
      ? Promise.all([import('prettier/plugins/babel'), import('prettier/plugins/estree')])
      : parser === 'typescript'
        ? Promise.all([import('prettier/plugins/typescript'), import('prettier/plugins/estree')])
        : ['css', 'less', 'scss'].includes(parser)
          ? Promise.all([import('prettier/plugins/postcss')])
          : parser === 'markdown'
            ? Promise.all([import('prettier/plugins/markdown')])
            : Promise.all([import('prettier/plugins/yaml')]));
  return format(text, {
    parser,
    plugins: plugins.map((module) => module.default),
    endOfLine: 'auto',
    // Preserve spacing in mixed HTML text. Indent tags and format embedded code.
    htmlWhitespaceSensitivity: 'strict',
  });
}

export function ArtifactSourceEditor({
  name,
  ext,
  value,
  readOnly,
  onChange,
  onSave,
}: {
  name: string;
  ext: string;
  value: string;
  readOnly: boolean;
  onChange: (text: string) => void;
  onSave: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView>(null);
  const access = useRef(new Compartment());
  const current = useRef({ value, readOnly, onChange, onSave });

  useEffect(() => {
    current.current = { value, readOnly, onChange, onSave };
  }, [value, readOnly, onChange, onSave]);

  useEffect(() => {
    if (!host.current) return;
    const language = new Compartment();
    const initial = current.current.value;
    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: initial,
        extensions: [
          keymap.of([
            {
              key: 'Mod-s',
              run: () => {
                current.current.onSave();
                return true;
              },
            },
          ]),
          basicSetup,
          theme,
          highlights,
          EditorState.lineSeparator.of(initial.includes('\r\n') ? '\r\n' : '\n'),
          EditorState.tabSize.of(2),
          ext === 'txt' || ext === 'log' ? EditorView.lineWrapping : [],
          access.current.of(EditorState.readOnly.of(current.current.readOnly)),
          EditorView.contentAttributes.of({ 'aria-label': name, spellcheck: 'false' }),
          language.of(['csv', 'tsv', 'log'].includes(ext) ? structuredText(ext) : []),
          EditorView.updateListener.of((update) => {
            if (
              update.docChanged &&
              !update.transactions.some((tx) => tx.annotation(syncFromFile))
            ) {
              current.current.onChange(update.state.sliceDoc());
            }
          }),
        ],
      }),
    });
    editor.current = view;
    let mounted = true;
    void artifactLanguage(ext)
      ?.load()
      .then((support) => {
        if (mounted) view.dispatch({ effects: language.reconfigure(support) });
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
      editor.current = null;
      view.destroy();
    };
  }, [ext, name]);

  useEffect(() => {
    const view = editor.current;
    if (!view || view.state.sliceDoc() === value) return;
    // Updates from formatting or the disk must not trigger a second change event.
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
      annotations: [syncFromFile.of(true), Transaction.addToHistory.of(true)],
    });
  }, [value]);

  useEffect(() => {
    editor.current?.dispatch({
      effects: access.current.reconfigure(EditorState.readOnly.of(readOnly)),
    });
  }, [readOnly]);

  return <div ref={host} className="aw-editor" />;
}
