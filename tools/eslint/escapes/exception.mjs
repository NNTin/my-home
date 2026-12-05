const DIRECTIVE = /^\s*eslint-disable(?:-next-line|-line)?(?=\s|$)(.*)$/s;
const HELD = /(?:^|[\s,])((?:react-hooks|import-layers|escapes|comments|size)\/[\w-]+)/;
const FORM =
  /^ eslint-disable-next-line \S+ -- \S.*; until (\d{4}-\d{2}-\d{2}), approved by the owner$/;
const DAY = 24 * 60 * 60 * 1000;
export const LONGEST_DAYS = 90;

const today = (settings) => settings.escapesToday ?? new Date().toISOString().slice(0, 10);

export const exception = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      held:
        '{{ rule }} is never disabled. For react-hooks, read a value through useEffectEvent; for ' +
        'import-layers, move the file (docs/architecture.md); for a cast, use a type guard, a zod parse ' +
        'or the typed wrapper of the library (docs/escapes.md); for size, move the state or the code to its ' +
        'owner module (docs/size.md).',
      form:
        'An eslint-disable is an exception with an end: `// eslint-disable-next-line <rule> -- <reason>; ' +
        'until YYYY-MM-DD, approved by the owner`, at most {{ days }} days ahead, and only with the ' +
        "owner's approval in the pull request. Better: fix what the rule reports (docs/escapes.md).",
      expired:
        'This exception ended on {{ until }}: fix what {{ rule }} reports and delete the comment, or ask ' +
        'the owner for a new date (docs/escapes.md).',
    },
  },
  create: (context) => ({
    Program() {
      const now = Date.parse(today(context.settings));
      for (const comment of context.sourceCode.getAllComments()) {
        const directive = DIRECTIVE.exec(comment.value);
        if (!directive) continue;
        const held = HELD.exec(directive[1].split(' -- ')[0]);
        if (held) {
          context.report({ loc: comment.loc, messageId: 'held', data: { rule: held[1] } });
          continue;
        }
        const form = comment.type === 'Line' ? FORM.exec(comment.value) : null;
        const until = form === null ? NaN : Date.parse(form[1]);
        if (Number.isNaN(until) || until - now > LONGEST_DAYS * DAY) {
          context.report({ loc: comment.loc, messageId: 'form', data: { days: LONGEST_DAYS } });
          continue;
        }
        if (until < now) {
          const rule = /^ eslint-disable-next-line (\S+)/.exec(comment.value)[1];
          context.report({
            loc: comment.loc,
            messageId: 'expired',
            data: { until: form[1], rule },
          });
        }
      }
    },
  }),
};
