import type { InputHTMLAttributes } from 'react';
interface Props extends InputHTMLAttributes<HTMLInputElement> { id: string; label: string; error?: string; }
export default function TextField({ id, label, error, className = '', ...props }: Props) {
  return <div className={`ui-field ui-field--account ${className}`}><label className="ui-field__label" htmlFor={id}>{label}</label><div className="ui-field__input-wrap"><input {...props} id={id} className="ui-field__control" aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} /></div>{error && <p className="ui-field__error" id={`${id}-error`}>{error}</p>}</div>;
}
