// src/components/DetailFrame.tsx

import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  cancelAnimation, Extrapolation, interpolate, useAnimatedStyle, useReducedMotion,
  useSharedValue, withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';

import type { Movie } from '../data/types';
import { posterOf } from '../data/posterMap';
import { ko } from '../i18n/ko';
import { theme } from '../theme';
import { blurhashAverageColor } from './posterColor';
import {
  openMeasuredPoster, posterArrivalFrame, posterRouteParams, type DetailOrigin, type FrameOffset,
} from './posterTransition';

export { parseDetailOrigin } from './posterTransition';

const POSTER_WIDTH_RATIO = 0.62;
const WASH_OPACITY = 0.08;
const PULL_DISTANCE = 100;
const PULL_SCALE = 1.15;

export function DetailPoster({ movie }: { readonly movie: Movie }) {
  return (
    <Image source={posterOf(movie.id)} placeholder={{ blurhash: movie.blurhash }}
      accessibilityLabel={movie.title} contentFit="cover" placeholderContentFit="cover"
      transition={theme.motion.duration.instant} style={styles.image} />
  );
}

// 可供首页和相似电影复用的共享海报起点。
export function DetailPosterLink({ movie, width }: { readonly movie: Movie; readonly width: number }) {
  const router = useRouter();
  const poster = useRef<View>(null);
  const reducedMotion = useReducedMotion();
  const pressing = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: pressing.value }] }));
  const open = () => {
    pressing.value = withSpring(1, theme.motion.spring.cardPress);
    openMeasuredPoster(poster.current, movie.id, (movieId, origin) => {
      router.push({ pathname: '/movie/[id]', params: {
        ...posterRouteParams(movieId, origin),
      } });
    }, reducedMotion);
  };
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={movie.title}
      accessibilityHint={ko.home.viewDetails} onPress={open}
      onPressIn={() => { if (!reducedMotion) pressing.value = withSpring(1 - WASH_OPACITY / 2, theme.motion.spring.cardPress); }}
      onPressOut={() => { pressing.value = withSpring(1, theme.motion.spring.cardPress); }}
      style={[styles.link, { width }]}>
      <Animated.View style={pressStyle}>
        <View ref={poster} collapsable={false} style={styles.poster}><DetailPoster movie={movie} /></View>
      </Animated.View>
      <Text numberOfLines={2} style={styles.linkTitle}>{movie.title}</Text>
      {movie.year !== null && <Text style={styles.linkYear}>{movie.year}</Text>}
    </Pressable>
  );
}

function useFramePull(scrollY: SharedValue<number>, reduceMotion: boolean) {
  const pull = useSharedValue(0);
  const responder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => Platform.OS === 'android'
      && scrollY.value <= 0 && gesture.dy > theme.spacing.sm && gesture.dy > Math.abs(gesture.dx),
    onPanResponderMove: (_, gesture) => { pull.value = Math.max(0, gesture.dy); },
    onPanResponderRelease: () => { pull.value = withSpring(0, theme.motion.spring.flyOut); },
    onPanResponderTerminate: () => { pull.value = withSpring(0, theme.motion.spring.flyOut); },
  }), [pull, scrollY]);
  const style = useAnimatedStyle(() => ({
    transform: [{ scale: reduceMotion ? 1 : interpolate(
      Math.max(pull.value, -scrollY.value), [0, PULL_DISTANCE], [1, PULL_SCALE], Extrapolation.CLAMP,
    ) }],
  }));
  return { responder, style };
}

function usePosterArrival(origin: DetailOrigin | null, left: number, top: number, width: number) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(reduceMotion || !origin ? 1 : 0);
  const [offset, setOffset] = useState<FrameOffset | null>(null);
  const animate = Boolean(origin) && !reduceMotion;
  useEffect(() => {
    if (!animate) progress.value = 1;
    else if (offset) progress.value = withTiming(1, { duration: theme.motion.duration.slow });
    return () => cancelAnimation(progress);
  }, [animate, offset, progress]);
  const style = useAnimatedStyle(() => posterArrivalFrame(origin, offset, {
    x: left, y: top, width, height: width / theme.spacing.poster.aspectRatio,
  }, progress.value, reduceMotion));
  return { style, setOffset, reduceMotion };
}

