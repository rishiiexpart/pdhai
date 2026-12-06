import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

type App = {
  ST: { mode: string; slides: { title: string; points: string; say: string }[]; i: number };
  SL: { state: string };
  slLoad: () => Promise<boolean>;
  stShow: () => void;
  S: { view: string; exam: string | null; board: string | null; cls: number | null; stream: string | null; prog: { doneCh: string[]; tests: number } };
  saveProg: () => void;
};

const html = readFileSync("public/padhai.html", "utf8");

function boot(stored?: string): App {
  const body = html.split("<body>")[1]?.split("<script>")[0];
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  if (!body || !script) throw new Error("Student app missing");
  document.body.innerHTML = body;
  localStorage.clear();
  localStorage.setItem("padhai-board-mode", JSON.stringify("simple"));
  if (stored) localStorage.setItem("padhai-board-mode-v2", JSON.stringify(stored));
  return new Function("window", "document", "localStorage", script + "\nreturn {ST, SL, slLoad, stShow, S, saveProg};")(window, document, localStorage) as App;
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

describe("Student profile and exam-isolated progress", () => {
  it("asks a first-time student to select one exam before showing the dashboard", () => {
    const app = boot();
    expect(app.S.view).toBe("profile");
    expect(document.querySelector("#main")?.textContent).toContain("Aap kis exam ki preparation kar rahe hain?");
    expect(localStorage.getItem("padhai-student-profile-v1")).toBeNull();
  });

  it("saves the selected JEE exam locally and opens only its dashboard", () => {
    const app = boot();
    [...document.querySelectorAll<HTMLButtonElement>("#main .tile")].find(button => button.textContent?.includes("JEE"))?.click();
    expect(app.S.exam).toBe("jee");
    expect(JSON.parse(localStorage.getItem("padhai-student-profile-v1") || "{}").exam).toBe("jee");
    expect(document.querySelector("#main")?.textContent).toContain("JEE Preparation");
    expect(document.querySelector("#main")?.textContent).not.toContain("NEET Preparation");
  });

  it("keeps JEE and NEET progress in separate local records when the student changes exam", () => {
    const app = boot();
    [...document.querySelectorAll<HTMLButtonElement>("#main .tile")].find(button => button.textContent?.includes("JEE"))?.click();
    app.S.prog.doneCh.push("Physics::Laws of Motion");
    app.S.prog.tests = 2;
    app.saveProg();

    [...document.querySelectorAll<HTMLButtonElement>("#hd button")].find(button => button.textContent === "Change exam")?.click();
    [...document.querySelectorAll<HTMLButtonElement>("#main .tile")].find(button => button.textContent?.includes("NEET"))?.click();
    expect(app.S.prog.doneCh).toEqual([]);
    expect(app.S.prog.tests).toBe(0);
    app.S.prog.tests = 1;
    app.saveProg();

    [...document.querySelectorAll<HTMLButtonElement>("#hd button")].find(button => button.textContent === "Change exam")?.click();
    [...document.querySelectorAll<HTMLButtonElement>("#main .tile")].find(button => button.textContent?.includes("JEE"))?.click();
    expect(app.S.prog.doneCh).toEqual(["Physics::Laws of Motion"]);
    expect(app.S.prog.tests).toBe(2);
  });

  it("collects board, class and stream before creating the board-specific profile", () => {
    const app = boot();
    [...document.querySelectorAll<HTMLButtonElement>("#main .tile")].find(button => button.textContent?.includes("Board"))?.click();
    [...document.querySelectorAll<HTMLButtonElement>("#main .tile")].find(button => button.textContent?.includes("ASSEB"))?.click();
    [...document.querySelectorAll<HTMLButtonElement>("#main .tile")].find(button => button.textContent?.includes("Class 11"))?.click();
    [...document.querySelectorAll<HTMLButtonElement>("#main .tile")].find(button => button.textContent?.includes("Science"))?.click();
    expect(app.S.exam).toBe("board");
    expect(app.S.board).toBe("asseb");
    expect(app.S.cls).toBe(11);
    expect(app.S.stream).toBe("Science");
  });
});

describe("SmartLearn board mode", () => {
  it("defaults every student to SmartLearn and ignores the old key", () => {
    const app = boot();
    expect(app.ST.mode).toBe("smartlearn");
    expect(document.querySelector("#stMode")?.textContent).toContain("SmartLearn");
  });

  it("keeps Visual when the student chose it", () => {
    expect(boot("visual").ST.mode).toBe("visual");
  });

  it("falls back to Visual without errors when canvas is unavailable", async () => {
    const app = boot();
    app.ST.slides = [{ title: "Ohm's law", points: "V = IR\nCurrent is flow of charge", say: "Voltage equals current times resistance." }];
    app.ST.i = 0;
    expect(() => app.stShow()).not.toThrow();
    expect(await app.slLoad()).toBe(false);
    expect(app.SL.state).toBe("failed");
    expect(document.querySelector("#stSlide")?.classList.contains("sl-on")).toBe(false);
    expect(document.querySelectorAll("#stBody .bd-line")).toHaveLength(2);
  });

  it("toggles modes with the new key only", () => {
    const app = boot();
    (document.querySelector("#stMode") as HTMLButtonElement).click();
    expect(app.ST.mode).toBe("visual");
    expect(localStorage.getItem("padhai-board-mode-v2")).toBe('"visual"');
    expect(localStorage.getItem("padhai-board-mode")).toBe('"simple"');
  });

  it("passes AI-selected visual metadata to the supplied classroom iframe", () => {
    expect(html).toContain("visual: ST.slides[ST.i]?.visual || 'auto'");
    expect(html).toContain("visualMatch?.[1] || 'auto'");
    expect(html).toContain("const src = '/mimi-classroom.html';");
    expect(html).not.toContain("'/scenes/host.html'");
    expect(html).not.toContain("fetch('/scenes/explorers.json')");
    const classroom = readFileSync("public/mimi-classroom.html", "utf8");
    expect(classroom).toContain('allowed.includes(data.visual) ? data.visual : "concept"');
  });

  it("keeps the approved landscape classroom controls and layout", () => {
    expect(html).toContain('@media (orientation:landscape)');
    expect(html).toContain('id="stResetBoard"');
    expect(html).toContain('id="stAsk"');
    expect(html).toContain('id="stReplay"');
    expect(html).toContain('id="stReset"');
  });

  it("creates a topic-specific multiple-choice check after the final slide", () => {
    expect(html).toContain("async function slGenerateQuiz()");
    expect(html).toContain("if (ST.i === ST.slides.length - 1) slGenerateQuiz();");
    expect(html).toContain("slSend('quiz', quiz)");
  });

  it("requests landscape mode on supported touch devices without blocking lesson entry", () => {
    expect(html).toContain("function stEnterLandscape()");
    expect(html).toContain("screen.orientation?.lock?.('landscape')");
  });

  it("wraps long chalkboard points inside the board and targets the first wrapped line", () => {
    const classroom = readFileSync("public/mimi-classroom.html", "utf8");
    expect(classroom).toContain("function wrapText(ctx,text,maxWidth=580)");
    // Text is sized from the board, shrunk until it fits, and clipped to the board rectangle.
    expect(classroom).toContain("const wrapped=wrapText(cx,l.t,wrapW)");
    expect(classroom).toContain("fs*=.92;");
    expect(classroom).toContain("cx.rect(LY.bd.x,LY.bd.y,LY.bd.w,LY.bd.h); cx.clip();");
  });

  it("keeps the mobile iframe visible and stacks subtitle and classroom controls", () => {
    expect(html).toContain("#slHost { width:100%; height:100%; min-height:0; flex:1 1 auto; aspect-ratio:auto; max-height:none;");
    expect(html).toContain(".st-bottom-bar{display:flex;flex-direction:column");
    expect(html).toContain(".st-sub{width:100%;min-height:42px;max-height:none;font-size:.82rem");
    expect(html).toContain('id="stVoice"');
    expect(html).toContain('id="stMode"');
  });

  it("uses a forward relaxed hand and a short pointer aimed at the board target", () => {
    const classroom = readFileSync("public/mimi-classroom.html", "utf8");
    expect(classroom).toContain("hf={x:22,y:-80};");
    expect(classroom).toContain('hf={x:68,y:-130};tool="stick";toolLen=80;');
    expect(classroom).toContain("dx=.5;dy=.866;");
    expect(classroom).not.toContain("clamp(d-.85*108,30,300)");
  });


  it("fits the embedded classroom canvas to both iframe width and height without cropping", () => {
    const classroom = readFileSync("public/mimi-classroom.html", "utf8");
    expect(classroom).toContain("const h=embedded?Math.max(120,stage.clientHeight||window.innerHeight):w*540/960;");
    expect(classroom).toContain("SCALE=Math.min(w/LY.W,h/LY.H)");
    expect(classroom).toContain("body.embedded .stagewrap{position:fixed;inset:0");
    expect(classroom).toContain("new ResizeObserver(scheduleResize)");
    expect(classroom).toContain("const W=960*Math.max(1,aspect/(16/9)), sx=W/960;");
    expect(classroom).toContain("body.embedded .stagewrap{flex:1 1 auto;min-height:0;height:100%");
    expect(html).toContain("height:100%;min-height:0;border:0;border-radius:12px");
    expect(html).not.toContain("height:clamp(580px,72vw,680px)");
  });

  it("opens the doubt composer as a full-screen slide-up sheet and returns to the same board", () => {
    expect(html).toContain('class="ask-row doubt-screen" id="stDoubt"');
    expect(html.indexOf('id="stDoubt"')).toBeGreaterThan(html.indexOf('</section>'));
    expect(html).toContain("document.body.classList.add('mimi-doubt-open');");
    expect(html).toContain("document.body.classList.remove('mimi-doubt-open');");
    expect(html).toContain('id="stDoubtExit"');
    expect(html).toContain("transform:translateY(105%)");
    expect(html).toContain(".doubt-screen.is-open{transform:translateY(0)");
    expect(html).toContain("function stCloseDoubt(immediate=false)");
    expect(html).toContain("$('#stDoubtAnswer').textContent = 'Mimi: ' + ans;");
  });

  it("loads one shared Mimi voice controller for chat and SmartLearn without model downloads", () => {
    const voice = readFileSync("public/mimi-voice.js", "utf8");
    const classroom = readFileSync("public/mimi-classroom.html", "utf8");
    expect(html).toContain('<script src="/mimi-voice.js"></script>');
    expect(classroom).toContain('<script src="/mimi-voice.js"></script>');
    expect(html).toContain("window.PadhAIMimiVoice.speak(text");
    expect(classroom).toContain("window.PadhAIMimiVoice.speak(text");
    expect(voice).toContain("const EMOTION");
    expect(voice).toContain("function chooseVoice(lang)");
    expect(voice).not.toContain("indexedDB");
    expect(voice).not.toContain("localStorage");
  });

  it("does not let embedded SmartLearn cancel parent-page narration", () => {
    const classroom = readFileSync("public/mimi-classroom.html", "utf8");
    expect(classroom).toContain('if(!document.body.classList.contains("embedded")) window.PadhAIMimiVoice?.stop();');
  });

  it("restarts Mimi speech from a direct voice-button or play-button interaction", () => {
    expect(html).toContain("if (ST.slides[ST.i] && ST.sents.length) stPlayFrom(Math.min(ST.si, ST.sents.length - 1));");
    expect(html).toContain("speechSynthesis.resume();");
    expect(html).toContain("!speechSynthesis.speaking && ST.slides[ST.i] && ST.sents.length");
  });


  it("cancels an in-flight classroom iframe when switching to Visual or leaving SmartLearn", () => {
    expect(html).toContain("SL.frame = frame;");
    expect(html).toContain("if (SL.frame !== frame || ST.mode !== 'smartlearn' || !frame.isConnected)");
    expect(html).toContain("if (ST.mode === 'visual') { slOff();");
    expect(html).toContain("stStop();\n      slOff();\n      stCloseDoubt(true);");
  });

  it("clears stale iframe state and its timeout when SmartLearn loading fails", () => {
    expect(html).toContain("SL.promise = null;");
    expect(html).toContain("clearTimeout(timeoutId);");
    expect(html).toContain("if (SL.frame === frame && !SL.ready) slOff();");
    expect(html).toContain("frame.onerror = () => { if (SL.frame === frame) slOff(); finish(false); };");
  });

  it("never injects a bare <script> tag that would break the page tests", () => {
    expect(html.match(/<script>/g)).toHaveLength(1);
  });
});
