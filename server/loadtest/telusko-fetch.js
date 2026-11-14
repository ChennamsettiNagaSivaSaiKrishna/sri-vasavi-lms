// Collects the public playlists of the Telusko YouTube channel (titles, video ids, durations) for the scale load test.
//   node telusko-fetch.js            -> writes telusko.json next to this file
// Reads the same pages a browser does (the playlists tab and each playlist page) and takes the data embedded in them.
const fs = require('fs');
const path = require('path');

const UA = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36', 'accept-language': 'en-US,en;q=0.9' };
const initialData = (html) => {
  const m = html.match(/var ytInitialData = (\{.*?\});<\/script>/s) || html.match(/ytInitialData"\]\s*=\s*(\{.*?\});/s);
  return m ? JSON.parse(m[1]) : null;
};
const walk = (o, fn) => { if (o && typeof o === 'object') { fn(o); for (const v of Object.values(o)) walk(v, fn); } };

(async () => {
  const html = await (await fetch('https://www.youtube.com/@Telusko/playlists', { headers: UA })).text();
  const data = initialData(html);
  const lists = new Map();
  walk(data, (o) => {
    if (o.lockupViewModel && o.lockupViewModel.contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST') {
      const id = o.lockupViewModel.contentId, title = o.lockupViewModel.metadata?.lockupMetadataViewModel?.title?.content;
      if (id && title) lists.set(id, title);
    }
    if (o.gridPlaylistRenderer) lists.set(o.gridPlaylistRenderer.playlistId, o.gridPlaylistRenderer.title?.runs?.[0]?.text || o.gridPlaylistRenderer.title?.simpleText);
  });
  console.log(`${lists.size} playlists on the channel page`);
  const out = [];
  for (const [id, title] of lists) {
    const page = await (await fetch(`https://www.youtube.com/playlist?list=${id}`, { headers: UA })).text();
    const d = initialData(page); const videos = [];
    const toSec = (t) => (t && /^\d+(:\d+)+$/.test(t) ? t.split(':').reduce((a, x) => a * 60 + Number(x), 0) : 0);
    walk(d, (o) => {
      const v = o.playlistVideoRenderer; // older page format
      if (v && v.videoId && v.isPlayable !== false) videos.push({ id: v.videoId, title: v.title?.runs?.[0]?.text || v.title?.simpleText || 'Video', sec: Number(v.lengthSeconds) || 600 });
      const l = o.lockupViewModel; // current page format: duration is the badge on the thumbnail
      if (l && l.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' && l.contentId) {
        let sec = 0; walk(l.contentImage, (x) => { if (x.thumbnailBadgeViewModel && !sec) sec = toSec(x.thumbnailBadgeViewModel.text); });
        videos.push({ id: l.contentId, title: l.metadata?.lockupMetadataViewModel?.title?.content || 'Video', sec: sec || 600 });
      }
    });
    if (videos.length) out.push({ playlist: id, title, videos });
    console.log(`  ${title.slice(0, 60).padEnd(60)} ${videos.length} videos`);
    await new Promise((r) => setTimeout(r, 400)); // be polite to YouTube
  }
  fs.writeFileSync(path.join(__dirname, 'telusko.json'), JSON.stringify({ channel: 'https://www.youtube.com/@Telusko', fetchedAt: new Date().toISOString(), playlists: out }, null, 1));
  console.log(`saved ${out.length} playlists, ${out.reduce((a, p) => a + p.videos.length, 0)} videos`);
})().catch((e) => { console.error(e); process.exit(1); });
