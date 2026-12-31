import Constants from "expo-constants";
import * as Device from "expo-device";

export const APP_VERSION = Constants.expoConfig?.version ?? "0";
/** How computers list this phone. */
export const DEVICE_LABEL = Device.deviceName ?? Device.modelName ?? "Phone";
export const CLIENT = { name: "aiuo-app", version: APP_VERSION };
