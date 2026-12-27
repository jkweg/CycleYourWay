import L from 'leaflet'

const pin = (color) =>
  L.divIcon({
    className: 'cyw-pin',
    html: `<svg width="32" height="42" viewBox="0 0 32 42" aria-hidden="true"><path d="M16 1.5C7.8 1.5 1.5 7.8 1.5 15.8 1.5 26 16 40 16 40s14.5-14 14.5-24.2C30.5 7.8 24.2 1.5 16 1.5Z" fill="${color}" stroke="#fffdf1" stroke-width="2.5"/><circle cx="16" cy="15.6" r="5.4" fill="#fefae0"/></svg>`,
    iconSize: [32, 42],
    iconAnchor: [16, 40],
  })
export const plannerMarkerIcon = pin('#606c38')
export const plannerEndMarkerIcon = pin('#731414')

export const createViaMarkerIcon = (label) =>
  L.divIcon({
    className: 'cyw-via-marker',
    html: `<div style="
      width:26px;height:26px;border-radius:999px;
      background:#dda15e;color:#283618;font:700 12px/26px system-ui,sans-serif;
      text-align:center;border:2px solid #fffdf1;box-shadow:0 1px 4px rgba(0,0,0,.35);
    ">${label}</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  })
