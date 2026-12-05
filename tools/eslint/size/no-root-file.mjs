const ROOT = /(?:^|[\\/])apps[\\/]web[\\/]src[\\/]([^\\/]+)$/;

export const ROOT_FILES = ['main.tsx', 'App.tsx', 'Viewer.tsx', 'test-setup.ts'];

export const noRootFile = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      rootFile:
        '`apps/web/src` holds only {{allowed}}: put `{{file}}` in its feature folder (`walk/`, `photos/`, ' +
        '`views/`, `measure/`, `placements/`, …), next to the module it tests or serves (docs/size.md).',
    },
  },
  create: (context) => ({
    Program(node) {
      const file = ROOT.exec(context.filename)?.[1];
      if (file === undefined || ROOT_FILES.includes(file)) return;
      context.report({
        loc: { start: node.loc.start, end: node.loc.start },
        messageId: 'rootFile',
        data: { file, allowed: ROOT_FILES.map((name) => `\`${name}\``).join(', ') },
      });
    },
  }),
};
