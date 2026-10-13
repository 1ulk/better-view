/** Small building blocks shared by every panel. */
import { useCallback, useState, type ReactNode } from 'react';

/**
 * Run async actions with a "what's in progress" marker and the last error,
 * so components don't each repeat the same try/catch/finally.
 */
export function useAsyncAction<Key extends string = string>() {
  const [pending, setPending] = useState<Key | null>(null);
  const [error, setError] = useState<Error | null>(null);

  const run = useCallback(async <T,>(key: Key, action: () => Promise<T>): Promise<T | undefined> => {
    setPending(key);
    setError(null);
    try {
      return await action();
    } catch (problem) {
      setError(problem instanceof Error ? problem : new Error(String(problem)));
      return undefined;
    } finally {
      setPending(null);
    }
  }, []);

  return { pending, busy: pending !== null, error, run, setError, clearError: useCallback(() => setError(null), []) };
}

interface CardProps {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}

export function Card({ title, description, actions, className, children }: CardProps) {
  return (
    <section className={className ? `card ${className}` : 'card'}>
      {(title || description || actions) && (
        <div className="card-heading">
          <div>
            {title && <h3>{title}</h3>}
            {description && <p className="muted small">{description}</p>}
          </div>
          {actions && <div className="button-row">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

interface TabsProps<Id extends string> {
  /** [id, label, optional count badge] */
  tabs: ReadonlyArray<readonly [Id, string, number?]>;
  selected: Id;
  onSelect(id: Id): void;
}

export function Tabs<Id extends string>({ tabs, selected, onSelect }: TabsProps<Id>) {
  return (
    <nav className="tabs" role="tablist">
      {tabs.map(([id, label, count]) => (
        <button key={id} role="tab" aria-selected={selected === id} className="tab" onClick={() => onSelect(id)}>
          {label}
          {count !== undefined && <span className="tab-count">{count}</span>}
        </button>
      ))}
    </nav>
  );
}

interface ConfirmButtonProps {
  children: ReactNode;
  /** Shown after the first tap; the second tap runs `onConfirm`. */
  confirm: ReactNode;
  busy: boolean;
  busyLabel: ReactNode;
  disabled?: boolean;
  onConfirm(): void;
}

/** A button for destructive actions: tap once to arm it, again to go ahead. */
export function ConfirmButton({ children, confirm, busy, busyLabel, disabled, onConfirm }: ConfirmButtonProps) {
  const [armed, setArmed] = useState(false);
  if (!armed && !busy) {
    return (
      <button className="secondary" onClick={() => setArmed(true)} disabled={disabled}>
        {children}
      </button>
    );
  }
  return (
    <button className="danger" onClick={onConfirm} disabled={busy || disabled}>
      {busy ? busyLabel : confirm}
    </button>
  );
}

/** A non-error message: `ok` for "that worked", `warn` for something to sort out. */
export function Notice({ message, tone = 'ok' }: { message: ReactNode; tone?: 'ok' | 'warn' }) {
  if (!message) return null;
  return (
    <p className={`callout ${tone}`} aria-live="polite">
      {message}
    </p>
  );
}

export function ErrorCallout({ error }: { error: Error | string | null }) {
  if (!error) return null;
  return (
    <p className="callout error" role="alert">
      {typeof error === 'string' ? error : error.message}
    </p>
  );
}
