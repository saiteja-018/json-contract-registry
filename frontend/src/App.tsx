import { useEffect, useMemo, useState } from 'react';
import { diffLines } from 'diff';
import {
  checkCompatibility,
  fetchSubjects,
  fetchVersion,
  fetchVersions,
  formatSchema,
  type SubjectSummary,
  type VersionDetail,
  validatePayload
} from './api';

type MatrixState = Record<string, boolean>;

function toJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

export default function App() {
  const [subjects, setSubjects] = useState<SubjectSummary[]>([]);
  const [selectedSubject, setSelectedSubject] = useState<string>('');
  const [versionNumbers, setVersionNumbers] = useState<number[]>([]);
  const [versionDetails, setVersionDetails] = useState<Record<number, VersionDetail>>({});
  const [leftVersion, setLeftVersion] = useState<number | null>(null);
  const [rightVersion, setRightVersion] = useState<number | null>(null);
  const [matrix, setMatrix] = useState<MatrixState>({});
  const [matrixLoading, setMatrixLoading] = useState(false);
  const [payload, setPayload] = useState('{\n  "eventId": "evt-1",\n  "amount": 100,\n  "currency": "USD"\n}');
  const [payloadVersion, setPayloadVersion] = useState<number | ''>('');
  const [payloadResult, setPayloadResult] = useState<string>('');
  const [loadingMessage, setLoadingMessage] = useState<string>('Loading schemas...');
  const [error, setError] = useState<string>('');

  useEffect(() => {
    let mounted = true;

    fetchSubjects()
      .then((items) => {
        if (!mounted) {
          return;
        }

        setSubjects(items);
        setSelectedSubject(items[0]?.name ?? '');
        setLoadingMessage('');
      })
      .catch((caughtError: Error) => {
        if (!mounted) {
          return;
        }

        setError(caughtError.message);
        setLoadingMessage('');
      });

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedSubject) {
      return;
    }

    let mounted = true;

    fetchVersions(selectedSubject)
      .then(async (versions) => {
        if (!mounted) {
          return;
        }

        setVersionNumbers(versions);

        const details = await Promise.all(versions.map(async (version) => [version, await fetchVersion(selectedSubject, version)] as const));

        if (!mounted) {
          return;
        }

        const detailMap = Object.fromEntries(details);
        setVersionDetails(detailMap);
        setLeftVersion(versions[0] ?? null);
        setRightVersion(versions[1] ?? versions[0] ?? null);
        setPayloadVersion(versions[versions.length - 1] ?? '');
      })
      .catch((caughtError: Error) => {
        if (!mounted) {
          return;
        }

        setError(caughtError.message);
      });

    return () => {
      mounted = false;
    };
  }, [selectedSubject]);

  useEffect(() => {
    if (!selectedSubject || versionNumbers.length === 0) {
      return;
    }

    let mounted = true;
    setMatrixLoading(true);

    (async () => {
      const entries: Array<[string, boolean]> = [];

      for (const rowVersion of versionNumbers) {
        const rowSchema = versionDetails[rowVersion]?.schema;
        if (!rowSchema) {
          continue;
        }

        for (const colVersion of versionNumbers) {
          const colSchema = versionDetails[colVersion]?.schema;
          if (!colSchema) {
            continue;
          }

          const result = await checkCompatibility(selectedSubject, rowVersion, colSchema as Record<string, unknown>);
          entries.push([`${rowVersion}-${colVersion}`, result.is_compatible]);
        }
      }

      if (mounted) {
        setMatrix(Object.fromEntries(entries));
        setMatrixLoading(false);
      }
    })().catch(() => {
      if (mounted) {
        setMatrixLoading(false);
      }
    });

    return () => {
      mounted = false;
    };
  }, [selectedSubject, versionNumbers, versionDetails]);

  const selectedLeft = leftVersion ? versionDetails[leftVersion] : null;
  const selectedRight = rightVersion ? versionDetails[rightVersion] : null;

  const diffParts = useMemo(() => {
    if (!selectedLeft || !selectedRight) {
      return [];
    }

    return diffLines(formatSchema(selectedLeft.schema), formatSchema(selectedRight.schema));
  }, [selectedLeft, selectedRight]);

  async function handleValidatePayload() {
    if (!selectedSubject) {
      return;
    }

    try {
      const parsed = JSON.parse(payload);
      const result = await validatePayload(selectedSubject, parsed, typeof payloadVersion === 'number' ? payloadVersion : undefined);

      if (result.status === 'valid') {
        setPayloadResult('Valid payload');
      } else {
        setPayloadResult(JSON.stringify(result, null, 2));
      }
    } catch (caughtError) {
      setPayloadResult(caughtError instanceof Error ? caughtError.message : 'Invalid JSON');
    }
  }

  function selectSubject(subjectName: string) {
    setSelectedSubject(subjectName);
    setError('');
    setPayloadResult('');
  }

  function chooseVersion(version: number) {
    if (!leftVersion || leftVersion === version) {
      setLeftVersion(version);
      if (rightVersion === version) {
        setRightVersion(null);
      }
      return;
    }

    if (!rightVersion || rightVersion === version) {
      setRightVersion(version);
      return;
    }

    setLeftVersion(version);
    setRightVersion(null);
  }

  return (
    <div className="app-shell">
      <div className="ambient ambient-a" />
      <div className="ambient ambient-b" />

      <header className="hero">
        <p className="eyebrow">Schema Registry</p>
        <h1>Contract enforcement for evolving JSON schemas</h1>
        <p className="hero-copy">
          Inspect subjects, compare versions, validate payloads, and see compatibility decisions before they reach production.
        </p>
      </header>

      <main className="layout">
        <section className="panel sidebar">
          <div className="panel-header">
            <h2>Subjects</h2>
            <span>{subjects.length} loaded</span>
          </div>

          <div className="subject-list" data-testid="subject-list">
            {loadingMessage ? <p className="muted">{loadingMessage}</p> : null}
            {subjects.map((subject) => (
              <button
                key={subject.name}
                className={`subject-card ${selectedSubject === subject.name ? 'selected' : ''}`}
                onClick={() => selectSubject(subject.name)}
                type="button"
              >
                <strong>{subject.name}</strong>
                <span>
                  {subject.version_count} version{subject.version_count === 1 ? '' : 's'} · {subject.compatibility_mode}
                </span>
              </button>
            ))}
          </div>

          {error ? <p className="error-box">{error}</p> : null}
        </section>

        <section className="panel main-panel">
          <div className="panel-header">
            <h2>Version timeline</h2>
            <span>{selectedSubject || 'No subject selected'}</span>
          </div>

          <div className="version-list">
            {versionNumbers.map((version) => {
              const detail = versionDetails[version];
              const activeLeft = leftVersion === version;
              const activeRight = rightVersion === version;

              return (
                <button
                  key={version}
                  type="button"
                  className={`version-card ${activeLeft || activeRight ? 'selected' : ''}`}
                  onClick={() => chooseVersion(version)}
                >
                  <div>
                    <strong>Version {version}</strong>
                    <span>{detail?.is_deprecated ? 'Deprecated' : 'Active'}</span>
                  </div>
                  <small>{detail ? Object.keys(detail.schema as Record<string, unknown>).join(', ') || 'schema root' : 'Loading...'}</small>
                </button>
              );
            })}
          </div>

          <div className="diff-card" data-testid="version-diff-view">
            <div className="panel-header compact">
              <h3>Version diff</h3>
              <span>
                {leftVersion && rightVersion ? `${leftVersion} vs ${rightVersion}` : 'Select two versions'}
              </span>
            </div>

            {selectedLeft && selectedRight ? (
              <div className="diff-grid">
                <pre className="diff-column">
                  {diffParts.map((part, index) =>
                    part.removed ? (
                      <span key={index} className="line removed">
                        {part.value}
                      </span>
                    ) : part.added ? null : (
                      <span key={index} className="line neutral">
                        {part.value}
                      </span>
                    )
                  )}
                </pre>
                <pre className="diff-column">
                  {diffParts.map((part, index) =>
                    part.added ? (
                      <span key={index} className="line added">
                        {part.value}
                      </span>
                    ) : part.removed ? null : (
                      <span key={index} className="line neutral">
                        {part.value}
                      </span>
                    )
                  )}
                </pre>
              </div>
            ) : (
              <p className="muted">Pick two versions to compare their JSON schema definitions.</p>
            )}
          </div>

          <div className="matrix-card">
            <div className="panel-header compact">
              <h3>Compatibility matrix</h3>
              <span>{matrixLoading ? 'Calculating...' : 'Row version against column version'}</span>
            </div>
            <div className="matrix-scroll" data-testid="compatibility-matrix">
              <table className="matrix-table">
                <thead>
                  <tr>
                    <th>From \ To</th>
                    {versionNumbers.map((version) => (
                      <th key={version}>{version}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {versionNumbers.map((rowVersion) => (
                    <tr key={rowVersion}>
                      <th>{rowVersion}</th>
                      {versionNumbers.map((colVersion) => {
                        const key = `${rowVersion}-${colVersion}`;
                        const compatible = matrix[key];

                        return (
                          <td key={key} className={compatible ? 'cell-yes' : 'cell-no'}>
                            {compatible === undefined ? '…' : compatible ? '✓' : '✗'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="validator-card">
            <div className="panel-header compact">
              <h3>Validate payload</h3>
              <span>POST /api/validate/{selectedSubject || 'subject'}</span>
            </div>

            <div className="validator-form">
              <label>
                Version
                <select value={payloadVersion} onChange={(event) => setPayloadVersion(event.target.value ? Number(event.target.value) : '')}>
                  <option value="">Latest</option>
                  {versionNumbers.map((version) => (
                    <option key={version} value={version}>
                      {version}
                    </option>
                  ))}
                </select>
              </label>

              <textarea
                data-testid="payload-validator-input"
                rows={8}
                value={payload}
                onChange={(event) => setPayload(event.target.value)}
              />

              <button className="primary-button" type="button" onClick={handleValidatePayload}>
                Validate
              </button>

              <pre className="validator-output" data-testid="payload-validator-output">
                {payloadResult || 'Awaiting validation result...'}
              </pre>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}