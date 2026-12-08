/**
 * BA header scroll hysteresis. Mobile: only the search row collapses on scroll down
 * and returns on scroll up; it stays open while focused or near the top.
 * Desktop: the category row collapses past 96px and returns below 64px.
 */
export const initialHeaderScroll = () => ({ anchor: 0, direction: 0, searchVisible: true, compact: false });

export function advanceHeaderScroll(state, y, focused) {
  const position = Math.max(0, y);
  const delta = position - state.anchor;
  const compact = position > 96 ? true : position < 64 ? false : state.compact;
  if (focused || position < 32) return { anchor: position, direction: 0, searchVisible: true, compact };
  if (Math.abs(delta) < 6) return { ...state, compact };
  const direction = Math.sign(delta);
  if (direction !== state.direction) return { ...state, anchor: position, direction, compact };
  if (Math.abs(delta) < 18) return { ...state, compact };
  return { anchor: position, direction, searchVisible: direction < 0, compact };
}
