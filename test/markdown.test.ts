import { describe, expect, it } from "vitest";

import { parseInline, parseMarkdown, type MdBlock } from "@/lib/markdown";

const kinds = (blocks: MdBlock[]) => blocks.map(({ kind }) => kind);

describe("Markdown", () => {
  it("reads the blocks models write", () => {
    const blocks = parseMarkdown("# Title\n\nHello\nworld\n\n- one\n- two\n  - nested\n\n1. a\n2. b\n\n> quote\n\n---\n\n```ts\nconst a = 1;\n```\n\n| a | b |\n|:-:|--:|\n| 1 | `x|y` |");
    expect(kinds(blocks)).toEqual(["heading", "paragraph", "list", "list", "quote", "rule", "code", "table"]);
    expect(blocks[1]).toMatchObject({ children: [{ text: "Hello world" }] });
    expect(blocks[2]).toMatchObject({ ordered: false, items: [{}, { blocks: [{ kind: "paragraph" }, { kind: "list" }] }] });
    expect(blocks[6]).toMatchObject({ lang: "ts", text: "const a = 1;" });
    expect(blocks[7]).toMatchObject({ align: ["center", "right"], rows: [[[{ text: "1" }], [{ kind: "code", text: "x|y" }]]] });
  });

  it("shows an unfinished code block while it is being written", () => {
    expect(parseMarkdown("text\n```py\nprint(1)")).toMatchObject([{ kind: "paragraph" }, { kind: "code", lang: "py", text: "print(1)" }]);
    expect(parseMarkdown("```")).toMatchObject([{ kind: "code", text: "" }]);
  });

  it("joins Chinese lines without a space and keeps hard breaks", () => {
    expect(parseMarkdown("你好\n世界")).toMatchObject([{ children: [{ text: "你好世界" }] }]);
    expect(parseMarkdown("one  \ntwo")).toMatchObject([{ children: [{ text: "one\ntwo" }] }]);
  });

  it("reads tasks and list starts", () => {
    expect(parseMarkdown("- [x] done\n- [ ] open")).toMatchObject([{ items: [{ checked: true }, { checked: false }] }]);
    expect(parseMarkdown("3. three\n4. four")).toMatchObject([{ ordered: true, start: 3 }]);
  });

  it("nests emphasis and refuses unsafe links", () => {
    expect(parseInline("**bold `code`** and *em*")).toMatchObject([{ kind: "strong", children: [{ text: "bold " }, { kind: "code", text: "code" }] }, { text: " and " }, { kind: "em" }]);
    expect(parseInline("[x](javascript:alert(1))")).toEqual([{ kind: "text", text: "x" }]);
    expect(parseInline("见 https://aiuo.net/a。")).toMatchObject([{ text: "见 " }, { kind: "link", href: "https://aiuo.net/a" }, { text: "。" }]);
    expect(parseInline("a\\*b* 2 * 3")).toEqual([{ kind: "text", text: "a*b* 2 * 3" }]);
  });

  it("gives equal blocks equal sources, so finished ones are not drawn again", () => {
    const [first] = parseMarkdown("para\n\nmore");
    const [again] = parseMarkdown("para\n\nmore text");
    expect(first!.source).toBe(again!.source);
  });
});
