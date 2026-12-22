import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { COMMENT_MESSAGE, REFERENCE_MESSAGE } from '../eslint/comments.mjs';
import { findings, kindOf, MARKDOWN_MESSAGE } from './scan.mjs';

const lines = (file, text) => findings(file, text).map((finding) => finding.line);

const cases = {
  shell: {
    file: 'tools/a.sh',
    clean: [
      '#!/usr/bin/env bash\nset -eu',
      '# shellcheck source=lib.sh\n. lib.sh',
      '# shellcheck disable=SC2016 # the jq program\njq "$x"',
      'echo "# not a comment" \'# nor this\'',
      'curl https://example.org/page#section',
      'echo "${#list[@]}" "${name#prefix}" $# $((16#ff))',
      "cat <<EOF\n# inside a heredoc\nEOF\ncat <<-'END'\n\t# inside\n\tEND\necho done",
      'x="$(printf "%s" "#a") # b"',
      "printf $'\\x23 not a comment'",
    ],
    failing: [
      ['set -eu\n# The steps run in order.', [2]],
      ['run() { # explained\n  :\n}', [1]],
      ['# shellcheck disable=SC2016 # see #12\nx=1', [1]],
      ['x=1\n# x=2', [2]],
      ['cat <<EOF\n# body\nEOF\n# after', [4]],
      ['echo a\n#!/bin/sh', [2]],
    ],
  },
  python: {
    file: 'tools/a.py',
    clean: [
      '#!/usr/bin/env python3\nimport sys',
      'print("# not a comment", \'#\')',
      'x = """\n# not a comment\n"""',
      'url = "https://example.org/#a"',
      'f(\n    "a string argument"\n)',
      'x = "a".strip()',
    ],
    failing: [
      ['import sys\n# The program.', [2]],
      ['"""The module."""\nimport sys', [1]],
      ['def f():\n    """What f does.\n\n    More.\n    """\n    return 1', [2]],
      ['x = 1  # one', [1]],
    ],
  },
  yaml: {
    file: '.github/workflows/a.yml',
    clean: [
      '# yaml-language-server: $schema=x.json\non: push',
      "color: '#fff'\nother: \"#000 and it's\"",
      'run: echo "# title"',
      'steps:\n  - run: |\n      echo "# title"\n      cat <<EOF\n      # in a heredoc\n      EOF\n  - name: x',
      'text: |\n  # this is the value of text\n  more\nnext: 1',
      'url: https://example.org/page#section',
      "say: 'it''s # here'",
      'image: ${{ github.sha }}',
      'steps:\n  - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
      'steps:\n  - name: x\n    uses: docker/build-push-action@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7',
    ],
    failing: [
      ['# The workflow.\non: push', [1]],
      ['steps:\n  - uses: actions/checkout@v7 # v7.0.1', [2]],
      [
        'steps:\n  - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1, the newest',
        [2],
      ],
      ['steps:\n  - run: make # v7.0.1', [2]],
      ['on: push # always', [1]],
      [
        'jobs:\n  a:\n    steps:\n      - run: |\n          set -eu\n          # The step.\n          make\n      # after the step',
        [6, 8],
      ],
      ['steps:\n  - run: >-\n      echo a # b', [3]],
      [
        "steps:\n  - run: |\n      cat <<'PY'\n      # in a heredoc\n      PY\n      # after it",
        [6],
      ],
    ],
  },
  helm: {
    file: 'charts/x/templates/_helpers.tpl',
    clean: ['{{- define "x" -}}\nname: {{ .Values.name | quote }}\n{{- end }}'],
    failing: [
      ['{{/* The labels. */}}\n{{- define "x" -}}\n{{- end }}', [1]],
      ['{{- define "x" -}}\n{{- /*\n  More.\n*/ -}}\na: 1 # b\n{{- end }}', [2, 5]],
    ],
  },
  dockerfile: {
    file: 'apps/api/Dockerfile',
    clean: [
      '# syntax=docker/dockerfile:1\n# escape=\\\nFROM node',
      'FROM node\nRUN echo "#" && echo \\#x',
      'FROM node\nRUN <<EOF\n# in a heredoc\nEOF\nCMD ["node"]',
    ],
    failing: [
      ['# syntax=docker/dockerfile:1\n# Build from the root.\nFROM node', [2]],
      ['FROM node\n  # indented', [2]],
      ['FROM node\n# syntax=docker/dockerfile:1', [2]],
    ],
  },
  css: {
    file: 'apps/web/src/a.css',
    clean: [
      ".a { color: #fff; background: url(//example.org/x.png); content: '/* no */'; }",
      '#app > .panel { border: 1px solid #1a2b3c; }',
    ],
    failing: [
      ['.a {\n  /* The panel. */\n  color: red;\n}', [2]],
      ['/*\n * Licence.\n */\n.a {}\n.b { /* c */ }', [1, 5]],
    ],
  },
  html: {
    file: 'apps/web/index.html',
    clean: [
      '<!doctype html>\n<meta name="theme-color" content="#1d2129" />\n<a href="#top">top</a>',
      '<style>\n  .a { color: #fff; }\n</style>\n<script type="module" src="/src/main.tsx"></script>',
      '<script>\n  const url = "https://example.org/#a";\n</script>',
    ],
    failing: [
      ['<head>\n  <!-- The loading screen. -->\n</head>', [2]],
      ['<style>\n  .a {\n    /* Live. */\n  }\n</style>', [3]],
      ['<p>a</p>\n<script>\n  // A note.\n  const a = 1;\n</script>', [3]],
    ],
  },
  kotlin: {
    file: 'apps/android/app/src/main/kotlin/A.kt',
    clean: [
      'package a\n\nval url = "https://example.org/a//b"',
      'val text = """\n// not a comment\n/* nor this */\n"""\nval b = 1',
      'val a = "${list.joinToString("//")}/*" + \'/\' + \'\\\'\'\nval b = "\\"//"',
      'plugins {\n    alias(libs.plugins.android.application)\n}',
    ],
    failing: [
      ['package a\n\n// The launcher.\nclass A', [3]],
      ['/**\n * What it does.\n */\nclass A', [1]],
      ['val a = 1 /* one /* nested */ still */ // two\nval b = 2 // three', [1, 1, 2]],
      ['val a = """\ntext\n"""\n// after', [4]],
    ],
  },
  xml: {
    file: 'apps/android/app/src/main/AndroidManifest.xml',
    clean: [
      '<?xml version="1.0" encoding="utf-8"?>\n<manifest>\n  <color name="a">#101418</color>\n</manifest>',
      '<a><![CDATA[<!-- not a comment -->]]></a>',
    ],
    failing: [
      ['<manifest>\n  <!-- The launcher. -->\n</manifest>', [2]],
      ['<a>\n<!--\n  more\n-->\n</a>\n<!-- b -->', [2, 6]],
    ],
  },
  toml: {
    file: 'apps/android/gradle/libs.versions.toml',
    clean: ['[versions]\nagp = "9.5.3"\ncolour = "#fff"\nliteral = \'#a "b\'\nescaped = "\\"#"'],
    failing: [
      ['# The versions.\n[versions]', [1]],
      ['[versions]\nagp = "9.5.3" # newest', [2]],
    ],
  },
  properties: {
    file: 'apps/android/gradle.properties',
    clean: ['android.useAndroidX=true\ncolour=#fff\nurl=https\\://example.org/#a'],
    failing: [
      ['#Tue Dec 01\nkey=value', [1]],
      ['key=value\n  ! a note', [2]],
    ],
  },
};

