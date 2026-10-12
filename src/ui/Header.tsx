export type StatusTone = 'idle' | 'busy' | 'ok' | 'error';

export interface HeaderStatus {
  tone: StatusTone;
  label: string;
  /** Extra context after the label, e.g. "Dash Cam 67W via Multi-link (V2)". */
  detail?: string;
}

interface HeaderProps {
  status: HeaderStatus;
  onHome?: () => void;
  onDisconnect?: () => void;
}

export function Header({ status, onHome, onDisconnect }: HeaderProps) {
  return (
    <header className="header">
      <button className="brand" onClick={onHome} disabled={!onHome} aria-label="Home">
        <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true">
          <path d="M16 3 28 27H4z" fill="var(--accent)" />
        </svg>
        <span>Garmin Drive Web</span>
      </button>
      <div className="header-status">
        <span className={`status-pill tone-${status.tone}`} role="status">
          <span className="status-dot" />
          {status.label}
          {status.detail && <span className="status-link">· {status.detail}</span>}
        </span>
        {onDisconnect && (
          <button className="ghost" onClick={onDisconnect}>
            Disconnect
          </button>
        )}
      </div>
    </header>
  );
}
