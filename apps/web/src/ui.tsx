import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X, UserRound } from 'lucide-react'

export function Brand() {
  return (
    <div className="brand">
      <img width="32" height="32" src="/mark.svg" alt="" />
      WorkOS
    </div>
  )
}
export function Avatar({ name }: { name?: string }) {
  return (
    <span title={name || 'Unassigned'} className={'avatar tone' + ((name?.charCodeAt(0) ?? 0) % 5)}>
      {name ? (
        name
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((n) => n[0])
          .join('')
          .toUpperCase()
      ) : (
        <UserRound size={15} />
      )}
    </span>
  )
}
export function Modal({
  children,
  title,
  close,
  drawer = false,
  busy = false,
}: {
  children: ReactNode
  title: string
  close: () => void
  drawer?: boolean
  busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null),
    label = useId()
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={drawer ? 'drawer' : ''}
      aria-labelledby={label}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      onClick={(e) => {
        if (e.target === ref.current && !busy) close()
      }}
    >
      <section>
        <div className="row">
          <h2 id={label}>{title}</h2>
          <button className="icon" aria-label="Close" disabled={busy} onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  )
}
export function State({ text, retry }: { text: string; retry?: () => void }) {
  return (
    <div role="status" className="state">
      {text}
      {retry && <button onClick={retry}>Try again</button>}
    </div>
  )
}
