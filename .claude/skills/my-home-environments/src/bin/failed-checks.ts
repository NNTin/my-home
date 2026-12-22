import { failedChecks } from '../commands/ci';
import { run } from '../exit';

run(failedChecks());
