// Semantic zoom (Furnas; Perlin and Fox, docs/sources.md): at a distance the canvas writes fewer words, never smaller
// letters. Three levels, by the zoom on screen. Pure.

/**
 * `detail`, where 13 px text reads at 12 px or more: every box with all its words. `outline`: notes and dangers fold
 * into a count on their box, and the words left grow to stay 12 px on screen, as many as their box holds: a branch
 * label on one line, still a button that decides. `overview`, only by zooming out further than fit goes: no branch
 * label at all, and forks and outcomes widen into the room the labels leave.
 */
export type Detail = 'detail' | 'outline' | 'overview'

export const OUTLINE = 12 / 13
export const OVERVIEW = 0.62

export const detailAt = (zoom: number): Detail =>
  zoom >= OUTLINE ? 'detail' : zoom >= OVERVIEW ? 'outline' : 'overview'

/** How much the words a box keeps grow, so that 13 px text reads at 12 px on screen at this zoom. */
export const growth = (zoom: number) => Math.max(1, OUTLINE / zoom)
