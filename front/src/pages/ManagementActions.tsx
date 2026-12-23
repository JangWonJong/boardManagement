import type { LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'

type Action = {
  title: string
  hint: string
  tone: 'mint' | 'sky' | 'lavender' | 'peach' | 'rose'
  icon: LucideIcon
} & ({ to: string } | { onClick: () => void; disabled?: boolean })

export function ManagementActions({ label, actions }: { label: string; actions: Action[] }) {
  return (
    <div className="management-actions" role="group" aria-label={label}>
      {actions.map(action => {
        const { title, hint, icon: Icon } = action
        const content = <>
          <span><Icon size={17} aria-hidden="true" />{title}</span>
          <small>{hint}</small>
        </>
        return 'to' in action
          ? <Link data-tone={action.tone} key={title} to={action.to}>{content}</Link>
          : <button data-tone={action.tone} key={title} type="button" disabled={action.disabled} onClick={action.onClick}>{content}</button>
      })}
    </div>
  )
}
