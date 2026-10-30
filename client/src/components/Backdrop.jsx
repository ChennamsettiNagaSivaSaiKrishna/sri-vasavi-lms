// Quiet institutional backdrop shared by the landing page and the sign-in screen: a fine grid and two soft colour washes.
export default function Backdrop() {
  return (
    <div className="lp-back" aria-hidden="true">
      <div className="lp-grid" />
      <div className="lp-blob b1" /><div className="lp-blob b2" />
    </div>
  );
}
