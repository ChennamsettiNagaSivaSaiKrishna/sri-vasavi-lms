// Mock institutional data + localStorage-backed stores.
// In production these reads/writes go through the LMS API; the shapes here mirror those payloads.

export const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
  },
};

export const student = {
  name: 'Aarav Krishnan',
  regId: 'VA22CSE1047',
  department: 'Computer Science & Engineering',
  section: 'CSE-B',
  advisor: 'Dr. Lakshmi Narayanan',
  programme: 'B.Tech · Semester 5',
  batch: '2022 – 2026',
  attendance: 82.4,
};

export const personalDefaults = {
  email: 'aarav.krishnan@student.veda.edu',
  phone: '9876543210',
  emergencyName: 'Kavya Krishnan',
  emergencyPhone: '9845012345',
  guardianPhone: '9845098765',
  bio: 'Curious about algorithms, Sanskrit prosody and the places where they meet.',
  avatar: 'scholar',
};

// Public sample clips stand in for faculty uploads. [url, faculty-entered duration in seconds]
const TV = 'https://test-videos.co.uk/vids/';
const CLIPS = [
  [`${TV}bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_1MB.mp4`, 10],
  [`${TV}jellyfish/mp4/h264/360/Jellyfish_360_10s_1MB.mp4`, 10],
  [`${TV}sintel/mp4/h264/360/Sintel_360_10s_1MB.mp4`, 10],
  ['https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4', 5],
];
let clipCursor = 0;
const v = (id, title) => { const [src, d] = CLIPS[clipCursor++ % CLIPS.length]; return { id, title, type: 'video', src, duration: d }; };
const m = (id, title, pages) => ({ id, title, type: 'material', pages });

export const courses = [
  {
    id: 'c1', title: 'Vedic Mathematics & Computational Thinking', code: 'MA2104',
    instructor: 'Dr. Ananya Iyer', department: 'Mathematics', hue: ['#f6b26b', '#e2703a'], glyph: '∑',
    units: [
      { title: 'Sutras of Mental Calculation', topics: [v('c1u1t1', 'Ekādhikena Pūrvena — squaring by one more'), v('c1u1t2', 'Nikhilam multiplication'), m('c1u1t3', 'Sutra reference sheet', 6)] },
      { title: 'Algorithms from the Sulba Sutras', topics: [v('c1u2t1', 'Geometric constructions as algorithms'), v('c1u2t2', 'Approximating √2'), m('c1u2t3', 'Worked problems', 12)] },
      { title: 'Recursion & Pingala\'s Chandaḥśāstra', topics: [v('c1u3t1', 'Binary enumeration of metres'), m('c1u3t2', 'Meru Prastāra notes', 8)] },
    ],
  },
  {
    id: 'c2', title: 'Data Structures & Algorithms', code: 'CS2201',
    instructor: 'Prof. Rahul Menon', department: 'Computer Science', hue: ['#8e7cf0', '#4a3aa8'], glyph: '{ }',
    units: [
      { title: 'Arrays, Lists & Complexity', topics: [v('c2u1t1', 'Big-O by example'), v('c2u1t2', 'Dynamic arrays and amortisation'), m('c2u1t3', 'Complexity cheat sheet', 4)] },
      { title: 'Stacks, Queues & Hashing', topics: [v('c2u2t1', 'Stack-based expression evaluation'), v('c2u2t2', 'Circular queues'), v('c2u2t3', 'Hash functions & collisions'), m('c2u2t4', 'Lab manual — hashing', 14)] },
      { title: 'Trees & Heaps', topics: [v('c2u3t1', 'Binary search trees'), v('c2u3t2', 'AVL rotations'), m('c2u3t3', 'Heap operations handout', 9)] },
      { title: 'Graphs', topics: [v('c2u4t1', 'BFS and DFS'), v('c2u4t2', 'Dijkstra\'s shortest paths'), m('c2u4t3', 'Graph problem set', 10)] },
    ],
  },
  {
    id: 'c3', title: 'Sanskrit for Computational Linguistics', code: 'HS2310',
    instructor: 'Dr. Meera Sharma', department: 'Humanities', hue: ['#ef8fb1', '#c2456f'], glyph: 'अ',
    units: [
      { title: 'Pāṇini\'s Aṣṭādhyāyī as a Grammar Engine', topics: [v('c3u1t1', 'Rules, meta-rules and ordering'), v('c3u1t2', 'Pratyāhāras as compression'), m('c3u1t3', 'Śiva Sūtras chart', 3)] },
      { title: 'Morphological Analysis', topics: [v('c3u2t1', 'Sandhi splitting'), m('c3u2t2', 'Finite-state morphology primer', 18)] },
      { title: 'Parsing & Semantics', topics: [v('c3u3t1', 'Kāraka theory and dependency parsing'), m('c3u3t2', 'Annotated corpus guide', 11)] },
    ],
  },
  {
    id: 'c4', title: 'Quantum Computing Foundations', code: 'PH3105',
    instructor: 'Dr. Vikram Rao', department: 'Physics', hue: ['#5cc6b5', '#227a74'], glyph: '|ψ⟩',
    units: [
      { title: 'Qubits & Linear Algebra', topics: [v('c4u1t1', 'States, kets and the Bloch sphere'), m('c4u1t2', 'Linear algebra refresher', 20)] },
      { title: 'Gates & Circuits', topics: [v('c4u2t1', 'Pauli, Hadamard and CNOT'), v('c4u2t2', 'Entanglement in practice'), m('c4u2t3', 'Circuit exercises', 7)] },
      { title: 'Algorithms', topics: [v('c4u3t1', 'Deutsch–Jozsa'), v('c4u3t2', 'Grover search'), m('c4u3t3', 'Algorithm derivations', 15)] },
    ],
  },
];

