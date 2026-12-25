# Chili’s animation and interaction

**Proposed design, not built.** Chili [walks, jumps and settles on one rig](../models.md#chili-in-motion).
This design adds a wider range of movement and lets the viewer interrupt an action naturally.

Chili is washing a paw when someone strokes the cheek. The nearer ear turns first. Chili finishes the lick,
puts the paw down, closes both eyes and leans into the stroke. When the hand moves away, Chili opens one eye
and settles with one foreleg stretched out. If the person sends Chili across the room instead, that same paw
takes weight before the first step.

That sequence is the test of the design. **Chili should respond straight away, while the body takes the
time it needs to transfer weight.** The same rules apply when nobody is interacting with Chili.

![Nine illustrated poses for Chili, from lounging and grooming to a running stride and an upward jump](chili-animation/poses.webp)
![Pepper in the same nine poses](chili-animation/pepper-poses.webp)

_Concept sheet generated with ImageGen for pose planning. The illustrations suggest silhouettes. Compare the
finished mesh and coat with the owner's references, and judge motion in the viewer from several angles._

## What makes this Chili

Keep the white chest and legs, tabby cap, white blaze, pink nose and small patch beside the nose on Chili's
left. Check both profiles. Mirroring the skeleton to use the other paw must leave the coat on the correct side.
Two particularly useful references are the long foreleg with the other paw folded under the chest, and the
relaxed ears and closed eyes during a head scratch.

Use the same skinned mesh throughout. Check the silhouette from above in Orbit as well as at eye height in
Walk. At room scale the curve of the spine, direction of the ears and weight on the paws carry the expression.
Up close, eyelids, whisker pads and the timing of a nose-to-paw touch matter too.

## One state machine per cat

The walking engine owns a hierarchical state machine. Only one full-body state runs at a time. It keeps the
support surface, world position, heading, velocity, current pose or transition, phase and one pending intent.
A small set of simultaneous reactions can affect individual joints. A blink during a walk needs no new walking
state. The renderer samples this decision and never decides when an action is over.

```mermaid
stateDiagram-v2
    [*] --> Rest : authored sit or lie
    Rest --> Activity : eligible action or touch
    Activity --> Rest : return to supported pose
    Rest --> Posture : change pose or leave
    Activity --> Posture : safe exit with new intent
    Posture --> Rest : reached resting pose
    Posture --> Ready : standing with weight balanced
    Ready --> Posture : settle
    Ready --> Activity : stretch or accept touch
    Activity --> Ready : standing exit
    Ready --> Travel : valid path
    Travel --> Ready : stopped and planted
    Ready --> Jump : aligned at launch point
    Jump --> Ready : landing absorbed
```

| State    | What it owns                                                                                     | When it can leave                                                                 |
| -------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Rest     | A supported sit, loaf, lounge, side lie or curl. Hold the final sample.                          | An order, accepted touch or scheduled wake.                                       |
| Activity | A finite gesture such as grooming, rolling or leaning into a stroke. Remember the entry posture. | A marked exit that restores support. A sustained stroke can renew the lean.       |
| Posture  | A directed change between two supported poses, including waking and getting up.                  | At its endpoint, or by reversing a reversible transition from the current sample. |
| Ready    | Standing, looking, turning in place or waiting for a path to clear.                              | Once aligned for the next leg, or after a short look around if the trip is over.  |
| Travel   | Grounded route following, including the brief suspension of a running stride.                    | After braking to a supported stop, including before a jump or sharp pivot.        |
| Jump     | Gather, push off, fly, touch down and absorb the landing.                                        | Cancel before push-off by standing back up. After push-off finish landing first.  |

**Posture is a path.** Author a small set of transitions with matching end poses. A sleeping cat can uncurl
into a lounge, tuck the long foreleg, lift the chest and stand. It can stop at any supported intermediate
pose. The arrows below describe reachable poses. Each direction has its own weight transfer where needed.

```mermaid
stateDiagram-v2
    Stand --> Sit : lower hips
    Sit --> Stand : shift forward and rise
    Stand --> Loaf : fold legs under chest
    Loaf --> Stand : plant forepaws and rise
    Sit --> Loaf : lower chest
    Loaf --> Sit : lift chest
    Loaf --> Lounge : extend one foreleg
    Lounge --> Loaf : draw paw in
    Lounge --> Side : lower a shoulder
    Side --> Lounge : roll onto chest
    Lounge --> Curl : tuck nose and tail
    Curl --> Lounge : wake and uncurl
    Side --> Roll : clear floor
    Roll --> Side : regain shoulder contact
```

`Stand` is the balanced pose in Ready. `Roll` is an Activity entered from Side. The remaining nodes are Rest
poses. Start the existing home state `sit` at Sit and `lie` at Loaf. The initial frame already holds that pose
at the authored transform, even if navigation is still loading. Use the shortest valid path by transition time.
If an edge lacks space or a clip, choose a reachable pose. Never blend straight from a curl into a running stride.

## Choosing the next action

Handle events in simulation time. Advance the old state up to the input timestamp, then consume the input.
If a step crosses several contact markers, process them in order even when only the last pose will be drawn.
A new command cannot spend the seconds before it arrived.

1. **Keep support.** Finish an airborne interval or recover a loaded paw before changing the body's direction.
2. **Honour the latest explicit intent.** A destination replaces an earlier destination. A stroke can interrupt
   voluntary grooming. A new destination ends a stroke and suppresses further samples from that pointer until release.
3. **Consider a nearby stimulus.** A visible moving target can catch an ear or a glance if those joints are free.
   A glance never changes a route or wakes a sleeping cat by itself.
4. **Choose an autonomous action only when free.** Drop missed opportunities. A snoozing cat has no backlog of
   blinks, stretches or trips to play when the tab becomes visible.

| Event                            | Immediate response                           | Next safe body change                                                                           |
| -------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Send while settling              | Ears orient towards the target.              | Reverse from the current sample if supported, otherwise finish the fold and take the rise path. |
| Touch during grooming            | Acknowledge with the free ear.               | Finish the current lick, lower the paw, then lean if contact continues.                         |
| Send during a roll               | Track the destination when the head is free. | Return to the nearer supported side, then lounge and rise.                                      |
| New target while running         | Look into the turn within neck limits.       | Brake and replan from the current position. Plant before a tight turn.                          |
| Send during flight               | Keep the latest destination.                 | Absorb the landing and plan from the actual touchdown point.                                    |
| Path blocked or destination gone | Drop an invalid goal and stop safely.        | Reuse the engine's wait and replan rules for temporary blockers. Settle if no route remains.    |

Keep a destination as a world point and level while it waits. Resolve it against the current graph before
departure. A rebuilt graph can reuse a numeric node index for a different place. Recheck the launch and
landing surfaces before takeoff. If support disappears in flight, choose a reachable lower surface under
the remaining arc and continue the descent from the current velocity. Never snap to an old endpoint.

## A repertoire with reasons to move

| Action             | Entry and visible motion                                                                                    | Exit or constraint                                                                             |
| ------------------ | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Look around        | Standing or seated. An ear turns, eyes follow, then the head. Let the tail tip lag.                         | Hold briefly, then release the gaze.                                                           |
| Groom              | Sit, shift onto three paws, lift the fourth, lick it and wipe the face. Vary the number of strokes.         | Mark a paw-down exit between bouts. A chest lick can keep both paws planted.                   |
| Lie down and sleep | Lower the chest, reach one paw forward, relax the head. Curl or lie on one side after a longer quiet spell. | Wake eyes and ears first. Unfold the spine before lifting the hips.                            |
| Stretch and yawn   | On waking, reach forward, plant both forepaws, lower shoulders and keep the hindquarters high.              | Move weight forward and bring the hind feet underneath. Skip the reach in cramped spaces.      |
| Roll               | From a side lie, rock across the shoulder and back with paws curled. Let hips and tail follow.              | Return to a supported side. Only on a clear, level floor.                                      |
| Petting            | Sit, loaf or lounge. Lean into a cheek stroke, soften the ears and close the eyes.                          | Release the lean from its current amount when contact ends.                                    |
| Scratch or knead   | Later, balance on three limbs to scratch an ear, or alternate pressure on the front paws.                   | Knead only on a surface known to be soft. The current navigation boxes do not identify fabric. |
| Play               | Later, track a moving target, swat or crouch and pounce. A short chase can use the run gait.                | Require a clear landing and stopping distance. Keep play away from ledges and stairs.          |

At a wake, filter by posture, clearance, recent activity and available clips, then draw from the remaining
choices using the engine's random source, seeded in tests. Include **keep resting**. Prefer grooming after sitting,
stretching after sleep and quiet lounging after activity. Suppress immediate repeats, give longer acts their own
cooldowns and cap a bout before choosing again. Queue no autonomous action behind a person's command.

Start with the existing 20–80 second pause between trips. Schedule an occasional short action within a pause
without resetting the trip deadline on each blink. If a trip becomes due during a gesture, wait for a safe exit.
User interaction cancels that deadline and starts a fresh pause after release and recovery. Let sustained sleep
span a longer pause. Tune frequency against recordings of whole visits as well as individual clips.

## Touch, attention and control

Keep the existing tap to select Chili, next tap to send, and Escape to cancel selection. In Orbit and Walk,
offer **Pet Chili** in the pet list alongside **Send somewhere**. A keyboard or button activation gives a
short head scratch. For direct control, hold on a resting cat, then stroke with a mouse, pen or finger.
Make the accepted interaction visible through the cat's reaction. A drawn hand is optional.

- Only begin on a visible, unobstructed cat. Use the existing pick shape to find a candidate, then test the
  posed surface against the scene depth. Use head, cheek and back regions in the cat's local space.
- During the hold, a quick release is a tap. Moving beyond the existing 6 px drag tolerance before the
  hold is accepted leaves the drag to the camera. A second pointer cancels the hold for a pinch. A selected
  destination, editor tool or active camera gesture takes precedence. The pet button clears destination selection.
- On acceptance capture that pointer, suspend competing camera input for the stroke and consume its click.
  Release on pointer up, loss of capture, cancellation, Escape, a hidden tab or the actor disappearing.
  Always restore controls. Keep the keyboard action available even where touch gestures control the camera.
- Use the latest local contact and smoothed stroke direction to set a bounded target. A cheek stroke tips
  the head into the hand. A stroke down the back lifts the tail. A still hand lets the lean settle.
  Repeated moves adjust the current reaction without restarting it. Fade to neutral when contact leaves the cat.
- A sleeping cat first stirs. A passing cat may glance, while a running or jumping cat continues its route.
  Discard touches that cannot be accepted during travel. Never replay them after landing.

For the first prototype, try a 350 ms hold and a 1.5 s keyboard stroke. These are tuning values. Begin
an available ear or eye response on the first frame after acceptance. Drive the lean from stroke distance
over time so the same gesture feels similar on a mouse and a touchscreen. Limit the angle and turning speed.
When the stroke reverses, let the cheek follow with a short lag. Petting never drags the cat across the floor.

```mermaid
sequenceDiagram
    actor Person
    participant Input as Viewer input
    participant Cat as Chili's state machine
    participant Rig as Pose mixer
    Person->>Input: Hold on a cheek during grooming
    Input->>Cat: Begin stroke with pointer ID and local hit
    Cat->>Rig: Turn the free ear
    alt Still touching at paw contact
        Cat->>Rig: Shift weight and begin lean
        loop While stroking
            Person->>Input: Change direction
            Input->>Cat: Latest contact and direction
            Cat->>Rig: Adjust head tilt and eyelids
        end
        Person->>Input: Release
        Input->>Cat: End stroke
        Cat->>Rig: Ease back to the supported pose
    else Released before the paw came down
        Input->>Cat: Cancel pending stroke
        Cat->>Rig: Finish lowering the paw without leaning
    end
    Input->>Input: Release capture and restore controls
```

A glance can also follow the camera briefly when it approaches in Walk. Require line of sight, limit yaw
and pitch relative to the chest, and let interest decay even if the viewer stays nearby. Avoid continuously
tracking an orbiting camera. With reduced motion, suppress unsolicited play and tracking, keep direct commands
available and favour a short, gentle response.

## Locomotion and ground contact

```mermaid
stateDiagram-v2
    [*] --> Walk
    Walk --> Trot : clear stretch and pace rising
    Trot --> Run : space to accelerate and brake
    Run --> Trot : approaching a turn or obstacle
    Trot --> Walk : slow approach
    Walk --> Stairs : next tread reachable
    Stairs --> Walk : all paws clear of steps
    Walk --> [*] : stopped on support
```

Travel begins and ends with walking. A jump is a separate action from Ready. A route may consist of a
single jump. On ordinary trips prefer a walk. Reserve faster gaits for long clear stretches or play.
Use different speed thresholds for entering and leaving a gait so a small speed variation cannot switch
clips on every frame. Before accelerating, reserve braking distance `speed² / (2 × deceleration)` plus room
for the next plant. Slow down before furniture, stairs, tight corners and other cats.

| Motion    | How the weight moves                                                                                                                              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Walk      | Keep the four-beat sequence and the current 0.36 m stride at 0.7 m/s as the starting point. Shoulders glide over planted paws.                    |
| Trot      | Alternate diagonal pairs. Keep the head steady while the body rises and falls.                                                                    |
| Run       | Gather the hind paws under a flexed spine, push off, extend through suspension, then absorb weight through the forelegs. Author a distinct cycle. |
| Turn      | Shorten the inside steps and arc the outside paws. Move the body around the loaded paws, lifting each before repositioning it.                    |
| Stairs    | Place front and hind paws on their own treads. Let the chest and pelvis take different heights. Shorten the step when a target is out of reach.   |
| Jump up   | Look at the landing, gather, drive with the hind legs, reach with the forepaws, then pull the hindquarters up.                                    |
| Jump down | Inspect the edge, lower the chest, push off and reach down. Bend the forelegs at contact before the hind paws settle.                             |

**One owner of displacement.** The engine advances world position and yaw. In-place clips supply joint
motion. Accumulate gait phase as `phase = (phase + horizontalDistance / strideLength) mod 1` for each step.
On a gait change, match the next supporting paw and preserve its contact through the blend. Avoid resetting
phase at a path node. A stopped body cannot advance a walking cycle. Use angular travel for pivot steps.

**One clock for a jump.** Share takeoff, first touch and recovery markers between the trajectory and the
clip. Use the current 0.8 s jump with its 20% gather and 20% recovery as a reference. Vary timing with the
gap and height. Fit the flight through the actual endpoints with continuous horizontal velocity and downward
acceleration. Check clearance along the arc, including the leading paws and head. Keep support during the
gather and after landing. Project the shadow onto the support below and soften it as the gap grows.

```mermaid
stateDiagram-v2
    [*] --> Gather : verify gap and support
    Gather --> Recover : cancelled before push-off
    Gather --> Push : transfer weight to hind paws
    Push --> Flight : last hind paw leaves
    Flight --> Catch : first forepaw touches
    Catch --> Recover : hind paws find support
    Recover --> [*] : balanced and ready to replan
```

In Push the hind paws remain anchored while the chest rises. In Catch the forepaws stay anchored as the
shoulders yield and the hindquarters swing in. Measure those contacts separately. The distance between
the body pivot and the floor alone cannot tell whether a landing looks convincing.

**Plant in world space.** Bake the nominal bend of each limb into the GLB as today. For turns, blended steps
and uneven ground, record the sole's world point and surface normal at touchdown. After sampling the pose,
adjust torso height within reach, solve the two limb segments towards that point and align the paw to the
surface. Ease the correction out at toe-off. A leg at its reach limit calls for an earlier step or a shorter
stride. Never stretch the mesh to bridge a gap. Flat, straight travel should already pass without a correction.

**Check more than the centre.** Navigation currently plans for a radius of 0.12 m. At build time sample each
action's footprint, height and supporting parts through the clip. At runtime transform those bounds into the
proposed pose and check the whole sweep against the walk world, other cats, edges and holes. Require support
under loaded paws, chest or flank as appropriate. A narrow furniture top may allow a loaf and rule out a
stretch. Keep a safe return path for any action that changes posture.

## How to build it

```mermaid
flowchart TD
    Orders[Pet list and canvas input] --> Events[Timestamped events]
    Timer[Next scheduled wake] --> Events
    Events --> Engine[Per-cat state machine]
    World[Navigation and support surfaces] --> Engine
    Clips[Clip markers and pose metadata] --> Engine
    Engine --> Motion[Transform, action, phase and reactions]
    Motion --> Mixer[Sample pose and blend compatible tracks]
    Mixer --> Contacts[Apply limits and solve contacts]
    Contacts --> Draw[Draw one skinned cat]
    Engine --> Store[Publish position and coarse state]
    Engine --> Wake[Request frames or schedule one wake]
    Wake -.-> Timer
```

| Owner                                                       | Proposed change                                                                                                                                                  |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tools/models/recipes/chili.json` and `tools/models/lib/`   | Author joint placement, curves, contact windows, safe exits and compatible poses. Emit clips and compact metadata together.                                      |
| `actors/store.ts` and `models/walking/useOrders.ts`         | Keep selection and travel commands. Add begin, update and end events with an actor ID and source. Coalesce successive pointer moves, preserving begin and end.   |
| `models/walking/engine.ts`                                  | Run the machine with an injected clock and random source. Own goals, contact timing and route progress. Keep the decision logic testable without React or Three. |
| `models/clips.ts` and `models/instance.ts`                  | Resolve actions to clips, sample by distance or time, blend, apply bounded reactions and solve contacts on each instance.                                        |
| `models/model-layer.tsx` and `models/walking/useWalking.ts` | Resolve visible hits, drive the engine, publish state and stop requesting frames when settled.                                                                   |

The viewer paths above are relative to `apps/web/src/`. Keep these decisions local to the viewer.
The home continues to store only the initial `sit` or `lie`.
The shared actor state already includes `run`. Report a walk or trot as `walk`, a run as `run` and a jump
by its direction. For stationary activities report the supporting pose as `sit`, `lie` or standing `idle`.
Keep exact action, paw targets and pointer samples private to the model layer. Two instances share the asset
and maintain independent skeletons, reactions and deadlines.

### A clip needs more than a name

Give each full-body clip an entry pose, exit pose, time or distance driver, contact intervals, allowed
reaction regions, reversible intervals and labelled safe exits. Markers use normalised phase. The following
is an illustrative grooming pass for tuning, with the right forepaw supporting the chest throughout.

| Phase        | Left forepaw and head                                 | Interruption rule                                 |
| ------------ | ----------------------------------------------------- | ------------------------------------------------- |
| 0 to 0.15    | Shift weight to the right, both paws still down.      | Reverse to sit.                                   |
| 0.15 to 0.35 | Lift the paw and lower the muzzle to meet it.         | Acknowledge with an ear, finish reaching.         |
| 0.35 to 0.70 | Lick and wipe. Keep the head and paw coordinated.     | Skip further repetitions if an intent is waiting. |
| 0.70 to 1    | Lower the paw, restore contact, centre the shoulders. | Hand off at the supported sit.                    |

Author a single lick or wipe as a repeatable segment. A movement order must have a bounded wait even if a
gesture can repeat. For each clip check that every phase leads to an exit within one pass. Distinguish a
body contact such as a shoulder during a roll from a foot plant. During intentional flight the support set
can be empty.

### Rig and blending

- Start from the existing 21 joints, 4,800 triangles, 268,796 bytes and one 1024² atlas. The
  [asset limits](../../tools/models/lib/limits.mjs) allow 24 joints, 5,000 triangles and 400,000 bytes per model.
  Try two extra spine joints for independent pelvis, back and chest motion. Keep the last joint in reserve.
- Use the existing upper leg translations for shoulder travel, paw rotations for wrist flexion, separate ear
  joints and three tail segments. Prototype small eyelid morph targets on the existing mesh. Check topology,
  export, decoding and shader warm-up before relying on them. A tongue, jaw or extra joints need a measured
  budget and a convincing close-up before adding them.
- Sample the base clip first. Blend only where support is compatible. Apply a damped glance, blink, ear flick
  or tail movement relative to that pose. Give a limb or head in contact priority over a competing reaction.
  During a lick the muzzle follows the paw. During a jump the tail balances the body. Apply contact corrections
  last. Bound all offsets and ease them back to zero, including after interrupted blends.
- Reuse transitions, omit constant tracks and reduce redundant keys subject to the contact tests. Track bytes
  after each group of clips. If a group exceeds the budget, ship fewer actions and measure the tradeoff before
  proposing a budget change.

### Quiet frames

An action that changes the picture requests frames and publishes `data-app-actors="moving"`. Once motion has
settled, hold the exact last pose, publish `still`, release the frame governor and schedule only the earliest
future wake across cats. Breathing and small reactions run in finite bursts. A stationary pointer or a held
pose costs no continuous frames. Separate the ability to accept a command from this render flag.

With wandering off or `?pets=rest`, disable spontaneous actions and proximity reactions. Explicit commands
still work and return to stillness. A hidden tab suspends animation and clears transient touch. Resume from
the held phase with a fresh clock, discarding elapsed hidden time. If an actor is removed, release its input,
mixer and pending wake. Preserve the current fallback for a missing asset described in [Models](../models.md).

## How to tell whether it works

| Check         | Evidence required                                                                                                                                                                                                                                                                  |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| State machine | With a fake clock and seeded choices, replay the same inputs at 5, 10, 30 and 60 fps. Verify the same contact order, destination and final posture. Interrupt each action before, at and after each exit.                                                                          |
| Contact       | Keep the existing 96 samples per exported walk cycle, less than 5 mm of planted paw drift and less than 2 mm of floor penetration or clearance on level ground. Check each declared contact through blends in world space. Exempt intentional flight only for its marked interval. |
| Space         | Try a narrow top, stairs, a corner, two cats passing and a changed route during a jump. Check paw reach, head clearance, flank contact and tail clipping.                                                                                                                          |
| Interaction   | Test short tap, camera drag, pinch, hold, stroke reversal, release before contact, keyboard activation, lost capture, Escape and a new order during landing. Assert one owner per gesture. Only the most recent valid order may survive landing.                                   |
| Cost          | Check the optimised file and manifest. Extend the existing phone and desktop CI checks to exercise petting and running with zero new shader links or requests after warm-up. Verify no frames from a resting cat.                                                                  |
| Visual review | Compare real-time and slow-motion renders from the side, front, three-quarter view and above. Use a fixed floor grid and a fixed camera as well as a tracking view. Review the paws, back, eyes and tail at each transition.                                                       |

Review complete sequences. Watch a grooming interruption turn into a cheek rub, a nap turn into a stretch
and walk, and a run slow down for a jump onto a narrow top. In each case the final pose should look balanced
even when the viewer stops drawing. Keep original photos and source models outside git. Share model-only
previews for review.

## Delivery order

1. **Rest and contact.** Add the state machine around the existing seven clips. Prove reversible transitions,
   contact markers and still frames with the current rig. Add the asymmetric lounge and sit-to-loaf transition.
2. **One complete interaction.** Implement paw grooming, an interruptible cheek stroke, a slow blink and the
   return to rest. Review the opening sequence on a phone and a desktop before adding more gestures.
3. **Range of motion.** Test the flexible spine against the budget. Add the side lie, roll, curl, wake and
   stretch. Check which actions fit on furniture.
4. **Travel.** Add trot and run, phase-matched changes of pace, turn and stair contacts, then height-dependent
   jumps. Retest the original walk and first frame after a pause.
5. **Variety.** Tune autonomous choices and cooldowns. Add secondary gestures such as scratching, kneading,
   head rubbing, a belly rub, a silent meow and play where the rig and surface information support them.
