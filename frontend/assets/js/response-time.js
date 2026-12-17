
(function () {
    console.log("Automatic Response Time Module Loaded!");

    const statusText = document.getElementById("responseStatus");
    const resultText = document.getElementById("responseResult");

    const startButton = document.getElementById("startResponseTimer");
    const resetButton = document.getElementById("resetResponseTimer");

    const localVideo = document.getElementById("localVideo");
    const remoteVideo = document.getElementById("remoteVideo");

    if (!statusText || !resultText || !localVideo || !remoteVideo) {
        console.error("Response time HTML elements are missing.");
        return;
    }

    const params = new URLSearchParams(window.location.search);
    const role = params.get("role") || "interviewer";

    // Hide manual buttons on both tabs
    if (startButton) startButton.hidden = true;
    if (resetButton) resetButton.hidden = true;

    // Candidate tab does not calculate response time
    if (role !== "interviewer") {
        statusText.textContent =
            "Automatic response time analysis runs on interviewer screen.";

        resultText.textContent =
            "Waiting for interview...";
        return;
    }

    const SPEECH_THRESHOLD = 0.025;
    const REQUIRED_FRAMES = 3;
    const SILENCE_DURATION = 1000;

    let audioContext = null;
    let interviewerAnalyser = null;
    let candidateAnalyser = null;

    let interviewerSource = null;
    let candidateSource = null;

    let monitoringTimer = null;
    let streamCheckTimer = null;

    let activeLocalStream = null;
    let activeRemoteStream = null;

    let state = "waiting_question";

    let interviewerSpeechFrames = 0;
    let candidateSpeechFrames = 0;

    let lastInterviewerSpeechAt = 0;
    let questionEndTime = 0;

    let isSettingUp = false;

    function getRMS(analyser) {
        if (!analyser) return 0;

        const samples = new Uint8Array(analyser.fftSize);

        analyser.getByteTimeDomainData(samples);

        let sum = 0;

        for (let i = 0; i < samples.length; i++) {
            const value = (samples[i] - 128) / 128;
            sum += value * value;
        }

        return Math.sqrt(sum / samples.length);
    }

    function getAudioStream(videoElement) {
        const stream = videoElement.srcObject;

        if (!stream) return null;

        const tracks = stream.getAudioTracks().filter(track =>
            track.enabled && track.readyState === "live"
        );

        if (!tracks.length) return null;

        return new MediaStream(tracks);
    }

    async function setupAudioMonitoring() {
        if (isSettingUp || audioContext) return;

        isSettingUp = true;

        try {
            const localStream = getAudioStream(localVideo);
            const remoteStream = getAudioStream(remoteVideo);

            if (!localStream || !remoteStream) {
                statusText.textContent =
                    "Waiting for both participants and microphones...";

                isSettingUp = false;
                return;
            }

            audioContext = new AudioContext();
            await audioContext.resume();

            interviewerAnalyser = audioContext.createAnalyser();
            candidateAnalyser = audioContext.createAnalyser();

            interviewerAnalyser.fftSize = 2048;
            candidateAnalyser.fftSize = 2048;

            interviewerSource =
                audioContext.createMediaStreamSource(localStream);

            candidateSource =
                audioContext.createMediaStreamSource(remoteStream);

            interviewerSource.connect(interviewerAnalyser);
            candidateSource.connect(candidateAnalyser);

            activeLocalStream = localVideo.srcObject;
            activeRemoteStream = remoteVideo.srcObject;

            statusText.textContent =
                "Automatic response time analysis is active.";

            resultText.textContent =
                "Waiting for interviewer question...";

            monitoringTimer = setInterval(analyseAudio, 50);

        } catch (error) {
            console.error("Audio setup error:", error);

            statusText.textContent =
                "Audio setup error: " + error.message;

            if (audioContext) {
                await audioContext.close().catch(() => {});
            }

            audioContext = null;
            interviewerAnalyser = null;
            candidateAnalyser = null;

        } finally {
            isSettingUp = false;
        }
    }

    function analyseAudio() {
        if (!interviewerAnalyser || !candidateAnalyser) return;

        const now = performance.now();

        const interviewerRMS = getRMS(interviewerAnalyser);
        const candidateRMS = getRMS(candidateAnalyser);

        const interviewerSpeaking =
            interviewerRMS > SPEECH_THRESHOLD;

        const candidateSpeaking =
            candidateRMS > SPEECH_THRESHOLD;

        // STEP 1: Detect interviewer question
        if (state === "waiting_question") {

            if (interviewerSpeaking) {
                interviewerSpeechFrames++;
            } else {
                interviewerSpeechFrames = 0;
            }

            if (interviewerSpeechFrames >= REQUIRED_FRAMES) {
                state = "interviewer_speaking";

                lastInterviewerSpeechAt = now;
                interviewerSpeechFrames = 0;

                statusText.textContent =
                    "Interviewer is speaking. Detecting question end...";
            }
        }

        // STEP 2: Detect end of interviewer speech
        else if (state === "interviewer_speaking") {

            if (interviewerSpeaking) {
                lastInterviewerSpeechAt = now;
            }

            const silenceDuration =
                now - lastInterviewerSpeechAt;

            if (silenceDuration >= SILENCE_DURATION) {

                questionEndTime = lastInterviewerSpeechAt;

                candidateSpeechFrames = 0;

                state = "waiting_candidate";

                statusText.textContent =
                    "Question ended. Waiting for candidate response...";

                resultText.textContent =
                    "Measuring candidate response time...";
            }
        }

        // STEP 3: Detect candidate response
        else if (state === "waiting_candidate") {

            // Interviewer speaks again before candidate answers
            if (interviewerSpeaking) {

                state = "interviewer_speaking";

                lastInterviewerSpeechAt = now;
                candidateSpeechFrames = 0;

                statusText.textContent =
                    "Interviewer resumed speaking. Waiting for question end...";

                return;
            }

            if (candidateSpeaking) {
                candidateSpeechFrames++;
            } else {
                candidateSpeechFrames = 0;
            }

            if (candidateSpeechFrames >= REQUIRED_FRAMES) {

                const responseSeconds =
                    (now - questionEndTime) / 1000;

                showResult(responseSeconds);
            }
        }

        // STEP 4: Wait for next question
        else if (state === "waiting_next_question") {

            if (interviewerSpeaking) {
                interviewerSpeechFrames++;
            } else {
                interviewerSpeechFrames = 0;
            }

            if (interviewerSpeechFrames >= REQUIRED_FRAMES) {

                state = "interviewer_speaking";

                lastInterviewerSpeechAt = now;
                interviewerSpeechFrames = 0;

                statusText.textContent =
                    "Next question detected...";
            }
        }
    }

    function showResult(seconds) {
        const formattedTime = seconds.toFixed(2);

        resultText.textContent =
            "Candidate Response Time: " +
            formattedTime +
            " seconds";

        statusText.textContent =
            "Candidate response detected. Waiting for next question...";

        console.log(
            "Candidate Response Time:",
            formattedTime,
            "seconds"
        );

        state = "waiting_next_question";

        interviewerSpeechFrames = 0;
        candidateSpeechFrames = 0;
    }

    function checkStreams() {
        if (audioContext) return;

        const localStream = localVideo.srcObject;
        const remoteStream = remoteVideo.srcObject;

        if (localStream && remoteStream) {
            setupAudioMonitoring();
        }
    }

    // Automatically wait for both participants
    statusText.textContent =
        "Waiting for interviewer and candidate to connect...";

    streamCheckTimer = setInterval(checkStreams, 1000);

    checkStreams();

    // Cleanup when page closes
    window.addEventListener("beforeunload", function () {

        if (streamCheckTimer) {
            clearInterval(streamCheckTimer);
        }

        if (monitoringTimer) {
            clearInterval(monitoringTimer);
        }

        if (interviewerSource) {
            interviewerSource.disconnect();
        }

        if (candidateSource) {
            candidateSource.disconnect();
        }

        if (audioContext) {
            audioContext.close();
        }
    });

})();
