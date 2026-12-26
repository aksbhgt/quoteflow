import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

export const Motion = {
  duration: 420,
  stagger: 60,
  distance: 16,
  easing: Easing.bezier(0.22, 1, 0.36, 1),
} as const;

// Content starts partly visible so nothing is ever hidden while it animates.
const START_OPACITY = 0.35;
const nativeDriver = Platform.OS !== 'web';

export function useReducedMotion() {
  const [reduced, setReduced] = useState(
    () =>
      Platform.OS === 'web' &&
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (active) setReduced(value);
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  return reduced;
}

type RevealProps = {
  children: ReactNode;
  /** Position in a staggered group. */
  index?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * Entrance animation. On web, content below the fold waits until it is
 * scrolled into view; elsewhere it plays on mount.
 */
export function Reveal({ children, index = 0, style }: RevealProps) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(0));
  const ref = useRef<ComponentRef<typeof View>>(null);

  useEffect(() => {
    if (reduced) {
      progress.setValue(1);
      return;
    }
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: Motion.duration,
      delay: Math.min(index, 8) * Motion.stagger,
      easing: Motion.easing,
      useNativeDriver: nativeDriver,
    });

    if (Platform.OS === 'web' && typeof IntersectionObserver !== 'undefined') {
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          animation.start();
          observer.disconnect();
        }
      });
      observer.observe(ref.current as unknown as Element);
      return () => {
        observer.disconnect();
        animation.stop();
      };
    }

    animation.start();
    return () => animation.stop();
  }, [index, progress, reduced]);

  return (
    <Animated.View
      ref={ref}
      style={[
        style,
        {
          opacity: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [START_OPACITY, 1],
          }),
          transform: [
            {
              translateY: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [Motion.distance, 0],
              }),
            },
          ],
        },
      ]}>
      {children}
    </Animated.View>
  );
}

/** Replays a short transition each time a tab screen gains focus. */
export function ScreenTransition({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(1));

  useFocusEffect(
    useCallback(() => {
      if (reduced) return;
      progress.setValue(0);
      const animation = Animated.timing(progress, {
        toValue: 1,
        duration: 320,
        easing: Motion.easing,
        useNativeDriver: nativeDriver,
      });
      animation.start();
      return () => {
        animation.stop();
        progress.setValue(1);
      };
    }, [progress, reduced])
  );

  return (
    <Animated.View
      style={{
        flex: 1,
        minHeight: 0,
        opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }),
        transform: [
          { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
        ],
      }}>
      {children}
    </Animated.View>
  );
}
