import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Loader2, Sparkles, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { sanitizeRichText } from "@/lib/dpp/sanitize";
import type { AnalysisResult } from "@/lib/dpp/schema";
import { imgKey, type StoredDpp } from "./types";

type Ans = { s: number | string; r: "c" | "w" };
type Phase = "home" | "q" | "r";
type Saved = { A: (Ans | null)[]; sp: number[]; sh: boolean[]; cur: number; RT: Record<number, number>; NT: Record<number, string> };
type AnalysisState = { status: "idle" | "loading" | "error" | "done"; data?: AnalysisResult; error?: string };

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function Rich({ html, className }: { html: string; className?: string }) {
  const clean = useMemo(() => sanitizeRichText(html), [html]);
  return <div className={className} dangerouslySetInnerHTML={{ __html: clean }} />;
}

function readSaved(key: string, length: number): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(key) ?? "null") as Saved | null;
    return s && Array.isArray(s.A) && Array.isArray(s.sp) && s.sp.length === length ? s : null;
  } catch {
    return null;
  }
}

function storeRating(dppId: string, qKey: string, v: number, note: string) {
  try {
    const all = JSON.parse(localStorage.getItem("dpp_ratings") ?? "{}") as Record<string, unknown>;
    all[`${dppId}_${qKey}`] = { v, note, t: Date.now() };
    localStorage.setItem("dpp_ratings", JSON.stringify(all));
  } catch {
    /* ratings are optional */
  }
}

