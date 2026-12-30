export interface ExposureTrack {
  exposure: number;
  autoexposure?: number;
  exposureKeys?: [number, number][];
}

// Evaluate in stops, independent of previous frames and the playback rate.
export function exposureAt(track: ExposureTrack, time: number) {
  let start = 0,
    value = track.exposure;
  for (const [end, target] of track.exposureKeys ?? []) {
    if (time < end) {
      if (time <= start) return value;
      return value * Math.pow(target / value, (time - start) / (end - start));
    }
    start = end;
    value = target;
  }
  return value;
}
