import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

type App = {
  ST: { mode: string; slides: { title: string; points: string; say: string }[]; i: number };
  SL: { state: string };
  slLoad: () => Promise<boolean>;
  stShow: () => void;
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
  return new Function("window", "document", "localStorage", script + "\nreturn {ST, SL, slLoad, stShow};")(window, document, localStorage) as App;
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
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
    expect(html).toContain("frame.src = '/mimi-classroom.html'");
    expect(html).toContain('data.visual) ? data.visual : "concept"');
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

  it("never injects a bare <script> tag that would break the page tests", () => {
    expect(html.match(/<script>/g)).toHaveLength(1);
  });
});
