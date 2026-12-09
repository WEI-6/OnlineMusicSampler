let audioContext;
let mixBus;
let roomImpulse;

function setupMixer() {
  audioContext = new AudioContext();
  mixBus = audioContext.createDynamicsCompressor();
  mixBus.threshold.value = -8;
  mixBus.ratio.value = 8;
  mixBus.connect(audioContext.destination);

  const sampleRate = audioContext.sampleRate;
  const length = Math.round(sampleRate * 2.8);
  const preDelay = Math.round(sampleRate * .018);
  roomImpulse = audioContext.createBuffer(2, length, sampleRate);
  const damping = Math.exp(-2 * Math.PI * 4200 / sampleRate);
  for (let channel = 0; channel < roomImpulse.numberOfChannels; channel++) {
    const samples = roomImpulse.getChannelData(channel);
    let filtered = 0;
    let energy = 0;
    for (let i = preDelay; i < length; i++) {
      filtered = damping * filtered + (1 - damping) * (Math.random() * 2 - 1);
      const elapsed = (i - preDelay) / sampleRate;
      samples[i] = filtered * 10 ** (-3 * elapsed / 2.8);
      energy += samples[i] ** 2;
    }
    const scale = .85 / Math.sqrt(energy);
    for (let i = preDelay; i < length; i++) samples[i] *= scale;
  }
}

const mixOutput = document.getElementById('mix-output');
const chooseOutput = document.getElementById('choose-output');
const refreshOutputButton = document.getElementById('refresh-outputs');
const enableOutputButton = document.getElementById('enable-outputs');
const noExtraOutputs = 'Only the system default is available. Connect a second output and refresh.';
const outputPermissionHint = 'Chrome may require microphone permission to list outputs. The sampler releases the microphone immediately and saves no audio.';
const outputStatus = document.getElementById('mix-output-status');
const previewOutput = document.getElementById('preview-output');
const refreshPreviewButton = document.getElementById('refresh-preview-outputs');
const audioDevices = navigator.mediaDevices;
const canRouteMix = typeof window.AudioContext?.prototype.setSinkId === 'function' && Boolean(audioDevices);
let outputBusy = false;
let mixDevice = new Option('System default', 'default');
let deviceRefresh = 0;

async function refreshOutputs() {
  const refresh = ++deviceRefresh;
  const devices = (await audioDevices.enumerateDevices()).filter(device => device.kind === 'audiooutput');
  if (refresh !== deviceRefresh) return;
  const defaultLabel = devices.find(device => device.deviceId === 'default')?.label;
  previewOutput.textContent = `${defaultLabel ? `Preview output: ${defaultLabel}.` : 'Preview output: system default.'} Select your headphones in your system’s sound settings.`;
  if (!canRouteMix) return;
  const options = devices.filter(device => device.deviceId && device.deviceId !== 'default')
    .map((device, index) => new Option(device.label || `Audio output ${index + 1}`, device.deviceId));
  if (mixDevice.value !== 'default' && !options.some(option => option.value === mixDevice.value)) {
    options.push(new Option(mixDevice.text, mixDevice.value));
  }
  mixOutput.replaceChildren(new Option('System default', 'default'), ...options);
  mixOutput.value = mixDevice.value;
  mixOutput.disabled = outputBusy || options.length === 0;
  const needsAccess = chooseOutput.hidden && !options.length
    && !devices.some(device => device.deviceId) && typeof audioDevices.getUserMedia === 'function';
  enableOutputButton.hidden = !needsAccess;
  if (needsAccess) {
    outputStatus.textContent = outputPermissionHint;
  } else if (!options.length && chooseOutput.hidden) {
    outputStatus.textContent = noExtraOutputs;
  } else if ([noExtraOutputs, outputPermissionHint].includes(outputStatus.textContent)) {
    outputStatus.textContent = '';
  }
}

async function changeMixOutput(pickDevice) {
  if (outputBusy) return;
  outputBusy = true;
  mixOutput.disabled = chooseOutput.disabled = true;
  outputStatus.textContent = '';
  try {
    const option = await pickDevice();
    if (!option) return;
    if (!audioContext) setupMixer();
    await audioContext.setSinkId(option.value === 'default' ? '' : option.value);
    mixDevice = option;
    outputStatus.textContent = `Mix output: ${option.text}.`;
  } catch (error) {
    outputStatus.textContent = `Could not change the mix output. ${error.message}`;
  } finally {
    outputBusy = false;
    chooseOutput.disabled = false;
    mixOutput.value = mixDevice.value;
    mixOutput.disabled = mixOutput.options.length < 2;
    await refreshOutputs().catch(showOutputError);
  }
}

