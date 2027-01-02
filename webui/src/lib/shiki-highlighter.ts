import { RangeSetBuilder, type Extension } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { createHighlighterCoreSync, type HighlighterCore } from "@shikijs/core";
import { createJavaScriptRegexEngine } from "@shikijs/engine-javascript";
import langJson from "@shikijs/langs/json";
import langToml from "@shikijs/langs/toml";
import langYaml from "@shikijs/langs/yaml";
import githubDarkDefault from "@shikijs/themes/github-dark-default";
import githubLightDefault from "@shikijs/themes/github-light-default";
import type { ConfigFormat } from "./config-format";

let highlighterSingleton: HighlighterCore | null = null;

function getHighlighter(): HighlighterCore {
  if (!highlighterSingleton) {
    highlighterSingleton = createHighlighterCoreSync({
      themes: [githubLightDefault, githubDarkDefault],
      langs: [langJson, langYaml, langToml],
      engine: createJavaScriptRegexEngine(),
    });
  }
  return highlighterSingleton;
}

const FONT_STYLE_ITALIC = 1;
const FONT_STYLE_BOLD = 2;
const FONT_STYLE_UNDERLINE = 4;

function buildDecorations(
  view: EditorView,
  lang: ConfigFormat,
  scheme: "light" | "dark",
): DecorationSet {
  const doc = view.state.doc;
  const text = doc.toString();
  const builder = new RangeSetBuilder<Decoration>();
  if (!text) return builder.finish();

  const highlighter = getHighlighter();
  const theme =
    scheme === "dark" ? "github-dark-default" : "github-light-default";

  let tokenLines;
  try {
    tokenLines = highlighter.codeToTokensBase(text, { lang, theme });
  } catch {
    return builder.finish();
  }

  const maxLine = Math.min(tokenLines.length, doc.lines);
  for (let i = 0; i < maxLine; i++) {
    const line = doc.line(i + 1);
    const tokens = tokenLines[i];
    if (!tokens || !tokens.length) continue;

    let cursor = line.from;
    for (const token of tokens) {
      const len = token.content.length;
      if (len <= 0) continue;
      const from = Math.max(line.from, Math.min(cursor, line.to));
      const to = Math.max(from, Math.min(cursor + len, line.to));
      cursor += len;
      if (from >= to) continue;

      const styles: string[] = [];
      if (token.color) styles.push(`color:${token.color}`);
      const fs = token.fontStyle ?? 0;
      if (fs & FONT_STYLE_ITALIC) styles.push("font-style:italic");
      if (fs & FONT_STYLE_BOLD) styles.push("font-weight:600");
      if (fs & FONT_STYLE_UNDERLINE) styles.push("text-decoration:underline");

      if (styles.length > 0) {
        builder.add(
          from,
          to,
          Decoration.mark({
            attributes: { style: styles.join(";") },
          }),
        );
      }
    }
  }

  return builder.finish();
}

export function createShikiHighlightExtension(
  lang: ConfigFormat,
  scheme: "light" | "dark",
): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildDecorations(view, lang, scheme);
      }

      update(update: ViewUpdate) {
        if (update.docChanged) {
          this.decorations = buildDecorations(update.view, lang, scheme);
        }
      }
    },
    {
      decorations: (plugin) => plugin.decorations,
    },
  );
}
