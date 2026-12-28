export function backgroundCrop(width: number, height: number, aspect: number, zoom: number, centerX: number, centerY: number) {
  const cropWidth = Math.min(width, height * aspect) / Math.max(.25, zoom)
  const cropHeight = cropWidth / aspect
  const clampOffset = (value: number, available: number) => Math.max(Math.min(0, available), Math.min(Math.max(0, available), value))
  return {
    width: cropWidth,
    height: cropHeight,
    x: clampOffset(centerX * width - cropWidth / 2, width - cropWidth),
    y: clampOffset(centerY * height - cropHeight / 2, height - cropHeight),
  }
}
