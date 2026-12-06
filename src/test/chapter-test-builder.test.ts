import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

type App = {
  S: { view: string; exam: string | null; sub: { name: string } | null; ch: string | null; activeTest: any };
  render: () => void;
};

const html = readFileSync("public/padhai.html", "utf8");

function boot(): App {
  const body = html.split("<body>")[1]?.split("<script>")[0];
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  if (!body || !script) throw new Error("Student app missing");
  document.body.innerHTML = body;
  localStorage.clear();
  localStorage.setItem("padhai-student-profile-v1", JSON.stringify({ exam: "jee" }));
  return new Function("window", "document", "localStorage", script + "\nreturn {S, render};")(window, document, localStorage) as App;
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

describe("Chapter test builder", () => {
  it("offers a direct chapter test and only uses the exact selected JEE chapter", () => {
    const app = boot();
    app.S.sub = { name: "Physics" };
    app.S.ch = "Laws of Motion";
    app.S.view = "chaptertest";
    app.render();

    expect(document.querySelector("#main")?.textContent).toContain("Direct chapter test");
    const count = document.querySelector<HTMLInputElement>("#main input[type=number]");
    if (count) count.value = "1";
    count?.dispatchEvent(new Event("change"));
    const start = document.querySelector<HTMLButtonElement>("#main .test-primary");
    expect(start?.disabled).toBe(false);
    start?.click();

    expect(app.S.view).toBe("testSession");
    expect(document.querySelector("#main")?.textContent).toContain("Three blocks of 5 kg");
    expect(app.S.activeTest.questions).toHaveLength(1);
    expect(app.S.activeTest.questions[0].ch).toBe("Laws of Motion");
  });

  it("allows a partial test with multiple selected chapters without pulling other chapters", () => {
    const app = boot();
    app.S.sub = { name: "Physics" };
    app.S.ch = "Laws of Motion";
    app.S.view = "chaptertest";
    app.render();

    const selects = document.querySelectorAll<HTMLSelectElement>("#main select");
    selects[0].value = "partial";
    selects[0].dispatchEvent(new Event("change"));
    const rotation = [...document.querySelectorAll<HTMLInputElement>("#main .test-chapter-choice input")]
      .find(input => input.value === "Physics::Rotational Motion");
    expect(rotation).toBeTruthy();
    if (rotation) {
      rotation.checked = true;
      rotation.dispatchEvent(new Event("change"));
    }

    const count = document.querySelector<HTMLInputElement>("#main input[type=number]");
    if (count) count.value = "1";
    count?.dispatchEvent(new Event("change"));
    document.querySelector<HTMLButtonElement>("#main .test-primary")?.click();
    expect(app.S.view).toBe("testSession");
    expect(app.S.activeTest.selected).toEqual(expect.arrayContaining([
      { sub: "Physics", ch: "Laws of Motion" },
      { sub: "Physics", ch: "Rotational Motion" }
    ]));
    expect(app.S.activeTest.questions.every((q: any) => ["Laws of Motion", "Rotational Motion"].includes(q.ch))).toBe(true);
  });

  it("allows a requested count larger than the saved bank and offers extra practice", () => {
    const app = boot();
    app.S.sub = { name: "Physics" };
    app.S.ch = "Rotational Motion";
    app.S.view = "chaptertest";
    app.render();

    const count = document.querySelector<HTMLInputElement>("#main input[type=number]");
    if (count) count.value = "5";
    count?.dispatchEvent(new Event("change"));
    expect(document.querySelector<HTMLButtonElement>("#main .test-primary")?.disabled).toBe(false);
    expect(document.querySelector<HTMLButtonElement>("#main .test-primary")?.textContent).toContain("Generate extra practice");
  });

  it("shows the selected exam's official paper archive with a clear import-status note", () => {
    const app = boot();
    app.S.view = "chaptertest";
    app.render();

    const archive = document.querySelector("#main .test-result");
    expect(archive?.textContent).toContain("Official question-paper archives");
    expect(archive?.textContent).toContain("not yet imported into PadhAI");
    const links = [...document.querySelectorAll<HTMLAnchorElement>("#main a")];
    expect(links.some(link => link.href.includes("jeemain.nta.nic.in"))).toBe(true);
  });

  it("opens the customizer directly instead of listing preset chapter tests", () => {
    const app = boot();
    app.S.view = "tests";
    app.render();

    expect(app.S.view).toBe("chaptertest");
    expect(app.S.sub).toBeNull();
    expect(app.S.ch).toBeNull();
    expect(document.querySelector("#main")?.textContent).toContain("Customise your test");
    expect(document.querySelector("#main")?.textContent).not.toContain("Laws of Motion Test");
    expect(document.querySelector("#main")?.textContent).not.toContain("Rotational Motion Test");
    expect(document.querySelector("#main")?.textContent).toContain("Select chapters");
  });

  it("shows a resume action before the customizer when an unfinished test exists", () => {
    const app = boot();
    app.S.activeTest = {
      selected: [{ sub: "Physics", ch: "Laws of Motion" }],
      questions: [{ q: "Saved question", opts: ["A", "B"], ans: 0, exp: "Explanation" }],
      answers: {}, remainingSeconds: 120, completed: false
    };
    app.S.view = "tests";
    app.render();

    expect(document.querySelector("#main")?.textContent).toContain("Resume your previous test");
    const resume = [...document.querySelectorAll<HTMLButtonElement>("#main button")]
      .find(button => button.textContent === "Resume test");
    expect(resume).toBeTruthy();
    resume?.click();
    expect(app.S.view).toBe("testSession");
    expect(document.querySelector("#main")?.textContent).toContain("Saved question");
  });

  it("filters difficulty and exam instead of using unrelated fallback questions", () => {
    const app = boot();
    app.S.sub = { name: "Physics" };
    app.S.ch = "Laws of Motion";
    app.S.view = "chaptertest";
    app.render();

    const selects = document.querySelectorAll<HTMLSelectElement>("#main select");
    selects[1].value = "easy";
    selects[1].dispatchEvent(new Event("change"));
    expect(document.querySelector<HTMLButtonElement>("#main .test-primary")?.disabled).toBe(false);
    expect(document.querySelector<HTMLButtonElement>("#main .test-primary")?.textContent).toContain("Generate extra practice");
    expect(document.querySelector("#main")?.textContent).not.toContain("What is the best way to solve a tough question");
  });
});
