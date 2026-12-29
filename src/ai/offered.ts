/**
 * Is AI part of this build? The live app launches without it: nothing offers it, shows it or sends
 * anything. The demo keeps its simulated text. To add it later: docs/dev/backend.md, "AI".
 */
export const aiOffered: boolean = !__LIVE__
