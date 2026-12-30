// Shared motion constants. Entrance reveals are CSS (see styles/ui.css); `motion` is used for
// scroll-linked values, shared-layout tabs and presence transitions.
export const EASE = [0.22, 1, 0.36, 1]
export const tabVariants = {
  enter: { opacity: 0, y: 14 },
  center: { opacity: 1, y: 0, transition: { duration: 0.45, ease: EASE } },
  exit: { opacity: 0, y: -10, transition: { duration: 0.2 } },
}
