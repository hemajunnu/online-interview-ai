
(function () {
    console.log("Automatic Audio Pause Analysis Loaded!");

    const statusText = document.getElementById("pauseStatus");
    const resultText = document.getElementById("pauseResult");

    const startBtn = document.getElementById("startPauseAnalysis");
    const stopBtn = document.getElementById("stopPauseAnalysis");

    const remoteVideo = document.getElementById("remoteVideo");

    if (!statusText || !resultText || !remoteVideo) {
        console.error("Audio pause HTML elements are missing.");
        return;
    }

    const params = new URLSearchParams(window.location.search);
    const role = params.get("role") || "interviewer";

    // Candidate pause analysis is displayed on interviewer screen.
    if (role !== "interviewer") {
        statusText.textContent =
            "Candidate audio pause analysis is running on interviewer screen.";
        resultText.textContent = "Waiting for interview...";
        return;
    }

    // Hide manual controls
    if (startBtn) startBtn.hidden = true;
    if (stopBtn) stopBtn.hidden = true;

    const SILENCE_THRESHOLD = 0.025;
    const MIN_PAUSE_DURATION = 0.7;

    let audioContext = null;
    let analyser = null;
    let source = null;
    let animationId = null;
    let streamCheckTimer = null;

    let activeStream = null;
    let speechStarted = false;
    let silenceStartedAt = null;

    let pauseCount = 0;
    let totalPauseDuration = 0;
    let isRunning = false;

    function getRMS() {
        const samples = new Uint8Array(analyser.fftSize);
        analyser.getByteTimeDomainData(samples);

        let sum = 0;

        for (let i = 0; i < samples.length; i++) {
            const value = (samples[i] - 128) / 128;
            sum += value * value;
        }

        return Math.sqrt(sum / samples.length);
    }

    function updateResults() {
        const currentPause = silenceStartedAt !== null
            ? (performance.now() - silenceStartedAt) / 1000
            : 0;

        const displayedCount = pauseCount +
            (currentPause >= MIN_PAUSE_DURATION ? 1 : 0);

        const displayedTotal = totalPauseDuration +
            (currentPause >= MIN_PAUSE_DURATION ? currentPause : 0);

        const average = displayedCount > 0
            ? displayedTotal / displayedCount
            : 0;

        resultText.textContent =
            "Detected Pauses: " + displayedCount +
            " | Total Pause Duration: " + displayedTotal.toFixed(2) +
            " seconds | Average Pause Duration: " +
            average.toFixed(2) + " seconds";
    }

    function monitorAudio() {
        if (!isRunning || !analyser) return;

        const rms = getRMS();
        const now = performance.now();

        if (rms > SILENCE_THRESHOLD) {

            if (!speechStarted) {
                speechStarted = true;
                statusText.textContent =
                    "Candidate speech detected. Analysing pauses...";
            }

            if (silenceStartedAt !== null) {
                const duration =
                    (now - silenceStartedAt) / 1000;

                if (duration >= MIN_PAUSE_DURATION) {
                    pauseCount++;
                    totalPauseDuration += duration;
                }

                silenceStartedAt = null;
            }

        } else if (speechStarted) {

            if (silenceStartedAt === null) {
                silenceStartedAt = now;
            }
        }

        updateResults();

        animationId = requestAnimationFrame(monitorAudio);
    }

    async function startAnalysis(stream) {
        if (isRunning || !stream) return;

        const audioTracks = stream.getAudioTracks()
            .filter(track => track.enabled && track.readyState === "live");

        if (!audioTracks.length) {
            statusText.textContent =
                "Waiting for candidate microphone audio...";
            return;
        }

        try {
            audioContext = new AudioContext();
            await audioContext.resume();

            analyser = audioContext.createAnalyser();
            analyser.fftSize = 2048;

            source = audioContext.createMediaStreamSource(
                new MediaStream(audioTracks)
            );

            source.connect(analyser);

            activeStream = stream;
            isRunning = true;

            statusText.textContent =
                "Automatic candidate audio pause analysis is active.";

            resultText.textContent =
                "Waiting for candidate speech...";

            monitorAudio();

        } catch (error) {
            console.error("Audio pause setup error:", error);

            statusText.textContent =
                "Audio analysis error: " + error.message;
        }
    }

    function checkRemoteStream() {
        const stream = remoteVideo.srcObject;

        if (!stream) {
            statusText.textContent =
                "Waiting for candidate to join...";
            return;
        }

        if (stream !== activeStream && !isRunning) {
            startAnalysis(stream);
        }
    }

    streamCheckTimer = setInterval(checkRemoteStream, 1000);

    checkRemoteStream();

    window.addEventListener("beforeunload", function () {
        isRunning = false;

        if (animationId !== null) {
            cancelAnimationFrame(animationId);
        }

        if (streamCheckTimer !== null) {
            clearInterval(streamCheckTimer);
        }

        if (source) source.disconnect();

        if (audioContext) audioContext.close();
    });

})();
