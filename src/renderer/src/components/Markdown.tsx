import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

/** GFM destekli Markdown görüntüleyici. Bağlantılar varsayılan tarayıcıda açılır. */
export function Markdown({ children, className = '' }: { children: string; className?: string }) {
  return (
    <div className={`md ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children: c }) => (
            <a
              href={href}
              onClick={(e) => {
                e.preventDefault()
                if (href) void window.pusula.app.openExternal(href)
              }}
            >
              {c}
            </a>
          )
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  )
}
