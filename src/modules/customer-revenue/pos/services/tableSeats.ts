export function tableSeats(seats: number, shape: 'ROUND' | 'SQUARE') {
  const count = Number.isInteger(seats) ? Math.min(100, Math.max(1, seats)) : 1
  return Array.from({ length: count }, (_, index) => {
    if (shape === 'ROUND') {
      const angle = index * 2 * Math.PI / count
      return {
        x: 68 + 60 * Math.sin(angle), y: 68 - 60 * Math.cos(angle),
        rotation: index * 360 / count, width: Math.min(26, 240 / count),
      }
    }
    const side = index % 4
    const onSide = Math.ceil((count - side) / 4)
    const along = 24 + 88 * (Math.floor(index / 4) + 0.5) / onSide
    return {
      x: side === 1 ? 128 : side === 3 ? 8 : along,
      y: side === 0 ? 8 : side === 2 ? 128 : along,
      rotation: side * 90, width: Math.min(26, 64 / onSide),
    }
  })
}
