// The driving habits worked out off the page's thread. The answer goes back to the page and nowhere else.
import { assembleInput, type InputParts } from './appInput';
import { computeDriving } from './view';

self.onmessage = ({ data }: MessageEvent<InputParts>) => {
  computeDriving(assembleInput(data)).then(
    (view) => self.postMessage(view),
    () => self.postMessage(null),
  );
};
