import Constants from "expo-constants";
import * as Device from "expo-device";

export const APP_VERSION = Constants.expoConfig?.version ?? "0";
/** How computers list this phone. */
export const DEVICE_LABEL = Device.deviceName ?? Device.modelName ?? "Phone";
export const CLIENT = { name: "aiuo-app", version: APP_VERSION };
export const PRIVACY_POLICY_URL = "https://github.com/AIUO-Net/aiuo-app/blob/main/docs/PRIVACY.md";
export const TERMS_URL = "https://github.com/AIUO-Net/aiuo-app/blob/main/docs/TERMS.md";
export const SUPPORT_URL = "https://github.com/AIUO-Net/aiuo-app/blob/main/docs/SUPPORT.md";
