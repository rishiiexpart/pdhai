import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runInNewContext } from "node:vm";

const formulaSource = readFileSync("public/scenes/formula.js", "utf8");
const parserSource = formulaSource.slice(0, formulaSource.indexOf("const el=")).replaceAll("export function ", "function ");
const { evaluateExpression, parseExpression } = runInNewContext(parserSource + "\n({ evaluateExpression, parseExpression })") as {
  evaluateExpression: (rpn: unknown[], vars?: Record<string, number>) => number;
  parseExpression: (expression: string, names?: string[]) => unknown[];
};

type Variable = { name: string; label: string; min: number; max: number; value: number };
type Explorer = { reviewStatus: string } & (
  | { scene: "formula"; spec: { type: string; variables: Variable[]; output: { expr: string }; graphVar: string } }
  | { scene: "stages"; spec: { layout: string; stages: { label: string; caption: string }[] } }
);
const catalogue = JSON.parse(readFileSync("public/scenes/explorers.json", "utf8")) as Record<string, Explorer | null>;
const appHtml = readFileSync("public/padhai.html", "utf8");

function readTopics() {
  const start = appHtml.indexOf("const TOPICS =");
  const open = appHtml.indexOf("{", start);
  let depth = 0, quote = "", escaped = false, end = -1;
  for (let i = open; i < appHtml.length; i++) {
    const c = appHtml[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) { end = i + 1; break; }
  }
  if (end < 0) throw new Error("TOPICS catalogue could not be parsed");
  return JSON.parse(appHtml.slice(open, end)) as Record<string, string[]>;
}

describe("Safe formula expression parser", () => {
  it("evaluates arithmetic, precedence, variables and signed powers", () => {
    expect(evaluateExpression(parseExpression("m*a", ["m", "a"]), { m: 3, a: 4 })).toBe(12);
    expect(evaluateExpression(parseExpression("2+3*4"))).toBe(14);
    expect(evaluateExpression(parseExpression("-2^2"))).toBe(-4);
    expect(evaluateExpression(parseExpression("2^-2"))).toBe(0.25);
  });

  it("supports the allow-listed functions and constants", () => {
    expect(evaluateExpression(parseExpression("sin(pi/2)"))).toBeCloseTo(1);
    expect(evaluateExpression(parseExpression("sqrt(9)+abs(-2)"))).toBe(5);
    expect(evaluateExpression(parseExpression("ln(e)+log(100)+cos(0)+exp(0)"))).toBeCloseTo(5);
  });

  it("rejects unknown names, invalid syntax, unsupported characters and unsafe code", () => {
    for (const expression of ["mystery(x)", "x+unknown", "2+*3", "sin(1", "1)", "2 @ 3", "eval(1)"]) {
      expect(() => parseExpression(expression, ["x"])).toThrow();
    }
    expect(() => parseExpression("x", ["x"])).not.toThrow();
    expect(readFileSync("public/scenes/formula.js", "utf8")).not.toMatch(/\beval\s*\(|new Function/);
  });

  it("handles division by zero and non-finite results as errors", () => {
    expect(() => evaluateExpression(parseExpression("1/x", ["x"]), { x: 0 })).toThrow(/Division by zero/);
    expect(() => evaluateExpression(parseExpression("sqrt(x)", ["x"]), { x: -1 })).toThrow(/finite/);
  });
});

describe("Interactive explorer catalogue", () => {
  it("has an entry for every topic in TOPICS (null is an intentional fallback)", () => {
    const topics = readTopics();
    const expected = Object.entries(topics).flatMap(([chapter, names]) => names.map(name => chapter + "::" + name));
    expect(Object.keys(catalogue).sort()).toEqual(expected.sort());
  });

  it("validates every formula specification and samples its full variable grid", () => {
    for (const [key, entry] of Object.entries(catalogue)) {
      if (entry?.scene !== "formula") continue;
      const spec = entry.spec;
      expect(entry.reviewStatus).toBe("draft");
      expect(spec.type).toBe("formula");
      expect(spec.variables.length).toBeGreaterThanOrEqual(1);
      expect(spec.variables.length).toBeLessThanOrEqual(3);
      const names = spec.variables.map(v => v.name);
      const program = parseExpression(spec.output.expr, names);
      expect(names).toContain(spec.graphVar);
      for (const v of spec.variables) {
        expect(v.label).toBeTruthy();
        expect(v.max).toBeGreaterThan(v.min);
        expect(v.value).toBeGreaterThanOrEqual(v.min);
        expect(v.value).toBeLessThanOrEqual(v.max);
      }
      const points = spec.variables.map(v => [v.min, (v.min + v.max) / 2, v.max]);
      const visit = (index: number, values: Record<string, number>) => {
        if (index === spec.variables.length) {
          expect(Number.isFinite(evaluateExpression(program, values)), key).toBe(true);
          return;
        }
        const variable = spec.variables[index];
        const samples = points[index];
        if (!variable || !samples) throw new Error("Missing variable samples: " + key);
        for (const value of samples) visit(index + 1, { ...values, [variable.name]: value });
      };
      visit(0, {});
    }
  });

  it("validates all stage specifications and keeps null topics on fallback", () => {
    for (const [key, entry] of Object.entries(catalogue)) {
      if (!entry) continue;
      expect(entry.reviewStatus).toBe("draft");
      if (entry.scene === "stages") {
        expect(["flow", "timeline", "cycle"]).toContain(entry.spec.layout);
        expect(entry.spec.stages.length).toBeGreaterThanOrEqual(3);
        expect(entry.spec.stages.length).toBeLessThanOrEqual(7);
        expect(entry.spec.stages.every(s => s.label.trim() && s.caption.trim()), key).toBe(true);
      }
    }
    expect(appHtml).toContain("entry?.scene ? '/scenes/host.html' : '/mimi-classroom.html'");
    expect(appHtml).toContain("entry?.spec || null");
  });
});
