/** The regression environments are plain JavaScript sfm scripts (runnable by `npm run sfm -- run`). */
declare const build: (sfm: unknown) => Promise<void>;
export default build;
