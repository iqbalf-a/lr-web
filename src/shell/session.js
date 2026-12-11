// Profile aktif bersama untuk semua mode. Shell (src/main.js) yang login / ganti profile;
// mode VuGen dan Analysis cukup membaca dan mendengarkan perubahannya.
// Author: Moh. Iqbal Firman Ardiansyah

let current = null;
const listeners = new Set();

export const getProfile = () => current;

export function setProfile(name) {
  current = name;
  for (const listener of listeners) listener(name);
}

/** Daftarkan listener; dipanggil setiap profile berubah. Mengembalikan fungsi untuk berhenti. */
export function onProfileChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Mode yang sedang tampil ("vugen" | "analysis"). Shortcut keyboard global memakainya. */
export const isModeActive = (mode) => document.body.dataset.mode === mode;