function showOutputError() {
  outputStatus.textContent = 'Could not list audio outputs. Check your browser’s sound permissions.';
}

if (audioDevices?.enumerateDevices) {
  refreshPreviewButton.hidden = false;
  refreshPreviewButton.addEventListener('click', async () => {
    refreshPreviewButton.disabled = true;
    try {
      await refreshOutputs();
    } catch {
      previewOutput.textContent = 'Could not list audio outputs. The preview follows your system default.';
    } finally {
      refreshPreviewButton.disabled = false;
    }
  });
}

if (canRouteMix) {
  refreshOutputButton.hidden = false;
  refreshOutputButton.addEventListener('click', () => refreshOutputs().catch(showOutputError));
  chooseOutput.hidden = typeof audioDevices.selectAudioOutput !== 'function';
  chooseOutput.addEventListener('click', () => changeMixOutput(async () => {
    const device = await audioDevices.selectAudioOutput();
    return new Option(device.label || 'Selected audio output', device.deviceId);
  }));
  enableOutputButton.addEventListener('click', async () => {
    enableOutputButton.disabled = true;
    try {
      const stream = await audioDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(track => track.stop());
      outputStatus.textContent = '';
      await refreshOutputs();
    } catch (error) {
      outputStatus.textContent = error.name === 'NotAllowedError'
        ? 'Device access was blocked. Allow Microphone in Chrome’s site settings, then click Refresh outputs.'
        : `Could not enable device access. ${error.message}`;
    } finally {
      enableOutputButton.disabled = false;
    }
  });
  mixOutput.addEventListener('change', () => changeMixOutput(() => mixOutput.selectedOptions[0]));
  audioDevices.addEventListener('devicechange', () => refreshOutputs().catch(showOutputError));
  refreshOutputs().catch(showOutputError);
} else {
  outputStatus.textContent = 'This browser uses the system default for the mix. Try desktop Chrome or Edge for device selection.';
}

