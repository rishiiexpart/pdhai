import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Circle, FileUp, Loader2, Moon, Sun, Trash2, X } from "lucide-react";
import "./dpp.css";
import { DppPlayer } from "./DppPlayer";
import { ReviewScreen } from "./ReviewScreen";
import { buildDpp, filesToPages, PIPELINE_STEPS, type Progress } from "./pipeline";
import { deleteDpp, listDpps, loadDpp, saveDpp } from "./storage";
import type { DppMeta, StoredDpp } from "./types";
import { CharacterAvatar } from "@/components/ai/CharacterAvatar";
import { supabase } from "@/integrations/supabase/client";

type Screen = "home" | "progress" | "review" | "player";
type Theme = "system" | "light" | "dark";

export function DppApp() {
  const [screen, setScreen] = useState<Screen>("home");
  const [authReady, setAuthReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [dpp, setDpp] = useState<StoredDpp | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [progress, setProgress] = useState<Progress>({ step: 0, fraction: 0 });
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<DppMeta[]>([]);
  const [savedError, setSavedError] = useState("");
  const [savedLoading, setSavedLoading] = useState(true);
  const [theme, setTheme] = useState<Theme>("system");
  const running = useRef(false);

  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active) { setSignedIn(Boolean(data.session?.user)); setAuthReady(true); }
    }).catch(() => { if (active) setAuthReady(true); });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setSignedIn(Boolean(session?.user));
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    try {
      const t = localStorage.getItem("dpp-theme");
      if (t === "light" || t === "dark") setTheme(t);
    } catch {
      /* theme falls back to the system setting */
    }
    void refreshList();
    const refresh = () => { if (document.visibilityState === "visible") void refreshList(); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [signedIn]);

  const refreshList = async () => {
    setSavedLoading(true);
    try { setSaved(await listDpps()); setSavedError(""); }
    catch (e) { setSavedError(e instanceof Error ? e.message : "Saved DPPs could not be opened. Check browser storage permissions."); }
    finally { setSavedLoading(false); }
  };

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
      const nextWarnings = [...out.warnings];
      try {
        await saveDpp(out.dpp);
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (token) {
          await fetch("/api/student/dpp", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ id: out.dpp.id, title: out.dpp.title, count: out.dpp.Q.length }) });
        }
        await refreshList();
      } catch { nextWarnings.push("This DPP could not be saved on this device. Keep this page open and try Start DPP again."); }
      setWarnings(nextWarnings);
      setScreen("review");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The DPP could not be created. Please try again.");
    } finally {
      running.current = false;
    }
  };

  const startDpp = async () => {
    if (!dpp) return;
    try {
      await saveDpp(dpp);
      await refreshList();
    } catch {
      setWarnings((w) => [...w, "This browser could not save the DPP, so it will not appear in My DPPs."]);
      return;
    }
    void navigator.storage?.persist?.().catch(() => false);
    setScreen("player");
  };

  const openSaved = async (id: string) => {
    try {
      const found = await loadDpp(id);
      if (!found) { setSavedError("This DPP is no longer in this browser's storage."); await refreshList(); return; }
      setDpp(found); setScreen("player");
    } catch { setSavedError("This saved DPP could not be opened. Please try again."); }
  };

  const removeSaved = async (id: string) => {
    try { await deleteDpp(id); await refreshList(); }
    catch { setSavedError("This DPP could not be deleted. Please try again."); }
  };

  const backHome = () => {
    setScreen("home");
    setDpp(null);
    refreshList();
  };

  const isDarkNow = theme === "dark" || (theme === "system" && typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches);

  if (!authReady) return <div className="dpp-root"><div className="wrap"><p role="status">Checking your PadhAI account…</p></div></div>;
  if (!signedIn) return (
    <div className="dpp-root"><div className="wrap">
      <div className="bar"><a className="link" href="/"><ArrowLeft size={14} aria-hidden="true" /> PadhAI</a></div>
      <div className="rishi-avatar-row mt-5 mb-3 rounded-2xl border border-sky-200 bg-sky-50 p-3 dark:border-sky-900 dark:bg-sky-950/40">
        <div className="rishi-avatar-frame rishi-avatar-home"><CharacterAvatar character="rishi" className="h-full w-full rounded-full object-cover object-center" /></div>
        <div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-wider text-sky-700 dark:text-sky-300">Your DPP specialist</p><h1 className="m-0 text-2xl font-bold text-slate-900 dark:text-slate-100">Sign in to use Rishi DPP</h1><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Your DPP workspace is linked to your personal account.</p></div>
      </div>
      <a className="btn block text-center" href="/padhai.html?auth=login&amp;returnTo=%2Fcreate-dpp">Login or create account</a>
      <p className="hint">Your existing guest learning pages remain available without login.</p>
    </div></div>
  );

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
            <div className="rishi-avatar-row mt-5 mb-2 rounded-2xl border border-sky-200 bg-sky-50 p-3 dark:border-sky-900 dark:bg-sky-950/40">
              <div className="rishi-avatar-frame rishi-avatar-home">
                <CharacterAvatar character="rishi" className="h-full w-full rounded-full object-cover object-center" />
              </div>
              <div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-wider text-sky-700 dark:text-sky-300">Your DPP specialist</p><h1 className="m-0 text-2xl font-bold text-slate-900 dark:text-slate-100">Create DPP with Rishi</h1><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Accurate question extraction, solutions and practice sheets.</p></div>
            </div>
            <p className="mu">Upload PDFs, photos or class notes. Rishi will extract the questions, crop them and prepare verified solutions.</p>
            <label className="drop">
              <FileUp size={28} aria-hidden="true" />
              <b>PDF ya photos chuno</b>
              <span className="hint" style={{ margin: 0 }}>PDF, JPG, PNG (export PPT to PDF first)</span>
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
              <button className="btn" onClick={generate} disabled={!files.length}>Create DPP</button>
            </div>

            <h2>My DPPs</h2>
            {savedError && <p className="err" role="alert">{savedError}</p>}
            {savedLoading ? <p className="hint">Opening saved DPPs…</p> : saved.length === 0 && !savedError ? (
              <p className="hint">No DPPs yet. They are saved in this device's browser.</p>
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
                      <button className="ibtn" onClick={() => removeSaved(m.id)} aria-label={`Delete ${m.title}`}>
                        <Trash2 size={18} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="hint" style={{ marginTop: 8 }}>These DPPs are saved on this device only.</p>
              </>
            )}
          </>
        )}

        {screen === "progress" && (
          <>
            <div className="rishi-avatar-row mb-4 rounded-2xl border border-sky-200 bg-sky-50 p-3 dark:border-sky-900 dark:bg-sky-950/40"><div className="rishi-avatar-frame rishi-avatar-progress"><CharacterAvatar character="rishi" className="h-full w-full rounded-full object-cover object-center" /></div><div className="min-w-0"><p className="m-0 text-xs font-semibold uppercase tracking-wider text-sky-700 dark:text-sky-300">Rishi is working</p><h1 className="m-0 text-xl font-bold">Creating your DPP</h1></div></div>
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
                  <button className="btn" onClick={generate}>Try again</button>
                </div>
              </>
            ) : (
              <p className="hint">Large files can take a few minutes. Keep this page open.</p>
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
