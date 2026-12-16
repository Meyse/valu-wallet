// Debug builds only: the Money charts draw sample bars. The wallet keeps no balance history, so a
// release build (and a debug build with this off) draws the chart flat, with no scrub value.
// Switch: Settings (or the Account tab) > "Debug build only" > "Money chart".
import {useSyncExternalStore} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'valu.debug.moneySampleChart';
const DEV = typeof __DEV__ !== 'undefined' && __DEV__;

let on = false;
let loaded = false;
const listeners = new Set();
const emit = () => listeners.forEach(l => l());

function load() {
  if (loaded || !DEV) return;
  loaded = true;
  AsyncStorage.getItem(KEY)
    .then(value => {
      if (value === '1' && !on) {
        on = true;
        emit();
      }
    })
    .catch(() => {});
}

const subscribe = listener => {
  listeners.add(listener);
  load();
  return () => listeners.delete(listener);
};

export const sampleChartOn = () => DEV && on;

export async function setSampleChart(value) {
  on = DEV && !!value;
  loaded = true;
  emit();
  try {
    if (on) await AsyncStorage.setItem(KEY, '1');
    else await AsyncStorage.removeItem(KEY);
  } catch (_) {
    // A debug switch: a failed save only means it is off after a restart.
  }
}

export const useSampleChart = () => useSyncExternalStore(subscribe, sampleChartOn);

export const sampleChartLabel = value => (value ? 'Sample bars (not profile data)' : 'Off: flat chart, no history');
