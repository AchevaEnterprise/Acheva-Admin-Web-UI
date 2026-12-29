import {
  courseCodeProblem,
  courseUnitsProblem,
  formattedCourseCode,
  placementLabel,
  placementOfCode,
} from './course-code';

describe('course-code', () => {
  it('formats a code the way the API stores it', () => {
    expect(formattedCourseCode('mth101')).toBe('MTH 101');
    expect(formattedCourseCode('  MTH   101 ')).toBe('MTH 101');
    expect(formattedCourseCode('101')).toBeNull();
    expect(formattedCourseCode('')).toBeNull();
  });

  it('reads the level from the first digit and the semester from the last', () => {
    expect(placementOfCode('MTH 101')).toEqual({
      level: '100',
      semester: '1ST SEMESTER',
    });
    expect(placementOfCode('MTH 202')).toEqual({
      level: '200',
      semester: '2ND SEMESTER',
    });
    expect(placementOfCode('ENG 517')).toEqual({
      level: '500',
      semester: '1ST SEMESTER',
    });
    expect(placementOfCode('MTH 701')).toBeNull();
    expect(placementOfCode('MTH 001')).toBeNull();
  });

  it('says why a code will not do, in the API words', () => {
    expect(courseCodeProblem('MTH 103')).toBeNull();
    expect(courseCodeProblem('101')).toBe(
      '101 is not a course code: use letters then numbers, e.g. MTH 101.'
    );
    expect(courseCodeProblem('  ')).toBe(
      'That is not a course code: use letters then numbers, e.g. MTH 101.'
    );
    expect(courseCodeProblem('MTH 801')).toBe(
      'MTH 801 does not name a level: its number should start with 1 to 6, e.g. MTH 101.'
    );
  });

  it('names a place in words', () => {
    expect(placementLabel('100', '1ST SEMESTER')).toBe(
      '100 Level, first semester'
    );
    expect(placementLabel('300', '2ND SEMESTER')).toBe(
      '300 Level, second semester'
    );
  });

  it('holds units to 0 to 12, whole', () => {
    expect(courseUnitsProblem(0)).toBeNull();
    expect(courseUnitsProblem(12)).toBeNull();
    expect(courseUnitsProblem(13)).not.toBeNull();
    expect(courseUnitsProblem(2.5)).not.toBeNull();
    expect(courseUnitsProblem(-1)).not.toBeNull();
  });
});
