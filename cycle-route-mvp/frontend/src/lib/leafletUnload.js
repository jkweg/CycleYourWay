import L from 'leaflet'

// Leaflet 1.9 ends a zoom animation on a 250 ms timer that map.remove() leaves running.
// On a removed map that timer throws, so tell it there is no animation left to finish.
L.Map.addInitHook(function () {
  this.on('unload', () => {
    this._animatingZoom = false
  })
})
