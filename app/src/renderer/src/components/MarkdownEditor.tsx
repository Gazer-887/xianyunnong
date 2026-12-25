import { useEffect, useRef, useState } from 'react';
import {
  MDXEditor,
  headingsPlugin,
  listsPlugin,
  markdownShortcutPlugin,
  quotePlugin,
  thematicBreakPlugin,
  toolbarPlugin,
  UndoRedo,
  BoldItalicUnderlineToggles,
  BlockTypeSelect,
  ListsToggle,
  InsertCodeBlock,
  InsertThematicBreak,
  type MDXEditorMethods
} from '@mdxeditor/editor';
import '@mdxeditor/editor/style.css';

interface Props {
  value: string;
  onChange: (markdown: string) => void;
  onSave: () => void;
  saveStatus: 'saved' | 'saving' | 'unsaved';
  readOnly?: boolean;
}

/** MDX 富文本编辑器 · v4.3.4 API */
export default function MarkdownEditor({ value, onChange, onSave, saveStatus, readOnly }: Props) {
  const editorRef = useRef<MDXEditorMethods>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (mounted && editorRef.current) {
      // setMarkdown 在编辑器初始化未完成时会抛错，重试注入直到成功（兜底非受控时序）
      let tries = 0;
      const inject = () => {
        try {
          editorRef.current?.setMarkdown(value);
        } catch {
          if (++tries < 5) setTimeout(inject, 300);
        }
      };
      inject();
    }
  }, [value, mounted]);

  return (
    <div
      style={{
        border: '1px solid #f0cee0',
        borderRadius: 10,
        overflow: 'hidden',
        background: '#fff',
        minHeight: 500
      }}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 's') {
          e.preventDefault();
          onSave();
        }
      }}
    >
      <MDXEditor
        markdown={value || ' '}
        onChange={(md) => onChange(md)}
        readOnly={readOnly}
        plugins={[
          headingsPlugin(),
          listsPlugin(),
          markdownShortcutPlugin(),
          quotePlugin(),
          thematicBreakPlugin(),
          toolbarPlugin({
            toolbarContents: () => (
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', padding: '4px 8px', alignItems: 'center' }}>
                <UndoRedo />
                <BoldItalicUnderlineToggles />
                <BlockTypeSelect />
                <ListsToggle />
                <InsertCodeBlock />
                <InsertThematicBreak />
              </div>
            )
          })
        ]}
      />
      <div style={{ padding: '6px 16px', borderTop: '1px solid #f0cee0', background: '#fef8fb' }}>
        <span style={{ fontSize: 11, color: saveStatus === 'saved' ? '#9b6bcb' : '#d6609c', fontWeight: 500 }}>
          {saveStatus === 'saved' ? '已保存' : saveStatus === 'saving' ? '保存中…' : '未保存（Ctrl+S 保存）'}
        </span>
      </div>
    </div>
  );
}
