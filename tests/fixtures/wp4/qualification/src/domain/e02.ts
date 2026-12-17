import { systemClock } from '../boundary/clock.js';
import { normalize } from './model.js';

export const read = (value: string): string => normalize(value);
export const adapterTime = (): number => systemClock();
