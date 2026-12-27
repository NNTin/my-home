import { AUTOMATION_BOARD_DEPTH, automationLayout, NODE_DEPTH } from '@my-home/shared';
import { LACQUER } from '../../cabinet';
import { box, colorParam } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { glowing } from '../infrastructure';
import { furnitureDimensions, sizeOf } from '../size';

const LINE = 0.012;
const NODE_GLOW = 0.6;

export default definePiece({
  id: 'furniture.automation-board',
  parts: (values) => {
    const { width: w, height: h } = sizeOf(values);
    const nodeColor = colorParam(values, 'nodeColor');
    const line = colorParam(values, 'lineColor');
    const nodes = automationLayout(values);
    const face = AUTOMATION_BOARD_DEPTH / 2 - NODE_DEPTH;
    const parts: Part[] = [
      box(
        [0, h / 2, -NODE_DEPTH / 2],
        [w, h, AUTOMATION_BOARD_DEPTH - NODE_DEPTH],
        colorParam(values, 'color'),
        'board',
        LACQUER,
      ),
    ];
    nodes.forEach((node, i) => {
      parts.push(
        box(
          [node.x, node.y, face + NODE_DEPTH / 2],
          [node.width, node.height, NODE_DEPTH],
          nodeColor,
          'detail',
          glowing(NODE_GLOW),
        ),
      );
      const next = nodes[i + 1];
      if (!next) return;
      const across = Math.abs(next.y - node.y) < 1e-9;
      const length = across
        ? Math.abs(next.x - node.x) - node.width
        : Math.abs(next.y - node.y) - node.height;
      if (length <= 0) return;
      parts.push(
        box(
          [(node.x + next.x) / 2, (node.y + next.y) / 2, face + LINE / 4],
          across ? [length, LINE, LINE / 2] : [LINE, length, LINE / 2],
          line,
          'detail',
          LACQUER,
        ),
      );
    });
    return parts;
  },
  dimensions: furnitureDimensions,
});