// ---------- Topic progress store ----------
const PKEY = 'veda.progress.v1';
function seedProgress() {
  const p = {};
  const done = (id) => { p[id] = { w: 9999, done: true }; };
  courses[0].units.forEach((u) => u.topics.forEach((t) => done(t.id)));
  courses[1].units[0].topics.forEach((t) => done(t.id));
  done('c2u2t1'); done('c2u2t2'); done('c2u2t4');
  done('c3u1t1');
  return p;
}
export const progress = store.get(PKEY, null) || seedProgress();
store.set(PKEY, progress);
export const saveProgress = () => store.set(PKEY, progress);

export const topicDone = (id) => !!progress[id]?.done;
export function markTopic(id, patch) {
  progress[id] = { ...(progress[id] || { w: 0, done: false }), ...patch };
  saveProgress();
}
export function unitPct(unit) {
  const n = unit.topics.filter((t) => topicDone(t.id)).length;
  return Math.round((n / unit.topics.length) * 100);
}
export function coursePct(course) {
  const all = course.units.flatMap((u) => u.topics);
  return Math.round((all.filter((t) => topicDone(t.id)).length / all.length) * 100);
}
export const UNLOCK_AT = 90;
export function unitUnlocked(course, idx) {
  return idx === 0 || unitPct(course.units[idx - 1]) >= UNLOCK_AT;
}
export function courseCounts(course) {
  const all = course.units.flatMap((u) => u.topics);
  return { videos: all.filter((t) => t.type === 'video').length, materials: all.filter((t) => t.type === 'material').length, units: course.units.length };
}

// ---------- Tests ----------
export const tests = [
  { id: 't1', title: 'DSA — Mid-Term Proctored Assessment', course: 'Data Structures & Algorithms', status: 'live', durationSec: 15 * 60, minSubmitSec: 60, marks: 15, window: 'Closes today, 6:00 PM' },
  { id: 't2', title: 'Quantum Foundations — Quiz 2', course: 'Quantum Computing Foundations', status: 'upcoming', durationSec: 20 * 60, minSubmitSec: 300, marks: 20, window: 'Opens 29 Oct, 10:00 AM' },
  { id: 't3', title: 'Vedic Mathematics — Unit 3 Quiz', course: 'Vedic Mathematics & Computational Thinking', status: 'completed', durationSec: 10 * 60, marks: 10, score: 9, window: 'Submitted 18 Oct' },
  { id: 't4', title: 'Pāṇinian Grammar — Quiz 1', course: 'Sanskrit for Computational Linguistics', status: 'completed', durationSec: 15 * 60, marks: 15, score: 12, window: 'Submitted 9 Oct' },
];

