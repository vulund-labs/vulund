import type {CapabilitiesResult} from '../api/capabilities';

interface ApiStatusProps {
  result: CapabilitiesResult | {status: 'loading'} | {status: 'idle'};
  onRetry: () => void;
}

/** Availability of the real Vulund API plus truthful planned capability statuses. */
export function ApiStatus({result, onRetry}: ApiStatusProps) {
  return (
    <section className="panel outputs-panel" aria-labelledby="outputs-heading">
      <div className="panel-heading">
        <h2 id="outputs-heading">Contextual outputs</h2>
        <p className="eyebrow">Live API contract</p>
      </div>
      <div className="api-card" aria-live="polite">
        <div className="api-status-row">
          <span
            className={`status-dot status-${result.status}`}
            aria-hidden="true"
            data-testid="api-status-indicator"
          />
          <p id="api-status" className="api-status-text" data-testid="api-status">
            {result.status === 'idle' || result.status === 'loading' ? (
              'Checking Vulund API…'
            ) : result.status === 'ready' ? (
              <>Vulund API available · {result.document.service} v{result.document.schemaVersion}</>
            ) : (
              'Vulund API unavailable'
            )}
          </p>
        </div>
        {result.status === 'error' ? (
          <div className="error-block" role="alert" data-testid="api-error">
            <p>{result.message}</p>
            <button type="button" className="retry-button" onClick={onRetry}>
              Retry connection
            </button>
          </div>
        ) : null}
        {result.status === 'ready' ? (
          <ul className="capability-list" aria-label="Planned capabilities">
            {result.document.capabilities.map((capability) => (
              <li key={capability.id} className="capability-row">
                <code>{capability.id}</code>
                <span className="capability-label">{capability.label}</span>
                <span className={`state-pill state-${capability.state}`}>{capability.state}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {result.status === 'ready' ? (
        <p className="panel-footnote" data-testid="outputs-empty-state">
          No outputs yet. Analysis, quoting, nesting and export are planned capabilities; nothing is generated in this
          build.
        </p>
      ) : null}
    </section>
  );
}
