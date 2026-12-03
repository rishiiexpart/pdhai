import { Trash2 } from "lucide-react";
import { sanitizeRichText } from "@/lib/dpp/sanitize";
import { imgKey, type PlayerQ, type StoredDpp } from "./types";

function Rich({ html }: { html: string }) {
  return <div dangerouslySetInnerHTML={{ __html: sanitizeRichText(html) }} />;
}

type Props = {
  dpp: StoredDpp;
  warnings: string[];
  onChange: (next: StoredDpp) => void;
  onStart: () => void;
  onCancel: () => void;
};

export function ReviewScreen({ dpp, warnings, onChange, onStart, onCancel }: Props) {
  const update = (index: number, patch: Partial<PlayerQ>) =>
    onChange({ ...dpp, Q: dpp.Q.map((q, i) => (i === index ? { ...q, ...patch } : q)) });

  const remove = (index: number) => {
    const target = dpp.Q[index];
    if (!target) return;
    const IMG = { ...dpp.IMG };
    for (const kind of ["q", "s", "f"] as const) delete IMG[imgKey(kind, target.p, target.n)];
    onChange({ ...dpp, Q: dpp.Q.filter((_, i) => i !== index), IMG });
  };

  const counts: Record<string, number> = {};

  return (
    <div>
      <h1>Review answer key</h1>
      <p className="mu">
        AI can misread a question. Check the answer key for every question; fix it or remove the question if it is wrong. Found {dpp.Q.length} questions.
      </p>
      {warnings.map((w) => (
        <div key={w} className="warn" role="status">{w}</div>
      ))}
      {dpp.Q.map((q, i) => {
        counts[q.p] = (counts[q.p] ?? 0) + 1;
        const img = dpp.IMG[imgKey("q", q.p, q.n)];
        const figure = dpp.IMG[imgKey("f", q.p, q.n)];
        const teacherSolution = dpp.IMG[imgKey("s", q.p, q.n)];
        return (
          <div key={`${q.p}_${q.n}`} className="card rv">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <span className="chip" style={{ margin: 0 }}>{dpp.S[q.p]} · Q{counts[q.p]}</span>
              <button className="ibtn" onClick={() => remove(i)} aria-label={`Delete question ${i + 1}`}>
                <Trash2 size={18} aria-hidden="true" />
              </button>
            </div>
            {img && <div className="qi" style={{ marginTop: 8 }}><img src={img} alt={`Question ${i + 1}`} /></div>}
            {figure && <div className="qi"><img src={figure} alt={`Figure for question ${i + 1}`} /></div>}
            <details style={{ marginTop: 10 }}>
              <summary>{teacherSolution ? "Preview teacher's solution" : "Preview Mimi's solution"}</summary>
              {teacherSolution ? (
                <div className="qi" style={{ marginTop: 8 }}><img src={teacherSolution} alt={`Teacher solution for question ${i + 1}`} /></div>
              ) : (
                <div style={{ marginTop: 8 }}>
                  {q.cn && <Rich html={q.cn} />}
                  {q.own ? <Rich html={q.own} /> : <p className="hint">No generated solution is attached.</p>}
                  {q.kp && <p className="hint"><b>Key point:</b> {q.kp}</p>}
                </div>
              )}
            </details>
            <div className="ans">
              <span>Answer key:</span>
              {q.t === "m" ? (
                [1, 2, 3, 4].map((k) => (
                  <button key={k} className={q.a.includes(k) ? "on" : ""} aria-pressed={q.a.includes(k)} onClick={() => update(i, { a: [k], k: `(${k})` })}>
                    {k}
                  </button>
                ))
              ) : (
                <input
                  inputMode="decimal"
                  defaultValue={q.a[0] ?? ""}
                  aria-label={`Question ${i + 1} numerical answer`}
                  onBlur={(e) => {
                    const v = e.target.value.trim().replace(/[−–—]/g, "-");
                    if (v !== "" && !Number.isNaN(+v)) update(i, { a: [+v], k: v });
                  }}
                />
              )}
              <button
                className="on"
                style={{ background: "transparent", color: "var(--mu)", borderColor: "var(--bd)", fontWeight: 600, fontSize: 12, padding: "0 10px" }}
                onClick={() => update(i, { t: q.t === "m" ? "n" : "m", a: [], k: "" })}
              >
                {q.t === "m" ? "MCQ" : "Numerical"}
              </button>
            </div>
            {!q.a.length && <p className="hint" style={{ marginTop: 6 }}>No answer key found. Set it above.</p>}
            {q.note && <div className="note">{q.note}</div>}
          </div>
        );
      })}
      <div className="row">
        <button className="btn o" onClick={onCancel}>Cancel</button>
        <button className="btn" onClick={onStart} disabled={!dpp.Q.length || dpp.Q.some((q) => !q.a.length)}>Start DPP</button>
      </div>
      {dpp.Q.some((q) => !q.a.length) && <p className="hint" style={{ marginTop: 8 }}>Set the answer key for every question, or delete the question, before starting.</p>}
    </div>
  );
}
