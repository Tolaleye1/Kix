import type { ButtonHTMLAttributes } from 'react';
interface Props extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: 'solid' | 'outline' | 'ghost'; loading?: boolean; }
export default function Button({ variant = 'solid', loading, disabled, className = '', children, type = 'button', ...props }: Props) {
  return <button {...props} type={type} disabled={disabled || loading} aria-busy={loading || undefined} className={`ui-button ui-button--${variant} ui-button--account ${className}`}><span className="ui-button__content">{loading ? 'Loading…' : children}</span></button>;
}
