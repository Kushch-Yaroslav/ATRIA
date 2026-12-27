/* global SVGSVGElement, IntersectionObserver */
// AURVETRA — Knowledge Emergence. No inference, timers or frame callbacks.
import mark from '../images/aurvetra-standard.svg?url';
import { memo, useEffect, useRef } from 'react';
import { points, edges } from './aurvetraGraph';

type Phase =
  | 'idle'
  | 'thinking'
  | 'streaming'
  | 'tool'
  | 'retrieval'
  | 'embedding'
  | 'waiting'
  | 'error'
  | 'completed'
  | 'cancelled';
const clusters = points.map((_, j) => ((j * 7) % 11) * 0.065);
export const AURVETRAMark = memo(function AURVETRAMark({
  phase = 'idle',
  className = 'size-8',
}: {
  phase?: Phase;
  className?: string;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const moving = !['idle', 'completed', 'error', 'cancelled'].includes(phase);
  useEffect(() => {
    const svg = ref.current;
    if (!moving || !svg || typeof IntersectionObserver === 'undefined') return;
    let onscreen = false;
    function update() {
      svg?.classList.toggle('asleep', !onscreen || document.hidden);
    }
    const watch = new IntersectionObserver(([entry]) => {
      onscreen = entry.isIntersecting;
      update();
    });
    watch.observe(svg);
    document.addEventListener('visibilitychange', update);
    return () => {
      watch.disconnect();
      document.removeEventListener('visibilitychange', update);
    };
  }, [moving]);
  if (!moving)
    return (
      <span
        aria-hidden="true"
        className={'aurvetra-mark inline-block ' + className}
        data-phase={phase}
        style={{ mask: 'url("' + mark + '") center/contain no-repeat', background: 'currentColor' }}
      />
    );
  return (
    <svg
      ref={ref}
      viewBox="0 0 100 100"
      aria-hidden="true"
      className={'aurvetra-mark ' + className}
      data-phase={phase}
      data-moving={moving}
    >
      {edges.map(([a, b, w], j) => (
        <path
          key={j}
          d={'M' + points[a].join(' ') + 'L' + points[b].join(' ')}
          stroke="currentColor"
          strokeWidth={[3.7, 2.1, 1.4][w]}
          pathLength="1"
          style={{
            animationDelay:
              0.55 +
              Math.max(clusters[a], clusters[b]) +
              (w === 2 ? 1.4 : Math.abs(a - b) > 3 ? 0.95 : 0) +
              's',
          }}
        />
      ))}
      {points.map(([x, y], j) => (
        <circle
          key={'n' + j}
          cx={x}
          cy={y}
          r={j % 2 ? 3.1 : 2.6}
          fill="currentColor"
          style={{ animationDelay: clusters[j] + 's' }}
        />
      ))}
      {moving && (
        <path
          className="impulse"
          d="M10 88L50 9L90 88M21 67H79"
          pathLength="1"
          fill="none"
          stroke="currentColor"
          strokeWidth="4"
        />
      )}
    </svg>
  );
});
