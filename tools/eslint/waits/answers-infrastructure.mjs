import { isCall } from './calls.mjs';

const OPENS = ['goto', 'reload'];

export const answersInfrastructure = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      answer:
        "A script that opens a page of the site answers Cloudflare's own requests (/cdn-cgi/*) in the browser: " +
        'route them through answeredInfrastructure from infrastructure.mjs.',
    },
  },
  create: (context) => {
    let opened;
    let answers = false;
    return {
      CallExpression(node) {
        if (!opened && isCall(node, OPENS)) opened = node;
        if (isCall(node, ['answeredInfrastructure'])) answers = true;
      },
      'Program:exit'() {
        if (opened && !answers) context.report({ node: opened, messageId: 'answer' });
      },
    };
  },
};
