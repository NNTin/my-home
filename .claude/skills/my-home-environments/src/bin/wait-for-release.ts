import { waitForRelease } from '../commands/ci';
import { run } from '../exit';

run(waitForRelease());