export function DetailFrame({ movie, origin, scrollY, frameHeight }: {
  readonly movie: Movie;
  readonly origin: DetailOrigin | null;
  readonly scrollY: SharedValue<number>;
  readonly frameHeight: SharedValue<number>;
}) {
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const frame = useRef<View>(null);
  const [width, setWidth] = useState(window.width - insets.left - insets.right);
  const posterWidth = Math.min(width, theme.spacing.layout.contentMaxWidth) * POSTER_WIDTH_RATIO;
  const top = insets.top + theme.spacing.xxxl + theme.spacing.lg;
  const height = top + posterWidth / theme.spacing.poster.aspectRatio + theme.spacing.xxxl;
  const arrival = usePosterArrival(origin, (width - posterWidth) / 2, top, posterWidth);
  const pull = useFramePull(scrollY, arrival.reduceMotion);
  const wash = useSharedValue(arrival.reduceMotion ? WASH_OPACITY : 0);
  const washColor = useMemo(() => blurhashAverageColor(movie.blurhash, theme.colors.primary), [movie.blurhash]);
  const washStyle = useAnimatedStyle(() => ({ opacity: wash.value }));
  useEffect(() => {
    frameHeight.value = height;
    wash.value = arrival.reduceMotion ? WASH_OPACITY
      : withTiming(WASH_OPACITY, { duration: theme.motion.duration.slow });
    return () => cancelAnimation(wash);
  }, [arrival.reduceMotion, frameHeight, height, wash]);
  return (
    <View ref={frame} collapsable={false} style={{ height }} {...pull.responder.panHandlers}
      onLayout={event => {
        setWidth(event.nativeEvent.layout.width);
        frame.current?.measureInWindow((x, y) => arrival.setOffset({ x, y }));
      }}>
      {/* 使用 BlurHash 的海报平均色作 8% 晕染，缺失或无效时回退主题墨绿。 */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: washColor }, washStyle]} />
      <LinearGradient pointerEvents="none" colors={[theme.colors.transparent, theme.colors.background]}
        style={styles.backgroundFade} />
      <Animated.View style={[styles.floatingPoster, arrival.style]}>
        <Animated.View style={[styles.poster, styles.fill, pull.style]}><DetailPoster movie={movie} /></Animated.View>
      </Animated.View>
    </View>
  );
}

export function DetailNavigation({ title, scrollY, frameHeight, onClose }: {
  readonly title: string;
  readonly scrollY: SharedValue<number>;
  readonly frameHeight: SharedValue<number>;
  readonly onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const titleStyle = useAnimatedStyle(() => ({
    opacity: frameHeight.value > 0 ? interpolate(scrollY.value,
      [frameHeight.value - insets.top - theme.spacing.xxxl, frameHeight.value - insets.top],
      [0, 1], Extrapolation.CLAMP) : 0,
  }));
  return (
    <View pointerEvents="box-none" style={[styles.navigation, { paddingTop: insets.top }]}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.navigationBackground, titleStyle]} />
      <View pointerEvents="box-none" style={styles.navigationRow}>
        <Pressable accessibilityRole="button" accessibilityLabel={ko.common.close} onPress={onClose}
          hitSlop={theme.spacing.xs} style={styles.back}>
          <ChevronLeft size={theme.spacing.icon.normal} color={theme.colors.text}
            strokeWidth={theme.spacing.icon.stroke} />
        </Pressable>
        <Animated.Text numberOfLines={1} style={[styles.navigationTitle, titleStyle]}>{title}</Animated.Text>
        <View style={styles.balance} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  image: { ...theme.poster.image, width: '100%', height: '100%' },
  poster: { ...theme.poster.card, aspectRatio: theme.spacing.poster.aspectRatio },
  fill: { width: '100%', height: '100%' },
  link: { gap: theme.spacing.xs },
  linkTitle: { ...theme.typography.label, color: theme.colors.text, marginTop: theme.spacing.sm },
  linkYear: { ...theme.typography.caption, color: theme.colors.textSecondary },
  backgroundFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: theme.spacing.xxxl * 2 },
  floatingPoster: { position: 'absolute' },
  navigation: { position: 'absolute', top: 0, left: 0, right: 0 },
  navigationBackground: { backgroundColor: theme.colors.background },
  navigationRow: {
    minHeight: theme.spacing.xxxl, flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: theme.spacing.lg, gap: theme.spacing.md,
  },
  back: {
    ...theme.poster.favorite, position: 'relative', top: 0, right: 0,
    width: theme.spacing.xxxl, height: theme.spacing.xxxl,
  },
  navigationTitle: { ...theme.typography.label, color: theme.colors.text, flex: 1, textAlign: 'center' },
  balance: { width: theme.spacing.xxxl },
});
