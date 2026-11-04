import {demoModel} from '../data/provenance';

/** Truthful provenance and attribution for the bundled demo mesh. */
export function ProvenanceCard() {
  return (
    <section className="panel provenance-panel" aria-labelledby="provenance-heading">
      <div className="panel-heading">
        <h2 id="provenance-heading">Demo source</h2>
        <p className="eyebrow">Provenance &amp; attribution</p>
      </div>
      <dl className="provenance-facts">
        <div>
          <dt>Mesh</dt>
          <dd>{demoModel.title}</dd>
        </div>
        <div>
          <dt>Author</dt>
          <dd>{demoModel.author}</dd>
        </div>
        <div>
          <dt>Licence</dt>
          <dd>
            {demoModel.license} ·{' '}
            <a href={demoModel.licenseUrl} target="_blank" rel="noreferrer">
              licence text
            </a>
          </dd>
        </div>
        <div>
          <dt>Attribution</dt>
          <dd>{demoModel.attribution}</dd>
        </div>
        <div>
          <dt>Source</dt>
          <dd className="provenance-url">
            <a href={demoModel.sourceUrl} target="_blank" rel="noreferrer">
              text-to-cad @ {demoModel.sourceCommit.slice(0, 7)}
            </a>
          </dd>
        </div>
        <div>
          <dt>SHA-256</dt>
          <dd>
            <code data-testid="asset-sha256">{demoModel.sha256}</code>
          </dd>
        </div>
        <div>
          <dt>Preprocessing</dt>
          <dd>
            <ul className="provenance-list">
              {demoModel.preprocessing.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>
    </section>
  );
}
