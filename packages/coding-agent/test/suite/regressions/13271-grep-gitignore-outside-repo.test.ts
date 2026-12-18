import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFindToolDefinition } from "../../../src/core/tools/find.ts";
import { createGrepToolDefinition } from "../../../src/core/tools/grep.ts";

/**
 * Regression test for https://github.com/earendil-works/pi/issues/13271
 *
 * ripgrep only applies .gitignore files when it detects a git repository, so
 * outside a repo the grep tool searched files that .gitignore excludes, while
 * find (which passes fd --no-require-git outside repos) hid them. Both tools
 * say they respect .gitignore.
 */
describe("issue #13271 grep ignores .gitignore outside git repositories", () => {
	let tempRoot: string;

	function text(result: { content: Array<{ type: string; text?: string }> }): string {
		return result.content
			.filter((c) => c.type === "text")
			.map((c) => c.text ?? "")
			.join("\n");
	}

	async function runGrep(searchPath = tempRoot): Promise<string> {
		const def = createGrepToolDefinition(tempRoot);
		const ctx = {} as Parameters<typeof def.execute>[4];
		return text(
			(await def.execute(
				"call-grep",
				{ pattern: "NEEDLE", path: searchPath, limit: 50 },
				undefined,
				undefined,
				ctx,
			)) as {
				content: Array<{ type: string; text?: string }>;
			},
		);
	}

	async function runFind(): Promise<string> {
		const def = createFindToolDefinition(tempRoot);
		const ctx = {} as Parameters<typeof def.execute>[4];
		return text(
			(await def.execute("call-find", { pattern: "*", path: tempRoot, limit: 100 }, undefined, undefined, ctx)) as {
				content: Array<{ type: string; text?: string }>;
			},
		);
	}

	beforeEach(() => {
		tempRoot = mkdtempSync(join(tmpdir(), "pi-grep-13271-"));
		writeFileSync(join(tempRoot, ".gitignore"), "*.txt\n");
		writeFileSync(join(tempRoot, "a.txt"), "NEEDLE-a\n");
		writeFileSync(join(tempRoot, "b.md"), "NEEDLE-b\n");
		mkdirSync(join(tempRoot, "sub"));
		writeFileSync(join(tempRoot, "sub", "c.txt"), "NEEDLE-c\n");
	});

	afterEach(() => {
		rmSync(tempRoot, { recursive: true, force: true });
	});

	it("skips gitignored files outside a git repository, like find", async () => {
		const grep = await runGrep();
		expect(grep).toContain("b.md");
		expect(grep).not.toContain("a.txt");
		expect(grep).not.toContain("c.txt");

		const find = await runFind();
		expect(find).toContain("b.md");
		expect(find).not.toContain("a.txt");
	});

	it("still applies .gitignore inside a git repository", async () => {
		execFileSync("git", ["init", "-q"], { cwd: tempRoot });
		const grep = await runGrep();
		expect(grep).toContain("b.md");
		expect(grep).not.toContain("a.txt");
		expect(grep).not.toContain("c.txt");
	});

	it("still searches an explicitly named gitignored file", async () => {
		const grep = await runGrep(join(tempRoot, "a.txt"));
		expect(grep).toContain("NEEDLE-a");
	});
});
