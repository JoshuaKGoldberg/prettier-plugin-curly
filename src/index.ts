import type { Parser, ParserOptions } from "prettier";

import { version } from "prettier";
import * as babel from "prettier/plugins/babel";
import * as typescript from "prettier/plugins/typescript";

// Prettier's types only accept Parser objects, but it also calls lazy parser factories.
type MaybeLazyParser = (() => Promise<Parser<unknown>>) | Parser<unknown>;

const [majorVersion, minorVersion] = version.split(".").map(Number);

// Prettier <3.7.0 only uses curly's printers for parsers that curly also provides,
// and calls preprocess synchronously.
// https://github.com/prettier/prettier/pull/18072
const isLegacyPrettier = majorVersion === 3 && minorVersion < 7;

async function createOxcParser(name: "oxc" | "oxc-ts"): Promise<Parser> {
	const oxc = await import("@prettier/plugin-oxc");
	return withEarlierParser(name, oxc.parsers[name]);
}

async function loadParser(parser: MaybeLazyParser) {
	return typeof parser === "function" ? await parser() : parser;
}

async function preprocessWithEarlierParser(
	earlierParser: MaybeLazyParser,
	text: string,
	options: ParserOptions,
) {
	const parser = await loadParser(earlierParser);
	return (await parser.preprocess?.(text, options)) ?? text;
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
		preprocess(text, options) {
			const earlierParser = getEarlierParser(options);
			if (!isLegacyPrettier) {
				return preprocessWithEarlierParser(earlierParser, text, options);
			}

			// Legacy Prettier can't wait for lazy parsers or asynchronous preprocessors.
			// Its own parsers are lazy, but don't preprocess.
			const preprocessed =
				typeof earlierParser === "object"
					? earlierParser.preprocess?.(text, options)
					: undefined;
			if (typeof preprocessed === "string") {
				return preprocessed;
			}

			// An ignored preprocessor's rejection shouldn't crash the process.
			preprocessed?.catch(() => undefined);
			return text;
		},
	};
}

export const parsers: Record<string, Parser> = {
	// Babel and TypeScript parser exports support Prettier <3.7.0.
	// https://github.com/prettier/prettier/pull/18072
	...(isLegacyPrettier
		? Object.fromEntries(
				Object.entries({ ...babel.parsers, ...typescript.parsers }).map(
					([name, parser]) => [name, withEarlierParser(name, parser)],
				),
			)
		: {}),
	// @ts-expect-error -- Prettier calls lazy parser factories, but its types only accept Parser objects
	oxc: () => createOxcParser("oxc"),
	// @ts-expect-error -- Prettier calls lazy parser factories, but its types only accept Parser objects
	"oxc-ts": () => createOxcParser("oxc-ts"),
};

export { printers } from "./printers.js";
