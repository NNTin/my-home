# The masks service

`apps/masks` answers a crop of a cat with two things: a **mask** (which of its pixels are the cat) and an
**appearance vector** (a point that lies near the points of other crops of the same cat). It is the model service
of the object tracking ([design](design/object-tracking.md#8-where-inference-runs)): the phone cannot hold these
models beside Locate. Only the api reaches it. **It runs on staging and is off in production**
([In the chart](#in-the-chart)). The Locate session asks it about the cats and dogs on the map, and works the same
without it ([android.md](android.md#objects-in-ar)).

## The request and the answer

The shapes are in `@my-home/shared/masks`; the service checks both against them.

- `POST /appearance` with `{ category: 'pet', box, jpeg }`:
  - `jpeg` is the crop in base64, at most 150 kB, each side 16 to 1024 px;
  - `box` says where in the crop the cat is, `[x, y, width, height]` as shares of the crop: the detector's box,
    while the crop has some margin around it;
  - `category` is `pet` and nothing else. The caller states what the detector saw; the service has no model of
    its own that could recognise a person.
- The answer: `mask` (a black and white PNG that covers the whole crop, the share of the crop inside it, and the
  model's own confidence) and `vector` (numbers, of length one, so that the product of two is their likeness).
  Each names its model: vectors of two different models cannot be compared.
- A problem: `{ kind, message }` with `invalid` (`400`), `busy` or `starting` (`503`), `failed` (`500`).
- `GET /health`: `200` once the models are loaded, `503` before.

One crop is worked on at a time and two may wait; the next is refused as `busy`.

## Through the api

`POST /api/homes/:id/pets/appearance` takes the same request and gives the same answer, marked `no-store`. The api
checks both with the shared schemas before it passes them on, and adds:

- **Who may ask.** A signed-in identity, for a home that exists.
- **The pace.** One crop of a person at a time, and at least 500 ms (`MASKS_LIMITS.leastApartMs`) from the start of
  one to the next. A crop too soon is refused with `429`, `too-many`.
- **What went wrong.** `400` for a crop that is no JPEG of an allowed size or no pet, `413` for too large a body, and
  `503` with a message when this environment has no mask service, or when the service is busy, starting, or gives no
  answer within 5 s (`MASKS_TIMEOUT_MS`). A `503` has no `kind`: it is never the caller's fault.

The api's log says only that the service gave no answer and why (a status or an error's code), once per cause. It
has nothing of a crop, a mask or a vector.

`GET /api/masks/status` says `{ inference: 'on' }` or `'off'`, from whether the api has `MASKS_URL`. Each time
Share position starts, the page reads it before it cuts a crop: it cuts and sends nothing while it is `off` or
unread, and reads again, less and less often, after a failed read. With `on` it asks about once a second, one crop at
a time, and less and less often while there is no answer.

So where the service is off, the page sends the api no crop. A client that sends one anyway still reaches the api,
crop included, and is answered `503`: the api has no address to pass it on to.

## The models

| For        | Model                     | File                  | Prompt or input                                    |
| ---------- | ------------------------- | --------------------- | -------------------------------------------------- |
| the mask   | EdgeTAM (Apache-2.0)      | full precision, 41 MB | the crop at 1024 × 1024, the box and its middle    |
| the vector | DINOv2-small (Apache-2.0) | 8-bit, 24 MB          | the crop at 224 × 224, one colour outside the mask |

They run in ONNX Runtime on the processor, with two threads (`THREADS`). The image's build fetches them at a
pinned commit and checks their SHA-256 (`apps/masks/models/pinned.mjs`), so the running service needs no network.
The design document says [why these](design/object-tracking.md#8-where-inference-runs).

## Nothing is kept

No crop, mask or vector is written or logged. A failed crop leaves one line with the error's name, never its
message. ONNX Runtime sends usage telemetry to its maker unless `ORT_DISABLE_TELEMETRY=1` is set when it starts, and
keeps a device id and a database of events for it on the disk. The image sets it, and the service refuses to load
its models without it. CI runs the image without a network, with a read-only file system and no writable folder at all, asks it
some crops, and fails when its log has a line it does not know or a file has changed
(`tools/ci/masks-smoke.mjs`). The same run prints the image's size, the memory and the time of a crop into the
job's summary.

**No dependency reaches out.** The same smoke reads the kernel's counters of the container's network: a packet
that found no way out, or any datagram, fails it. A library that starts to call its maker is therefore caught by the attempt,
not by what it logs. The smoke then makes one connection and one name lookup itself, and fails when the counters miss
either. In the cluster the pod's network policy has no egress at all, and lets in the api alone.

## What it needs

Measured on 2026-12-16 on the agents' machine (through the shared queue, two threads, 30 crops one after the
other):

|                                              |               |
| -------------------------------------------- | ------------- |
| Memory of the process at rest, models loaded | 225 MB        |
| after 30 crops                               | 543 MB        |
| at the peak                                  | 732 MB        |
| One crop, median / 95th percentile           | 1.36 / 1.91 s |
| The model files                              | 65 MB         |
| The image, to pull / unpacked                | 167 / 392 MB  |
| Loading the models                           | 0.7 s         |

ONNX Runtime's memory arena is off: with it a crop took as long in the median (1.33 s), and the process kept
793 MB instead of 543 MB. A crop's size changes none of this, since the models' inputs have a fixed size.

## In the chart

`masks.enabled.<environment>` of `charts/my-home/values.yaml` runs the service and gives the api its address
(`MASKS_URL`). Staging has it on, production off. Its pod requests 50m and 250Mi and may use 2 CPUs and 1Gi; CI's
smoke runs the image with the same limits. It runs as a user without rights, with a read-only file system and no volume, and is
replaced, not doubled, while it rolls. `tools/check-chart.sh` renders each environment with the service off and
with it on, and checks the fence in both.

Switching it on in production takes a larger budget and quota first
([What an upgrade asks of the namespace](deployment.md#what-an-upgrade-asks-of-the-namespace)).

## Running it

`pnpm --filter @my-home/masks models:fetch model-files`, then `pnpm --filter @my-home/masks build` and
`pnpm --filter @my-home/masks start`. `apps/masks/smoke.mjs` asks a running service (`MASKS_URL`) for crops of a
drawn shape and checks the answers.
