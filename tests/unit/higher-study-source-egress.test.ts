import { readFileSync } from "node:fs";
import * as ts from "typescript";
import { describe, expect, it } from "vitest";

const consumers = [
  "src/lib/higher-study/monitoring/runner.ts",
  "src/lib/higher-study/intelligence/collector.ts",
];

function directFetchCalls(path: string): string[] {
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const calls: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "fetch") {
      calls.push(node.getText(source));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return calls;
}

describe("Higher Study outbound source boundary", () => {
  it.each(consumers)("routes %s through the DNS-pinned HTTPS fetcher", (path) => {
    const source = readFileSync(path, "utf8");
    expect(source).toContain("fetchApprovedSource(");
    expect(directFetchCalls(path)).toEqual([]);
  });

  it("uses the same safe fetcher for robots.txt by default", () => {
    const path = "src/lib/higher-study/intelligence/robots.ts";
    const source = readFileSync(path, "utf8");
    expect(source).toContain("fetchApprovedSource(");
    expect(source).toContain("fetchPublicRobots(robotsUrl)");
    // fetchImpl remains an explicit injectable seam for deterministic tests;
    // production defaults never invoke the global fetch implementation.
    expect(source).toContain("fetchImpl(robotsUrl");
    expect(directFetchCalls(path)).toEqual([]);
  });
});
