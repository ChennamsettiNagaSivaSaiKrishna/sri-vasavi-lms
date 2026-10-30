// 3D clay flame used on the streak card and the home glance row.
export default function FlameBadge({ size = 120 }) {
  const inner = `<defs>
    <radialGradient id="fb-base" cx="40%" cy="30%" r="75%"><stop offset="0" stop-color="#ffe2b8"/><stop offset="1" stop-color="#f5a35b"/></radialGradient>
    <radialGradient id="fb-out" cx="40%" cy="35%" r="80%"><stop offset="0" stop-color="#ffb35c"/><stop offset=".6" stop-color="#f26a3d"/><stop offset="1" stop-color="#c23b2a"/></radialGradient>
    <radialGradient id="fb-in" cx="45%" cy="40%" r="70%"><stop offset="0" stop-color="#fff6c8"/><stop offset="1" stop-color="#ffc93c"/></radialGradient>
    <filter id="fb-sh" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="6" stdDeviation="5" flood-color="#b4502a" flood-opacity=".35"/></filter></defs>
    <circle cx="60" cy="64" r="48" fill="url(#fb-base)" filter="url(#fb-sh)"/>
    <ellipse cx="46" cy="40" rx="20" ry="10" fill="#fff" opacity=".45"/>
    <g filter="url(#fb-sh)"><path class="fl-out" d="M60 100c-17 0-28-11-28-26 0-15 10-22 14-34 2 8 6 11 9 12-1-13 5-25 16-32-2 12 4 20 10 28 6 8 7 14 7 22 0 17-11 30-28 30Z" fill="url(#fb-out)"/>
    <path class="fl-in" d="M60 98c-9 0-15-6-15-14 0-8 6-12 9-19 1 5 4 7 6 7 0-7 3-12 8-16-1 7 2 11 5 16 2 4 3 7 3 12 0 8-7 14-16 14Z" fill="url(#fb-in)"/>
    <ellipse cx="52" cy="62" rx="5" ry="10" fill="#fff" opacity=".5" transform="rotate(20 52 62)"/></g>`;
  return <svg className="flame-badge" width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" dangerouslySetInnerHTML={{ __html: inner }} />;
}
