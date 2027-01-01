import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ActivityIndicator, Image, Modal, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SvgXml } from "react-native-svg";

import { t } from "@/i18n";
import {
  decodeSvgDataUrl,
  isDirectImageUri,
  isLikelySvgUri,
  peekCachedImageUri,
  resolveImageUri,
  svgDimensions,
  type MediaCaller,
} from "@/machines/media";
import { radius, space, type, useTheme } from "@/theme";

import { GlassButton } from "./controls";
import { Icon } from "./Icon";

export type ViewerImage = { uri: string; svgXml?: string; alt?: string };

type MediaContextValue = {
  caller: MediaCaller | null;
  scope: string;
  sessionId: string | null;
  projectRoot: string | null;
  openViewer(images: readonly ViewerImage[], index?: number): void;
};

const MediaContext = createContext<MediaContextValue>({
  caller: null,
  scope: "",
  sessionId: null,
  projectRoot: null,
  openViewer: () => undefined,
});

const projectRootCache = new Map<string, string>();
const svgTextCache = new Map<string, string | null>();

async function fetchSvgXml(uri: string): Promise<string | null> {
  if (svgTextCache.has(uri)) return svgTextCache.get(uri) ?? null;
  try {
    const res = await fetch(uri);
    if (!res.ok) {
      svgTextCache.set(uri, null);
      return null;
    }
    const text = await res.text();
    const isSvg = /<svg\b/i.test(text);
    const value = isSvg ? text : null;
    if (svgTextCache.size > 60) {
      const oldest = svgTextCache.keys().next().value;
      if (oldest !== undefined) svgTextCache.delete(oldest);
    }
    svgTextCache.set(uri, value);
    return value;
  } catch {
    svgTextCache.set(uri, null);
    return null;
  }
}

