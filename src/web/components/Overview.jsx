import {routes,displayName} from '../../shared/routes.mjs';
import logo from '../../../vscode-extension/cipher.svg';
import React, { useState } from 'react';
import '@fontsource-variable/inter/index.css';
import '../styles/overview.css';

const repo = (run) => run?.repository || 'Bundled demo';
const target = (run) => run?.targetTechnology || 'fastify';
const count = (n) => String(n).padStart(2, '0');

function Pipeline({ current, active, disabled, configure, create }) {
  const [local, setLocal] = useState(false);
  const run = active || current;
  const language = { javascript: 'JS', typescript: 'TS' }[target(run)] || target(run);
  return (
    <section className="ovPipeline">
      <h2>Migration engine pipeline</h2>
      <ol data-running={active?.status === 'Running'}>
        {['Source Repo', 'AST Parse', 'LLM Refactor', 'Candidate ' + language, 'Verify'].map(
          (name, index) => (
            <li key={index}>
              <div>
                {name}
                {index === 0 && <small>{repo(run)}</small>}
              </div>
            </li>
          ),
        )}
      </ol>
      <div className="ovStart">
        {['Demo fixture', 'Local repository'].map((name, i) => (
          <button key={name} aria-pressed={local === !!i} onClick={() => setLocal(!!i)}>
            {name}
          </button>
        ))}
        <button
          className="ovPrimary"
          disabled={disabled}
          onClick={() => (local ? configure(true) : create({}))}
        >
          Run migration ↗
        </button>
      </div>
    </section>
  );
}

function Recent({ runs, current, loading, setSelected }) {
  return (
    <section className="ovRecent">
      <h2>Recent runs</h2>
      {loading ? <p>Loading runs…</p> : !runs.length && <p>No runs yet. Try the demo fixture.</p>}
      <div>
        {runs.map((run) => {
          const date = new Date(run.started || run.updated);
          return (
            <button key={run.id} aria-pressed={run.id === current?.id} onClick={() => setSelected(run.id)}>
              <span>
                Run {run.id} {repo(run)}
                <small>
                  {run.sourceTechnology || 'express'} → {target(run)}
                </small>
              </span>
              <span>
                {run.status || 'Unknown'}
                <small>{!isNaN(date) && date.toLocaleDateString('en-GB')}</small>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Inspector({
  current,
  actions,
  detailTab,
  setDetailTab,
  fileIndex,
  setFileIndex,
  setModal,
  children,
}) {
  const files = current?.fileOutputs || [];
  const output = files[fileIndex];
  const tabs = ['Changes', 'Checks', 'Logs'];
  if (current?.repairAttempts?.length) tabs.push('Repairs');
  return (
    <section className="ovInspector">
      <h2>Run inspector</h2>
      {!current ? (
        <p>Select a run to inspect its changes.</p>
      ) : (
        <>
          <div className="ovSummary">
            <div>
              Run {current.id} / {repo(current)} → {target(current)}
              <small>{[current.entry, current.revision].filter(Boolean).join(' / ')}</small>
            </div>
            {actions}
          </div>
          <div className="ovTabs">
            {tabs.map((t) => (
              <button key={t} aria-pressed={detailTab === t} onClick={() => setDetailTab(t)}>
                {t}
              </button>
            ))}
          </div>
          {current.error && (
            <details>
              <summary>Run error</summary>
              {current.error}
            </details>
          )}
          <div className="ovContent" key={[current.id, detailTab, fileIndex].join('-')}>
            {detailTab === 'Changes' &&
              (output ? (
                <>
                  <button
                    className="ovPreview"
                    aria-label={'Expand diff for ' + output.file}
                    onClick={() => setModal({ title: output.file, content: output.changes })}
                  >
                    {(output.changes || []).map((chunk, i) => (
                      <span key={i} data-change={chunk.added ? 'add' : chunk.removed ? 'remove' : 'same'}>
                        {chunk.value
                          .replace(/\n$/, '')
                          .split('\n')
                          .map((line) => (chunk.added ? '+ ' : chunk.removed ? '− ' : '  ') + line)
                          .join('\n') + '\n'}
                      </span>
                    ))}
                  </button>
                  {files.length > 1 && (
                    <div className="ovFiles">
                      {files.map((f, i) => (
                        <button key={f.file} aria-pressed={fileIndex === i} onClick={() => setFileIndex(i)}>
                          {f.file}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <p>No converted files available.</p>
              ))}
            {detailTab === 'Checks' && !current.checks?.length && <p>No checks recorded.</p>}
            {children}
          </div>
        </>
      )}
    </section>
  );
}

export default function Overview(props) {
  const { groups, setView, metrics, health, connected, loading, disabled, setLocalStart, controls, dialog } =
    props;
  const configure = (local) => {
    setLocalStart(local);
    setView('Migrations');
  };
  const stats = [
    [count(metrics.total), 'All runs'],
    [count(metrics.passed), 'Verified'],
    [count(metrics.failed), 'Needs attention'],
    [
      health?.model || '—',
      'Worker • ' + (!health ? 'Checking' : health.status === 'ok' ? 'Online' : 'Offline'),
    ],
  ];
  return (
    <Dashboard
      {...props}
      view="Overview"
      description="Review recent migrations and start a new run."
      newRun={() => configure(false)}
    >
      <div className="ovStats" aria-live="polite">
        {stats.map(([value, title], i) => (
          <div key={i}>
            <strong key={value}>{loading ? '—' : value}</strong>
            <small>{title}</small>
          </div>
        ))}
      </div>
      {!loading && controls}
      <Pipeline {...props} configure={configure} />
      <div className="ovBottom">
        <Recent {...props} />
        <Inspector {...props} />
      </div>
    </Dashboard>
  );
}
export function Dashboard({
  groups,
  view,
  setView,
  connected,
  health,
  description,
  disabled,
  newRun,
  children,
  dialog,
}) {
  const title=displayName(view);
  return (
    <div className="ov">
      <aside>
        <a className="ovBrand" href="/" aria-label="Return to the Cipher portrait">
          <img src={logo} alt="" />
          <div>
            Cipher<small>MIGRATION AGENT</small>
          </div>
        </a>
        <div className="ovMachine">
          Local machine<small data-online={connected}>API {connected ? 'connected' : 'disconnected'}</small>
        </div>
        <nav aria-label="Dashboard">
          {groups.map(([name, items]) => (
            <div key={name}>
              <small>{name}</small>
              {items.map(([label]) => (
                <a
                  href={routes[label]}
                  key={label}
                  aria-current={label === view ? 'page' : undefined}
                  onClick={event => {
                    if(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button!==0)return;
                    event.preventDefault();
                    setView(label);
                  }}
                >
                  {displayName(label)}
                </a>
              ))}
            </div>
          ))}
        </nav>
        <div className="ovEngine">
          {health?.engine || 'Model'} / {health?.model || 'offline'}
        </div>
      </aside>
      <main>
        <header className="ovHeading">
          <div>
            Cipher / <span>{title}</span>
            <h1>{title}</h1>
            {description}
          </div>
          <button className="ovPrimary" disabled={disabled} onClick={() => newRun()}>
            ＋ New migration
          </button>
        </header>
        <div className="tabScroll" key={view} role="region" aria-label={title + ' content'} tabIndex={0}>
          {children}
        </div>
      </main>
      {dialog}
    </div>
  );
}
