export const floorTileSize = 164
export const floorWidth = 1920

export function fitFloorPlan(viewWidth: number, viewHeight: number, aspect: number, count: number) {
  const columns = Math.floor(floorWidth / 180)
  const height = Math.max(floorTileSize, floorWidth / aspect, Math.ceil(count / columns) * 180)
  const scale = Math.max(0.0001, Math.min(viewWidth / floorWidth, viewHeight / height))
  return { width: floorWidth, height, columns, scale }
}

export function floorDragPoint(left: number, top: number, dx: number, dy: number, scale: number, height: number) {
  return {
    x: Math.max(0, Math.min(floorWidth - floorTileSize, left + dx / scale)) / (floorWidth - floorTileSize),
    y: Math.max(0, Math.min(Math.min(height - floorTileSize, 10000), top + dy / scale)),
  }
}
