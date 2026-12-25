import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * 对话/结果区域的轻量 Markdown 渲染（GFM：表格/删除线/任务列表）
 * 不启用 rehype-raw——不执行任何 HTML，安全。
 */
export default function Markdown({ children, size = 14 }: { children: string; size?: number }) {
  return (
    <div className="xyn-md" style={{ fontSize: size, lineHeight: 1.75, wordBreak: 'break-word' }}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p style={{ margin: '0 0 8px' }}>{children}</p>,
          h1: ({ children }) => <h3 style={{ fontSize: size + 3, margin: '10px 0 6px', color: '#d6609c' }}>{children}</h3>,
          h2: ({ children }) => <h4 style={{ fontSize: size + 2, margin: '10px 0 6px', color: '#d6609c' }}>{children}</h4>,
          h3: ({ children }) => <h5 style={{ fontSize: size + 1, margin: '8px 0 4px', color: '#9b6bcb' }}>{children}</h5>,
          h4: ({ children }) => <h5 style={{ fontSize: size, margin: '8px 0 4px', color: '#9b6bcb' }}>{children}</h5>,
          ul: ({ children }) => <ul style={{ margin: '4px 0 8px', paddingLeft: 20 }}>{children}</ul>,
          ol: ({ children }) => <ol style={{ margin: '4px 0 8px', paddingLeft: 20 }}>{children}</ol>,
          li: ({ children }) => <li style={{ marginBottom: 2 }}>{children}</li>,
          code: ({ className, children }) =>
            String(className ?? '').startsWith('language-') ? (
              <pre style={{ background: '#f7f1fa', borderRadius: 8, padding: '8px 10px', overflowX: 'auto', fontSize: size - 2, margin: '6px 0' }}>
                <code style={{ fontFamily: 'Consolas, monospace', color: '#7a4d99' }}>{children}</code>
              </pre>
            ) : (
              <code style={{ background: '#f7f1fa', borderRadius: 4, padding: '1px 5px', fontFamily: 'Consolas, monospace', fontSize: size - 2, color: '#7a4d99' }}>{children}</code>
            ),
          pre: ({ children }) => <>{children}</>,
          blockquote: ({ children }) => (
            <blockquote style={{ borderLeft: '3px solid #f0cee0', margin: '6px 0', padding: '2px 10px', color: '#8e8296' }}>{children}</blockquote>
          ),
          table: ({ children }) => (
            <table style={{ borderCollapse: 'collapse', margin: '8px 0', fontSize: size - 1, width: '100%' }}>{children}</table>
          ),
          th: ({ children }) => (
            <th style={{ border: '1px solid #f0cee0', background: '#fce7f0', padding: '4px 8px', textAlign: 'left' }}>{children}</th>
          ),
          td: ({ children }) => <td style={{ border: '1px solid #f3e8ef', padding: '4px 8px' }}>{children}</td>,
          a: ({ children, href }) => (
            <a href={href} target="_blank" rel="noreferrer" style={{ color: '#9b6bcb' }}>{children}</a>
          ),
          hr: () => <hr style={{ border: 'none', borderTop: '1px solid #f0cee0', margin: '10px 0' }} />
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
