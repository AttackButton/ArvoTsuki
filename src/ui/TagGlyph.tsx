import type { SVGProps } from 'react'

export function TagGlyph({ solid, ...props }: SVGProps<SVGSVGElement> & { solid?: boolean }) {
  if (solid) return <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
    <path fillRule="evenodd" d="M4.25 2.25h6.9a3 3 0 0 1 2.12.88l8 8a2.95 2.95 0 0 1 0 4.17l-6 6a2.95 2.95 0 0 1-4.17 0l-8-8a3 3 0 0 1-.88-2.12V4.25a2 2 0 0 1 2.03-2ZM7.6 5.6a2 2 0 1 0 0 4 2 2 0 1 0 0-4Z" />
  </svg>
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <path d="M4 3h7.2a2 2 0 0 1 1.4.6l8.1 8.1a2 2 0 0 1 0 2.8l-6.2 6.2a2 2 0 0 1-2.8 0l-8.1-8.1a2 2 0 0 1-.6-1.4V4a1 1 0 0 1 1-1Z" fill="currentColor" fillOpacity=".14" />
    <circle cx="7.8" cy="7.8" r="1.4" />
    <path d="m12 15.6 3.6-3.6" />
  </svg>
}