// Default bank for t1 (faculty can replace it via the Excel upload on the Tests page).
export const defaultBank = [
  ['What is the worst-case time complexity of searching in a balanced BST with n nodes?', 'O(log n)', 'O(n)', 'O(1)', 'O(n log n)', 'A'],
  ['Which data structure is used to implement recursion?', 'Stack', 'Queue', 'Heap', 'Hash table', 'A'],
  ['Amortised cost of push_back on a doubling dynamic array is:', 'O(1)', 'O(log n)', 'O(n)', 'O(n²)', 'A'],
  ['Which traversal of a BST yields keys in sorted order?', 'In-order', 'Pre-order', 'Post-order', 'Level-order', 'A'],
  ['A min-heap with n elements supports extract-min in:', 'O(log n)', 'O(1)', 'O(n)', 'O(√n)', 'A'],
  ['BFS on an unweighted graph finds:', 'Shortest paths by edge count', 'Minimum spanning tree', 'Topological order', 'Strongly connected components', 'A'],
  ['Dijkstra\'s algorithm fails when the graph has:', 'Negative edge weights', 'Cycles', 'Self loops', 'More than V² edges', 'A'],
  ['Maximum height difference between subtrees of any AVL node is:', '1', '0', '2', 'log n', 'A'],
  ['Open addressing with linear probing primarily suffers from:', 'Primary clustering', 'Stack overflow', 'Starvation', 'Thrashing', 'A'],
  ['A circular queue of capacity k using an array of size k+1 is full when:', '(rear + 1) mod (k+1) == front', 'rear == front', 'rear == k', 'front == 0', 'A'],
  ['DFS of a graph with V vertices and E edges (adjacency list) runs in:', 'O(V + E)', 'O(V·E)', 'O(V²)', 'O(E log V)', 'A'],
  ['Which structure gives O(1) average lookup by key?', 'Hash table', 'Sorted array', 'Linked list', 'Binary heap', 'A'],
  ['Postfix evaluation of "3 4 + 2 *" gives:', '14', '11', '10', '24', 'A'],
  ['The number of edges in a tree with n nodes is:', 'n − 1', 'n', 'n + 1', '2n', 'A'],
  ['Building a heap bottom-up from n elements takes:', 'O(n)', 'O(n log n)', 'O(log n)', 'O(n²)', 'A'],
];

// ---------- Achievements ----------
export const xp = { level: 14, tier: 'Grandmaster Scholar', current: 4850, next: 5000 };
export const streak = { days: 27, best: 41, multiplier: 1.5 };

export const badges = [
  { name: 'First Light', desc: 'Completed your first unit', icon: 'sparkles', tone: '#f2a541', earned: true },
  { name: 'Unskippable', desc: '50 videos watched to 90%+', icon: 'video', tone: '#8e7cf0', earned: true },
  { name: 'Streak Keeper', desc: '21-day learning streak', icon: 'flame', tone: '#ee6b4d', earned: true },
  { name: 'Clean Proctor', desc: '5 exams with zero violations', icon: 'shield', tone: '#3fae8c', earned: true },
  { name: 'Sutra Master', desc: 'Finished Vedic Mathematics', icon: 'award', tone: '#e2a33a', earned: true },
  { name: 'Top of Section', desc: 'Rank #1 for a week', icon: 'trophy', tone: '#d9a441', earned: false },
  { name: 'Night Owl', desc: '30 sessions after 10 PM', icon: 'star', tone: '#5b6fd6', earned: false },
  { name: 'Centurion', desc: '100-day streak', icon: 'zap', tone: '#e5484d', earned: false },
];

export const leaderboard = [
  { name: 'Ishita Rao', xp: 6120, anon: false },
  { name: 'Rohan Pillai', xp: 5530, anon: true },
  { name: 'Aarav Krishnan', xp: 4850, me: true },
  { name: 'Sneha Kulkarni', xp: 4710, anon: false },
  { name: 'Aditya Verma', xp: 4385, anon: false },
  { name: 'Diya Menon', xp: 4120, anon: true },
  { name: 'Karthik S.', xp: 3990, anon: false },
  { name: 'Nandini Gupta', xp: 3710, anon: false },
];

export const pastCertificates = [
  { id: 'VA-CERT-2025-0917', course: 'Discrete Mathematics', instructor: 'Dr. Sunil Bhat', issued: '2025-12-14' },
  { id: 'VA-CERT-2026-0342', course: 'Programming in C', instructor: 'Prof. Rekha Joshi', issued: '2026-05-02' },
];

// Deterministic PRNG so the heatmap is stable between reloads.
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashStr(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

export function activityYear() {
  const rnd = mulberry32(hashStr(student.regId));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = [];
  // 52 full weeks ending with the current week (Sunday-start columns).
  const start = new Date(today); start.setDate(start.getDate() - today.getDay() - 51 * 7);
  for (let d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) {
    const daysAgo = Math.round((today - d) / 864e5);
    const inStreak = daysAgo < streak.days;
    const holiday = !inStreak && rnd() < 0.16;
    const login = inStreak || (!holiday && rnd() < 0.78) ? 1 : 0;
    const videoMin = login ? Math.round((inStreak ? 20 : 0) + rnd() * 70) : 0;
    const tests = login && rnd() < 0.09 ? 1 + (rnd() < 0.2 ? 1 : 0) : 0;
    days.push({ date: new Date(d), login, videoMin, tests });
  }
  return days;
}
