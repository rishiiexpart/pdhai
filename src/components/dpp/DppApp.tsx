import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Circle, FileUp, Loader2, Moon, Sun, Trash2, X } from "lucide-react";
import "./dpp.css";
import { DppPlayer } from "./DppPlayer";
import { ReviewScreen } from "./ReviewScreen";
import { buildDpp, filesToPages, PIPELINE_STEPS, type Progress } from "./pipeline";
import { deleteDpp, listDpps, loadDpp, saveDpp } from "./storage";
import type { DppMeta, StoredDpp } from "./types";

type Screen = "home" | "progress" | "review" | "player";
type Theme = "system" | "light" | "dark";

export function DppApp() {
  const [screen, setScreen] = useState<Screen>("home");
  const [files, setFiles] = useState<File[]>([]);
  const [dpp, setDpp] = useState<StoredDpp | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [progress, setProgress] = useState<Progress>({ step: 0, fraction: 0 });
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<DppMeta[]>([]);
  const [theme, setTheme] = useState<Theme>("system");
  const running = useRef(false);

  useEffect(() => {
    try {
      const t = localStorage.getItem("dpp-theme");
      if (t === "light" || t === "dark") setTheme(t);
    } catch {
      /* theme falls back to the system setting */
    }
    listDpps().then(setSaved).catch(() => {});
  }, []);

  const refreshList = () => listDpps().then(setSaved).catch(() => {});

  const toggleTheme = () => {
    const prefersDark = typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const isDark = theme === "dark" || (theme === "system" && prefersDark);
    const next: Theme = isDark ? "light" : "dark";
    setTheme(next);
    try {
      localStorage.setItem("dpp-theme", next);
    } catch {
      /* preference is optional */
    }
  };

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const picked = Array.from(list);
    setFiles((prev) => [...prev, ...picked].slice(0, 40));
    setError("");
  };

  const generate = async () => {
    if (running.current || !files.length) return;
    running.current = true;
    setError("");
    setProgress({ step: 0, fraction: 0 });
    setScreen("progress");
    try {
      const pages = await filesToPages(files, setProgress);
      const out = await buildDpp(pages, files[0]?.name ?? "Custom DPP", setProgress);
      setDpp(out.dpp);
      setWarnings(out.warnings);
      setScreen("review");
    } catch (e) {
      setError(e instanceof Error ? e.message : "DPP nahi ban paya. Dobara try karein.");
    } finally {
      running.current = false;
    }
  };

  const startDpp = async () => {
    if (!dpp) return;
    try {
      await saveDpp(dpp);
    } catch {
      setWarnings((w) => [...w, "Is browser mein DPP save nahi ho paya, isliye My DPPs mein nahi dikhega."]);
    }
    setScreen("player");
  };

  const openSaved = async (id: string) => {
    const found = await loadDpp(id).catch(() => null);
    if (!found) return;
    setDpp(found);
    setScreen("player");
  };

  const removeSaved = async (id: string) => {
    await deleteDpp(id).catch(() => {});
    refreshList();
  };

  const backHome = () => {
    setScreen("home");
    setDpp(null);
    refreshList();
  };

  const isDarkNow = theme === "dark" || (theme === "system" && typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches);

  return (
    <div className="dpp-root" data-theme={theme === "system" ? undefined : theme}>
      <div className="wrap">
        <div className="bar">
          {screen === "home" ? (
            <a className="link" href="/"><ArrowLeft size={14} aria-hidden="true" /> PadhAI</a>
          ) : (
            <button className="link" onClick={backHome}><ArrowLeft size={14} aria-hidden="true" /> My DPPs</button>
          )}
          <button className="link" onClick={toggleTheme} aria-label={isDarkNow ? "Light mode" : "Dark mode"}>
            {isDarkNow ? <Sun size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />}
            {isDarkNow ? "Light" : "Dark"}
          </button>
        </div>

        {screen === "home" && (
          <>
            <h1>Create Custom DPP</h1>
            <p className="mu">PDF, photos ya class notes upload karo. Mimi questions nikalegi, crop karegi aur solutions banayegi.</p>
            <label className="drop">
              <FileUp size={28} aria-hidden="true" />
              <b>PDF ya photos chuno</b>
              <span className="hint" style={{ margin: 0 }}>PDF, JPG, PNG (PPT ho to pehle PDF export karo)</span>
              <input
                className="sr"
                type="file"
                multiple
                accept=".pdf,application/pdf,image/jpeg,image/png,image/webp,.ppt,.pptx"
                onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }}
              />
            </label>
            {files.length > 0 && (
              <ul className="files">
                {files.map((f, i) => (
                  <li key={`${f.name}-${i}`}>
                    <span>{f.name}</span>
                    <button className="link" onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label={`${f.name} hatao`}>
                      <X size={12} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {error && <p className="err" role="alert">{error}</p>}
            <div className="row">
              <button className="btn" onClick={generate} disabled={!files.length}>DPP banao</button>
            </div>

            <h2>My DPPs</h2>
            {saved.length === 0 ? (
              <p className="hint">Abhi koi DPP nahi hai. Ye is device ke browser mein save hote hain.</p>
            ) : (
              <>
                <ul className="list">
                  {saved.map((m) => (
                    <li key={m.id}>
                      <div className="grow">
                        <b>{m.title}</b>
                        <span className="hint" style={{ margin: 0 }}>{m.count} questions · {new Date(m.createdAt).toLocaleDateString()}</span>
                      </div>
                      <button className="btn" style={{ flex: "none", padding: "8px 14px" }} onClick={() => openSaved(m.id)}>Kholo</button>
                      <button className="ibtn" onClick={() => removeSaved(m.id)} aria-label={`${m.title} delete karo`}>
                        <Trash2 size={18} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="hint" style={{ marginTop: 8 }}>Ye DPPs sirf is device par save hain.</p>
              </>
            )}
          </>
        )}

        {screen === "progress" && (
          <>
            <h1>DPP ban raha hai</h1>
            <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(((progress.step + progress.fraction) / PIPELINE_STEPS.length) * 100)}>
              <b style={{ width: `${Math.min(100, ((progress.step + progress.fraction) / PIPELINE_STEPS.length) * 100)}%` }} />
            </div>
            <ul className="steps" aria-live="polite">
              {PIPELINE_STEPS.map((label, i) => {
                const state = error ? (i < progress.step ? "ok" : "") : i < progress.step ? "ok" : i === progress.step ? "on" : "";
                return (
                  <li key={label} className={state}>
                    <span className="ic">
                      {state === "ok" ? <Check size={18} aria-hidden="true" /> : state === "on" ? <Loader2 size={18} className="spin" aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}
                    </span>
                    {label}
                    {state === "on" && progress.message ? <span className="hint" style={{ margin: 0 }}>· {progress.message}</span> : null}
                  </li>
                );
              })}
            </ul>
            {error ? (
              <>
                <p className="err" role="alert">{error}</p>
                <div className="row">
                  <button className="btn o" onClick={backHome}>Wapas</button>
                  <button className="btn" onClick={generate}>Dobara try karo</button>
                </div>
              </>
            ) : (
              <p className="hint">Bade files mein kuch minute lag sakte hain. Is page ko khula rakho.</p>
            )}
          </>
        )}

        {screen === "review" && dpp && (
          <ReviewScreen dpp={dpp} warnings={warnings} onChange={setDpp} onStart={startDpp} onCancel={backHome} />
        )}

        {screen === "player" && dpp && <DppPlayer key={dpp.id} dpp={dpp} />}
      </div>
    </div>
  );
}
