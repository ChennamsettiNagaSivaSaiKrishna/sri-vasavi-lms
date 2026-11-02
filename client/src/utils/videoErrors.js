// Say why a video did not load, so the student (and the teacher who pasted the link) know what to fix.
export const YT_ERRORS = {
  2: 'This YouTube link is not valid.', 5: 'YouTube could not play this video in an embedded player.', 100: 'This YouTube video was removed or is private.',
  101: 'The owner of this YouTube video does not allow it to be played on other sites.', 150: 'The owner of this YouTube video does not allow it to be played on other sites.',
  153: 'YouTube refused the embed (missing referrer). Reload the page; if it persists, tell your administrator.',
};
export const fileError = (v, src) => {
  const code = v.error?.code;
  if (/\.m3u8(\?|$)/i.test(src) && !v.canPlayType('application/vnd.apple.mpegurl')) return 'This is an HLS (.m3u8) stream, which this browser cannot play. Ask your teacher for an MP4 or YouTube link.';
  if (code === 4) return 'This link is not a playable video file (use a direct https .mp4 / .webm link, or a YouTube link), or the host does not allow it to be played here.';
  if (code === 3) return 'The video file is damaged or uses a codec this browser cannot play (try H.264 MP4).';
  return 'Video failed to load — check your connection';
};
