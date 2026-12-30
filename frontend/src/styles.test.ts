// @ts-expect-error Vite tests run on Node where node:fs is available.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync("src/styles.css", "utf8");

describe("node color accent CSS", () => {
  it("keeps color rules at base specificity so later state borders win", () => {
    const colorRules = [
      ...styles.matchAll(/\.node-card\[data-color="(?:neutral|green|blue|purple|amber|red)"\]\s*\{([^}]*)\}/g),
    ];
    expect(colorRules).toHaveLength(6);
    for (const [, body] of colorRules) {
      expect(body).toContain("border-color: var(--node-accent-border);");
    }

    expect(styles).not.toMatch(/\.node-card\[data-color\]:not\([^)]*\)\s*\{/);
    expect(styles).not.toContain('.node-card.is-center:not(');

    const colorRule = styles.indexOf('.node-card[data-color="green"]');
    for (const selector of [
      ".node-card:hover",
      ".node-card.is-selected",
      ".node-card.is-draft {",
      ".node-card.is-rejected {",
    ]) {
      expect(styles.indexOf(selector)).toBeGreaterThan(colorRule);
    }
  });
});
