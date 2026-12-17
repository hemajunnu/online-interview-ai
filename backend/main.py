
(function () {
    if (window.__interviewSpeechInitialized) return;
    window.__interviewSpeechInitialized = true;

    console.log("Automatic Multilingual Speech Transcription Loaded");

    const startBtn = document.getElementById("startRecordingBtn");
    const stopBtn = document.getElementById("stopRecordingBtn");
    const statusText = document.getElementById("recordingStatus");
    const transcriptText = document.getElementById("transcriptText");

    const localVideo = document.getElementById("localVideo");
    const remoteVideo = document.getElementById("remoteVideo");

    if (!statusText || !transcriptText || !localVideo || !remoteVideo) {
        console.error("Speech module: Required HTML elements missing.");
        return;
    }

    if (startBtn) startBtn.hidden = true;
    if (stopBtn) stopBtn.hidden = true;

    const params = new URLSearchParams(window.location.search);
    const role = params.get("role") || "interviewer";
    const otherRole = role === "interviewer" ? "candidate" : "interviewer";

    const backendURL = "https://online-interview-ai.onrender.com";
    const LANGUAGE = "auto";
    const CHUNK_DURATION = 8000;
    const TRANSCRIPTION_TIMEOUT = 300000;

    let isRunning = false;
    let streams = {};
    let recorders = {};
    let timers = {};
    let uploadQueues = {};
    let processing = {};

    function displayTranscript(speaker, text, language, probability) {
        if (!text || !text.trim()) return;

        if (
            transcriptText.textContent.trim() === "Transcript will appear here." ||
            transcriptText.textContent.trim() === "Waiting for interview audio..."
        ) {
            transcriptText.textContent = "";
        }

        const line = document.createElement("p");
        line.style.padding = "8px";
        line.style.margin = "5px 0";
        line.style.borderRadius = "6px";
        line.style.background = "#f1f3f8";

        const speakerLabel = document.createElement("strong");
        speakerLabel.textContent =
            speaker.charAt(0).toUpperCase() + speaker.slice(1) + ": ";

        const transcript = document.createElement("span");
        transcript.textContent = text.trim();

        const languageLabel = document.createElement("small");

        const confidence = typeof probability === "number"
            ? `, ${(probability * 100).toFixed(1)}%`
            : "";

        languageLabel.textContent = ` (${language}${confidence})`;
        languageLabel.style.color = "#777";

        line.appendChild(speakerLabel);
        line.appendChild(transcript);
        line.appendChild(languageLabel);

        transcriptText.appendChild(line);
    }

    async function uploadChunk(blob, speaker) {
        if (!blob || blob.size === 0) return;

        const formData = new FormData();

        formData.append("audio", blob, "speech-chunk.webm");
        formData.append("language", LANGUAGE);

        const controller = new AbortController();

        const timeout = setTimeout(function () {
            controller.abort();
        }, TRANSCRIPTION_TIMEOUT);

        try {
            statusText.textContent =
                "Processing " + speaker + " audio... Please wait.";

            const response = await fetch(`${backendURL}/transcribe`, {
                method: "POST",
                body: formData,
                signal: controller.signal
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.detail || "Transcription failed"
                );
            }

            if (result.transcript && result.transcript.trim()) {
                displayTranscript(
                    speaker,
                    result.transcript,
                    result.language || "unknown",
                    result.language_probability
                );
            }

            console.log(
                speaker,
                "transcription:",
                result.transcript,
                "language:",
                result.language
            );

            statusText.textContent =
                "Automatic transcription active. Transcription received.";

        } catch (error) {
            console.error(speaker, "transcription error:", error);

            if (error.name === "AbortError") {
                statusText.textContent =
                    "Transcription timeout: Backend took more than 5 minutes.";
            } else {
                statusText.textContent =
                    "Transcription error: " + error.message;
            }

        } finally {
            clearTimeout(timeout);
        }
    }

    async function processQueue(key) {
        if (processing[key]) return;

        processing[key] = true;

        try {
            while (
                uploadQueues[key] &&
                uploadQueues[key].length > 0
            ) {
                const item = uploadQueues[key].shift();

                await uploadChunk(item.blob, item.speaker);
            }
        } finally {
            processing[key] = false;

            if (
                uploadQueues[key] &&
                uploadQueues[key].length > 0
            ) {
                processQueue(key);
            }
        }
    }

    function recordChunk(key) {
        if (!isRunning || !streams[key]) return;

        const audioTracks = streams[key]
            .getAudioTracks()
            .filter(track => track.readyState === "live");

        if (!audioTracks.length) {
            console.warn("No active audio tracks:", key);
            return;
        }

        const audioStream = new MediaStream(audioTracks);

        const options = {};

        if (
            MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ) {
            options.mimeType = "audio/webm;codecs=opus";
        }

        let recorder;

        try {
            recorder = new MediaRecorder(audioStream, options);
        } catch (error) {
            console.error("MediaRecorder error:", error);
            statusText.textContent =
                "Recording error: " + error.message;
            return;
        }

        recorders[key] = recorder;

        recorder.ondataavailable = function (event) {
            if (event.data && event.data.size > 0) {
                uploadQueues[key].push({
                    blob: event.data,
                    speaker: key
                });

                processQueue(key);
            }
        };

        recorder.onerror = function (event) {
            console.error("Recording error:", event.error);
        };

        recorder.onstop = function () {
            if (isRunning && streams[key]) {
                recordChunk(key);
            }
        };

        recorder.start();

        timers[key] = setTimeout(function () {
            if (recorder.state === "recording") {
                recorder.stop();
            }
        }, CHUNK_DURATION);
    }

    function startSpeaker(stream, speaker) {
        if (!stream || !isRunning) return;

        const tracks = stream.getAudioTracks()
            .filter(track => track.readyState === "live");

        if (!tracks.length) return;

        if (
            streams[speaker] === stream &&
            recorders[speaker] &&
            recorders[speaker].state === "recording"
        ) {
            return;
        }

        if (
            recorders[speaker] &&
            recorders[speaker].state === "recording"
        ) {
            recorders[speaker].stop();
        }

        streams[speaker] = stream;

        if (!uploadQueues[speaker]) {
            uploadQueues[speaker] = [];
        }

        if (!processing[speaker]) {
            processing[speaker] = false;
        }

        console.log(
            "Starting automatic audio capture:",
            speaker
        );

        recordChunk(speaker);
    }

    function checkStreams() {
        if (!isRunning) return;

        const localStream = localVideo.srcObject;
        const remoteStream = remoteVideo.srcObject;

        if (localStream) {
            startSpeaker(localStream, role);
        }

        if (remoteStream) {
            startSpeaker(remoteStream, otherRole);
        }
    }

    function startLiveTranscription() {
        if (isRunning) return;

        isRunning = true;

        streams = {};
        recorders = {};
        timers = {};
        uploadQueues = {};
        processing = {};

        uploadQueues[role] = [];
        uploadQueues[otherRole] = [];

        statusText.textContent =
            "Automatic transcription active. Waiting for participants...";

        transcriptText.textContent =
            "Waiting for interview audio...";

        checkStreams();

        window.__speechStreamTimer = setInterval(
            checkStreams,
            1000
        );
    }

    function stopLiveTranscription() {
        if (!isRunning) return;

        isRunning = false;

        clearInterval(window.__speechStreamTimer);

        Object.values(timers).forEach(timer => {
            clearTimeout(timer);
        });

        Object.values(recorders).forEach(recorder => {
            if (
                recorder &&
                recorder.state === "recording"
            ) {
                recorder.stop();
            }
        });

        Object.keys(streams).forEach(key => {
            streams[key] = null;
        });

        statusText.textContent =
            "Speech transcription stopped.";

        console.log("Automatic transcription stopped.");
    }

    statusText.textContent =
        "Waiting for camera and microphone permission...";

    const streamCheckTimer = setInterval(function () {
        if (localVideo.srcObject) {
            clearInterval(streamCheckTimer);
            startLiveTranscription();
        }
    }, 500);

    window.addEventListener("beforeunload", function () {
        clearInterval(streamCheckTimer);
        stopLiveTranscription();
    });

})();
