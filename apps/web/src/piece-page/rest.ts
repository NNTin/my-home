import { publisher } from '../published/states';
import { latestWins } from '../scope/scope';

export function inspectorRest(framePending: () => boolean) {
  const view = publisher('view');
  const check = latestWins();
  view.set('moving');
  return {
    drawn() {
      view.set('moving');
      check.start().frame(() => {
        if (!framePending()) view.set('settled');
      });
    },
    end() {
      check.end();
      view.clear();
    },
  };
}
