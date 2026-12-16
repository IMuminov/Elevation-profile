import { prepareDay } from '../trip/tripData';
import type { RecordedDay } from '../trip/types';
import { factsOf } from '../work/dayFacts';

self.onmessage = ({ data }: MessageEvent<{ day: RecordedDay; madeAt: number }>) => {
  self.postMessage(factsOf(prepareDay(data.day), data.madeAt));
};
