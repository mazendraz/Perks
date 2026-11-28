/**
 * Mascot lines that have a recording at /mascot/voice/<id>.mp3. Add an id here once its file is
 * in apps/web/public/mascot/voice/: the mascot then speaks it (Arabic only) and his mouth follows
 * the audio. Lines without a recording are shown as text with his mouth moving.
 */
export const RECORDED_VOICE: ReadonlySet<string> = new Set<string>([
  // Install guide
  'ios-share',
  'ios-share-other',
  'ios-add',
  'inapp-ios',
  'inapp-android',
  'menu',
  'done',
  // Staff guide (guide/guides.ts) — `npm run guide:script` lists the ids to record
]);
