import * as prettier from "prettier";
import * as packageJson from "prettier-plugin-packagejson";
import * as babel from "prettier/plugins/babel";
import * as typescript from "prettier/plugins/typescript";
import { describe, expect, test, vi } from "vitest";

import * as plugin from "./index.js";

vi.mock("prettier", async (importOriginal) => ({
	...(await importOriginal<typeof prettier>()),
	version: "3.6.2",
}));

function format(code: string, options: prettier.Options) {
	return prettier.format(code, {
		...options,
		plugins: [...(options.plugins ?? []), plugin],
	});
}

describe.each([
	["babel", babel.parsers.babel],
	["babel-ts", babel.parsers["babel-ts"]],
	["typescript", typescript.parsers.typescript],
] as const)("%s parser composition on Prettier <3.7.0", (parser, original) => {
	// Prettier's own parsers are lazy until they're first used, so this needs to run first.
	test("adds braces without an earlier plugin", async () => {
		expect(await format("if (ready) run();", { parser })).toBe(
			"if (ready) {\n  run();\n}\n",
		);
	});

	test("adds braces when curly's parsers are also in an earlier plugin", async () => {
		const earlierPlugin = { ...plugin, parsers: { ...plugin.parsers } };
		expect(
			await format("if (ready) run();", { parser, plugins: [earlierPlugin] }),
		).toBe("if (ready) {\n  run();\n}\n");
	});

	test("preprocesses synchronously when an earlier parser is lazy", () => {
		const earlierPlugin = {
			parsers: { [parser]: () => Promise.resolve(original) },
		};
		const options = {
			plugins: [earlierPlugin, plugin],
		} as unknown as prettier.ParserOptions;
		expect(
			plugin.parsers[parser].preprocess?.("if (ready) run();", options),
		).toBe("if (ready) run();");
	});

	test("preprocesses synchronously when an earlier parser's preprocess is async", () => {
		const earlierPlugin: prettier.Plugin = {
			parsers: {
				[parser]: { ...original, preprocess: (text) => Promise.resolve(text) },
			},
		};
		const options = {
			plugins: [earlierPlugin, plugin],
		} as unknown as prettier.ParserOptions;
		expect(
			plugin.parsers[parser].preprocess?.("if (ready) run();", options),
		).toBe("if (ready) run();");
	});

	// Vitest fails the run if the ignored rejection is unhandled.
	test("ignores an earlier parser's rejected preprocess", async () => {
		const earlierPlugin: prettier.Plugin = {
			parsers: {
				[parser]: {
					...original,
					preprocess: () => Promise.reject(new Error("Not preprocessed")),
				},
			},
		};
		expect(
			await format("if (ready) run();", { parser, plugins: [earlierPlugin] }),
		).toBe("if (ready) {\n  run();\n}\n");
	});

	test("preserves an earlier parser when curly is listed twice", async () => {
		const earlierPlugin: prettier.Plugin = {
			parsers: {
				[parser]: {
					...original,
					preprocess: (text) => text.replace("ready", "isReady"),
				},
			},
		};
		expect(
			await format("if (ready) run();", {
				parser,
				plugins: [plugin, earlierPlugin],
			}),
		).toBe("if (isReady) {\n  run();\n}\n");
	});

	test("passes an earlier parser Prettier 3's duplicated options argument", async () => {
		const parse = vi.fn(original.parse);
		await format("if (ready) run();", {
			parser,
			plugins: [{ parsers: { [parser]: { ...original, parse } } }],
		});
		const [, options, duplicatedOptions] = parse.mock.calls[0] as unknown[];
		expect(duplicatedOptions).toBe(options);
		expect(options).toBeDefined();
	});

	test.each([
		[
			"preprocess",
			{ preprocess: (text: string) => text.replace("ready", "isReady") },
		],
		[
			"parse",
			{
				parse: (text: string, options: prettier.ParserOptions): unknown =>
					original.parse(text.replace("ready", "isReady"), options),
			},
		],
	])("preserves an earlier parser's %s", async (_, override) => {
		const earlierPlugin: prettier.Plugin = {
			parsers: { [parser]: { ...original, ...override } },
		};
		expect(
			await format("if (ready) run();", {
				parser,
				plugins: [earlierPlugin],
			}),
		).toBe("if (isReady) {\n  run();\n}\n");
	});
});

test("formats JSON without an earlier plugin on Prettier <3.7.0", async () => {
	expect(await format('{"a":1}', { parser: "json" })).toBe('{ "a": 1 }\n');
});

test("preserves package.json sorting on Prettier <3.7.0", async () => {
	expect(
		await format('{"version":"1.0.0","name":"example"}', {
			filepath: "package.json",
			plugins: [packageJson],
		}),
	).toBe('{\n  "name": "example",\n  "version": "1.0.0"\n}\n');
});
