// Where the kitsune's view sits on screen, in CSS pixels from the bottom left: scaled down about the
// bottom-right corner (`scale`, as the page scrolls, where the camera doesn't back away itself).
export function kitsuneViewOf({ width, height, scale }) {
  return { x: (1 - scale) * width, y: 0, width: width * scale, height: height * scale };
}