for (const [kind, { file, clean, failing }] of Object.entries(cases))
  describe(`the ${kind} scanner`, () => {
    for (const text of clean)
      it(`passes: ${text.replaceAll('\n', ' ⏎ ')}`, () => assert.deepEqual(lines(file, text), []));
    for (const [text, expected] of failing)
      it(`reports line ${expected.join(', ')}: ${text.replaceAll('\n', ' ⏎ ')}`, () =>
        assert.deepEqual(lines(file, text), expected));
  });

describe('the scripts', () => {
  it('reports a prose comment in a TypeScript file with its line', () => {
    assert.deepEqual(lines('apps/web/src/a.ts', 'export {};\n// A note.'), [2]);
  });

  it('reports a file it cannot parse', () => {
    const [finding] = findings('apps/web/src/a.ts', 'export const = ;');
    assert.match(finding.message, /^cannot be read/);
  });
});

describe('a reference in a comment', () => {
  const messages = (file, text) => findings(file, text).map((finding) => finding.message);

  it('has its own message in every kind of file', () => {
    assert.deepEqual(messages('tools/a.sh', '# see #12\n# A note.\nx=1'), [
      REFERENCE_MESSAGE,
      COMMENT_MESSAGE,
    ]);
    assert.deepEqual(messages('a.yml', 'a: 1 # issue 4'), [REFERENCE_MESSAGE]);
    assert.deepEqual(messages('a.css', '/* HUD v2 #200 */\n.a { color: #fff; }'), [
      REFERENCE_MESSAGE,
    ]);
    assert.deepEqual(messages('a.ts', 'export {};\n// (#63)'), [REFERENCE_MESSAGE]);
  });
});