export function MediaProvider({
  caller,
  scope,
  sessionId,
  projectId,
  children,
}: {
  caller: MediaCaller | null;
  scope: string;
  sessionId: string | null;
  projectId?: string | null;
  children: ReactNode;
}) {
  const [viewer, setViewer] = useState<{ images: readonly ViewerImage[]; index: number } | null>(null);
  const rootKey = projectId ? `${scope}\0${projectId}` : "";
  const [projectRoot, setProjectRoot] = useState<string | null>(() => (rootKey ? projectRootCache.get(rootKey) ?? null : null));

  useEffect(() => {
    if (!rootKey || !caller || !projectId) {
      setProjectRoot(null);
      return;
    }
    const cached = projectRootCache.get(rootKey);
    if (cached) {
      setProjectRoot(cached);
      return;
    }
    if (!caller.supports("projectGroup/list")) return;
    let alive = true;
    void caller.call("projectGroup/list", {}).then(({ groups }) => {
      const match = groups.find((g) => g.id === projectId);
      if (match?.primaryPath) {
        projectRootCache.set(rootKey, match.primaryPath);
        if (alive) setProjectRoot(match.primaryPath);
      }
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [caller, projectId, rootKey]);

  const openViewer = useCallback((images: readonly ViewerImage[], index = 0) => {
    if (!images.length) return;
    setViewer({ images, index: Math.max(0, Math.min(index, images.length - 1)) });
  }, []);

  const value = useMemo<MediaContextValue>(
    () => ({ caller, scope, sessionId, projectRoot, openViewer }),
    [caller, openViewer, projectRoot, scope, sessionId],
  );

  return (
    <MediaContext.Provider value={value}>
      {children}
      {viewer ? (
        <ImageLightbox
          images={viewer.images}
          index={viewer.index}
          onSelect={(index) => setViewer((prev) => (prev ? { ...prev, index } : null))}
          onClose={() => setViewer(null)}
        />
      ) : null}
    </MediaContext.Provider>
  );
}

export function useOpenImageViewer(): (images: readonly ViewerImage[], index?: number) => void {
  return useContext(MediaContext).openViewer;
}

export function useResolvedImage(src: string | null | undefined, mimeType?: string): { uri: string | null; loading: boolean } {
  const { caller, scope, sessionId, projectRoot } = useContext(MediaContext);
  const trimmed = typeof src === "string" ? src.trim() : "";
  const instant = trimmed ? peekCachedImageUri(scope, sessionId, trimmed, mimeType, projectRoot) : null;
  const [state, setState] = useState<{ key: string; uri: string | null; done: boolean }>({
    key: "",
    uri: instant,
    done: Boolean(instant) || !trimmed || (!isDirectImageUri(trimmed) && !caller),
  });
  const key = `${scope}\0${sessionId ?? ""}\0${projectRoot ?? ""}\0${trimmed}\0${mimeType ?? ""}`;

  useEffect(() => {
    if (!trimmed) return;
    if (instant) {
      setState({ key, uri: instant, done: true });
      return;
    }
    if (!caller && !isDirectImageUri(trimmed)) {
      setState({ key, uri: null, done: true });
      return;
    }
    let alive = true;
    setState({ key, uri: null, done: false });
    void resolveImageUri(caller, scope, sessionId, trimmed, mimeType, projectRoot).then((uri) => {
      if (alive) setState({ key, uri, done: true });
    });
    return () => { alive = false; };
  }, [caller, instant, key, mimeType, projectRoot, scope, sessionId, trimmed]);

  if (instant) return { uri: instant, loading: false };
  if (state.key !== key) return { uri: null, loading: Boolean(trimmed && (caller || isDirectImageUri(trimmed))) };
  return { uri: state.uri, loading: !state.done };
}

function fitSize(
  natural: { width: number; height: number } | null,
  maxWidth: number,
  maxHeight: number,
  compact: boolean,
): { width: number; height: number } {
  if (compact) return { width: 84, height: 84 };
  if (!natural || natural.width <= 0 || natural.height <= 0) {
    return { width: Math.min(maxWidth, 260), height: Math.min(maxHeight, 180) };
  }
  const ratio = natural.width / natural.height;
  let width = Math.min(maxWidth, natural.width);
  let height = width / ratio;
  if (height > maxHeight) {
    height = maxHeight;
    width = height * ratio;
  }
  return {
    width: Math.max(48, Math.round(width)),
    height: Math.max(24, Math.round(height)),
  };
}

/** Responsive image box that resolves remote, data, SVG, blob, and workspace images and opens full-screen on tap. */
export function ResolvedImage({
  src,
  alt,
  mimeType,
  maxWidth = 320,
  maxHeight = 260,
  compact = false,
  gallery,
  galleryIndex = 0,
}: {
  src: string;
  alt?: string;
  mimeType?: string;
  maxWidth?: number;
  maxHeight?: number;
  compact?: boolean;
  gallery?: readonly ViewerImage[];
  galleryIndex?: number;
}) {
  const { c } = useTheme();
  const openViewer = useOpenImageViewer();
  const { uri, loading } = useResolvedImage(src, mimeType);
  const inlineSvg = useMemo(() => (uri ? decodeSvgDataUrl(uri) : null), [uri]);
  const [fetchedSvg, setFetchedSvg] = useState<{ uri: string; xml: string | null; loading: boolean }>({ uri: "", xml: null, loading: false });
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [failed, setFailed] = useState(false);

  const likelySvg = Boolean(uri && !inlineSvg && isLikelySvgUri(uri, mimeType));
  const svgXml = inlineSvg ?? (fetchedSvg.uri === uri ? fetchedSvg.xml : null);
  const svgLoading = fetchedSvg.uri === uri && fetchedSvg.loading;

  useEffect(() => {
    setFailed(false);
    setNatural(null);
    if (!uri) return;
    if (inlineSvg) {
      setNatural(svgDimensions(inlineSvg));
      return;
    }
    if (likelySvg && /^https?:\/\//i.test(uri)) {
      let alive = true;
      setFetchedSvg({ uri, xml: null, loading: true });
      void fetchSvgXml(uri).then((xml) => {
        if (!alive) return;
        setFetchedSvg({ uri, xml, loading: false });
        if (xml) setNatural(svgDimensions(xml));
        else setFailed(true);
      });
      return () => { alive = false; };
    }
    let alive = true;
    Image.getSize(
      uri,
      (width, height) => {
        if (alive && width > 0 && height > 0) setNatural({ width, height });
      },
      () => undefined,
    );
    return () => { alive = false; };
  }, [inlineSvg, likelySvg, uri]);

  const onRasterError = () => {
    if (uri && /^https?:\/\//i.test(uri) && fetchedSvg.uri !== uri) {
      // Remote URL might be an SVG without a `.svg` extension (e.g. shields.io or placehold.co).
      setFetchedSvg({ uri, xml: null, loading: true });
      void fetchSvgXml(uri).then((xml) => {
        setFetchedSvg({ uri, xml, loading: false });
        if (xml) setNatural(svgDimensions(xml));
        else setFailed(true);
      });
      return;
    }
    setFailed(true);
  };

  if (loading || svgLoading) {
    return (
      <View style={{
        width: compact ? 84 : Math.min(maxWidth, 240),
        height: compact ? 84 : 140,
        maxWidth: "100%",
        borderRadius: radius.m,
        borderCurve: "continuous",
        backgroundColor: c.fill,
        alignItems: "center",
        justifyContent: "center",
      }}>
        <ActivityIndicator size="small" color={c.ink3} />
      </View>
    );
  }

  if (!uri || (failed && !svgXml)) {
    const label = alt?.trim() || src.split(/[\\/]/).pop() || t("imageUnavailable");
    return (
      <View style={{
        flexDirection: "row",
        alignItems: "center",
        gap: space.s,
        alignSelf: "flex-start",
        paddingHorizontal: space.m,
        paddingVertical: space.s,
        borderRadius: radius.m,
        borderCurve: "continuous",
        backgroundColor: c.fill,
        maxWidth: "100%",
      }}>
        <Icon name="image" size={16} color={c.ink2} />
        <Text numberOfLines={1} style={[type.note, { color: c.ink2, flexShrink: 1 }]}>{label}</Text>
      </View>
    );
  }

  const dims = fitSize(natural, maxWidth, maxHeight, compact);

  const open = () => {
    if (gallery && gallery.length) openViewer(gallery, galleryIndex);
    else openViewer([{ uri, ...(svgXml ? { svgXml } : {}), ...(alt ? { alt } : {}) }], 0);
  };

  return (
    <Pressable
      accessibilityRole="imagebutton"
      accessibilityLabel={alt || t("imagePreview")}
      onPress={open}
      style={({ pressed }) => ({
        width: dims.width,
        height: dims.height,
        maxWidth: "100%",
        borderRadius: radius.m,
        borderCurve: "continuous",
        overflow: "hidden",
        backgroundColor: c.fill,
        borderWidth: 0.5,
        borderColor: c.line,
        opacity: pressed ? 0.85 : 1,
        alignItems: "center",
        justifyContent: "center",
      })}
    >
      {svgXml ? (
        <SvgXml xml={svgXml} width="100%" height="100%" />
      ) : (
        <Image
          source={{ uri }}
          resizeMode={compact ? "cover" : "contain"}
          onLoad={({ nativeEvent }) => {
            const w = nativeEvent?.source?.width;
            const h = nativeEvent?.source?.height;
            if (w && h && !natural) setNatural({ width: w, height: h });
          }}
          onError={onRasterError}
          style={{ width: "100%", height: "100%" }}
        />
      )}
    </Pressable>
  );
}

function ImageLightbox({
  images,
  index,
  onSelect,
  onClose,
}: {
  images: readonly ViewerImage[];
  index: number;
  onSelect(index: number): void;
  onClose(): void;
}) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const current = images[index] ?? images[0]!;
  const many = images.length > 1;
  const viewHeight = height - insets.top - insets.bottom - 100;

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.94)" }}>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ flexGrow: 1, alignItems: "center", justifyContent: "center" }}
          maximumZoomScale={Platform.OS === "ios" ? 4 : 1}
          minimumZoomScale={1}
          centerContent
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
        >
          {current.svgXml ? (
            <View style={{ width: width - space.xl * 2, height: Math.min(viewHeight, width - space.xl * 2), backgroundColor: "#FFFFFF", borderRadius: radius.m, padding: space.m }}>
              <SvgXml xml={current.svgXml} width="100%" height="100%" />
            </View>
          ) : (
            <Image
              source={{ uri: current.uri }}
              resizeMode="contain"
              style={{ width, height: viewHeight }}
            />
          )}
        </ScrollView>

        <View
          pointerEvents="box-none"
          style={{
            position: "absolute",
            top: insets.top + space.s,
            left: space.l,
            right: space.l,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: space.m,
          }}
        >
          <GlassButton night name="close" label={t("close")} onPress={onClose} />
          {many ? (
            <Text style={[type.label, { color: "#FFFFFF", fontVariant: ["tabular-nums"] }]}>
              {`${index + 1} / ${images.length}`}
            </Text>
          ) : null}
          <View style={{ width: 44 }} />
        </View>

        {(current.alt || many) ? (
          <View
            style={{
              position: "absolute",
              left: space.l,
              right: space.l,
              bottom: Math.max(insets.bottom, space.l),
              gap: space.m,
              alignItems: "center",
            }}
          >
            {current.alt ? (
              <Text numberOfLines={2} style={[type.note, { color: "rgba(255,255,255,0.85)", textAlign: "center" }]}>
                {current.alt}
              </Text>
            ) : null}
            {many ? (
              <View style={{ flexDirection: "row", gap: space.l }}>
                <GlassButton night name="back" label={t("back")} disabled={index === 0} onPress={() => onSelect(Math.max(0, index - 1))} />
                <GlassButton night name="next" label={t("next")} disabled={index === images.length - 1} onPress={() => onSelect(Math.min(images.length - 1, index + 1))} />
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
    </Modal>
  );
}
