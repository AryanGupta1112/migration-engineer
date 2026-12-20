import React, { useEffect, useRef, useState } from 'react';
import './intro.css';

const ring = Array.from({ length: 96 }, (_, i) => {
  const a = (i / 96) * Math.PI * 2 - Math.PI / 2;
  return { cx: (92 * Math.cos(a)).toFixed(2), cy: (92 * Math.sin(a)).toFixed(2) };
});

async function streamModel(signal, progress) {
  const response = await fetch('/noa/bust.glb', { signal });
  if (!response.ok) throw Error('Model unavailable');
  const length = Number(response.headers.get('Content-Length'));
  const reader = response.body.getReader(),
    chunks = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    progress(length ? Math.min(received / length, 1) : Math.min(0.95, received / 1500000));
  }
  return new Blob(chunks).arrayBuffer();
}

export default function Intro({ enter }) {
  const stage = useRef(null),
    press = useRef(null);
  const [progress, setProgress] = useState(0),
    [phase, setPhase] = useState('loading');
  const [exiting, exit] = useState(false);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => {
    const controller = new AbortController();
    const worker = new Worker(new URL('./portrait.worker.js', import.meta.url), { type: 'module' });
    let dispose;
    async function load() {
      const model = streamModel(controller.signal, setProgress).then(
        (buffer) =>
          new Promise((resolve, reject) => {
            if (controller.signal.aborted) return reject();
            worker.onerror = reject;
            worker.onmessage = ({ data }) => (data.error ? reject(data.error) : resolve(data));
            worker.postMessage(buffer, [buffer]);
          }),
      );
      const [data, { draw }] = await Promise.all([model, import('./portrait.js')]);
      worker.terminate();
      if (controller.signal.aborted) return;
      setProgress(1);
      if (!reduce) await new Promise((resolve) => setTimeout(resolve, 380));
      if (!controller.signal.aborted) dispose = draw(stage.current, data, reduce, () => setPhase('ready'));
    }
    load().catch(() => {
      worker.terminate();
      if (!controller.signal.aborted) setPhase('error');
    });
    return () => {
      controller.abort();
      worker.terminate();
      dispose?.();
    };
  }, [reduce]);
  useEffect(() => {
    function key(e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        exit(true);
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  useEffect(() => {
    if (!exiting) return;
    const timer = setTimeout(enter, reduce ? 0 : 650);
    return () => clearTimeout(timer);
  }, [exiting, enter, reduce]);
  const percent = Math.round(progress * 100);
  return (
    <main
      className="page"
      data-phase={phase}
      data-exiting={exiting}
      aria-label="Cipher. Click or press Enter to open Cipher Overview"
      onPointerDown={(e) => {
        press.current = { x: e.clientX, y: e.clientY, drag: false };
      }}
      onPointerMove={(e) => {
        const start = press.current;
        if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) start.drag = true;
      }}
      onClick={(e) => {
        e.preventDefault();
        if (!e.detail || !press.current?.drag) exit(true);
      }}
    >
      <div className="stage" aria-hidden="true" ref={stage} />
      <div
        className="loader"
        role="progressbar"
        aria-label="Loading the dots"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={percent}
      >
        <svg viewBox="-110 -110 220 220">
          {ring.map((coords, i) => (
            <circle key={i} {...coords} r="1.6" data-on={i / 96 < progress ? '' : undefined} />
          ))}
        </svg>
        <span className="counter">
          {phase === 'error' ? 'Could not load' : String(percent).padStart(3, '0')}
        </span>
        <span className="label">{phase === 'error' ? 'Refresh to try again' : '66,000 dots'}</span>
      </div>
      <a className="introBrand" href="/overview">
        Cipher.
      </a>
      <section className="introCopy">
        <h1>Meet Cipher</h1>
        <p>
          I am an autonomous agent engineered to analyze, refactor, and verify legacy codebase migrations.
          I translate structural system logic, map dependency graphs, and validate runtime integrity—refactoring
          your software from the inside out.
        </p>
      </section>
      <section className="introCopy tagline">
        <h2>Your migration agent</h2>
        <p>
          Designed for zero-drift codebase modernization. Operating locally in your workspace to automate AST
          refactoring, dependency verification, and continuous integration testing.
        </p>
      </section>
      <p className="hint">Move the light // Click to enter workspace →</p>
    </main>
  );
}
