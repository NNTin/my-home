import { type GeneratedImage, TrashResponse } from '@my-home/shared';
import { last, has, parseOptions } from '../args';
import { type Api, query } from '../client/api';
import { CheckError, type Command, UsageError } from '../exit';
import {
  copyLine,
  imageLine,
  imageMeta,
  photoMeta,
  photosToCopy,
  planImages,
} from '../photos/decide';
import { listGenerated, listPhotos } from '../photos/list';
import { type Connect, connector, siteOf } from './context';

const USAGE = `photos-copy.sh <from-env> <to-env> [--home ID] [--to-home ID] [--since TIME] [--no-generated] [--dry-run]

Copies photos, and the images generated from them, from one environment's photo store to the other's, e.g.
what the owner took and approved on staging to production: photos-copy.sh staging production --dry-run.
Never automatic; run it when the owner asks.

- A photo keeps its id, pose, time, captured room, note, tags and request id. The destination re-encodes the
  image like every upload, so a copy costs one more lossy generation. Photos whose id already exists on the
  destination (also in its trash) are skipped, so the copy can be repeated.
- Only adds photos: nothing is changed or deleted on either side. Photos in the source's trash are not copied.
- A generated image (docs/photos.md, Generated images) keeps its id, kind, sources, prompt, template, model,
  parameters, note, tags and subjects. It is copied after the photos, a source before the image made from it
  (a model render before its geometry image), and only when every source is on the destination, also in its
  trash, or copied in the same run; the others are listed as skipped with the missing source. A rejected image
  is not copied. A copy arrives as pending: approving is the owner's on every environment. The usage-limit
  block and the recorded calls are never copied. --no-generated copies photos only.
- --since TIME copies photos taken, and images generated, at or after that time (ISO 8601). --home defaults to
  the source's first home; --to-home defaults to the same id.
- --dry-run lists what would be copied and changes nothing.
Exits 0 done, 1 when it could not be done, 2 on usage errors, 22 when the api answers HTTP >= 400.`;

const OPTIONS = {
  home: 'value',
  'to-home': 'value',
  since: 'value',
  'no-generated': 'flag',
  'dry-run': 'flag',
} as const;

async function upload(
  api: Api,
  path: string,
  meta: Record<string, unknown>,
  image: Buffer,
  failure: string,
): Promise<void> {
  const form = new FormData();
  form.append('meta', JSON.stringify(meta));
  form.append('image', new Blob([new Uint8Array(image)], { type: 'image/webp' }), 'image.webp');
  try {
    await api.send('POST', path, { form });
  } catch (error) {
    throw new CheckError(`${failure}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function photosCopy(connect: Connect = connector()): Command {
  return {
    name: 'photos-copy.sh',
    usage: USAGE,
    async main(args, io) {
      const [fromArg, toArg, ...rest] = args;
      if (toArg === undefined) throw new UsageError('a source and a destination are needed');
      const options = parseOptions(rest, OPTIONS);
      if (options.positionals.length)
        throw new UsageError(`unexpected '${options.positionals[0]}'`);
      const toSite = siteOf(toArg);
      const fromSite = siteOf(fromArg);
      if (fromSite.host === toSite.host) {
        throw new UsageError('source and destination are the same environment');
      }
      const from = connect(fromSite);
      const to = connect(toSite);
      const since = last(options, 'since');
      const filters = since ? query([['since', since]]) : '';
      const withGenerated = !has(options, 'no-generated');
      const home = last(options, 'home') ?? (await from.defaultHome());
      const toHome = last(options, 'to-home') ?? home;

      const source = (await listPhotos(from, home, filters)).items;
      const existing = (await listPhotos(to, toHome)).items.map((photo) => photo.id);
      const trash = (await to.get(TrashResponse, `/api/homes/${toHome}/trash`)).value;
      const trashed = trash.photos.map((photo) => photo.id);
      const pending = photosToCopy(source, new Set([...existing, ...trashed]));
      io.err(
        `${fromSite.env} (${home}) -> ${toSite.env} (${toHome}): ${pending.length} of ${source.length} photo(s) to copy, ${source.length - pending.length} already there\n`,
      );
      for (const photo of pending) io.out(`${copyLine(photo)}\n`);

      let images: readonly GeneratedImage[] = [];
      let there = new Set<string>();
      if (withGenerated) {
        const sourceImages = (await listGenerated(from, home, filters)).items;
        const imagesThere = new Set([
          ...(await listGenerated(to, toHome)).items.map((image) => image.id),
          ...(trash.generatedImages ?? []).map((image) => image.id),
        ]);
        const plan = planImages(
          sourceImages,
          imagesThere,
          new Set([...existing, ...trashed, ...pending.map((photo) => photo.id)]),
        );
        images = plan.copy;
        there = new Set([...imagesThere, ...images.map((image) => image.id)]);
        io.err(
          `${images.length} of ${sourceImages.length} generated image(s) to copy, ${plan.skipped.length} skipped for a missing source\n`,
        );
        for (const image of images) io.out(`${imageLine(image)}\n`);
        for (const skip of plan.skipped) {
          io.err(
            `skipped ${skip.id} (${skip.kind}): not on the destination: ${skip.missing.join(', ')}\n`,
          );
        }
      }
      if (has(options, 'dry-run')) {
        io.err('dry run: nothing copied\n');
        return 'ok';
      }

      let copied = 0;
      for (const photo of pending) {
        const image = await from.bytes(`/api/photos/${photo.id}/image`);
        await upload(
          to,
          `/api/homes/${toHome}/photos`,
          photoMeta(photo),
          image,
          `copying photo ${photo.id} failed after ${copied} photo(s); fix the error and run the copy again`,
        );
        copied++;
      }
      io.err(`copied ${copied} photo(s) to ${toSite.env}\n`);

      copied = 0;
      for (const generated of images) {
        const image = await from.bytes(`/api/generated-images/${generated.id}/image`);
        await upload(
          to,
          `/api/homes/${toHome}/generated-images`,
          imageMeta(generated, there),
          image,
          `copying generated image ${generated.id} failed after ${copied} image(s); fix the error and run the copy again`,
        );
        copied++;
      }
      if (withGenerated) io.err(`copied ${copied} generated image(s) to ${toSite.env}\n`);
      return 'ok';
    },
  };
}
