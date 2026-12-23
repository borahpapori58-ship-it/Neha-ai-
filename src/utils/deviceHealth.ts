import type { DeviceHealthSnapshot } from '../types';
import { isNativeAndroid, readNativeDeviceHealth } from './nativeBridge';

interface NavigatorBattery {
  level: number;
  charging: boolean;
}

interface ExtendedNavigator extends Navigator {
  getBattery?: () => Promise<NavigatorBattery>;
  deviceMemory?: number;
}

export async function readDeviceHealth(): Promise<DeviceHealthSnapshot> {
  const nav = navigator as ExtendedNavigator;
  const isNative = isNativeAndroid();
  const nativeSnap = isNative ? readNativeDeviceHealth() : null;
  if (isNative && nativeSnap) {
    return {
      batteryLevel: nativeSnap.batteryLevel || 'Unavailable',
      charging: nativeSnap.charging || 'Unknown',
      online: navigator.onLine,
      memoryGb: nativeSnap.memoryGb || 'Not exposed',
      storageInfo: nativeSnap.storageInfo || 'Unavailable',
      screen: `${window.innerWidth} × ${window.innerHeight} px`,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local',
      platform: 'Android APK',
      language: navigator.language || 'en-US',
      micPermission: 'Managed by Android',
      batteryShort: nativeSnap.batteryShort || 'Online',
      batteryStateShort: nativeSnap.batteryStateShort || (navigator.onLine ? 'Connected' : 'Offline'),
      storageShort: nativeSnap.storageShort || 'N/A',
      ramShort: nativeSnap.ramShort || 'N/A',
      isCharging: Boolean(nativeSnap.isCharging),
    };
  }

  let batteryLevel = 'Not exposed by browser';
  let charging = 'Unknown';
  let batteryShort = 'Online';
  let batteryStateShort = navigator.onLine ? 'Connected' : 'Offline';
  let isCharging = false;

  try {
    if (typeof nav.getBattery === 'function') {
      const bat = await nav.getBattery();
      const pct = Math.round(bat.level * 100);
      batteryLevel = `${pct}%`;
      charging = bat.charging ? 'Charging' : 'On battery';
      batteryShort = `${pct}%`;
      batteryStateShort = bat.charging ? 'Charging' : 'Battery';
      isCharging = bat.charging;
    }
  } catch {
    batteryLevel = 'Unavailable';
    batteryShort = 'N/A';
    batteryStateShort = 'Battery';
  }

  let storageInfo = 'Not exposed by browser';
  let storageShort = 'N/A';
  try {
    if (navigator.storage && typeof navigator.storage.estimate === 'function') {
      const est = await navigator.storage.estimate();
      if (est.usage !== undefined && est.quota !== undefined && est.quota > 0) {
        const usedMb = (est.usage / (1024 * 1024)).toFixed(1);
        const freeGbVal = (est.quota - est.usage) / (1024 * 1024 * 1024);
        const freeGb = freeGbVal.toFixed(freeGbVal >= 10 ? 0 : 1);
        storageInfo = `${usedMb} MB used · ~${freeGb} GB free`;
        storageShort = `${freeGb} GB`;
      }
    }
  } catch {
    storageInfo = 'Unavailable';
    storageShort = 'N/A';
  }

  let micPermission = 'Prompt on START';
  try {
    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      const res = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      micPermission =
        res.state === 'granted'
          ? 'Granted'
          : res.state === 'denied'
          ? 'Denied'
          : 'Not yet granted';
    }
  } catch {
    micPermission = 'Check on START';
  }

  const memoryGb =
    typeof nav.deviceMemory === 'number' ? `~${nav.deviceMemory} GB (approx.)` : 'Not exposed';
  const ramShort =
    typeof nav.deviceMemory === 'number' ? `${nav.deviceMemory} GB` : 'N/A';

  return {
    batteryLevel: nativeSnap?.batteryLevel || batteryLevel,
    charging: nativeSnap?.charging || charging,
    online: navigator.onLine,
    memoryGb: nativeSnap?.memoryGb || memoryGb,
    storageInfo: nativeSnap?.storageInfo || storageInfo,
    screen: `${window.innerWidth} × ${window.innerHeight} px`,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local',
    platform: isNativeAndroid() ? 'Android APK' : navigator.platform || 'Browser',
    language: navigator.language || 'en-US',
    micPermission: isNativeAndroid() ? 'Managed by Android' : micPermission,
    batteryShort: nativeSnap?.batteryShort || batteryShort,
    batteryStateShort: nativeSnap?.batteryStateShort || batteryStateShort,
    storageShort: nativeSnap?.storageShort || storageShort,
    ramShort: nativeSnap?.ramShort || ramShort,
    isCharging: typeof nativeSnap?.isCharging === 'boolean' ? nativeSnap.isCharging : isCharging,
  };
}
