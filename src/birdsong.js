function archiveLink(text, href, rel = "noopener") {
  return Object.assign(document.createElement("a"), { textContent: text, href, target: "_blank", rel });
}
function showBirdCredits() {
  const list = document.getElementById("birdCredits"), seen = new Set();
  for (const clip of campusBirdLibrary) {
    if (seen.has(clip.observation)) continue;
    seen.add(clip.observation);
    const item = document.createElement("li");
    item.append(clip.species + "（" + clip.location + "） · ",
      archiveLink(clip.credit, clip.observation), " · ",
      archiveLink(clip.license, clip.licenseUrl, "license noopener"));
    list.append(item);
  }
}
showBirdCredits();

function birdHabitat(x, z, shore, trees, shrubs) {
  function nearby(points) {
    const sites = [];
    for (const site of points) {
      const dx = site.x - x, dz = site.z - z, distanceSq = dx * dx + dz * dz;
      if (distanceSq <= 98 ** 2) sites.push({ x: site.x, z: site.z, d: Math.sqrt(distanceSq), dx, dz });
    }
    return sites;
  }
  const canopy = nearby(trees), brush = nearby(shrubs);
  const nearTrees = canopy.filter(p => p.d <= 22), midTrees = canopy.filter(p => p.d <= 38);
  const farTrees = canopy.filter(p => p.d >= 28);
  const smooth = T.MathUtils.smoothstep;
  return { x, z, canopy, brush, nearTrees, midTrees, farTrees,
    grove: 0.55 * smooth(nearTrees.length, 2, 12) + 0.45 * smooth(midTrees.length, 7, 26),
    farDensity: smooth(farTrees.length, 4, 38), bank: 1 - smooth(shore, 3, 55),
    open: shore < 48 || nearTrees.length <= 2 || inPolygon(x / SCALE + 780, z / SCALE + 370, track) };
}

function canopyReverb(context, output) {
  const convolver = context.createConvolver(), wetReturn = context.createGain();
  const rate = context.sampleRate, duration = 0.36;
  const ir = context.createBuffer(2, Math.ceil(duration * rate), rate);
  const alpha = 1 - Math.exp(-2 * Math.PI * 2000 / rate);
  const noise = lcg(19370618);
  for (let channel = 0; channel < 2; channel++) {
    const samples = ir.getChannelData(channel);
    let low = 0, scatter = 0, energy = 0;
    for (let i = 0; i < samples.length; i++) {
      const t = i / rate;
      const edge = T.MathUtils.smoothstep(t, 0.010, 0.036) *
        (1 - T.MathUtils.smoothstep(t, duration - 0.045, duration));
      low += alpha * (noise() * 2 - 1 - low);
      scatter += alpha * (low - scatter);
      samples[i] = scatter * edge * Math.exp(-t / 0.085);
      energy += samples[i] ** 2;
    }
    // Explicit reflection energy per channel, independent of device sample rate.
    const scale = 0.46 / Math.sqrt(energy);
    for (let i = 0; i < samples.length; i++) samples[i] *= scale;
  }
  convolver.normalize = false;
  convolver.buffer = ir;
  wetReturn.gain.value = 0.62;
  convolver.connect(wetReturn).connect(output);
  return convolver;
}

