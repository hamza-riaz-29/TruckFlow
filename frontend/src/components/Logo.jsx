/** Original TruckFlow mark: a truck silhouette driving along a road that ends in a location pin. */
export function LogoMark({ size = 36 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="tf-g" x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
          <stop stopColor="#a78bfa" />
          <stop offset="1" stopColor="#6d28d9" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="46" height="46" rx="13" fill="#0d0b14" stroke="url(#tf-g)" strokeWidth="1.5" />
      {/* road */}
      <path d="M6 38 C 16 34, 26 36, 36 31" stroke="#3b2a63" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M8 37.4 C 16 34.2, 25 35.6, 34 31.8" stroke="#a78bfa" strokeWidth="0.9" strokeDasharray="2.2 2.4" strokeLinecap="round" />
      {/* truck */}
      <path d="M8 18.5h15.5v11H8z" fill="url(#tf-g)" />
      <path d="M23.5 21.5h5.2l3.3 4v4h-8.5z" fill="#c4b5fd" />
      <path d="M25 22.8h3l2 2.5h-5z" fill="#0d0b14" />
      <circle cx="12.5" cy="30" r="2.4" fill="#0d0b14" stroke="#c4b5fd" strokeWidth="1.3" />
      <circle cx="27.5" cy="30" r="2.4" fill="#0d0b14" stroke="#c4b5fd" strokeWidth="1.3" />
      <path d="M10 22h8M10 25h5" stroke="#0d0b14" strokeWidth="1.3" strokeLinecap="round" opacity=".55" />
      {/* pin */}
      <path d="M38 8.5c-3.3 0-6 2.6-6 5.9 0 4.3 6 10.6 6 10.6s6-6.3 6-10.6c0-3.3-2.7-5.9-6-5.9z" fill="url(#tf-g)" />
      <circle cx="38" cy="14.4" r="2.1" fill="#0d0b14" />
    </svg>
  );
}

export default function Logo({ size = 36, sub = true, collapsed = false }) {
  return (
    <div className="logo">
      <LogoMark size={size} />
      {!collapsed && (
        <div className="logo-text">
          <span className="logo-name">Truck<span>Flow</span></span>
          {sub && <span className="logo-sub">Truck Dispatching System</span>}
        </div>
      )}
    </div>
  );
}