describe('references in Markdown', () => {
  const found = (text) => findings('docs/a.md', text).map((finding) => finding.comment);

  it('reports each form of an issue or pull request reference, with its own message', () => {
    for (const [text, reference] of [
      ['Built in #205.', '#205'],
      ['See NNTin/lair.nntin.xyz#10 for the rest.', 'NNTin/lair.nntin.xyz#10'],
      [
        '[the epic](https://github.com/NNTin/my-home/issues/106)',
        'github.com/NNTin/my-home/issues/',
      ],
      ['[polish](https://github.com/NNTin/my-home/pull/248)', 'github.com/NNTin/my-home/pull/'],
      ['As PR 7 said.', 'PR 7'],
      ['As PR #12 said.', 'PR #12'],
      ['A grey of #222 in prose is a reference.', '#222'],
      ['- **A rule** (#117): text', '#117'],
    ])
      assert.deepEqual(found(text), [reference], text);
    assert.equal(findings('docs/a.md', '#12 here')[0].message, MARKDOWN_MESSAGE);
  });

  it('passes colours, headings, anchors and code', () => {
    for (const text of [
      '# A heading\n\n## 12. Rollout',
      'The ink is `#1d1a4a`, the paper `#fff`.',
      'A grey of `#222` and `#333333` in code.',
      '```css\n.a { color: #222; }\n```',
      '| `--sk-ink` | `#1d1a4a` |',
      'See [the rollout](#12-rollout) and [questions](#14-open-questions).',
      'A colour like #a1b2c3 or #fafafa.',
      'Part 7 runs after HUD v2.',
    ])
      assert.deepEqual(found(text), [], text);
  });

  it('reports the line of each reference', () => {
    assert.deepEqual(
      findings('AGENTS.md', 'one\ntwo #123\nthree').map((finding) => finding.line),
      [2],
    );
  });
});

describe('the kinds of file', () => {
  it('knows each covered name', () => {
    assert.deepEqual(
      [
        'a.ts',
        'a.tsx',
        'a.mts',
        'a.cts',
        'a.js',
        'a.mjs',
        'a.cjs',
        'a.sh',
        'a.py',
        'a.yml',
        'a.yaml',
        'a.tpl',
        'a.css',
        'a.html',
        'a.md',
        'apps/web/Dockerfile',
        'Dockerfile.dev',
      ].map(kindOf),
      [
        'script',
        'script',
        'script',
        'script',
        'script',
        'script',
        'script',
        'shell',
        'python',
        'yaml',
        'yaml',
        'yaml',
        'css',
        'html',
        'markdown',
        'dockerfile',
        'dockerfile',
      ],
    );
  });

  it('covers nothing else', () => {
    assert.deepEqual(['a.json', 'a.sql', '.env.example', 'LICENSE'].map(kindOf), [
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});