function createTrack(root, channel, files, defaultIndex) {
  const controls = new Map([...root.querySelectorAll('[data-control]'), ...channel.querySelectorAll('[data-control]')]
    .map(element => [element.dataset.control, element]));
  const get = control => controls.get(control);
  const video = get('video');
  const canvas = get('wave');
  const source = get('source');
  const analyze = get('analyze');
  const play = get('play');
  const lock = get('lock');
  let locked = false;
  const volume = get('volume');
  const reverb = get('reverb');
  const delay = get('delay');
  for (const [input, level, maximum] of [[volume, 'volume', 1], [reverb, 'reverb', 1], [delay, 'delay', .65]]) {
    const update = () => {
      if (trackMix) {
        const amount = input.valueAsNumber / 100;
        const now = audioContext.currentTime;
        if (level === 'reverb') {
          const angle = amount * Math.PI / 2;
          trackMix.dry.gain.setTargetAtTime(Math.cos(angle), now, .015);
          trackMix.reverb.gain.setTargetAtTime(Math.sin(angle), now, .015);
        } else {
          trackMix[level].gain.setTargetAtTime(amount * maximum, now, .015);
        }
      }
      get(`${level}-level`).value = `${input.value}%`;
    };
    input.addEventListener('input', update);
    input.addEventListener('change', update);
  }
  const startField = get('start');
  const envelopeKnobs = ['envelope-start', 'attack', 'hold', 'release'].map(get);
  const status = get('status');
  const suggestions = get('suggestions');
  const bpmKnob = get('bpm');
  const bpmField = get('target-bpm');
  let analysis = null;
  let region = null;
  let selected = null;
  let looping = false;
  let loopFrame = 0;
  let trackMix;
  let audioBuffer;
  let audioRequest;
  let loopSource;
  let loopClock;
  video.muted = true;
  let pending = null;
  let fixedDuration = null;
  let drag = null;
  let targetBpm = null;
  let zoom = 1;
  let viewCenter = 0;
  const zoomIn = get('zoom-in');
  const zoomOut = get('zoom-out');

  function changeZoom(factor, pointerFraction) {
    const view = waveformView();
    const next = Math.min(64, Math.max(1, zoom * factor));
    if (!Number.isFinite(view.span) || view.span <= 0 || next === zoom) return;
    if (pointerFraction !== undefined) {
      const span = view.span * zoom / next;
      viewCenter = view.start + view.span * pointerFraction + span * (.5 - pointerFraction);
    } else {
      viewCenter = zoom === 1 ? zoomFocus() : view.start + view.span / 2;
    }
    zoom = next;
    draw();
  }

  function panFrom(start, pixels, span, width) {
    viewCenter = Math.max(0, Math.min(start + pixels * span / width, waveformDuration() - span)) + span / 2;
    draw();
  }

  canvas.addEventListener('wheel', event => {
    const { left, width } = canvas.getBoundingClientRect();
    const view = waveformView();
    if (!width || !Number.isFinite(view.span) || view.span <= 0) return;
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      if (event.deltaY) changeZoom(event.deltaY < 0 ? 2 : .5, (event.clientX - left) / width);
    } else if (zoom > 1) {
      const delta = event.deltaX || (event.shiftKey ? event.deltaY : 0);
      if (!delta) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? width : 1;
      panFrom(view.start, delta * unit, view.span, width);
    }
  }, { passive: false });

  zoomIn.addEventListener('click', () => changeZoom(2));
  zoomOut.addEventListener('click', () => changeZoom(.5));

  const cents = value => Math.round((value + Number.EPSILON * value) * 100);
  const round2 = value => cents(value) / 100;
  const formatTime = seconds => {
    const total = cents(seconds);
    return `${Math.floor(total / 6000)}:${(total % 6000 / 100).toFixed(2).padStart(5, '0')}`;
  };
  const mediaDuration = () => Math.min(video.duration || Infinity, analysis?.duration ?? Infinity);

  function updatePlaybackBpm(rebuildOnRateChange = true) {
    const original = region?.bpm;
    bpmKnob.disabled = bpmField.disabled = locked || !original;
    if (original) {
      bpmKnob.min = round2(original * .5);
      bpmKnob.max = round2(original * 1.5);
      const value = Math.max(+bpmKnob.min, Math.min(targetBpm ?? original, +bpmKnob.max));
      bpmKnob.value = value.toFixed(2);
      bpmKnob.setAttribute('aria-valuetext', `${value.toFixed(2)} BPM`);
      bpmField.min = bpmKnob.min;
      bpmField.max = bpmKnob.max;
      bpmField.value = value.toFixed(2);
      const position = (value - +bpmKnob.min) / (+bpmKnob.max - +bpmKnob.min);
      get('bpm-dial').style.setProperty('--angle', `${(position - .5) * 270}deg`);
      setPlaybackRate(value / original, rebuildOnRateChange);
    } else {
      bpmField.value = '';
      get('bpm-dial').style.removeProperty('--angle');
      setPlaybackRate(1, rebuildOnRateChange);
    }
    get('loop-duration').textContent = region
      ? `${round2((region.end - region.start) / video.playbackRate).toFixed(2)} s playback${region.bars ? ` · ${region.bars} ${region.bars === 1 ? 'bar' : 'bars'}` : ''}`
      : '';
    updateEnvelope();
    draw();
  }

  function sampleEnvelope() {
    const [startPercent, attack, endPercent, release] = envelopeKnobs.map(knob => knob.valueAsNumber);
    const duration = region.end - region.start;
    const start = region.start + duration * startPercent / 100;
    const end = region.start + duration * endPercent / 100;
    const length = end - start;
    const requestedAttack = attack * 3 / 127;
    const requestedRelease = release * 3 / 127;
    const total = requestedAttack + requestedRelease;
    const scale = total ? Math.min(1, length / video.playbackRate / total) : 1;
    return { start, end, attack: requestedAttack * scale, release: requestedRelease * scale };
  }

  function updateEnvelope() {
    const envelope = region ? sampleEnvelope() : { attack: 0, release: 0 };
    for (const input of envelopeKnobs) {
      const name = input.dataset.control;
      const percent = name === 'hold' || name === 'envelope-start';
      const label = percent ? `${input.value}%` : `${round2(envelope[name]).toFixed(2)} s`;
      input.disabled = locked || !region;
      input.setAttribute('aria-valuetext', label);
      const fraction = percent ? input.valueAsNumber / 100
        : (input.valueAsNumber - +input.min) / (+input.max - +input.min);
      input.parentElement.style.setProperty('--angle', `${(fraction - .5) * 270}deg`);
      get(`${name}-value`).value = label;
    }
  }

  function applyTypedBpm() {
    if (Number.isFinite(bpmField.valueAsNumber)) targetBpm = round2(bpmField.valueAsNumber);
    updatePlaybackBpm();
  }

  bpmField.addEventListener('change', applyTypedBpm);
  bpmField.addEventListener('keydown', event => {
    if (event.key === 'Enter') applyTypedBpm();
  });

  bpmKnob.addEventListener('input', () => {
    targetBpm = bpmKnob.valueAsNumber;
    updatePlaybackBpm();
  });
  for (const knob of [bpmKnob, ...envelopeKnobs]) {
    let pointer;
    knob.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0 || knob.disabled) return;
      event.preventDefault();
      knob.focus();
      knob.setPointerCapture(event.pointerId);
      pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, value: knob.valueAsNumber };
    });
    knob.addEventListener('pointermove', event => {
      if (event.pointerId !== pointer?.id || knob.disabled) return;
      const delta = event.clientX - pointer.x + pointer.y - event.clientY;
      knob.value = pointer.value + delta * (+knob.max - +knob.min) / 180;
      knob.dispatchEvent(new Event('input'));
    });
    knob.addEventListener('lostpointercapture', () => { pointer = null; });
  }
  for (const knob of envelopeKnobs) {
    knob.addEventListener('input', () => {
      if (!region) return;
      const [start, , end] = envelopeKnobs;
      if (knob === start) start.value = Math.min(start.valueAsNumber, end.valueAsNumber - 1);
      if (knob === end) end.value = Math.max(end.valueAsNumber, start.valueAsNumber + 1);
      if (loopSource) auditionRegion(audioPosition() - region.start);
      updatePlaybackBpm();
    });
  }

  function playbackTime(time) {
    if (!region || time <= region.start) return time;
    const inside = Math.min(time, region.end) - region.start;
    return time + inside * (1 / video.playbackRate - 1);
  }

  function waveformDuration() {
    const sourceDuration = analysis?.duration || video.duration;
    return Math.max(sourceDuration, playbackTime(sourceDuration));
  }

  function zoomFocus() {
    return region ? (region.start + playbackTime(region.end)) / 2 : waveformDuration() / 2;
  }

  function waveformView() {
    const duration = waveformDuration();
    const span = duration / zoom;
    const start = Math.max(0, Math.min(viewCenter - span / 2, duration - span));
    return { start, span };
  }

  function drawGrid(ctx, left, right, height) {
    const beats = region.bars ? region.bars * 4 : (region.end - region.start) * region.bpm / 60;
    if (!beats) return;
    const beatWidth = (right - left) / beats;
    const barWidth = beatWidth * 4;
    ctx.font = '10px monospace';
    for (let beat = 0; beat < beats; beat++) {
      const position = left + beat * beatWidth;
      const barLine = beat % 4 === 0;
      if (beat > 0 && (barLine || beatWidth >= 4)) {
        ctx.fillStyle = barLine ? '#c8f085' : '#a0bf7680';
        ctx.fillRect(position, 0, 1, height);
      }
      if (barLine && barWidth >= 16) {
        ctx.fillStyle = '#e4f4d2';
        ctx.fillText(String(1 + beat / 4), position + 4, 13);
      }
    }
  }

  function draw() {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    ctx.fillStyle = '#13161d';
    ctx.fillRect(0, 0, width, height);
    const { start, span } = waveformView();
    const ready = Number.isFinite(span) && span > 0;
    canvas.classList.toggle('movable', zoom > 1 || (!locked && fixedDuration !== null));
    zoomIn.disabled = !ready || zoom >= 64;
    zoomOut.disabled = !ready || zoom <= 1;
    if (get('zoom-level').value !== `${zoom}×`) get('zoom-level').value = `${zoom}×`;
    if (!ready) return;
    get('view-start').textContent = formatTime(start);
    get('duration').textContent = formatTime(start + span);
    const x = time => (playbackTime(time) - start) / span * width;
    if (region) {
      ctx.fillStyle = '#2b3a2b';
      ctx.fillRect(x(region.start), 0, x(region.end) - x(region.start), height);
    }
    if (analysis) {
      const step = analysis.duration / analysis.waveform.length;
      analysis.waveform.forEach((peak, i) => {
        const time = i * step;
        const position = x(time);
        const inside = region && time >= region.start && time < region.end;
        ctx.fillStyle = inside ? '#c8f085' : '#697287';
        const amplitude = Math.max(1, Math.min(1, peak) * height * .85);
        ctx.fillRect(position, (height - amplitude) / 2, Math.max(1, x(time + step) - position - 1), amplitude);
      });
    }
    if (region) {
      const left = x(region.start);
      const right = x(region.end);
      drawGrid(ctx, left, right, height);
      const envelope = sampleEnvelope();
      const activeLeft = x(envelope.start);
      const activeRight = x(envelope.end);
      const attackEnd = x(envelope.start + envelope.attack * video.playbackRate);
      const releaseStart = x(envelope.end - envelope.release * video.playbackRate);
      ctx.beginPath();
      ctx.moveTo(activeLeft, envelope.attack ? height : 1);
      ctx.lineTo(attackEnd, 1);
      ctx.lineTo(releaseStart, 1);
      ctx.lineTo(activeRight, envelope.release ? height : 1);
      ctx.strokeStyle = '#ffd68f';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#c8f085';
      ctx.fillRect(left, 0, 2, height);
      ctx.fillRect(right - 2, 0, 2, height);
    }
    ctx.fillStyle = '#fff';
    ctx.fillRect(x(loopClock ? audioPosition() : video.currentTime), 0, 1, height);
  }

  function stopLoop() {
    looping = false;
    cancelAnimationFrame(loopFrame);
    stopAudioSource();
    if (trackMix) trackMix.output.gain.setValueAtTime(0, audioContext.currentTime);
    video.pause();
    play.textContent = '▶ Start loop';
  }

  function displayRegion(rebuildOnRateChange = true) {
    play.disabled = !region;
    lock.disabled = !region;
    startField.disabled = locked || fixedDuration === null;
    get('tempo').textContent = region?.bpm ? `${round2(region.bpm).toFixed(2)} BPM source` : '— BPM';
    updatePlaybackBpm(rebuildOnRateChange);
    [...suggestions.children].forEach((button, index) => {
      button.setAttribute('aria-pressed', String(index === selected));
      button.disabled = locked;
    });
  }

  lock.addEventListener('click', () => {
    if (!region) return;
    locked = !locked;
    lock.setAttribute('aria-pressed', String(locked));
    lock.textContent = locked ? 'Unlock audio' : 'Lock audio';
    if (locked && pending) {
      pending.abort();
      pending = null;
      status.textContent = 'Analysis canceled. Unlock audio to find new loops.';
    }
    if (locked && drag?.movesSelection) {
      canvas.releasePointerCapture(drag.pointer);
      drag = null;
      canvas.classList.remove('dragging');
    }
    source.disabled = get('bars').disabled = get('downbeat').disabled = locked;
    analyze.disabled = locked || Boolean(pending);
    displayRegion();
  });

  function selectRegion(loop, index = null) {
    if (locked) return;
    const start = round2(loop.start);
    const end = Math.min(cents(loop.end), Math.floor(mediaDuration() * 100)) / 100;
    if (end <= start) return;
    region = { ...loop, start, end };
    selected = index;
    fixedDuration = cents(end) - cents(start);
    startField.disabled = false;
    startField.max = ((Math.floor(mediaDuration() * 100) - fixedDuration) / 100).toFixed(2);
    startField.value = start.toFixed(2);
    startField.setCustomValidity('');
    displayRegion(false);
    auditionRegion();
    viewCenter = zoomFocus();
    draw();
  }

  function estimateBpm(start, end) {
    const beats = analysis?.beats.filter(beat => beat >= start && beat <= end) ?? [];
    const intervals = beats.slice(1).map((beat, i) => beat - beats[i]).sort((a, b) => a - b);
    if (intervals.length < 2) return null;
    const middle = Math.floor(intervals.length / 2);
    const period = intervals.length % 2 ? intervals[middle] : (intervals[middle - 1] + intervals[middle]) / 2;
    return 60 / period;
  }

  function moveRegion(start, updateStart = true) {
    const first = Math.max(0, Math.min(cents(start), Math.floor(mediaDuration() * 100) - fixedDuration));
    start = first / 100;
    const end = (first + fixedDuration) / 100;
    if (updateStart) startField.value = start.toFixed(2);
    if (start === region.start) return;
    region = { ...region, start, end, bpm: estimateBpm(start, end) ?? region.bpm };
    selected = null;
    displayRegion(false);
    auditionRegion();
  }

  function beginDrag(event) {
    if (!event.isPrimary || ![0, 1].includes(event.button)) return;
    const { left, width } = canvas.getBoundingClientRect();
    const view = waveformView();
    if (!width || !Number.isFinite(view.span) || view.span <= 0) return;
    const time = view.start + (event.clientX - left) * view.span / width;
    const movesSelection = !locked && event.button === 0 && !event.shiftKey && fixedDuration !== null
      && time >= region.start && time <= playbackTime(region.end);
    if (!movesSelection && zoom === 1) return;
    event.preventDefault();
    drag = { pointer: event.pointerId, x: event.clientX, start: movesSelection ? region.start : view.start,
      movesSelection, span: view.span, width };
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add('dragging');
  }

  canvas.addEventListener('pointerdown', beginDrag);
  canvas.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.pointer) return;
    const pixels = event.clientX - drag.x;
    if (drag.movesSelection) {
      if (!locked && fixedDuration !== null) moveRegion(drag.start + pixels * drag.span / drag.width);
    } else {
      panFrom(drag.start, -pixels, drag.span, drag.width);
    }
  });
  canvas.addEventListener('lostpointercapture', event => {
    if (event.pointerId !== drag?.pointer) return;
    drag = null;
    canvas.classList.remove('dragging');
  });

  function updateManualRegion(event) {
    const start = round2(startField.valueAsNumber);
    if (fixedDuration !== null) {
      if (Number.isFinite(start)) moveRegion(start, event.type === 'change');
      else if (event.type === 'change') startField.value = region.start.toFixed(2);
      return;
    }
  }

  function loadVideo() {
    pending?.abort();
    pending = null;
    stopLoop();
    audioRequest?.abort();
    audioBuffer = null;
    analysis = region = selected = fixedDuration = targetBpm = null;
    drag = null;
    canvas.classList.remove('dragging');
    suggestions.replaceChildren();
    startField.value = '0.00';
    get('downbeat').value = '';
    startField.disabled = true;
    startField.setCustomValidity('');
    zoom = 1;
    viewCenter = 0;
    get('view-start').textContent = '0:00.00';
    get('duration').textContent = '—';
    video.src = `/media/${encodeURIComponent(source.value)}`;
    analyze.disabled = false;
    status.textContent = 'Choose a length and find loops.';
    displayRegion();
  }

  async function requestSuggestions() {
    if (locked) return;
    const request = new AbortController();
    pending = request;
    analyze.disabled = true;
    status.textContent = 'Analyzing audio…';
    const params = new URLSearchParams({ video: source.value, bars: get('bars').value });
    const downbeat = get('downbeat');
    if (Number.isFinite(downbeat.valueAsNumber)) {
      downbeat.value = round2(downbeat.valueAsNumber).toFixed(2);
      params.set('downbeat', downbeat.value);
    }
    try {
      const response = await fetch(`/api/analyze?${params}`, { signal: request.signal });
      const data = await response.json();
      if (pending !== request) return;
      if (!response.ok) throw new Error(data.error);
      analysis = data;
      drag = null;
      canvas.classList.remove('dragging');
      suggestions.replaceChildren();
      data.loops.forEach((loop, index) => {
        const button = document.createElement('button');
        button.className = 'suggestion';
        button.type = 'button';
        const times = document.createElement('span');
        times.className = 'time';
        times.textContent = `${formatTime(loop.start)} – ${formatTime(loop.end)}`;
        const tempo = document.createElement('small');
        tempo.textContent = `${loop.bpm.toFixed(2)} BPM`;
        button.append(times, tempo);
        button.addEventListener('click', () => selectRegion(loop, index));
        suggestions.append(button);
      });
      if (data.loops.length) {
        status.textContent = data.anchored ? 'Suggestions aligned to your downbeat.' : 'Check the first beat of each suggestion by ear.';
        selectRegion(data.loops[0], 0);
      } else {
        status.textContent = 'No complete loops at this length. Try fewer bars.';
        selected = null;
        displayRegion();
      }
    } catch (error) {
      if (pending === request) status.textContent = error.message;
    } finally {
      if (pending === request) {
        pending = null;
        analyze.disabled = false;
      }
    }
  }

  function audioPosition(now = audioContext.currentTime) {
    const { start, duration, time, offset, rate } = loopClock;
    return start + (offset + Math.max(0, now - time) * rate) % duration;
  }

  function setPlaybackRate(rate, rebuildOnRateChange) {
    video.playbackRate = rate;
    if (trackMix) {
      const bpm = region?.bpm ? region.bpm * rate : 120;
      trackMix.echo.delayTime.setTargetAtTime(Math.min(2, 30 / bpm), audioContext.currentTime, .03);
    }
    if (!rebuildOnRateChange || !loopSource || loopClock.rate === rate) return;
    const now = audioContext.currentTime;
    auditionRegion(audioPosition(now) - loopClock.start);
  }

  function stopAudioSource() {
    if (!loopSource) return;
    loopSource.stop();
    loopSource.disconnect();
    loopSource = loopClock = null;
  }

  function auditionRegion(offset = 0) {
    if (!offset) video.currentTime = region.start;
    if (!looping || !audioBuffer) return;
    const rate = audioBuffer.sampleRate;
    const start = Math.round(region.start * rate);
    const envelope = sampleEnvelope();
    const end = Math.min(audioBuffer.length, Math.round(region.end * rate));
    if (end <= start) return;
    const clip = audioContext.createBuffer(audioBuffer.numberOfChannels, end - start, rate);
    const audibleStart = Math.min(end, Math.round(rate * envelope.start));
    const audibleEnd = Math.min(end, Math.round(rate * envelope.end));
    const audibleLength = audibleEnd - audibleStart;
    const attack = Math.min(audibleLength, Math.round(rate * video.playbackRate * envelope.attack));
    const release = Math.min(audibleLength - attack, Math.round(rate * video.playbackRate * envelope.release));
    const taper = Math.min(Math.round(rate * .0015), Math.floor(audibleLength / 2));
    const fadeIn = attack || Math.min(taper, audibleLength - release);
    const fadeOut = release || Math.min(taper, audibleLength - attack);
    offset %= clip.duration;
    for (let channel = 0; channel < clip.numberOfChannels; channel++) {
      clip.copyToChannel(audioBuffer.getChannelData(channel).subarray(audibleStart, audibleEnd), channel, audibleStart - start);
      const samples = clip.getChannelData(channel);
      for (let i = 0; i < fadeIn; i++) samples[audibleStart - start + i] *= i / fadeIn;
      for (let i = 0; i < fadeOut; i++) samples[audibleEnd - start - 1 - i] *= i / fadeOut;
    }
    stopAudioSource();
    loopSource = audioContext.createBufferSource();
    loopSource.buffer = clip;
    loopSource.loop = true;
    loopSource.playbackRate.value = video.playbackRate;
    loopSource.connect(trackMix.input);
    const time = audioContext.currentTime;
    trackMix.output.gain.setValueAtTime(1, time);
    loopClock = { start: region.start, duration: clip.duration, time, offset, rate: video.playbackRate };
    loopSource.start(time, offset);
    video.play().catch(() => {});
  }

  function syncPreview() {
    if (!looping || !loopClock) return;
    const position = audioPosition();
    if (!video.seeking && Math.abs(video.currentTime - position) > .12) video.currentTime = position;
    if (video.paused) video.play().catch(() => {});
    draw();
    loopFrame = requestAnimationFrame(syncPreview);
  }

  function createChannel() {
    const input = audioContext.createGain();
    const fader = audioContext.createGain();
    const dry = audioContext.createGain();
    const room = audioContext.createConvolver();
    const reverbMix = audioContext.createGain();
    const echo = audioContext.createDelay(2);
    const feedback = audioContext.createGain();
    const delayMix = audioContext.createGain();

    fader.gain.value = volume.valueAsNumber / 100;
    const reverbAngle = reverb.valueAsNumber / 100 * Math.PI / 2;
    dry.gain.value = Math.cos(reverbAngle);
    reverbMix.gain.value = Math.sin(reverbAngle);
    delayMix.gain.value = delay.valueAsNumber / 100 * .65;
    room.normalize = false;
    room.buffer = roomImpulse;
    echo.delayTime.value = Math.min(2, 30 / (region.bpm ? region.bpm * video.playbackRate : 120));
    feedback.gain.value = .33;

    input.connect(dry).connect(fader);
    input.connect(room).connect(reverbMix).connect(fader);
    input.connect(echo).connect(delayMix).connect(fader);
    echo.connect(feedback).connect(echo);
    const output = audioContext.createGain();
    output.gain.value = 0;
    fader.connect(output).connect(mixBus);
    return { input, output, volume: fader, dry, reverb: reverbMix, delay: delayMix, echo };
  }

  play.addEventListener('click', async () => {
    if (looping) {
      audioRequest?.abort();
      return stopLoop();
    }
    if (!region) return;
    looping = true;
    play.textContent = '⏸ Pause loop';
    const request = new AbortController();
    audioRequest = request;
    try {
      if (!audioContext) setupMixer();
      trackMix ??= createChannel();
      await audioContext.resume();
      if (!audioBuffer) {
        const response = await fetch(`/audio/${encodeURIComponent(source.value)}`, { signal: request.signal });
        if (!response.ok) throw new Error('Could not load audio for this video.');
        const decoded = await audioContext.decodeAudioData(await response.arrayBuffer());
        if (request.signal.aborted) return;
        audioBuffer = decoded;
      }
      if (request.signal.aborted) return;
      auditionRegion();
      loopFrame = requestAnimationFrame(syncPreview);
    } catch (error) {
      if (!request.signal.aborted) {
        stopLoop();
        status.textContent = error.message;
      }
    } finally {
      if (audioRequest === request) audioRequest = null;
    }
  });

  video.addEventListener('loadedmetadata', () => {
    get('duration').textContent = formatTime(video.duration);
    draw();
  });
  video.addEventListener('timeupdate', draw);
  video.addEventListener('error', () => { status.textContent = 'This browser could not play the selected video.'; });
  new ResizeObserver(draw).observe(canvas);
  source.addEventListener('change', loadVideo);
  analyze.addEventListener('click', requestSuggestions);
  startField.addEventListener('input', updateManualRegion);
  startField.addEventListener('change', updateManualRegion);

  async function loadLibrary() {
    try {
      const names = await files;
      for (const name of names) source.add(new Option(name, name));
      source.selectedIndex = defaultIndex % names.length;
      source.disabled = false;
      loadVideo();
    } catch (error) {
      status.textContent = error.message;
    }
  }

  window.addEventListener('clip-imported', ({ detail: name }) => {
    if ([...source.options].some(option => option.value === name)) return;
    source.add(new Option(name, name));
    if (source.options.length === 1) {
      source.disabled = false;
      loadVideo();
    }
  });
  loadLibrary();
}

