# Sakuga Scene Clock

An animated frame for the viewer's time control. The page supplies a button in the `trigger` slot and the dial in the default slot. Set `open` to spring out the dial or shrink it back. The hidden dial is inert. Load `scene-clock.js` with a classic script tag.

The page owns the selected time, keyboard handling, and pointer capture. Call `grip(node, held, speed, angle)` to animate the grabbed grip. `speed` is signed tangential CSS pixels per second and `angle` is clockwise degrees from 12. On a committed release call `release(face, angle, speed)`, where `angle` is radians clockwise from the right edge of the face. The crescent requires at least 180 CSS pixels per second. Advance time independently of these effects.

With Effects off or reduced motion active, the dial changes size immediately and the grip and crescent stay quiet. The component shares the Sakuga animation loop and sleeps between reactions.
