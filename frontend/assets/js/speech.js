
(function () {
    if (window.__interviewSpeechInitialized) return;
    window.__interviewSpeechInitialized = true;

    console.log("Automatic Multilingual Speech Transcription Loaded");

    const statusText = document.getElementById("recordingStatus");
    const transcriptText = document.getElementById("transcriptText");

    const localVideo = document.getElementById("localVideo");
    const remoteVideo = document.getElementById("remoteVideo");

    if (!statusText || !transcriptText || !localVideo || !remoteVideo) {
        console.error("Speech module: Required HTML elements missing.");
        return;
    }

    const params = new URLSearchParams(window.location.search);
    const role = params.get("role") || "interviewer";

    // Candidate ki transcription display cheyyakudadhu.
    if (role !== "interviewer") {
        statusText.textContent =
            "Live transcription is available to the interviewer only.";

        transcriptText.textContent =
            "Transcription is visible to the interviewer only.";

        console.log("Candidate page: transcription disabled.");
        return;
    }

    const backendURL = "https://online-interview-ai.onrender.com";

    const LANGUAGE = "auto";
    const CHUNK_DURATION = 8000;

    let isRunning = false;

    const streams = {
        interviewer: null,
        candidate: null
    };

    const recorders = {
        interviewer: null,
        candidate: null
    };

    const timers = {
        interviewer: null,
        candidate: null
    };

    const uploadQueues = {
        interviewer: [],
        candidate: []
    };

    const processing = {
        interviewer: false,
        candidate: false
    };

    function displayTranscript(speaker, text, language, probability) {
        if (!text || !text.trim()) return;

        if (
            transcriptText.textContent.trim() ===
                "Transcript will appear here." ||
            transcriptText.textContent.trim() ===
                "Waiting for interview audio..." ||
            transcriptText.textContent.trim() ===
                "Transcription is visible to the interviewer only."
        ) {
            transcriptText.textContent = "";
        }

        const line = document.createElement("p");
        line.style.padding = "10px";
        line.style.margin = "7px 0";
        line.style.borderRadius = "7px";
        line.style.background =
            speaker === "interviewer" ? "#e8f1ff" : "#eaf7ed";

        const speakerLabel = document.createElement("strong");

        speakerLabel.textContent =
            (speaker === "interviewer" ? "Interviewer: " : "Candidate: ");

        const transcript = document.createElement("span");
        transcript.textContent = text.trim();

        const languageLabel = document.createElement("small");

        const confidence =
            typeof probability === "number"
                ? ` | Confidence: ${(probability * 100).toFixed(1)}%`
                : "";

        languageLabel.textContent =
            ` (${language || "unknown"}${confidence})`;

        languageLabel.style.color = "#666";

        line.appendChild(speakerLabel);
        line.appendChild(transcript);
        line.appendChild(languageLabel);

        transcriptText.appendChild(line);

        // Latest transcript automatic ga visible avvali.
        line.scrollIntoView({
            behavior: "smooth",
            block: "nearest"
        });
    }

    async function uploadChunk(blob, speaker) {
        if (!blob || blob.size === 0) return;

        const formData = new FormData();

        formData.append("audio", blob, "speech-chunk.webm");
        formData.append("language", LANGUAGE);

        const controller = new AbortController();

        const timeout = setTimeout(function () {
            controller.abort();
        }, 120000);

        try {
            console.log(
                `${speaker} audio upload: ${blob.size} bytes`
            );

            const response = await fetch(
                `${backendURL}/transcribe`,
                {
                    method: "POST",
                    body: formData,
                    signal: controller.signal
                }
            );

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

                console.log(
                    `${speaker} transcript:`,
                    result.transcript
                );
            } else {
                console.log(
                    `${speaker}: No speech detected in this audio chunk.`
                );
            }

        } catch (error) {
            console.error(
                `${speaker} transcription error:`,
                error
            );

            statusText.textContent =
                "Transcription connection error: " + error.message;

        } finally {
            clearTimeout(timeout);
        }
    }

    async function processQueue(speaker) {
        if (processing[speaker]) return;

        processing[speaker] = true;

        try {
            while (uploadQueues[speaker].length > 0) {
                const item = uploadQueues[speaker].shift();

                await uploadChunk(item.blob, speaker);
            }
        } catch (error) {
            console.error(`${speaker} queue error:`, error);
        } finally {
            processing[speaker] = false;

            if (uploadQueues[speaker].length > 0) {
                processQueue(speaker);
            }
        }
    }

    function recordChunk(speaker) {
        if (!isRunning || !streams[speaker]) return;

        const existingRecorder = recorders[speaker];

        if (
            existingRecorder &&
            existingRecorder.state !== "inactive"
        ) {
            return;
        }

        const audioTracks = streams[speaker]
            .getAudioTracks()
            .filter(track => track.readyState === "live");

        if (!audioTracks.length) {
            console.warn(`No active audio track: ${speaker}`);
            return;
        }

        const audioStream = new MediaStream(audioTracks);

        const options = {};

        if (
            MediaRecorder.isTypeSupported(
                "audio/webm;codecs=opus"
            )
        ) {
            options.mimeType = "audio/webm;codecs=opus";
        }

        let recorder;

        try {
            recorder = new MediaRecorder(audioStream, options);
        } catch (error) {
            console.error(`${speaker} MediaRecorder error:`, error);
            return;
        }

        recorders[speaker] = recorder;

        recorder.ondataavailable = function (event) {
            if (event.data && event.data.size > 0) {
                uploadQueues[speaker].push({
                    blob: event.data
                });

                processQueue(speaker);
            }
        };

        recorder.onerror = function (event) {
            console.error(
                `${speaker} recording error:`,
                event.error
            );
        };

        recorder.onstop = function () {
            if (timers[speaker]) {
                clearTimeout(timers[speaker]);
                timers[speaker] = null;
            }

            if (recorders[speaker] === recorder) {
                recorders[speaker] = null;
            }

            // Interview nadustunnappudu next chunk start cheyyali.
            if (isRunning && streams[speaker]) {
                recordChunk(speaker);
            }
        };

        try {
            recorder.start();

            console.log(
                `Started ${speaker} audio recording.`
            );

            timers[speaker] = setTimeout(function () {
                if (recorder.state === "recording") {
                    recorder.stop();
                }
            }, CHUNK_DURATION);

        } catch (error) {
            console.error(
                `${speaker} recorder start failed:`,
                error
            );

            recorders[speaker] = null;
        }
    }

    function startSpeaker(stream, speaker) {
        if (!stream || !isRunning) return;

        const audioTracks = stream
            .getAudioTracks()
            .filter(track => track.readyState === "live");

        if (!audioTracks.length) return;

        // Same stream already recording ayithe malli start cheyyaku.
        if (
            streams[speaker] === stream &&
            recorders[speaker] &&
            recorders[speaker].state === "recording"
        ) {
            return;
        }

        const oldRecorder = recorders[speaker];

        streams[speaker] = stream;

        console.log(
            `Audio stream connected for: ${speaker}`
        );

        // Old recorder unte stop chesi onstop lo new stream start avutundi.
        if (
            oldRecorder &&
            oldRecorder.state === "recording"
        ) {
            oldRecorder.stop();
            return;
        }

        recordChunk(speaker);
    }

    function checkStreams() {
        if (!isRunning) return;

        const localStream = localVideo.srcObject;
        const remoteStream = remoteVideo.srcObject;

        if (localStream instanceof MediaStream) {
            startSpeaker(localStream, "interviewer");
        }

        if (remoteStream instanceof MediaStream) {
            startSpeaker(remoteStream, "candidate");
        }
    }

    function startLiveTranscription() {
        if (isRunning) return;

        isRunning = true;

        statusText.textContent =
            "Live transcription active. Listening to interviewer and candidate...";

        transcriptText.textContent =
            "Waiting for interview audio...";

        console.log("Interviewer-only live transcription started.");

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

        Object.keys(timers).forEach(function (speaker) {
            if (timers[speaker]) {
                clearTimeout(timers[speaker]);
                timers[speaker] = null;
            }
        });

        Object.keys(recorders).forEach(function (speaker) {
            const recorder = recorders[speaker];

            if (recorder && recorder.state === "recording") {
                recorder.stop();
            }
        });

        statusText.textContent =
            "Live transcription stopped.";

        console.log("Live transcription stopped.");
    }

    statusText.textContent =
        "Waiting for camera and microphone...";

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
