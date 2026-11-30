// The unlimited-grill price per person. Change it here and every page follows: the home page,
// the reservation form, the QR menu. (The link-preview image, public/og-image.jpg, is a picture,
// so it has to be made again: see scripts/og-image.py.)
export const PRICE_PER_PERSON = 299

// 299 -> '₱299', 2392 -> '₱2,392'
export function peso(amount) {
  return `₱${Math.round(amount).toLocaleString('en-PH')}`
}
