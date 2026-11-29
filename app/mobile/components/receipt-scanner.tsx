import { CameraView, useCameraPermissions } from "expo-camera";
import { Image as ImageIcon, RotateCcw, X, Zap, ZapOff } from "lucide-react-native";
import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Colors } from "@/constants/colors";

export type CapturedReceipt = { base64: string; mimeType: string };

/**
 * Full-screen in-app receipt scanner: camera preview with a receipt-shaped
 * frame, flash toggle, shutter and gallery shortcut, then a preview with
 * Retake / Use photo. `onUse` runs the import; the preview shows "Analyzing…"
 * until it finishes, and stays open on failure so the user can retake.
 */
export function ReceiptScanner({
  visible,
  onClose,
  onUse,
  onPickFromGallery,
  status,
}: {
  visible: boolean;
  onClose: () => void;
  /** Resolves when the import finished (successfully or not). */
  onUse: (photo: CapturedReceipt) => Promise<void>;
  onPickFromGallery: () => void;
  /** Progress text while analysing (e.g. retry info). */
  status?: string;
}) {
  const insets = useSafeAreaInsets();
  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [ready, setReady] = useState(false);
  const [torch, setTorch] = useState(false);
  const [photo, setPhoto] = useState<(CapturedReceipt & { uri: string }) | null>(null);
  const [taking, setTaking] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);

  function reset() {
    setPhoto(null);
    setTorch(false);
    setTaking(false);
    setAnalyzing(false);
    setReady(false);
  }

  function close() {
    if (analyzing) return; // don't interrupt a running import
    reset();
    onClose();
  }

  async function takePicture() {
    if (!cameraRef.current || !ready || taking) return;
    setTaking(true);
    try {
      const pic = await cameraRef.current.takePictureAsync({ base64: true, quality: 0.6 });
      if (pic?.base64) {
        setPhoto({ base64: pic.base64, mimeType: "image/jpeg", uri: pic.uri });
        setTorch(false);
      }
    } finally {
      setTaking(false);
    }
  }

  async function usePhoto() {
    if (!photo) return;
    setAnalyzing(true);
    try {
      await onUse({ base64: photo.base64, mimeType: photo.mimeType });
    } finally {
      setAnalyzing(false);
    }
  }

  const iconButton = {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    backgroundColor: "rgba(0,0,0,0.45)",
  };

  let content: React.ReactNode;
  if (!permission) {
    content = <ActivityIndicator color="#fff" style={{ flex: 1 }} />;
  } else if (!permission.granted) {
    content = (
      <View style={styles.center}>
        <Text style={styles.title}>Camera access needed</Text>
        <Text style={styles.hint}>
          Allow the camera to scan receipts. You can also pick a photo from your gallery.
        </Text>
        <TouchableOpacity style={styles.primary} onPress={requestPermission}>
          <Text style={styles.primaryText}>Allow camera</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.secondary} onPress={onPickFromGallery}>
          <Text style={styles.secondaryText}>Choose from gallery</Text>
        </TouchableOpacity>
      </View>
    );
  } else if (photo) {
    content = (
      <View style={{ flex: 1 }}>
        <Image source={{ uri: photo.uri }} style={{ flex: 1 }} resizeMode="contain" />
        {analyzing && (
          <View style={[StyleSheet.absoluteFill, styles.dim, styles.center]}>
            <ActivityIndicator size="large" color={Colors.primary} />
            <Text style={[styles.title, { marginTop: 16 }]}>{status || "Analyzing…"}</Text>
          </View>
        )}
        <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 20 }]}>
          <TouchableOpacity
            style={[styles.secondary, { flex: 1, marginTop: 0 }]}
            onPress={() => setPhoto(null)}
            disabled={analyzing}
          >
            <RotateCcw size={18} color="#fff" />
            <Text style={styles.secondaryText}>Retake</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.primary, { flex: 1, marginTop: 0 }]}
            onPress={usePhoto}
            disabled={analyzing}
          >
            <Text style={styles.primaryText}>Use photo</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  } else {
    content = (
      <View style={{ flex: 1 }}>
        <CameraView
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          onCameraReady={() => setReady(true)}
        />
        {/* Receipt frame: dimmed surroundings + corner marks */}
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
          <View style={styles.frame}>
            {(["tl", "tr", "bl", "br"] as const).map((c) => (
              <View key={c} style={[styles.corner, cornerStyle[c]]} />
            ))}
          </View>
          <Text style={[styles.hint, styles.frameHint]}>
            Fit the whole receipt inside the frame
          </Text>
        </View>

        <View style={[styles.topBar, { paddingTop: insets.top + 12 }]}>
          <TouchableOpacity style={iconButton} onPress={close} accessibilityLabel="Close">
            <X size={24} color="#fff" />
          </TouchableOpacity>
          <TouchableOpacity
            style={iconButton}
            onPress={() => setTorch((t) => !t)}
            accessibilityLabel={torch ? "Flash off" : "Flash on"}
          >
            {torch ? <Zap size={22} color={Colors.accentLight} /> : <ZapOff size={22} color="#fff" />}
          </TouchableOpacity>
        </View>

        <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 24 }]}>
          <TouchableOpacity
            style={iconButton}
            onPress={onPickFromGallery}
            accessibilityLabel="Choose from gallery"
          >
            <ImageIcon size={22} color="#fff" />
          </TouchableOpacity>
          <Pressable
            onPress={takePicture}
            disabled={!ready || taking}
            accessibilityLabel="Take photo"
            style={({ pressed }) => [styles.shutter, (pressed || taking) && { opacity: 0.6 }]}
          >
            <View style={styles.shutterInner} />
          </Pressable>
          <View style={{ width: 48 }} />
        </View>
      </View>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={() => (photo && !analyzing ? setPhoto(null) : close())}
      statusBarTranslucent
    >
      <View style={{ flex: 1, backgroundColor: "#000" }}>{content}</View>
    </Modal>
  );
}

const CORNER = 34;
const cornerStyle = {
  tl: { top: -2, left: -2, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 16 },
  tr: { top: -2, right: -2, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 16 },
  bl: { bottom: -2, left: -2, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 16 },
  br: { bottom: -2, right: -2, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 16 },
} as const;

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  dim: { backgroundColor: "rgba(0,0,0,0.6)" },
  title: { color: "#fff", fontSize: 18, fontWeight: "700", textAlign: "center" },
  hint: { color: "rgba(255,255,255,0.8)", fontSize: 14, textAlign: "center", marginTop: 8 },
  frameHint: {
    marginTop: 16,
    backgroundColor: "rgba(0,0,0,0.5)",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
    overflow: "hidden",
  },
  frame: { width: "72%", aspectRatio: 0.55, borderRadius: 16 },
  corner: { position: "absolute", width: CORNER, height: CORNER, borderColor: "#fff" },
  topBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 16,
  },
  bottomBar: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 24,
    paddingTop: 16,
    backgroundColor: "rgba(0,0,0,0.35)",
  },
  shutter: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 4,
    borderColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  shutterInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: "#fff" },
  primary: {
    height: 52,
    borderRadius: 16,
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    marginTop: 20,
    alignSelf: "stretch",
  },
  primaryText: { color: "#fff", fontSize: 16, fontWeight: "800" },
  secondary: {
    height: 52,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.4)",
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 20,
    marginTop: 12,
    alignSelf: "stretch",
  },
  secondaryText: { color: "#fff", fontSize: 15, fontWeight: "600" },
});
