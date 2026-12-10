import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "kz.greenweekend.app",
  appName: "GreenWeekend",
  webDir: "dist",
  android: {
    // The WebView serves the app from https://localhost, which Firebase Auth accepts.
    allowMixedContent: false,
  },
  plugins: {
    LocalNotifications: {
      smallIcon: "ic_stat_greenweekend",
      iconColor: "#1F4E3D",
    },
  },
};

export default config;