export function DppPlayer({ dpp }: { dpp: StoredDpp }) {
  const { Q, S, PRIM, IMG } = dpp;
  const key = `dpp_${dpp.id}`;
  const SEC = useMemo(() => [...new Set(Q.map((o) => o.p))], [Q]);
  const posInSec = useMemo(() => {
    const counts: Record<string, number> = {};
    return Q.map((o) => (counts[o.p] = (counts[o.p] ?? 0) + 1));
  }, [Q]);
  const secN = (s: string) => Q.filter((o) => o.p === s).length;

  const [phase, setPhase] = useState<Phase>("home");
  const [cur, setCur] = useState(0);
  const [A, setA] = useState<(Ans | null)[]>([]);
  const [sh, setSh] = useState<boolean[]>([]);
  const [RT, setRT] = useState<Record<number, number>>({});
  const [NT, setNT] = useState<Record<number, string>>({});
  const [numVal, setNumVal] = useState("");
  const [shown, setShown] = useState(0);
  const [zoomSrc, setZoomSrc] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved | null>(() => readSaved(key, Q.length));
  const [analysis, setAnalysis] = useState<AnalysisState>({ status: "idle" });

  const spRef = useRef<number[]>(Q.map(() => 0));
  const live = useRef({ A, sh, cur, RT, NT, phase });
  useEffect(() => {
    live.current = { A, sh, cur, RT, NT, phase };
  });

  const persist = useCallback(() => {
    const s = live.current;
    try {
      localStorage.setItem(key, JSON.stringify({ A: s.A, sp: spRef.current, sh: s.sh, cur: s.cur, RT: s.RT, NT: s.NT }));
    } catch {
      /* storage can be full or blocked */
    }
  }, [key]);

  useEffect(() => {
    let last = Date.now();
    let ticks = 0;
    const id = setInterval(() => {
      const now = Date.now();
      const dt = (now - last) / 1000;
      last = now;
      const s = live.current;
      if (s.phase !== "q" || s.A[s.cur]) return;
      spRef.current[s.cur] = (spRef.current[s.cur] ?? 0) + dt;
      setShown(spRef.current[s.cur] ?? 0);
      if (++ticks % 20 === 0) persist();
    }, 250);
    const onHide = () => {
      if (document.hidden) persist();
    };
    window.addEventListener("pagehide", persist);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      clearInterval(id);
      window.removeEventListener("pagehide", persist);
      document.removeEventListener("visibilitychange", onHide);
      persist();
    };
  }, [persist]);

  const go = (i: number) => {
    setCur(i);
    setNumVal("");
    setShown(spRef.current[i] ?? 0);
    setPhase("q");
    live.current = { ...live.current, cur: i, phase: "q" };
    persist();
  };

  const start = () => {
    spRef.current = Q.map(() => 0);
    const empty = { A: Q.map(() => null), sh: Q.map(() => false), RT: {}, NT: {} };
    setA(empty.A);
    setSh(empty.sh);
    setRT({});
    setNT({});
    setAnalysis({ status: "idle" });
    live.current = { ...live.current, ...empty };
    go(0);
  };

  const resume = () => {
    if (!saved) return start();
    spRef.current = saved.sp.slice();
    setA(saved.A);
    setSh(saved.sh ?? Q.map(() => false));
    setRT(saved.RT ?? {});
    setNT(saved.NT ?? {});
    live.current = { ...live.current, A: saved.A, sh: saved.sh ?? [], RT: saved.RT ?? {}, NT: saved.NT ?? {} };
    go(Math.min(saved.cur || 0, Q.length - 1));
  };

  const goSection = (s: string) => {
    let i = Q.findIndex((o, j) => o.p === s && !A[j]);
    if (i < 0) i = Q.findIndex((o) => o.p === s);
    go(i);
  };

  const record = (ans: Ans) => {
    const next = A.slice();
    next[cur] = ans;
    setA(next);
    live.current = { ...live.current, A: next };
    persist();
  };

  const pickMcq = (k: number) => {
    const q = Q[cur];
    if (!q || A[cur]) return;
    record({ s: k, r: q.a.includes(k) ? "c" : "w" });
  };

  const submitNumber = () => {
    const q = Q[cur];
    const v = numVal.trim().replace(/[−–—]/g, "-");
    if (!q || A[cur] || v === "" || Number.isNaN(+v)) return;
    record({ s: v, r: q.a.some((x) => Math.abs(x - +v) < 1e-6) ? "c" : "w" });
  };

  const showSolution = () => {
    const next = sh.slice();
    next[cur] = true;
    setSh(next);
    live.current = { ...live.current, sh: next };
    persist();
  };

  const rate = (v: number, note?: string) => {
    const q = Q[cur];
    if (!q) return;
    const nextRT = note === undefined ? { ...RT, [cur]: v } : RT;
    const nextNT = note === undefined ? NT : { ...NT, [cur]: note };
    setRT(nextRT);
    setNT(nextNT);
    live.current = { ...live.current, RT: nextRT, NT: nextNT };
    persist();
    storeRating(dpp.id, `${q.p}_${q.n}`, nextRT[cur] ?? v, nextNT[cur] ?? "");
  };

  const results = () => {
    setPhase("r");
    live.current = { ...live.current, phase: "r" };
    persist();
  };

  const stats = useMemo(() => {
    const c = A.filter((x) => x?.r === "c").length;
    const w = A.filter((x) => x?.r === "w").length;
    const total = spRef.current.reduce((x, y) => x + y, 0);
    return { c, w, sk: Q.length - c - w, total };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [A, phase, Q.length]);

  const requestAnalysis = async () => {
    setAnalysis({ status: "loading" });
    const sp = spRef.current;
    const avg = stats.total / Math.max(1, Q.length);
    const topics = SEC.map((s) => {
      const idx = Q.map((o, i) => (o.p === s ? i : -1)).filter((i) => i >= 0);
      return {
        topic: S[s],
        total: idx.length,
        correct: idx.filter((i) => A[i]?.r === "c").length,
        wrong: idx.filter((i) => A[i]?.r === "w").length,
        skipped: idx.filter((i) => !A[i]).length,
        timeSec: Math.round(idx.reduce((x, i) => x + (sp[i] ?? 0), 0)),
      };
    });
    const describe = (i: number) => ({ topic: S[Q[i]!.p], q: posInSec[i], timeSec: Math.round(sp[i] ?? 0), result: A[i] ? (A[i]!.r === "c" ? "correct" : "wrong") : "skipped" });
    const slowest = Q.map((_, i) => i).sort((x, y) => (sp[y] ?? 0) - (sp[x] ?? 0)).slice(0, 5).map(describe);
    const quickWrong = Q.map((_, i) => i).filter((i) => A[i]?.r === "w" && (sp[i] ?? 0) < avg * 0.6).slice(0, 8).map(describe);
    try {
      const res = await fetch("/api/dpp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "analysis",
          summary: {
            dpp: dpp.title,
            score: stats.c * 4 - stats.w,
            maxScore: Q.length * 4,
            correct: stats.c,
            wrong: stats.w,
            skipped: stats.sk,
            accuracyPercent: stats.c + stats.w ? Math.round((stats.c / (stats.c + stats.w)) * 100) : 0,
            totalTimeSec: Math.round(stats.total),
            avgTimePerQuestionSec: Math.round(avg),
            topics,
            slowest,
            quickWrong,
          },
        }),
      });
      if (!res.ok) throw new Error((await res.text()).slice(0, 200) || "Analysis nahi ban payi.");
      const body = (await res.json()) as { data: AnalysisResult };
      setAnalysis({ status: "done", data: body.data });
    } catch (e) {
      setAnalysis({ status: "error", error: e instanceof Error ? e.message : "Analysis nahi ban payi." });
    }
  };

  const zoomLayer = zoomSrc && (
    <div className="zm" role="dialog" aria-label="Zoomed image" onClick={() => setZoomSrc(null)}>
      <span className="zx">Close</span>
      <img src={zoomSrc} alt="Zoomed" />
    </div>
  );

  if (phase === "home") {
    const attempted = saved ? saved.A.filter(Boolean).length : 0;
    const hasProgress = saved && (attempted > 0 || saved.sp.some((x) => x > 0));
    return (
      <div>
        <h1>DPP: {dpp.title}</h1>
        <p className="mu">
          {dpp.sub}. {Q.length} questions, {SEC.length} topics. Sahi +4, galat −1.
        </p>
        {hasProgress && saved ? (
          <div className="card">
            <p className="q">Aapka DPP adhura hai</p>
            <p className="hint">
              {attempted}/{Q.length} attempt ho chuke hain, aap Q{saved.cur + 1} par the. Time bhi save hai.
            </p>
            <div className="row">
              <button className="btn" onClick={resume}>Resume karo</button>
              <button className="btn o" onClick={() => { setSaved(null); start(); }}>Naya shuru karo</button>
            </div>
            <p className="hint" style={{ marginTop: 8 }}>Naya shuru karne par purana progress mit jayega.</p>
          </div>
        ) : (
          <div className="card">
            <p className="q">Timer apne aap chalega (stopwatch).</p>
            <p className="hint">
              Har question ka time upar dikhta rahega aur last mein table mein milega. Beech mein chhodo to progress apne aap save hota hai, wapas aakar Resume kar sakte ho. Question ya solution par tap karo to bada ho jata hai.
            </p>
            <div className="row">
              <button className="btn" onClick={start}>Start karo</button>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (phase === "r") {
    const rows = SEC.map((s) => {
      const idx = Q.map((o, i) => (o.p === s ? i : -1)).filter((i) => i >= 0);
      const cc = idx.filter((i) => A[i]?.r === "c").length;
      const ww = idx.filter((i) => A[i]?.r === "w").length;
      const t = idx.reduce((x, i) => x + (spRef.current[i] ?? 0), 0);
      const tone = cc === idx.length ? "g" : ww > 0 && cc < ww ? "r" : "y";
      return { s, total: idx.length, cc, ww, t, tone };
    });
    const an = analysis.data;
    const groups: [string, string[] | undefined][] = an
      ? [["Strong topics", an.strong], ["Weak topics", an.weak], ["Slow questions", an.slow], ["Careless mistakes", an.careless], ["Concepts to revise", an.revise], ["Aage kya practise karein (JEE)", an.practice]]
      : [];
    return (
      <div>
        <h1>Result</h1>
        <div className="card">
          <p className="big">
            {stats.c * 4 - stats.w}
            <span className="mu" style={{ fontSize: 18 }}> / {Q.length * 4}</span>
          </p>
          <p>Sahi {stats.c} · Galat {stats.w} · Skip {stats.sk}</p>
          <p className="mu">
            Total time {fmt(stats.total)} · Accuracy {stats.c + stats.w ? Math.round((stats.c / (stats.c + stats.w)) * 100) : 0}%
          </p>
        </div>
        <div className="card" style={{ marginTop: 10 }}>
          <b>Topic-wise</b>
          {rows.map((r) => (
            <div key={r.s} style={{ marginTop: 6 }}>
              <span className={`dot ${r.tone}`} aria-hidden="true" />
              {S[r.s]}: {r.cc}/{r.total} sahi, {r.ww} galat · {fmt(r.t)}
            </div>
          ))}
        </div>
        <h2>Question-wise time (tap karke dekho)</h2>
        <table className="rs">
          <tbody>
            {Q.map((q, i) => (
              <tr key={`${q.p}_${q.n}`} onClick={() => go(i)}>
                <td>Q{i + 1}</td>
                <td className="mu">{S[q.p]} Q{posInSec[i]}</td>
                <td>{A[i] ? (A[i]!.r === "c" ? "Sahi" : "Galat") : "–"}</td>
                <td>{fmt(spRef.current[i] ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="card an" style={{ marginTop: 14 }}>
          <b>Detailed analysis</b>
          {analysis.status === "idle" && (
            <>
              <p className="hint" style={{ marginTop: 6 }}>Mimi aapke attempt se strong aur weak topics, slow questions aur agla practice plan batayegi.</p>
              <div className="row">
                <button className="btn" onClick={requestAnalysis}><Sparkles size={16} aria-hidden="true" /> Analysis banao</button>
              </div>
            </>
          )}
          {analysis.status === "loading" && (
            <p className="hint" role="status" style={{ marginTop: 8 }}><Loader2 size={14} className="spin" aria-hidden="true" style={{ display: "inline", verticalAlign: "-2px" }} /> Mimi analysis bana rahi hai...</p>
          )}
          {analysis.status === "error" && (
            <>
              <p className="err" role="alert" style={{ marginTop: 8 }}>{analysis.error}</p>
              <div className="row"><button className="btn o" onClick={requestAnalysis}>Dobara try karo</button></div>
            </>
          )}
          {an && (
            <div style={{ marginTop: 8 }}>
              {an.summary && <p>{an.summary}</p>}
              {groups.map(([label, list]) =>
                list && list.length ? (
                  <div key={label}>
                    <b>{label}</b>
                    <ul>{list.map((item, i) => <li key={i}>{item}</li>)}</ul>
                  </div>
                ) : null,
              )}
            </div>
          )}
        </div>
        <div className="row"><button className="btn" onClick={start}>Dobara attempt karo</button></div>
        {zoomLayer}
      </div>
    );
  }

  const q = Q[cur];
  if (!q) return null;
  const a = A[cur];
  const answered = !!a;
  const next = cur < Q.length - 1 ? () => go(cur + 1) : results;
  const qImg = IMG[imgKey("q", q.p, q.n)];
  const fImg = IMG[imgKey("f", q.p, q.n)];
  const sImg = IMG[imgKey("s", q.p, q.n)];
  const solutionVisible = answered && (a.r !== "c" || sh[cur]);
  const rating = RT[cur];

  return (
    <div>
      <div className="top">
        <b>Q{cur + 1}/{Q.length}</b>
        <span className="tg">{S[q.p]} · Q{posInSec[cur]}/{secN(q.p)}</span>
        <span className="tm" aria-label="Time on this question">{fmt(shown)}</span>
      </div>
      <div className="secs">
        {SEC.map((s) => (
          <button key={s} className={s === q.p ? "on" : ""} onClick={() => goSection(s)}>
            {S[s]} {Q.filter((o, i) => o.p === s && A[i]).length}/{secN(s)}
          </button>
        ))}
      </div>
      <div className="pal">
        {Q.map((o, i) =>
          o.p === q.p ? (
            <i
              key={i}
              role="button"
              tabIndex={0}
              aria-label={`Question ${posInSec[i]}`}
              onClick={() => go(i)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") go(i); }}
              className={`${i === cur ? "cu " : ""}${A[i] ? A[i]!.r : (spRef.current[i] ?? 0) > 0 ? "sk" : ""}`}
            >
              {posInSec[i]}
            </i>
          ) : null,
        )}
      </div>
      <div className="card">
        <span className="chip">{q.src.trim() || "Question"}</span>
        <span className="chip">{S[q.p]} · Q{posInSec[cur]}</span>
        {qImg ? (
          <div className="qi"><img src={qImg} alt={`Question ${cur + 1}`} onClick={() => setZoomSrc(qImg)} /></div>
        ) : (
          <p className="hint">Question image available nahi hai.</p>
        )}
        {fImg && <div className="qi"><img src={fImg} alt={`Figure for question ${cur + 1}`} onClick={() => setZoomSrc(fImg)} /></div>}

        {q.t === "m" ? (
          <div className="mc">
            {[1, 2, 3, 4].map((k) => {
              let c = "";
              if (answered) c = q.a.includes(k) ? "ok" : a.s === k ? "bad" : "";
              return <button key={k} className={`mb ${c}`} onClick={() => pickMcq(k)} aria-label={`Option ${k}`}>({k})</button>;
            })}
          </div>
        ) : !answered ? (
          <input
            className="ni"
            style={{ marginTop: 12 }}
            inputMode="decimal"
            value={numVal}
            onChange={(e) => setNumVal(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") submitNumber(); }}
            placeholder="Numerical answer likho"
            aria-label="Numerical answer"
          />
        ) : (
          <p className="st">Aapka answer: {a.s}</p>
        )}

        {answered ? (
          <>
            <p className={`st ${a.r}`}>
              {a.r === "c" ? <Check size={16} aria-hidden="true" style={{ display: "inline", verticalAlign: "-3px" }} /> : <X size={16} aria-hidden="true" style={{ display: "inline", verticalAlign: "-3px" }} />}{" "}
              {a.r === "c" ? "Sahi jawab!" : "Galat jawab"}{" "}
              <span className="mu" style={{ fontWeight: 400 }}>· Answer key: {q.k || "–"}</span>
            </p>
            {q.note && !solutionVisible && <div className="note">Dhyan do: {q.note}</div>}
            {solutionVisible ? (
              <>
                <div className="sol">
                  <div className="pr">
                    <b>Concept used:</b>
                    {q.cn && <Rich html={q.cn} />}
                    {PRIM[q.p] && <Rich html={PRIM[q.p]!} />}
                  </div>
                  {sImg ? (
                    <>
                      <b>Sir ka solution:</b>
                      <div className="qi" style={{ marginTop: 6 }}><img src={sImg} alt="Sir ka solution" onClick={() => setZoomSrc(sImg)} /></div>
                    </>
                  ) : (
                    <>
                      <b>Solution</b>
                      <span className="hint" style={{ display: "block" }}>Ye Mimi ka solution hai (file mein sir ka solution nahi tha).</span>
                      {q.own ? <Rich html={q.own} /> : <span className="hint">Is question ka solution abhi available nahi hai.</span>}
                    </>
                  )}
                  {q.note && <div className="note"><b>Mimi ka comparison:</b> {q.note}</div>}
                  {q.kp && <div className="kp"><b>Key point:</b> {q.kp}</div>}
                </div>
                <div className="fb">
                  <span>Ye solution kaisa laga?</span>
                  <button className={`btn o ${rating === 1 ? "on" : ""}`} onClick={() => rate(1)}><ThumbsUp size={14} aria-hidden="true" /> Samajh aaya</button>
                  <button className={`btn o ${rating === -1 ? "on" : ""}`} onClick={() => rate(-1)}><ThumbsDown size={14} aria-hidden="true" /> Samajh nahi aaya</button>
                  {rating === -1 && (
                    <textarea
                      placeholder="Kaunsa step samajh nahi aaya? (optional)"
                      defaultValue={NT[cur] ?? ""}
                      onBlur={(e) => rate(-1, e.target.value)}
                      aria-label="Feedback comment"
                    />
                  )}
                  {rating ? <p className="hint" style={{ width: "100%" }}>Thanks! Feedback save ho gaya.</p> : null}
                </div>
              </>
            ) : (
              <div className="row"><button className="btn o" onClick={showSolution}>Solution dekho</button></div>
            )}
            <div className="row">
              <button className="btn" onClick={next}>{cur < Q.length - 1 ? "Agla question" : "Result dekho"}</button>
            </div>
          </>
        ) : (
          <div className="row">
            {q.t === "n" && <button className="btn" onClick={submitNumber}>Submit</button>}
            <button className="btn o" onClick={next}>Skip</button>
          </div>
        )}
      </div>
      {zoomLayer}
    </div>
  );
}
