/** Original supplied artwork; the SVG viewport only trims transparent margins. */
export default function BrandLogo({compact=false,className=""}:{compact?:boolean;className?:string}) {
  return <svg role="img" aria-label="忆径伴读" viewBox={compact?"113 102 500 490":"113 102 1796 490"} className={className}>
    <image href="/yijing-brand-logo.png" width="2048" height="682" />
  </svg>;
}
