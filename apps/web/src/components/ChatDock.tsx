import {useId, useState} from 'react';
import type {AssemblyState} from '../assembly/state';
import {selectionLabel} from '../assembly/state';

interface ChatDockProps {
  state: AssemblyState;
}

/**
 * Collapsible visual chat placeholder. It is docked under the viewer and shows
 * what a future assistant would be given as context; it cannot send anything.
 */
export function ChatDock({state}: ChatDockProps) {
  const [open, setOpen] = useState(true);
  const panelId = useId();
  const context =
    state.selection.kind === 'part'
      ? `Selected component: ${selectionLabel(state.selection)}`
      : 'Selection: whole assembly';

  return (
    <section className={`chat-dock ${open ? 'is-open' : ''}`} aria-labelledby="chat-heading">
      <div className="chat-header">
        <h2 id="chat-heading">Visual chat</h2>
        <span className="state-pill">planned</span>
        <button
          type="button"
          className="text-button compact"
          aria-expanded={open}
          aria-controls={panelId}
          data-testid="chat-toggle"
          onClick={() => setOpen((value) => !value)}
        >
          {open ? 'Collapse' : 'Expand'}
        </button>
      </div>
      <div id={panelId} hidden={!open}>
        <div className="chat-context" data-testid="chat-context">
          <span className="chat-context-label">Context</span>
          <span>{context}</span>
          <span>{state.mode === 'exploded' ? `Exploded ${Math.round(state.explosion * 100)}%` : `${state.mode} view`}</span>
        </div>
        <ol className="chat-suggestions" aria-label="Example prompts (disabled)">
          <li>
            <button type="button" className="chat-prompt" disabled>
              “Which components drive the ring gear?”
            </button>
          </li>
          <li>
            <button type="button" className="chat-prompt" disabled>
              “Show the planet pins and their carrier.”
            </button>
          </li>
        </ol>
        <p className="chat-note">
          Chat is not connected. Prompts are disabled and nothing is sent to a model; answers about this assembly are
          not generated in this build.
        </p>
      </div>
    </section>
  );
}
