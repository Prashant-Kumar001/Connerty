/**
 * The sign-in screen's one memorable moment: a small social graph that draws
 * itself once. Positions are hand-placed (not random) so it composes the same
 * way every time. Edges animate with pathLength=1 + dashoffset; reduced-motion
 * users get the finished picture (see index.css).
 */
const NODES = [
  { id: 'a', x: 90, y: 120, r: 7 },
  { id: 'b', x: 260, y: 70, r: 10 },
  { id: 'c', x: 430, y: 150, r: 6 },
  { id: 'd', x: 170, y: 270, r: 14, hub: true },
  { id: 'e', x: 340, y: 300, r: 8 },
  { id: 'f', x: 520, y: 330, r: 11 },
  { id: 'g', x: 60, y: 400, r: 6 },
  { id: 'h', x: 250, y: 470, r: 9 },
  { id: 'i', x: 440, y: 480, r: 7 },
  { id: 'j', x: 120, y: 560, r: 10 },
  { id: 'k', x: 330, y: 610, r: 6 },
  { id: 'l', x: 520, y: 590, r: 9 },
] as const;

const EDGES: [string, string][] = [
  ['a', 'b'], ['b', 'c'], ['a', 'd'], ['b', 'd'], ['d', 'e'], ['c', 'e'], ['c', 'f'], ['e', 'f'],
  ['d', 'g'], ['d', 'h'], ['e', 'h'], ['e', 'i'], ['f', 'i'], ['g', 'h'], ['g', 'j'], ['h', 'j'],
  ['h', 'k'], ['i', 'k'], ['i', 'l'], ['j', 'k'], ['k', 'l'],
];

const byId = Object.fromEntries(NODES.map((n) => [n.id, n]));

export function ConnectionGraph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 600 680" className={className} fill="none" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
      <g stroke="var(--panel-foreground)" strokeOpacity="0.22" strokeWidth="1.25" strokeLinecap="round">
        {EDGES.map(([from, to], i) => {
          const a = byId[from]!;
          const b = byId[to]!;
          return (
            <line
              key={`${from}${to}`}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              pathLength={1}
              className="graph-edge"
              style={{ '--d': `${0.25 + i * 0.07}s` } as React.CSSProperties}
            />
          );
        })}
      </g>
      {NODES.map((n, i) => {
        const delay = `${0.15 + i * 0.1}s`;
        const hub = 'hub' in n && n.hub;
        return (
          <g key={n.id} style={{ '--d': delay } as React.CSSProperties}>
            {hub && <circle cx={n.x} cy={n.y} r={n.r + 6} fill="var(--primary)" className="graph-halo" />}
            <circle
              cx={n.x}
              cy={n.y}
              r={n.r}
              className="graph-node"
              fill={hub || i % 3 === 0 ? 'var(--primary)' : 'var(--panel)'}
              stroke={hub || i % 3 === 0 ? 'none' : 'var(--panel-foreground)'}
              strokeOpacity="0.6"
              strokeWidth="2"
            />
          </g>
        );
      })}
    </svg>
  );
}
