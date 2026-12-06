import { useAppStore } from '../store/useAppStore';

interface Props {
  edgeIndex: number;
  currentWidthM: number;
}

export default function RoadSensitivityTable({ edgeIndex, currentWidthM }: Props) {
  const rows = useAppStore((s) => s.sensitivityRows);
  const loading = useAppStore((s) => s.sensitivityLoading);
  const updateEdge = useAppStore((s) => s.updateEdge);

  if (loading && rows.length === 0) {
    return (
      <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 8 }}>
        Computing road-width sensitivity...
      </div>
    );
  }
  if (rows.length === 0) return null;

  return (
    <div
      data-testid="road-sensitivity-table"
      style={{
        marginTop: 8,
        paddingTop: 8,
        borderTop: '1px solid var(--border)',
      }}
    >
      <div style={{ fontSize: 12, fontWeight: 500, marginBottom: 4 }}>
        Sensitivity along Edge #{edgeIndex + 1} road width
      </div>
      <table className="data-table" style={{ fontSize: 11 }}>
        <thead>
          <tr>
            <th>ROW</th>
            <th className="num">Max GFA</th>
            <th className="num">Max ht</th>
            <th>Gate flips</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const isCurrent = Math.abs(r.widthM - currentWidthM) < 0.25;
            return (
              <tr
                key={r.widthM}
                onClick={() => updateEdge(edgeIndex, { role: 'road', roadWidthM: r.widthM })}
                style={{
                  cursor: 'pointer',
                  background: isCurrent ? 'var(--accent-soft)' : undefined,
                  fontWeight: isCurrent ? 600 : 400,
                }}
                title={`Click to apply ${r.widthM} m width`}
                data-testid={`sensitivity-row-${r.widthM}`}
              >
                <td className="mono">{r.widthM}m</td>
                <td className="num mono">{r.maxGfaSqm.toLocaleString()}</td>
                <td className="num mono">{r.maxHeightM.toFixed(1)}m</td>
                <td style={{ fontSize: 10 }}>
                  {isCurrent ? (
                    <span className="badge info">current</span>
                  ) : r.flippedGates.length > 0 ? (
                    <span style={{ color: r.highRiseAllowed ? 'var(--pass)' : 'var(--warn)' }}>
                      {r.flippedGates.join('; ')}
                    </span>
                  ) : (
                    <span style={{ color: 'var(--text-muted)' }}>—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
