export interface HeaderStatus {
  tone: 'idle' | 'busy' | 'ok' | 'error';
  label: string;
  /** Extra context after the label, e.g. "Dash Cam 67W · 192.168.0.1". */
  detail?: string;
}

interface HeaderProps {
  status: HeaderStatus;
  onDisconnect?: () => void;
  disconnectLabel?: string;
}

export function Header({ status, onDisconnect, disconnectLabel = 'Disconnect' }: HeaderProps) {
  return (
    <header className="header">
      <div className="brand">
        <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true">
          <path d="M16 3 28 27H4z" fill="var(--accent)" />
        </svg>
        <span>Better View Dash</span>
      </div>
      <div className="header-status">
        <span className={`status-pill tone-${status.tone}`} role="status">
          <span className="status-dot" />
          {status.label}
          {status.detail && <span className="status-link">· {status.detail}</span>}
        </span>
        {onDisconnect && (
          <button className="ghost" onClick={onDisconnect}>
            {disconnectLabel}
          </button>
        )}
      </div>
    </header>
  );
}
