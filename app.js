document.addEventListener('DOMContentLoaded', () => {
    const isFileProtocol = window.location.protocol === 'file:';
    const modeIndicator = document.getElementById('mode-indicator');
    
    if (isFileProtocol) {
        modeIndicator.innerText = 'Running mode: Local file:// protocol (Using localStorage for dataset persistence)';
        modeIndicator.style.color = '#fbbf24';
    } else {
        modeIndicator.innerText = 'Running mode: HTTP Server (API & localStorage dual sync)';
        modeIndicator.style.color = '#38bdf8';
    }

    const videoFileInput = document.getElementById('video-file-input');
    const videoCaptionInput = document.getElementById('video-caption-input');
    const processUploadBtn = document.getElementById('process-upload-btn');
    const uploadStatus = document.getElementById('upload-status');
    const datasetList = document.getElementById('dataset-list');

    const promptInput = document.getElementById('prompt-input');
    const seedSlider = document.getElementById('seed-slider');
    const seedVal = document.getElementById('seed-val');
    const generateBtn = document.getElementById('generate-btn');
    const genStatus = document.getElementById('gen-status');

    const outputCanvas = document.getElementById('output-canvas');
    const outputCtx = outputCanvas.getContext('2d');
    const playOutputBtn = document.getElementById('play-output-btn');

    const hiddenVideo = document.getElementById('hidden-video');
    const hiddenCanvas = document.getElementById('hidden-canvas');
    const hiddenCtx = hiddenCanvas.getContext('2d');

    let localDataset = [];
    let synthesizedFrames = [];
    let isPlaying = false;

    seedSlider.addEventListener('input', () => {
        seedVal.innerText = seedSlider.value;
    });

    async function fetchDataset() {
        if (isFileProtocol) {
            try {
                const stored = localStorage.getItem('pixel_video_dataset');
                localDataset = stored ? JSON.parse(stored) : [];
                renderDatasetUI();
            } catch (e) {
                console.error('Failed to load from localStorage', e);
                localDataset = [];
                renderDatasetUI();
            }
        } else {
            try {
                const res = await fetch('/api/dataset');
                localDataset = await res.json();
                renderDatasetUI();
            } catch (e) {
                console.error('Failed to fetch from server API, falling back to localStorage', e);
                const stored = localStorage.getItem('pixel_video_dataset');
                localDataset = stored ? JSON.parse(stored) : [];
                renderDatasetUI();
            }
        }
    }

    function saveDatasetToStorage() {
        if (isFileProtocol) {
            localStorage.setItem('pixel_video_dataset', JSON.stringify(localDataset));
        }
    }

    function renderDatasetUI() {
        datasetList.innerHTML = '';
        if (localDataset.length === 0) {
            datasetList.innerHTML = '<div style="color:#64748b;font-size:12px;text-align:center;">Dataset is empty</div>';
            return;
        }
        localDataset.forEach(item => {
            const div = document.createElement('div');
            div.className = 'dataset-item';
            div.innerHTML = `<span>Tag: <b>${item.caption}</b> (${item.frames.length} frames)</span> <button onclick="window.deleteDatasetItem(${item.id})">Delete</button>`;
            datasetList.appendChild(div);
        });
    }

    window.deleteDatasetItem = async (id) => {
        if (isFileProtocol) {
            localDataset = localDataset.filter(item => item.id !== id);
            saveDatasetToStorage();
            renderDatasetUI();
        } else {
            try {
                const res = await fetch(`/api/dataset/${id}`, { method: 'DELETE' });
                const data = await res.json();
                localDataset = data.dataset;
                renderDatasetUI();
            } catch (e) {
                localDataset = localDataset.filter(item => item.id !== id);
                renderDatasetUI();
            }
        }
    };

    processUploadBtn.addEventListener('click', async () => {
        const files = videoFileInput.files;
        const caption = videoCaptionInput.value.trim();

        if (files.length === 0 || !caption) {
            uploadStatus.innerText = 'Error: Please select at least one MP4/WebM file and enter a caption.';
            return;
        }

        uploadStatus.innerText = `Processing ${files.length} video(s)...`;

        for (let file of files) {
            try {
                const frames = await extractFramesFromVideo(file);
                const newItem = { id: Date.now() + Math.random(), caption: caption.toLowerCase().trim(), frames };
                
                if (isFileProtocol) {
                    localDataset.push(newItem);
                    saveDatasetToStorage();
                } else {
                    await fetch('/api/dataset', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ caption: newItem.caption, frames: newItem.frames })
                    });
                }
            } catch (err) {
                console.error(err);
            }
        }

        videoFileInput.value = '';
        videoCaptionInput.value = '';
        uploadStatus.innerText = 'Successfully added video(s) to dataset!';
        fetchDataset();
    });

    function extractFramesFromVideo(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            hiddenVideo.src = url;
            hiddenVideo.muted = true;
            hiddenVideo.load();

            hiddenVideo.onloadedmetadata = async () => {
                const fps = 10;
                const targetDuration = Math.min(hiddenVideo.duration, 5);
                const totalFrames = Math.floor(targetDuration * fps);
                const extractedFrames = [];

                for (let i = 0; i < totalFrames; i++) {
                    hiddenVideo.currentTime = (i / fps);
                    await new Promise(r => { hiddenVideo.onseeked = r; });

                    hiddenCtx.drawImage(hiddenVideo, 0, 0, hiddenCanvas.width, hiddenCanvas.height);
                    const imgData = hiddenCtx.getImageData(0, 0, hiddenCanvas.width, hiddenCanvas.height);
                    extractedFrames.push(Array.from(imgData.data));
                }
                URL.revokeObjectURL(url);
                resolve(extractedFrames);
            };

            hiddenVideo.onerror = (err) => reject(err);
        });
    }

    generateBtn.addEventListener('click', () => {
        const prompt = promptInput.value.toLowerCase().trim();
        if (!prompt) {
            genStatus.innerText = 'Please enter a prompt (e.g. traffic)';
            return;
        }

        const matchingClips = localDataset.filter(item => item.caption.includes(prompt) || prompt.includes(item.caption));

        if (matchingClips.length === 0) {
            genStatus.innerText = `No dataset clips found matching "${prompt}". Add clips first!`;
            return;
        }

        genStatus.innerText = `Synthesizing video using ${matchingClips.length} matching clip(s)...`;

        const seed = parseInt(seedSlider.value);
        const maxFrames = Math.max(...matchingClips.map(c => c.frames.length));
        synthesizedFrames = [];

        for (let f = 0; f < maxFrames; f++) {
            const width = hiddenCanvas.width;
            const height = hiddenCanvas.height;
            const avgPixelData = new Uint8ClampedArray(width * height * 4);

            const availableFrames = matchingClips.map(clip => clip.frames[f % clip.frames.length]);

            for (let p = 0; p < avgPixelData.length; p += 4) {
                let rSum = 0, gSum = 0, bSum = 0, aSum = 0;
                const count = availableFrames.length;

                for (let frameData of availableFrames) {
                    rSum += frameData[p];
                    gSum += frameData[p + 1];
                    bSum += frameData[p + 2];
                    aSum += frameData[p + 3];
                }

                const jitter = (Math.sin(p + seed + f) * 5);
                avgPixelData[p] = Math.min(255, Math.max(0, (rSum / count) + jitter));
                avgPixelData[p + 1] = Math.min(255, Math.max(0, (gSum / count) + jitter));
                avgPixelData[p + 2] = Math.min(255, Math.max(0, (bSum / count) + jitter));
                avgPixelData[p + 3] = 255;
            }

            synthesizedFrames.push(new ImageData(avgPixelData, width, height));
        }

        genStatus.innerText = `Generation complete! Generated ${synthesizedFrames.length} frames.`;
        playOutputBtn.disabled = false;
        document.getElementById('download-output-btn').disabled = false;

        if (synthesizedFrames.length > 0) {
            outputCtx.putImageData(synthesizedFrames[0], 0, 0);
        }
    });

    playOutputBtn.addEventListener('click', () => {
        if (synthesizedFrames.length === 0) return;
        if (isPlaying) return;

        isPlaying = true;
        playOutputBtn.disabled = true;
        let currentFrameIndex = 0;
        const fps = 10;

        const interval = setInterval(() => {
            if (currentFrameIndex >= synthesizedFrames.length) {
                clearInterval(interval);
                isPlaying = false;
                playOutputBtn.disabled = false;
                return;
            }
            outputCtx.putImageData(synthesizedFrames[currentFrameIndex], 0, 0);
            currentFrameIndex++;
        }, 1000 / fps);
    });

    document.getElementById('download-output-btn').disabled = true;
    document.getElementById('download-output-btn').addEventListener('click', () => {
        if (synthesizedFrames.length === 0) return;
        alert(`Ready to export ${synthesizedFrames.length} averaged 300p frames!`);
    });

    fetchDataset();
});
