(() => {
  const get = id => document.getElementById(id);
  const previewStatus = get('preview-status');
  const playerContainer = get('youtube-player');
  let player;
  let api;
  let previewId;
  let instagramReel;
  const externalLink = get('preview-external-link');
  const recordButton = get('record-preview');
  const stopButton = get('stop-recording');
  const recordStatus = get('record-status');
  let recording;
  recordButton.disabled = true;

  let pagePosition;
  let playerFullscreen = false;
  let restoringPosition = false;
  const previewPanel = get('youtube-preview');

  function rememberPosition() {
    if (!previewPanel.hidden && !document.fullscreenElement && !playerFullscreen && !restoringPosition) {
      pagePosition = { left: window.scrollX, top: window.scrollY };
    }
  }

  window.addEventListener('scroll', rememberPosition, { passive: true });
  document.addEventListener('fullscreenchange', () => {
    const fullscreen = document.fullscreenElement;
    if (fullscreen && playerContainer.contains(fullscreen)) {
      playerFullscreen = true;
    } else if (!fullscreen && playerFullscreen) {
      playerFullscreen = false;
      const position = pagePosition;
      if (!position) return;
      restoringPosition = true;
      // Give the iframe and viewport time to return to their inline layout.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!previewPanel.hidden && !document.fullscreenElement) {
          window.scrollTo({ ...position, behavior: 'instant' });
        }
        restoringPosition = false;
      }));
    }
  });

  async function addClip(blob, name, type) {
    const response = await fetch(`/api/videos?${new URLSearchParams({ name })}`, {
      method: 'POST', headers: { 'Content-Type': type }, body: blob,
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    window.dispatchEvent(new CustomEvent('clip-imported', { detail: data.name }));
    return `${data.name} is now available in all four track pickers.`;
  }

  function showPreview(visible) {
    get('sampler-mode').hidden = visible;
    previewPanel.hidden = !visible;
    get('show-sampler').setAttribute('aria-pressed', String(!visible));
    get('show-preview').setAttribute('aria-pressed', String(visible));
    if (visible) {
      rememberPosition();
      if (instagramReel && !playerContainer.firstElementChild) renderInstagram();
    } else {
      player?.pauseVideo?.();
      if (instagramReel) playerContainer.replaceChildren();
    }
  }

  function videoId(value) {
    const valid = id => /^[A-Za-z0-9_-]{11}$/.test(id ?? '');
    if (valid(value)) return value;
    let url;
    try {
      url = new URL(value.includes('://') ? value : `https://${value}`);
    } catch {
      return null;
    }
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    const parts = url.pathname.split('/').filter(Boolean);
    let id;
    if (url.hostname === 'youtu.be') id = parts[0];
    if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)) {
      if (url.pathname === '/watch') id = url.searchParams.get('v');
      else if (['shorts', 'embed', 'live'].includes(parts[0])) id = parts[1];
    }
    return valid(id) ? id : null;
  }

  function instagramUrl(value) {
    try {
      const url = new URL(value.includes('://') ? value : `https://${value}`);
      if (!['http:', 'https:'].includes(url.protocol) || !['instagram.com', 'www.instagram.com'].includes(url.hostname)) return null;
      const match = /^\/reels?\/([A-Za-z0-9_-]{1,32})\/?$/.exec(url.pathname);
      return match ? `https://www.instagram.com/reel/${match[1]}/` : null;
    } catch {
      return null;
    }
  }

  function renderInstagram() {
    const frame = document.createElement('iframe');
    frame.title = 'Instagram Reel';
    frame.src = `${instagramReel}embed/`;
    frame.allowFullscreen = true;
    playerContainer.replaceChildren(frame);
  }

  function loadPlayerApi() {
    if (window.YT?.Player) return Promise.resolve();
    if (api) return api;
    api = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      const failure = () => {
        clearTimeout(timer);
        script.remove();
        delete window.onYouTubeIframeAPIReady;
        reject(new Error('Could not load the YouTube player. Check your connection and try again.'));
      };
      const timer = setTimeout(failure, 10000);
      window.onYouTubeIframeAPIReady = () => {
        clearTimeout(timer);
        delete window.onYouTubeIframeAPIReady;
        resolve();
      };
      script.addEventListener('error', failure);
      document.head.append(script);
    }).catch(error => {
      api = undefined;
      throw error;
    });
    return api;
  }

  get('show-sampler').addEventListener('click', () => showPreview(false));
  get('show-preview').addEventListener('click', () => showPreview(true));
  get('preview-form').addEventListener('submit', async event => {
    event.preventDefault();
    const value = get('youtube-url').value.trim();
    const reel = instagramUrl(value);
    const id = videoId(value);
    if (!reel && !id) {
      previewStatus.textContent = 'Enter a YouTube link or video ID, or an Instagram Reel link.';
      return;
    }
    if (reel) {
      player?.destroy();
      player = undefined;
      instagramReel = reel;
      previewId = `instagram-${new URL(reel).pathname.split('/')[2]}`;
      recordButton.disabled = false;
      playerContainer.hidden = false;
      playerContainer.classList.add('instagram-player');
      externalLink.href = reel;
      externalLink.hidden = false;
      previewStatus.textContent = 'If the Reel is unavailable here, open it on Instagram.';
      renderInstagram();
      return;
    }
    const button = event.currentTarget.querySelector('button');
    button.disabled = true;
    previewStatus.textContent = 'Loading YouTube player…';
    try {
      await loadPlayerApi();
      player?.destroy();
      instagramReel = undefined;
      externalLink.hidden = true;
      recordButton.disabled = true;
      playerContainer.classList.remove('instagram-player');
      playerContainer.hidden = false;
      const mount = document.createElement('div');
      playerContainer.replaceChildren(mount);
      player = new window.YT.Player(mount, {
        videoId: id,
        playerVars: { origin: location.origin, playsinline: 1 },
        events: {
          onReady: () => {
            previewId = id;
            if (!recording) recordButton.disabled = false;
            previewStatus.textContent = '';
          },
          onError: () => {
            recordButton.disabled = true;
            previewStatus.textContent = 'This video could not be played here. Try another YouTube link.';
          },
        },
      });
    } catch (error) {
      previewStatus.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });

  function finishRecording() {
    if (recording?.recorder.state === 'recording') recording.recorder.stop();
  }

  stopButton.addEventListener('click', finishRecording);
  recordButton.addEventListener('click', async () => {
    if (!navigator.mediaDevices?.getDisplayMedia || !window.MediaRecorder || !window.CropTarget?.fromElement) {
      recordStatus.textContent = 'Player-area recording requires a browser with Region Capture. Try desktop Chrome or Edge.';
      return;
    }
    recordButton.disabled = true;
    get('preview-form').querySelector('button').disabled = true;
    get('show-sampler').disabled = true;
    recordStatus.textContent = 'Choose this tab and enable tab audio.';
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true, audio: true, preferCurrentTab: true, surfaceSwitching: 'exclude',
      });
      const [videoTrack] = stream.getVideoTracks();
      if (!stream.getAudioTracks().length) throw new Error('No audio was shared. Select this tab and enable tab audio.');
      try {
        const target = await window.CropTarget.fromElement(playerContainer);
        await videoTrack.cropTo(target);
        if (videoTrack.readyState !== 'live') throw new Error('Tab sharing ended.');
      } catch {
        throw new Error('Could not crop to the video player. Start recording again and select this sampler tab.');
      }
      const mimeType = ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
        .find(type => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error('This browser cannot record in a supported format.');
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2500000 });
      const chunks = [];
      let size = 0;
      let failed = false;
      const clipName = `preview-${previewId}-${Date.now()}.mp4`;
      const restore = () => {
        stream.getTracks().forEach(track => track.stop());
        recording = undefined;
        recordButton.disabled = false;
        stopButton.disabled = true;
        get('preview-form').querySelector('button').disabled = false;
        get('show-sampler').disabled = false;
      };
      recorder.addEventListener('dataavailable', ({ data }) => {
        if (data.size) chunks.push(data);
        size += data.size;
        if (size >= 190 * 1024 * 1024) finishRecording();
      });
      recorder.addEventListener('error', () => {
        failed = true;
        recordStatus.textContent = 'The browser could not complete the recording.';
      });
      recorder.addEventListener('stop', async () => {
        document.documentElement.classList.remove('recording-preview');
        stream.getTracks().forEach(track => track.stop());
        stopButton.disabled = true;
        try {
          if (!failed && chunks.length) {
            recordStatus.textContent = 'Saving recording as MP4…';
            const type = mimeType.split(';')[0];
            recordStatus.textContent = await addClip(new Blob(chunks, { type }), clipName, type);
          } else if (!failed) {
            recordStatus.textContent = 'The recording was empty. Try recording a longer section.';
          }
        } catch (error) {
          recordStatus.textContent = error.message;
        } finally {
          restore();
        }
      });
      stream.getTracks().forEach(track => track.addEventListener('ended', finishRecording));
      recorder.start(1000);
      document.documentElement.classList.add('recording-preview');
      recording = { recorder };
      stopButton.disabled = false;
      recordStatus.textContent = 'Recording the video player area. Play the section you want to sample.';
    } catch (error) {
      stream?.getTracks().forEach(track => track.stop());
      recordButton.disabled = false;
      get('preview-form').querySelector('button').disabled = false;
      get('show-sampler').disabled = false;
      recordStatus.textContent = error.name === 'NotAllowedError' ? 'Recording was canceled.' : error.message;
    }
  });

  get('import-form').addEventListener('submit', async event => {
    event.preventDefault();
    const input = get('clip-file');
    const file = input.files[0];
    if (!file) return;
    const status = get('import-status');
    const button = event.currentTarget.querySelector('button');
    button.disabled = true;
    status.textContent = 'Importing clip…';
    try {
      status.textContent = await addClip(file, file.name, 'video/mp4');
      input.value = '';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
})();
