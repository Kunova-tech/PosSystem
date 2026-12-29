export const floorTileSize = 164
export const floorWidth = 1920

export function fitFloorPlan(viewWidth: number, viewHeight: number, aspect: number, count: number, tileSize = floorTileSize, preserveAspect = false) {
  const columns = Math.max(1, Math.floor(floorWidth / (tileSize + 16)))
  const height = preserveAspect ? floorWidth / aspect : Math.max(tileSize, floorWidth / aspect, Math.ceil(count / columns) * (tileSize + 16))
  const scale = Math.max(0.0001, Math.min(viewWidth / floorWidth, viewHeight / height))
  return { width: floorWidth, height, columns, scale }
}

export function floorDragPoint(left: number, top: number, dx: number, dy: number, scale: number, height: number, tileSize = floorTileSize) {
  return {
    x: Math.max(0, Math.min(floorWidth - tileSize, left + dx / scale)) / (floorWidth - tileSize),
    y: Math.max(0, Math.min(Math.min(height - tileSize, 10000), top + dy / scale)),
  }
}
