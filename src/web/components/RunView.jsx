import React, { useState } from 'react';

export function Flow({ nodes, live }) {
  return (
    <div className="diagram" data-live={!!live}>
      {nodes.map((node, i) => (
        <div key={i}>{node}</div>
      ))}
    </div>
  );
}

function Activity({ runs, connected, setModal, active }) {
  const [paused, pause] = useState(null);
  const events =
    paused ||
    runs
      .flatMap((r) => (r.logs || []).map((log) => ({ ...log, run: r.id })))
      .sort((a, b) => new Date(b.time) - new Date(a.time));
  const times = events.map((e) => +new Date(e.time)).filter(Number.isFinite);
  const first = times.at(-1),
    span = times[0] - first || 1;
  const buckets = Array(100).fill(0);
  times.forEach((t) => buckets[Math.round(((t - first) / span) * 99)]++);
  const peak = Math.max(1, ...buckets);
  return (
    <>
      <section>
        <div className="sectionHead">
          <h2>Live execution timeline</h2>
          <span>{paused ? 'Paused' : connected ? '● Live stream' : 'Disconnected'}</span>
          <button onClick={() => pause(paused ? null : events)}>{paused ? 'Resume' : 'Pause'}</button>
        </div>
        <Flow
          nodes={['Inspect', 'Plan', 'Build', 'Verify', 'Finalize']}
          live={active?.status === 'Running' && !paused}
        />
        <svg
          className="activityChart"
          viewBox="0 0 990 80"
          preserveAspectRatio="none"
          aria-label="Event counts over time"
        >
          <polyline
            stroke="currentColor"
            fill="none"
            points={buckets.map((v, i) => [i * 10, 75 - (70 * v) / peak].join(',')).join(' ')}
          />
        </svg>
        {!!times.length && (
          <div className="timeRange">
            <time>{new Date(first).toLocaleString()}</time>
            <time>{new Date(times[0]).toLocaleString()}</time>
          </div>
        )}
      </section>
      <section>
        <h2>Activity feed</h2>
        {!events.length && <p>No agent events recorded yet.</p>}
        {events.map((log, i) => (
          <button
            className="eventLine"
            key={log.run + '-' + log.time + '-' + i}
            onClick={() =>
              setModal({
                title: 'Run ' + log.run + ' event',
                content: [{ value: JSON.stringify(log, null, 2) }],
              })
            }
          >
            <time>{new Date(log.time).toLocaleTimeString()}</time>
            <b>Run {log.run}</b>
            <span>{log.text}</span>
            <small>Details ↗</small>
          </button>
        ))}
      </section>
    </>
  );
}

export default function Records({ items, title, caption, render, selected, selectedIndex, choose }) {
  const item = selected || items[selectedIndex] || items[0];
  return (
    <div className="records">
      <section>
        <h2>{title}</h2>
        <div className="recordList">
          {items.map((r, i) => (
            <button key={i} aria-pressed={item === r} onClick={() => choose(r)}>
              {r.title}
              <small>{r.summary}</small>
            </button>
          ))}
          {!items.length && <p>No records available.</p>}
        </div>
      </section>
      <section>
        <h2>{caption}</h2>
        {item && render(item)}
      </section>
    </div>
  );
}

export function RunView(props) {
  const { view, runs, current: run, setSelected, setModal, trace, traceError, loadTrace } = props;
  const [index, select] = useState(0);
  if (view === 'Activity') return <Activity {...props} />;
  if (!run) return <p>Select a run first.</p>;
  const picker = (
    <div className="runPicker">
      <select
        aria-label="Choose migration run"
        value={run.id}
        onChange={(e) => {
          select(0);
          setSelected(+e.target.value);
        }}
      >
        {runs.map((r) => (
          <option key={r.id} value={r.id}>
            Run {r.id} / {r.repository || 'Demo'} / {r.status}
          </option>
        ))}
      </select>
      {view === 'Agent Trace' && <button onClick={loadTrace}>Load checkpoints</button>}
      {view === 'Files' && run.candidateArchive && (
        <a href={'/api/runs/' + run.id + '/archive'}>Download ZIP</a>
      )}
    </div>
  );
  let items, title, caption, render, diagram;
  if (view === 'Files') {
    title = 'File outcomes / ' + (run.repository || 'Demo');
    caption = 'Transformation flow';
    items = (run.filePlan?.length ? run.filePlan : run.fileOutputs || []).map((f) => ({
      ...f,
      title: f.file,
      summary: f.state || f.outputFile,
    }));
    render = (file) => {
      const output = run.fileOutputs?.find((o) => o.file === file.file);
      return (
        <>
          <Flow
            nodes={[run.sourceTechnology || 'express', 'AST transform', run.targetTechnology || 'fastify']}
          />
          <div className="sectionHead">
            <b>{file.file}</b>
            {output && (
              <button onClick={() => setModal({ title: file.file, content: output.changes })}>
                Inspect diff
              </button>
            )}
          </div>
          <p>{file.reason}</p>
          {output && (
            <div className="dual">
              {['Source', 'Candidate'].map((label, i) => (
                <div key={label}>
                  <h3>{label}</h3>
                  <pre>
                    {(output.changes || [])
                      .filter((c) => !(i ? c.removed : c.added))
                      .map((c) => c.value)
                      .join('')}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </>
      );
    };
  } else if (view === 'Verification') {
    title = 'Verification suite checklist';
    caption = 'Test output console';
    items = [...(run.build?.steps || []), ...(run.checks || [])].map((s) => ({
      title: s.command || [s.method, s.path].join(' '),
      summary: s.passed ? '✓ Passed' : '× Failed',
      detail: s.output || s,
    }));
    diagram = (
      <section>
        <h2>Verification stage telemetry</h2>
        <Flow
          nodes={[
            ...new Set(
              items.map((s) =>
                s.title.split(' ')[0] === 'npm'
                  ? s.title.split(' ').slice(0, 3).join(' ')
                  : s.title.split(' ')[0],
              ),
            ),
          ]}
        />
      </section>
    );
  } else {
    title = 'Saved checkpoints';
    caption = 'Checkpoint inspector';
    items = (trace?.checkpoints || []).map((p, i) => ({
      title: 'Step ' + (p.step ?? i) + ' / ' + (p.next?.join(', ') || 'Complete'),
      summary: p.createdAt && new Date(p.createdAt).toLocaleString(),
      detail: p,
    }));
    diagram = (
      <section>
        <h2>LangGraph state machine / Run {run.id}</h2>
        <Flow
          nodes={['Inspect', 'Plan', 'Migrate', 'Verify', 'Repair', 'Finalize']}
          live={run.status === 'Running'}
        />
        {traceError || (!trace && 'Load checkpoints to inspect the saved workflow.')}
      </section>
    );
  }
  return (
    <>
      {picker}
      {diagram}
      <Records
        {...{ items, title, caption }}
        selected={items[index]}
        choose={(item) => select(items.indexOf(item))}
        render={
          render ||
          ((item) => (
            <pre>{typeof item.detail === 'string' ? item.detail : JSON.stringify(item.detail, null, 2)}</pre>
          ))
        }
      />
    </>
  );
}