function makeCampusBirdsong(context, output, trees, shrubs, onPhrase) {
  const random = lcg(Math.floor(Math.random() * 4294967296));
  const range = (a, b) => a + random() * (b - a);
  const count = (a, b) => Math.floor(range(a, b + 1));
  const pick = items => items[Math.floor(random() * items.length)];
  const { lerp, smoothstep } = T.MathUtils;
  const library = new Map(), takeTrims = new WeakMap(), reverb = canopyReverb(context, output);
  const phases = [range(0, Math.PI * 2), range(0, Math.PI * 2)];
  let habitat, nextDove, nextDistantOnset, canopyLastEnd, lastX, lastZ;
  function voice(layer, slot) {
    const env = context.createGain(), tone = context.createBiquadFilter(), pan = context.createStereoPanner();
    const dry = context.createGain(), wet = context.createGain();
    tone.type = "lowpass";
    tone.Q.value = -2.5;
    env.connect(tone).connect(pan);
    pan.connect(dry).connect(output);
    pan.connect(wet).connect(reverb);
    return { layer, slot, env, tone, pan, dry, wet, remaining: 0, source: null };
  }
  // Horizontal perch range, near/far cutoff frequencies and distance falloff per layer.
  const lead = { min: 11, max: 28, nearHz: 11200, farHz: 5600, level: 0.71, reference: 13, minDistance: 8 };
  const companion = { min: 20, max: 42, nearHz: 5800, farHz: 3200, level: 0.38, reference: 24, minDistance: 15 };
  const accent = { min: 28, max: 54, nearHz: 4600, farHz: 2600, level: 0.28, reference: 32, minDistance: 20 };
  const dove = { min: 28, max: 62, nearHz: 5200, farHz: 3800, level: 0.30, reference: 38, minDistance: 20 };
  const voices = Object.entries({ lead, companion, accent }).map(([role, profile], i) =>
    Object.assign(voice(role, i), { profile }));
  const distantVoices = Array.from({ length: 3 }, (_, i) => voice("distant", i));
  const all = [...voices, ...distantVoices];
  function resetTiming(now) {
    nextDove = now;
    voices[0].due = now + range(2.0, 3.4);
    voices[1].due = now + range(7.5, 13.5);
    voices[2].due = now + range(14.0, 22.0);
    canopyLastEnd = now;
    let due = now + range(0.2, 0.7);
    nextDistantOnset = due;
    for (const v of distantVoices) {
      v.due = due;
      due += range(2.2, 4.0);
    }
  }
  resetTiming(context.currentTime);

  function add(id, buffer) {
    // Ride short microphone peaks ahead of playback, with one gain for both ears.
    // The slower bird-bus compressor can then follow phrases rather than syllables.
    const block = Math.max(1, Math.round(buffer.sampleRate * 0.035));
    const peaks = new Float32Array(Math.ceil(buffer.length / block));
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let j = 0; j < peaks.length; j++) {
        let peak = peaks[j];
        const end = Math.min(data.length, (j + 1) * block);
        for (let i = j * block; i < end; i++) peak = Math.max(peak, Math.abs(data[i]));
        peaks[j] = peak;
      }
    }
    const gains = peaks.map((value, j) => Math.min(1.65,
      (0.42 / Math.max(0.01, peaks[j - 1] || 0, value, peaks[j + 1] || 0)) ** 0.8));
    takeTrims.set(buffer, { step: block / buffer.sampleRate, gains });
    const species = id.split("-")[0];
    if (!library.has(species)) library.set(species, { takes: [], bag: [], recent: [] });
    const pool = library.get(species);
    pool.takes.push(buffer);
    pool.bag.push(buffer);
  }
  function nextTake(species) {
    const { takes, bag, recent } = library.get(species);
    if (!bag.length) bag.push(...takes);
    const history = Math.min(3, takes.length - 1);
    // Async decoding can add a new take to a partially consumed bag.
    let candidates = bag.filter(b => !recent.includes(b));
    if (!candidates.length) candidates = bag;
    const buffer = pick(candidates);
    bag.splice(bag.indexOf(buffer), 1);
    recent.push(buffer);
    while (recent.length > history) recent.shift();
    return buffer;
  }
  function weighted(entries) {
    let ticket = random() * entries.reduce((n, e) => n + e.weight, 0);
    return entries.find(e => (ticket -= e.weight) < 0) || entries.at(-1);
  }
  function activityAt(now, woods, shore) {
    const river = 1 - smoothstep(shore, 3, 19);
    const tide = 0.5 + 0.30 * Math.sin(now * 2 * Math.PI / 37 + phases[0]) +
      0.20 * Math.sin(now * 2 * Math.PI / 61 + phases[1]);
    return lerp(lerp(0.12, 0.42, woods), lerp(0.52, 0.95, woods), tide) * (1 - 0.60 * river);
  }
  function beginBout(v, player, yaw, now) {
    const lead = v.slot === 0;
    const neighbors = voices.filter(other => other !== v && (other.remaining || other.source) && other.site);
    const weights = { bulbul: 32, blackbird: 30, sparrow: 18, whiteeye: 13, parrotbill: 7,
      swallow: habitat.open && habitat.grove < 0.48 ? 10 : 0, dove: lead || now < nextDove ? 0 : 12 };
    const options = [];
    for (const [species, base] of Object.entries(weights)) {
      if (!base || !library.has(species)) continue;
      const isDove = species === "dove", swallow = species === "swallow";
      const similar = neighbors.some(n => n.species === species);
      const { min, max } = isDove ? dove : v.profile;
      let sites = species === "parrotbill" ? habitat.brush.filter(p => p.d <= 28) : habitat.canopy;
      if (lead && habitat.grove < 0.15 && !swallow && !habitat.canopy.some(p => p.d <= 28)) continue;
      if (swallow) {
        const angle = range(0, Math.PI * 2), d = range(min, max);
        const dx = Math.cos(angle) * d, dz = Math.sin(angle) * d;
        sites = [{ x: player.x + dx, z: player.z + dz, dx, dz, d, vx: -1.35 * Math.sin(angle), vz: 1.35 * Math.cos(angle) }];
      }
      const apart = p => neighbors.every(n =>
        Math.hypot(p.x - n.site.x, p.z - n.site.z) >= (n.species === species ? 18 : 9));
      sites = sites.filter(p => p.d >= min && p.d <= max && apart(p));
      if (lead && !isDove && !swallow && species !== "parrotbill" && !sites.length) {
        sites = habitat.canopy.filter(p => p.d >= 5 && p.d <= (habitat.grove < 0.15 ? max : 42) && apart(p));
      }
      if (sites.length) options.push({ species, sites, weight: base * (similar ? 0.26 : 1) });
    }
    if (!options.length) return false;
    const { species, sites } = weighted(options);
    const perches = sites.map(site => {
      const front = (site.dx * Math.sin(yaw) - site.dz * Math.cos(yaw)) / site.d;
      let weight = lead ? Math.max(0.2, 1.35 + front * 1.15) : 1;
      for (const n of neighbors) {
        const nx = n.site.x - player.x, nz = n.site.z - player.z;
        const cosine = (site.dx * nx + site.dz * nz) / (site.d * Math.max(1, Math.hypot(nx, nz)));
        weight *= 1.2 - 0.72 * cosine;
      }
      return { site, weight };
    });
    v.site = weighted(perches).site;
    // A fallback tree or a dove can already be outside the usual walking-away radius.
    v.leaveDistance = Math.max(v.site.d + 0.01, lead ? 46 : 54);
    v.species = species;
    v.perchedAt = now;
    v.remaining = lead ? count(2 + Math.round(2 * habitat.grove), 4 + Math.round(2 * habitat.grove)) :
      v.slot === 2 ? count(1, 2) : count(2, 4);
    if (species === "swallow") v.remaining = habitat.grove < 0.15 ? 1 : Math.min(2, v.remaining);
    if (species === "dove") {
      v.remaining = count(1, 2);
      nextDove = now + range(45, 85);
    }
    v.boutTotal = v.remaining;
    return true;
  }
  function distantPerch(v, now) {
    const sites = habitat.farTrees.filter(p => p.d >= 35 && p.d <= 95);
    v.site = pick(sites.length ? sites : habitat.farTrees);
    const weights = { bulbul: 27, blackbird: 23, sparrow: 18, whiteeye: 13,
      parrotbill: habitat.brush.some(p => p.d <= 28) ? 7 : 0, swallow: habitat.open ? 14 : 1, dove: now >= nextDove ? 12 : 0 };
    const choices = [...library.keys()].filter(species => weights[species] > 0);
    if (!choices.length) return false;
    v.species = weighted(choices.map(species => ({ species, weight: weights[species] }))).species;
    if (v.species === "dove") nextDove = now + range(45, 85);
    v.perchedAt = now;
    v.remaining = 1;
    return true;
  }
  function spatial(v, player, yaw, now, initial) {
    const far = v.layer === "distant", profile = v.species === "dove" ? dove : v.profile;
    const age = now - v.perchedAt;
    const dx = v.site.x + (v.site.vx || 0) * age - player.x, dz = v.site.z + (v.site.vz || 0) * age - player.z;
    const height = v.species === "dove" ? 8.5 : v.species === "swallow" ? 10.5 : v.species === "parrotbill" ? 1.8 : 7.5;
    const d = Math.hypot(dx, dz, height - 1.66);
    const depth = far ? smoothstep(d, 35, 95) : smoothstep(d, 7, 45);
    const hz = far ? lerp(3600, 1850, depth) : lerp(profile.nearHz, profile.farHz, depth);
    const pan = (far ? 0.68 : 0.58) * (dx * Math.cos(yaw) + dz * Math.sin(yaw)) / Math.max(1, d);
    const level = far ? lerp(0.32, 0.21, depth) : profile.level;
    const distance = far ? 1 : Math.min(1, profile.reference / Math.max(profile.minDistance, d));
    // Leave more space around isolated calls under scattered inland crowns.
    // At the bank the water already supplies the background to the lead.
    const shade = (1 - smoothstep(habitat.grove, 0.30, 0.60)) * (1 - habitat.bank);
    // Low-passing a field recording removes much of a songbird's energy.
    // Give the filtered canopy its own trim so that the pause between calls has depth.
    const scattered = smoothstep(habitat.grove, 0, 0.28);
    const presence = far ? lerp(2.05, 1.85, shade) :
      lerp(1.50 + 0.10 * habitat.bank, lerp(0.82, 1.86, scattered), shade);
    const gain = v.intensity * presence * level * distance * lerp(0.84, 1, habitat.grove) *
      (1 - habitat.bank * (far ? 0.56 : 0.45));
    const dry = gain * (far ? lerp(0.58, 0.45, depth) : 1);
    const wet = gain * (far ? lerp(0.35, 0.50, depth) : lerp(0.05, 0.17, depth));
    for (const [param, value] of [[v.tone.frequency, hz], [v.pan.pan, pan], [v.dry.gain, dry], [v.wet.gain, wet]]) {
      if (initial) param.setValueAtTime(value, now);
      else if (v.lastMix.get(param) !== value) param.setTargetAtTime(value, now, 0.10);
      v.lastMix.set(param, value);
    }
    return { hz, pan, gain: dry };
  }
  function phrase(v, player, yaw, now, activity) {
    const far = v.layer === "distant", buffer = nextTake(v.species);
    const rate = far ? range(0.965, 1.035) : range(0.986, 1.014);
    let length = buffer.duration, offset = 0;
    // Across open ground let the lone perimeter bird finish more of its phrase.
    if (far && length >= 2.8 && random() < lerp(0.12, 0.62, smoothstep(habitat.grove, 0.08, 0.25))) {
      length = range(1.8, Math.min(3.2, buffer.duration - 0.20));
      offset = range(0.08, buffer.duration - length - 0.08);
    }
    const openingPhrase = !far && v.remaining === v.boutTotal;
    v.intensity = far ? range(0.85, 1.12) : openingPhrase ? range(0.72, 0.84) :
      v.remaining === 1 ? range(0.76, 0.90) : range(0.86, 1.04);
    v.lastMix = new Map();
    const mix = spatial(v, player, yaw, now, true);
    const playDur = length / rate, end = now + playDur;
    const fadeIn = Math.min(0.45 * playDur, far ? range(0.45, 0.65) : 0.075);
    const fadeOut = Math.min(0.45 * playDur, far ? range(0.70, 1.05) : 0.16);
    const env = v.env.gain;
    env.cancelScheduledValues(now);
    env.setValueAtTime(0, now);
    const trim = takeTrims.get(buffer);
    if (far || trim.gains.length < 2) {
      env.linearRampToValueAtTime(1, now + fadeIn);
      env.setValueAtTime(1, end - fadeOut);
    } else {
      const { step, gains } = trim;
      for (let j = 1; j < gains.length; j++) {
        const t = j * step / rate;
        const arc = Math.min(1, t / fadeIn, (playDur - t) / fadeOut);
        // A new singer eases into its first phrase after the handoff silence.
        // Keep the short edge fades and the recorded syllable envelope intact.
        const opening = openingPhrase && v.slot === 0 ? lerp(0.27, 1, smoothstep(t, 0, 0.85)) : 1;
        env.linearRampToValueAtTime(gains[j] * arc * opening, now + t);
      }
    }
    env.linearRampToValueAtTime(0, end);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    source.connect(v.env);
    source.onended = () => {
      source.disconnect();
      if (v.source === source) v.source = null;
    };
    v.source = source;
    v.end = end;
    v.remaining--;
    onPhrase?.(source, { layer: far ? "distant" : "foreground", role: v.layer,
      perch: { x: v.site.x, z: v.site.z }, ...mix });
    source.start(now, offset, length);
    if (far) return;
    const woods = smoothstep(habitat.grove, 0.30, 0.85);
    if (!v.remaining) {
      v.due = end + (v.species === "swallow" && habitat.grove < 0.15 ? range(10, 20) :
        range(lerp(12, 4.5, activity), lerp(21, 9.5, activity)));
      return;
    }
    if (v.slot === 0) {
      v.due = end + range(lerp(3.0, 2.0, woods), lerp(7.2, 5.2, woods));
      return;
    }
    const chance = random();
    if (chance < 0.12 * woods) v.due = end + range(0.85, 1.3);
    else if (chance > 0.90) v.due = end + range(lerp(7, 5.5, woods), lerp(9.5, 7.5, woods));
    else v.due = end + range(lerp(2.4, 1.4, woods), lerp(6.5, 4.4, woods));
  }
  function update(player, yaw, now, shore) {
    if (lastX !== undefined && Math.hypot(player.x - lastX, player.z - lastZ) > 18) stop();
    lastX = player.x;
    lastZ = player.z;
    if (!habitat || habitat.x !== player.x || habitat.z !== player.z)
      habitat = birdHabitat(player.x, player.z, shore, trees, shrubs);
    if (!library.size) return;
    const woods = smoothstep(habitat.grove, 0.30, 0.85);
    const activity = activityAt(now, woods, shore);
    for (const v of all) if (v.source) spatial(v, player, yaw, now, false);
    for (const v of voices) {
      if (v.remaining && Math.hypot(v.site.x - player.x, v.site.z - player.z) > v.leaveDistance) {
        v.remaining = 0;
        v.due = Math.max(v.due, now + range(lerp(9.5, 5.5, woods), lerp(16.0, 10.5, woods)));
      }
      if (v.source || now < v.due) continue;
      if (v.slot === 2 && v.remaining && (woods <= 0.45 || activity <= 0.62)) v.remaining = 0;
      if (!v.remaining && v.slot) {
        const chance = v.slot === 1 ? lerp(0.08, 0.62, woods) * activity :
          smoothstep(woods, 0.45, 0.85) * smoothstep(activity, 0.62, 0.92);
        if (random() >= chance) {
          v.due = now + range(3, 6);
          continue;
        }
      }
      if (v.remaining || beginBout(v, player, yaw, now)) phrase(v, player, yaw, now, activity);
      else v.due = now + range(0.9, 2.1);
    }
    if (!habitat.farTrees.length) return;
    const canopyActivity = habitat.farDensity * (0.16 + 0.84 * habitat.grove) * (1 - 0.42 * habitat.bank);
    const active = distantVoices.filter(v => v.source);
    const maxDistant = canopyActivity >= 0.74 && activity >= 0.72 ? 3 : canopyActivity >= 0.27 ? 2 : 1;
    if (active.length >= maxDistant || now < nextDistantOnset) return;
    // Keep each eligible perch's own rest, including when walking into thinner cover.
    const neighbor = distantVoices.slice(0, maxDistant).filter(v => !v.source).sort((a, b) => a.due - b.due)[0];
    const nudge = habitat.grove >= 0.72 && !active.length && now - canopyLastEnd > 1.2 ? 0.5 : 0;
    if (!neighbor || now + nudge < neighbor.due) return;
    if (!distantPerch(neighbor, now)) return;
    phrase(neighbor, player, yaw, now);
    canopyLastEnd = Math.max(canopyLastEnd, neighbor.end);
    neighbor.due = neighbor.end + range(lerp(8.5, 2.8, canopyActivity), lerp(16.0, 6.8, canopyActivity));
    nextDistantOnset = now + range(lerp(3.2, 1.1, canopyActivity), lerp(5.8, 2.4, canopyActivity));
  }
  function stop() {
    for (const v of all) {
      if (v.source) {
        try { v.source.stop(); } catch {}
      }
      v.source = null;
      v.remaining = 0;
    }
    habitat = null;
    lastX = lastZ = undefined;
    resetTiming(context.currentTime);
  }
  return { add, update, stop };
}