async function fetchLibrary() {
  const response = await fetch('/api/videos');
  if (!response.ok) throw new Error('Could not load the video library.');
  const names = await response.json();
  if (!names.length) throw new Error('Add an MP4 to test_video and refresh.');
  return names;
}

const files = fetchLibrary();
const template = document.getElementById('track-template');
const tracks = document.getElementById('tracks');
const channels = document.getElementById('mixer-channels');
const channelTemplate = document.getElementById('channel-template');

function cloneControls(template, prefix) {
  const panel = template.content.firstElementChild.cloneNode(true);
  for (const element of panel.querySelectorAll('[id]')) {
    element.dataset.control = element.id;
    element.id = prefix + element.id;
  }
  for (const label of panel.querySelectorAll('[for]')) {
    label.setAttribute('for', prefix + label.getAttribute('for'));
  }
  return panel;
}

const playbackKeys = 'qwer';
const louderKeys = 'asdf';
const quieterKeys = 'zxcv';
const volumeStep = 5;

['Drums', 'Bass', 'Chords', 'Vocals'].forEach((name, index) => {
  const prefix = `track-${index + 1}-`;
  const track = cloneControls(template, prefix);
  const channel = cloneControls(channelTemplate, prefix);
  track.querySelector('.track-title').textContent = name;
  track.setAttribute('aria-labelledby', `${prefix}track-title`);
  channel.querySelector('h3').textContent = name;
  channel.setAttribute('aria-labelledby', `${prefix}channel-title`);
  tracks.append(track);
  const play = channel.querySelector('[data-control="play"]');
  const volume = channel.querySelector('[data-control="volume"]');
  play.setAttribute('aria-keyshortcuts', playbackKeys[index].toUpperCase());
  volume.setAttribute('aria-keyshortcuts', `${louderKeys[index].toUpperCase()} ${quieterKeys[index].toUpperCase()}`);
  channels.append(channel);
  createTrack(track, channel, files, index);
});

