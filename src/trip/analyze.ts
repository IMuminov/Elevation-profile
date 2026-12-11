// A recorded day's analysis (PLAN Part 4): stops with engine state, driving modes, speed report, harsh events.
import { harshEvents } from './harsh';
import { stopsWithEngine } from './engine';
import { analyzeDrive } from './segments';
import { speedReport, type SpeedReport } from './speedReport';
import { buildSteps } from './steps';
import type { DriveWindow, HarshEvent, RecordedDay, Segment, Stop } from './types';

export interface DayAnalysis { stops: Stop[]; segments: Segment[]; windows: DriveWindow[]; harsh: HarshEvent[]; report: SpeedReport }

export function analyzeDay(day: RecordedDay): DayAnalysis {
  const stops = stopsWithEngine(day);
  const harsh = harshEvents(day.motion, day.points);
  const drive = analyzeDrive(buildSteps(day.points), stops, harsh);
  return { stops, segments: drive.segments, windows: drive.windows, harsh, report: speedReport(drive, stops, harsh) };
}
