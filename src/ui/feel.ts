import * as Haptics from "expo-haptics";

/**
 * What the hand feels, named by what happened rather than by how hard the motor
 * spins. One word per meaning keeps the whole app speaking one tactile language:
 *
 * - `select`  a value moved: a tab, a pill, a switch, a row picked in a list.
 * - `tap`     something small was committed: sent, archived, pinned.
 * - `hold`    a long press opened more: a menu, a selection mode.
 * - `edge`    a gesture crossed the point of no return, and will act if let go.
 * - `success` a longer task came back well.
 * - `warn`    what is about to happen cannot be undone.
 */
export const feel = {
  select: () => void Haptics.selectionAsync(),
  tap: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light),
  hold: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium),
  edge: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft),
  success: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  warn: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning),
} as const;