const samplerMode = document.getElementById('sampler-mode');
const heldVolumeKeys = new Map();

function releaseVolumeKey(key) {
  clearTimeout(heldVolumeKeys.get(key));
  heldVolumeKeys.delete(key);
}

function releaseVolumeKeys() {
  for (const key of heldVolumeKeys.keys()) releaseVolumeKey(key);
}

function isEditing(target) {
  return target instanceof Element && (target.isContentEditable
    || target.closest('input:not([type="range"]), textarea, select'));
}

window.addEventListener('blur', releaseVolumeKeys);
document.addEventListener('visibilitychange', releaseVolumeKeys);
document.addEventListener('focusin', event => {
  if (isEditing(event.target)) releaseVolumeKeys();
});
document.addEventListener('keyup', event => releaseVolumeKey(event.code || event.key.toLowerCase()));

document.addEventListener('keydown', event => {
  if (samplerMode.hidden || event.defaultPrevented || event.isComposing
      || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  if (isEditing(event.target)) return;

  const key = event.key.toLowerCase();
  if (key.length !== 1) return;
  const transportIndex = playbackKeys.indexOf(key);
  if (transportIndex >= 0) {
    event.preventDefault();
    if (!event.repeat) channels.children[transportIndex].querySelector('[data-control="play"]').click();
    return;
  }

  const louderIndex = louderKeys.indexOf(key);
  const index = louderIndex >= 0 ? louderIndex : quieterKeys.indexOf(key);
  if (index < 0) return;
  event.preventDefault();
  const physicalKey = event.code || key;
  if (event.repeat || heldVolumeKeys.has(physicalKey)) return;
  const volume = channels.children[index].querySelector('[data-control="volume"]');
  const step = louderIndex >= 0 ? volumeStep : -volumeStep;
  function adjustVolume() {
    const value = Math.max(Number(volume.min), Math.min(Number(volume.max), volume.valueAsNumber + step));
    if (value === volume.valueAsNumber) return;
    volume.value = value;
    volume.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function repeatVolume() {
    if (samplerMode.hidden || isEditing(document.activeElement)) {
      releaseVolumeKey(physicalKey);
      return;
    }
    adjustVolume();
    heldVolumeKeys.set(physicalKey, setTimeout(repeatVolume, 90));
  }
  adjustVolume();
  heldVolumeKeys.set(physicalKey, setTimeout(repeatVolume, 250));
});
