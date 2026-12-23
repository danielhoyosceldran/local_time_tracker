import { splitIntervalsByDay } from './day-intervals';

const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime();
const span = (startTime: number, endTime: number) => ({ startTime, endTime });
const monday = new Date(2026, 11, 14);

describe('splitIntervalsByDay', () => {
  it('places each interval on its day, sorted by start time', () => {
    const r = splitIntervalsByDay(
      [span(at(15, 9), at(15, 10)), span(at(14, 15), at(14, 18, 30)), span(at(14, 9), at(14, 13, 15))],
      monday,
      7,
    );
    expect(r).toEqual([
      { day: 0, start: 9, end: 13.25 },
      { day: 0, start: 15, end: 18.5 },
      { day: 1, start: 9, end: 10 },
    ]);
  });

  it('splits an interval that crosses midnight in two days', () => {
    expect(splitIntervalsByDay([span(at(14, 22), at(15, 2))], monday, 7)).toEqual([
      { day: 0, start: 22, end: 24 },
      { day: 1, start: 0, end: 2 },
    ]);
  });

  it('does not leave an empty piece when the interval ends at midnight', () => {
    expect(splitIntervalsByDay([span(at(14, 20), at(15, 0))], monday, 7)).toEqual([
      { day: 0, start: 20, end: 24 },
    ]);
  });

  it('fills the days in between for an interval of several days', () => {
    expect(splitIntervalsByDay([span(at(14, 22), at(16, 1))], monday, 7)).toEqual([
      { day: 0, start: 22, end: 24 },
      { day: 1, start: 0, end: 24 },
      { day: 2, start: 0, end: 1 },
    ]);
  });

  it('keeps only the part inside the range', () => {
    const r = splitIntervalsByDay(
      [span(at(13, 23), at(14, 1)), span(at(20, 23), at(21, 1)), span(at(22, 9), at(22, 10))],
      monday,
      7,
    );
    expect(r).toEqual([
      { day: 0, start: 0, end: 1 },
      { day: 6, start: 23, end: 24 },
    ]);
  });
});
