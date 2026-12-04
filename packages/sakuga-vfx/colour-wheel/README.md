# Sakuga Colour Wheel

The frame of a colour picker: a hue ring around a saturation and brightness square, and a hex field. The page
supplies the controls in the default slot and owns the colour, the keys, the pointer capture and the field; the
element only reacts. Load `colour-wheel.js` with a classic script tag.

- `grip(node, held, speed, angle)`: the grabbed knob squashes while held and stretches along its path with the
  drag's speed (CSS pixels per second); `angle` is the direction of travel in degrees. Call it with `held` false
  on release.
- `picked(node, word = true)`: a committed pick lands on `node` (the knob, or the swatch after a hex entry): a
  ring, three ticks and カチッ. Pass `word` false for a pick by keys, so holding an arrow key draws no words.

A slow drag is quiet, as everywhere: the knob only squashes. With Effects off or reduced motion the knob stays
still and nothing is drawn; the colour still changes at once.
