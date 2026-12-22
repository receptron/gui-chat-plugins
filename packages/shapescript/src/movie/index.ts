// A movie's timeline: scenes (`.shape` sources) cut into shots on whole
// frames. See docs/TIMELINE.md. Imports nothing but itself, so it runs in a
// page as well as on a server.

export { compileMovie, validateMovie, MovieTimelineError } from "./compile";
export {
  findMovieShot,
  movieFrameAt,
  movieShotAt,
  movieShotsAt,
  movieSourceTime,
  movieTimeOf,
  sampleMovieFrame,
  sampleMovieStoryboard,
} from "./sample";
export {
  MAX_MOVIE_FPS,
  MAX_MOVIE_SHOTS,
  MAX_MOVIE_SPEED,
  MOVIE_TRANSITIONS,
  MOVIE_TRANSITION_EASES,
  MOVIE_WIPE_DIRECTIONS,
} from "./types";
export type {
  MovieCompileOptions,
  MovieFrameLayer,
  MovieFrameSample,
  MovieFrameTransition,
  MovieHandlesSpec,
  MovieIssue,
  MovieOverlapKind,
  MovieScene,
  MovieSceneSpec,
  MovieShot,
  MovieShotSpec,
  MovieSpec,
  MovieSpeedKey,
  MovieSpeedKeySpec,
  MovieSpeedSpec,
  MovieStoryboardOptions,
  MovieStoryboardPanel,
  MovieTimeline,
  MovieTransition,
  MovieTransitionEase,
  MovieTransitionKind,
  MovieTransitionSpec,
  MovieWipeDirection,
} from "./types";
