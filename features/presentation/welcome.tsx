export function Brand() {
  return <div className="uc-brand">
    <span className="uc-monogram" aria-hidden="true">UC</span>
    <span><strong>Unique Collection</strong><small>POINT OF SALE</small></span>
  </div>;
}

export function RetailArtwork() {
  return <div className="uc-artwork" aria-hidden="true">
    <div className="uc-photo uc-kurta" />
    <div className="uc-photo uc-waistcoat" />
    <div className="uc-photo uc-fabric" />
  </div>;
}
