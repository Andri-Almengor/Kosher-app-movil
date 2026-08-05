import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useCachedUri } from "@/hooks/useCachedUri";
import { AppFonts } from "@/theme/fonts";

export type FullscreenImageModalProps = {
  visible: boolean;
  uri?: string | null;
  title?: string | null;
  onClose: () => void;
};

const MIN_SCALE = 1;
const DOUBLE_TAP_SCALE = 2.5;
const MAX_SCALE = 5;

function clampValue(value: number, min: number, max: number) {
  "worklet";
  return Math.min(Math.max(value, min), max);
}

export function FullscreenImageModal({ visible, uri, title, onClose }: FullscreenImageModalProps) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const normalizedUri = useMemo(() => String(uri ?? "").trim(), [uri]);
  const cachedUri = useCachedUri(normalizedUri);
  const [useOriginalUri, setUseOriginalUri] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const displayUri = useMemo(() => {
    if (useOriginalUri) return normalizedUri;
    return String(cachedUri || normalizedUri).trim();
  }, [cachedUri, normalizedUri, useOriginalUri]);

  const scale = useSharedValue(MIN_SCALE);
  const scaleAtGestureStart = useSharedValue(MIN_SCALE);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const translateXAtGestureStart = useSharedValue(0);
  const translateYAtGestureStart = useSharedValue(0);

  useEffect(() => {
    setUseOriginalUri(false);
    setLoading(Boolean(normalizedUri));
    setLoadError(false);

    scale.value = MIN_SCALE;
    scaleAtGestureStart.value = MIN_SCALE;
    translateX.value = 0;
    translateY.value = 0;
    translateXAtGestureStart.value = 0;
    translateYAtGestureStart.value = 0;
  }, [normalizedUri, visible]);

  const resetZoom = () => {
    scale.value = withTiming(MIN_SCALE, { duration: 180 });
    translateX.value = withTiming(0, { duration: 180 });
    translateY.value = withTiming(0, { duration: 180 });
    scaleAtGestureStart.value = MIN_SCALE;
    translateXAtGestureStart.value = 0;
    translateYAtGestureStart.value = 0;
  };

  const pinchGesture = useMemo(
    () =>
      Gesture.Pinch()
        .onBegin(() => {
          scaleAtGestureStart.value = scale.value;
        })
        .onUpdate((event) => {
          scale.value = clampValue(scaleAtGestureStart.value * event.scale, MIN_SCALE, MAX_SCALE);
        })
        .onEnd(() => {
          if (scale.value <= MIN_SCALE + 0.02) {
            scale.value = withTiming(MIN_SCALE, { duration: 160 });
            translateX.value = withTiming(0, { duration: 160 });
            translateY.value = withTiming(0, { duration: 160 });
            scaleAtGestureStart.value = MIN_SCALE;
            translateXAtGestureStart.value = 0;
            translateYAtGestureStart.value = 0;
            return;
          }

          const maxTranslateX = (width * (scale.value - MIN_SCALE)) / 2;
          const maxTranslateY = (height * (scale.value - MIN_SCALE)) / 2;
          const boundedX = clampValue(translateX.value, -maxTranslateX, maxTranslateX);
          const boundedY = clampValue(translateY.value, -maxTranslateY, maxTranslateY);

          translateX.value = withSpring(boundedX, { damping: 18, stiffness: 220 });
          translateY.value = withSpring(boundedY, { damping: 18, stiffness: 220 });
          translateXAtGestureStart.value = boundedX;
          translateYAtGestureStart.value = boundedY;
          scaleAtGestureStart.value = scale.value;
        }),
    [height, width]
  );

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .maxPointers(1)
        .activeOffsetX([-8, 8])
        .activeOffsetY([-8, 8])
        .onBegin(() => {
          translateXAtGestureStart.value = translateX.value;
          translateYAtGestureStart.value = translateY.value;
        })
        .onUpdate((event) => {
          if (scale.value <= MIN_SCALE + 0.02) return;

          const maxTranslateX = (width * (scale.value - MIN_SCALE)) / 2;
          const maxTranslateY = (height * (scale.value - MIN_SCALE)) / 2;

          translateX.value = clampValue(
            translateXAtGestureStart.value + event.translationX,
            -maxTranslateX,
            maxTranslateX
          );
          translateY.value = clampValue(
            translateYAtGestureStart.value + event.translationY,
            -maxTranslateY,
            maxTranslateY
          );
        })
        .onEnd(() => {
          translateXAtGestureStart.value = translateX.value;
          translateYAtGestureStart.value = translateY.value;
        }),
    [height, width]
  );

  const doubleTapGesture = useMemo(
    () =>
      Gesture.Tap()
        .numberOfTaps(2)
        .maxDuration(260)
        .onEnd((_event, success) => {
          if (!success) return;

          const shouldReset = scale.value > MIN_SCALE + 0.05;
          const nextScale = shouldReset ? MIN_SCALE : DOUBLE_TAP_SCALE;

          scale.value = withTiming(nextScale, { duration: 220 });
          translateX.value = withTiming(0, { duration: 220 });
          translateY.value = withTiming(0, { duration: 220 });
          scaleAtGestureStart.value = nextScale;
          translateXAtGestureStart.value = 0;
          translateYAtGestureStart.value = 0;
        }),
    []
  );

  const imageGesture = useMemo(
    () => Gesture.Exclusive(doubleTapGesture, Gesture.Simultaneous(pinchGesture, panGesture)),
    [doubleTapGesture, panGesture, pinchGesture]
  );

  const animatedImageStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ],
  }));

  const handleImageError = () => {
    const resolvedCachedUri = String(cachedUri || "").trim();
    if (!useOriginalUri && resolvedCachedUri && resolvedCachedUri !== normalizedUri) {
      setUseOriginalUri(true);
      setLoading(true);
      setLoadError(false);
      return;
    }

    setLoading(false);
    setLoadError(true);
  };

  if (!normalizedUri) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      hardwareAccelerated
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <GestureHandlerRootView style={styles.root}>
        <View style={styles.backdrop}>
          <View style={[styles.header, { paddingTop: insets.top + 10 }]} pointerEvents="box-none">
            <View style={styles.titleWrap} pointerEvents="none">
              {!!title && (
                <Text numberOfLines={1} style={styles.title}>
                  {title}
                </Text>
              )}
              <Text style={styles.subtitle}>Pellizca o toca dos veces para acercar</Text>
            </View>

            <Pressable
              onPress={onClose}
              style={styles.closeBtn}
              hitSlop={14}
              accessibilityRole="button"
              accessibilityLabel="Cerrar imagen"
            >
              <Ionicons name="close" size={31} color="#fff" />
            </Pressable>
          </View>

          <GestureDetector gesture={imageGesture}>
            <View style={styles.imageStage}>
              {!loadError ? (
                <Animated.Image
                  key={displayUri}
                  source={{ uri: displayUri }}
                  style={[styles.image, animatedImageStyle]}
                  resizeMode="contain"
                  onLoadStart={() => {
                    setLoading(true);
                    setLoadError(false);
                  }}
                  onLoadEnd={() => setLoading(false)}
                  onError={handleImageError}
                  accessibilityLabel={title || "Imagen ampliada"}
                />
              ) : (
                <View style={styles.errorState}>
                  <Ionicons name="image-outline" size={52} color="rgba(255,255,255,0.58)" />
                  <Text style={styles.errorTitle}>No se pudo abrir la imagen</Text>
                  <Text style={styles.errorText}>Comprueba la conexión e inténtalo nuevamente.</Text>
                </View>
              )}

              {loading && !loadError ? (
                <View style={styles.loadingOverlay} pointerEvents="none">
                  <ActivityIndicator size="large" color="#fff" />
                </View>
              ) : null}
            </View>
          </GestureDetector>

          <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]} pointerEvents="box-none">
            <Text style={styles.helper}>Puedes mover la imagen después de acercarla</Text>
            <Pressable
              onPress={resetZoom}
              style={styles.resetBtn}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Restablecer zoom"
            >
              <Ionicons name="contract-outline" size={18} color="#fff" />
              <Text style={styles.resetText}>Restablecer</Text>
            </Pressable>
          </View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.98)",
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.98)",
  },
  header: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: "rgba(0,0,0,0.38)",
  },
  titleWrap: { flex: 1, paddingRight: 12 },
  title: {
    color: "#fff",
    fontSize: 16,
    fontFamily: AppFonts.poppinsSemiBold,
    fontWeight: "800",
  },
  subtitle: {
    marginTop: 2,
    color: "rgba(255,255,255,0.72)",
    fontSize: 12,
    fontFamily: AppFonts.poppinsRegular,
  },
  closeBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(17,17,17,0.88)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.3)",
    elevation: 12,
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  imageStage: {
    flex: 1,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  image: {
    width: "100%",
    height: "100%",
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.18)",
  },
  errorState: {
    paddingHorizontal: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  errorTitle: {
    marginTop: 14,
    color: "#fff",
    fontSize: 17,
    textAlign: "center",
    fontFamily: AppFonts.poppinsSemiBold,
    fontWeight: "800",
  },
  errorText: {
    marginTop: 5,
    color: "rgba(255,255,255,0.7)",
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    fontFamily: AppFonts.poppinsRegular,
  },
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
    paddingHorizontal: 16,
    paddingTop: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    backgroundColor: "rgba(0,0,0,0.34)",
  },
  helper: {
    flex: 1,
    color: "rgba(255,255,255,0.78)",
    fontSize: 12,
    fontFamily: AppFonts.poppinsRegular,
  },
  resetBtn: {
    minHeight: 42,
    borderRadius: 999,
    paddingHorizontal: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)",
  },
  resetText: {
    color: "#fff",
    fontSize: 12,
    fontFamily: AppFonts.poppinsSemiBold,
    fontWeight: "800",
  },
});

export default FullscreenImageModal;
