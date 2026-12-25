import type { Parser, ParserOptions } from "prettier";

// Prettier's types only accept Parser objects, but it also calls lazy parser factories.
type MaybeLazyParser = (() => Promise<Parser<unknown>>) | Parser<unknown>;

async function createOxcParser(name: "oxc" | "oxc-ts"): Promise<Parser> {
	const oxc = await import("@prettier/plugin-oxc");
	return withEarlierParser(name, oxc.parsers[name]);
}

async function loadParser(parser: MaybeLazyParser) {
	return typeof parser === "function" ? await parser() : parser;
}

// Curly provides parsers only so Prettier uses its printers.
// Each parser runs the parser it overrides, such as an import sorter's.
function withEarlierParser(name: string, parser: Parser<unknown>): Parser {
	function getEarlierParser(options: ParserOptions): MaybeLazyParser {
		const candidates = options.plugins.map(
			(plugin): MaybeLazyParser | undefined =>
				typeof plugin === "object" && "parsers" in plugin
					? plugin.parsers?.[name]
					: undefined,
		);
		const curlyParser = parsers[name];
		const curlyIndex = candidates.lastIndexOf(curlyParser);

		return (
			candidates
				.slice(0, Math.max(curlyIndex, 0))
				.filter(
					(candidate) => candidate !== undefined && candidate !== curlyParser,
				)
				.at(-1) ?? parser
		);
	}

	return {
		...parser,
		async parse(...args) {
			const earlierParser = await loadParser(getEarlierParser(args[1]));

			// Prettier 3 also passes options as a third argument, which its types omit.
			return earlierParser.parse(...args);
		},
		async preprocess(text, options) {
			const earlierParser = await loadParser(getEarlierParser(options));
			return (await earlierParser.preprocess?.(text, options)) ?? text;
		},
	};
}

export const parsers: Record<string, Parser> = {
	// @ts-expect-error -- Prettier calls lazy parser factories, but its types only accept Parser objects
	oxc: () => createOxcParser("oxc"),
	// @ts-expect-error -- Prettier calls lazy parser factories, but its types only accept Parser objects
	"oxc-ts": () => createOxcParser("oxc-ts"),
};

export { printers } from "./printers.ts";
