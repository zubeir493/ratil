export const Easing = {
  linear: (t: number) => t,
  quad: (t: number) => t * t,
  cubic: (t: number) => t * t * t,
  out: (fn: (t: number) => number) => fn,
  inOut: (fn: (t: number) => number) => fn,
};

export function useSharedValue<T>(initial: T) {
  return { value: initial };
}

export function useAnimatedStyle<T>(factory: () => T): T {
  return factory();
}

export function withSpring<T>(toValue: T, _config?: unknown): T {
  return toValue;
}

export function withTiming<T>(toValue: T, _config?: unknown): T {
  return toValue;
}

export function withDelay<T>(_delayMs: number, animation: T): T {
  return animation;
}

export function withSequence<T>(...animations: T[]): T {
  return animations[animations.length - 1]!;
}

export function cancelAnimation(_sharedValue: unknown): void {}

const Animated = {
  View: 'Animated.View',
  Text: 'Animated.Text',
};

export default Animated;
