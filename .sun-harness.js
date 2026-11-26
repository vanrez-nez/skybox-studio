async () => {
  // TEMP measurement harness for the sun shader optimization (deleted afterwards).
  // Mode comes from window.__sunHarnessMode ("baseline" | "compare").
  const mode = window.__sunHarnessMode || "compare";
  const W = 640, H = 450;
  const idb = () => new Promise((res, rej) => { const r = indexedDB.open("sun-harness", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const put = async (k, v) => { const db = await idb(); await new Promise((res, rej) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); };
  const get = async (k) => { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction("kv", "readonly"); const q = t.objectStore("kv").get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const layers = document.querySelector("tp-layers");
  const byLabel = (label) => layers.layers.find((l) => l.label === label);
  const sun = byLabel("Sun"), moon = byLabel("Moon");
  if (!sun || !moon) return "need Sun + Moon layers";
  const store = window.__skyboxStore;
  // A hidden moon still eclipses (occluder resolution ignores visibility), so the eclipse is
  // switched through the sun's Occluder setting; the moon is drawn only while it occludes.
  const setEclipse = async (on) => {
    layers.selectLayers([sun.id], sun.id);
    await wait(100);
    store.getState().updateSelectedLayerParams((p) => ({ ...p, occluderLayerId: on ? moon.id : null }));
    layers.setLayerState([moon.id], "visibility", on ? "visible" : "hidden");
    await wait(700);
  };

  const gpu = async () => { await window.__skyboxGpuProfile(5); const t = (await window.__skyboxGpuProfile(20)).filter(Number.isFinite).sort((a, b) => a - b); return Math.round(t[10] * 100) / 100; };
  const gpuAt = async (fov, yaw) => { await window.__skyboxGpuProfileAt(5, fov, yaw); const t = (await window.__skyboxGpuProfileAt(20, fov, yaw)).filter(Number.isFinite).sort((a, b) => a - b); return Math.round(t[10] * 100) / 100; };
  const capture = async (fov, yaw) => new Float32Array(await window.__skyboxCapture(W, H, fov, yaw));
  const srgb8 = (v) => { const c = Math.min(Math.max(v, 0), 1); return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); };
  const diff = (a, b) => {
    let maxAbs = 0, sumAbs = 0, visible = 0, maxStep = 0;
    for (let i = 0; i < a.length; i += 4) {
      let px = false;
      for (let c = 0; c < 3; c++) {
        const d = Math.abs(a[i + c] - b[i + c]);
        if (d > maxAbs) maxAbs = d;
        sumAbs += d;
        const s = Math.abs(srgb8(a[i + c]) - srgb8(b[i + c]));
        if (s > maxStep) maxStep = s;
        if (s > 0) px = true;
      }
      if (px) visible++;
    }
    return { maxAbsLinear: +maxAbs.toExponential(2), meanAbsLinear: +(sumAbs / (a.length * 0.75)).toExponential(2), pixelsChanged8bit: visible, pctChanged: +(100 * visible / (a.length / 4)).toFixed(3), maxStep8bit: maxStep };
  };

  // S1: sun alone (no eclipse), facing it. S3: wide 100° view turned 60° off the sun (far glow,
  // corona tails, part of the back hemisphere). S2: sun eclipsed by the moon, facing it.
  await setEclipse(false);
  const gpuSun = await gpu();
  const gpuSunAway = await gpuAt(100, 120);
  const s1 = await capture(50, 0);
  const s3 = await capture(100, 60);
  await setEclipse(true);
  const gpuEclipse = await gpu();
  const gpuEclipseAway = await gpuAt(100, 120);
  const s2 = await capture(50, 0);
  await setEclipse(false);

  if (mode === "baseline") {
    await put("S1", s1); await put("S2", s2); await put("S3", s3);
    await put("gpu", { gpuSun, gpuEclipse, gpuSunAway, gpuEclipseAway });
    return { mode, gpuSun, gpuEclipse, gpuSunAway, gpuEclipseAway, stored: true };
  }
  const base = { S1: await get("S1"), S2: await get("S2"), S3: await get("S3"), gpu: await get("gpu") };
  return {
    mode,
    gpuSunMs: gpuSun, baselineGpuSunMs: base.gpu.gpuSun,
    gpuEclipseMs: gpuEclipse, baselineGpuEclipseMs: base.gpu.gpuEclipse,
    gpuSunAwayMs: gpuSunAway, baselineGpuSunAwayMs: base.gpu.gpuSunAway,
    gpuEclipseAwayMs: gpuEclipseAway, baselineGpuEclipseAwayMs: base.gpu.gpuEclipseAway,
    S1_sun: diff(s1, base.S1), S2_eclipse: diff(s2, base.S2), S3_wide: diff(s3, base.S3),
  };
}
