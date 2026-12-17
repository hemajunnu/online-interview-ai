
// ========================================
// INTERVIEWAI - WEBRTC VIDEO CALL
// Automatic interview lifecycle events
// ========================================

(function () {
    const localVideo = document.getElementById("localVideo");
    const remoteVideo = document.getElementById("remoteVideo");

    const cameraBtn = document.getElementById("cameraBtn");
    const micBtn = document.getElementById("micBtn");
    const endCallBtn = document.getElementById("endCallBtn");

    const localStatus = document.getElementById("localStatus");
    const remoteStatus = document.getElementById("remoteStatus");
    const callMessage = document.getElementById("callMessage");

    if (!localVideo || !remoteVideo || !cameraBtn ||
        !micBtn || !endCallBtn || !callMessage) {
        console.error("Live interview HTML elements are missing.");
        return;
    }

    // ========================================
    // VARIABLES
    // ========================================

    let localStream = null;
    let peerConnection = null;
    let socket = null;

    let callEnded = false;
    let remoteDescriptionReady = false;
    let pendingCandidates = [];
    let offerSent = false;
    let interviewConnected = false;

    const params = new URLSearchParams(window.location.search);

    const roomId = params.get("room") || "interview-demo";
    const participantRole = params.get("role") || "interviewer";

    const backendHost = window.location.hostname;
    const wsProtocol =
        window.location.protocol === "https:" ? "wss:" : "ws:";

    const signalingURL =
        `${wsProtocol}//${backendHost}:8000/ws/${encodeURIComponent(roomId)}?role=${encodeURIComponent(participantRole)}`;

    const rtcConfiguration = {
        iceServers: [
            {
                urls: "stun:stun.l.google.com:19302"
            }
        ]
    };

    // Send lifecycle events to other JavaScript modules.
    function emitInterviewEvent(eventName, details = {}) {
        window.dispatchEvent(
            new CustomEvent(eventName, {
                detail: {
                    room: roomId,
                    role: participantRole,
                    ...details
                }
            })
        );

        console.log("Interview event:", eventName, details);
    }

    // ========================================
    // 1. START INTERVIEW
    // ========================================

    async function startInterview() {
        if (!["interviewer", "candidate"].includes(participantRole)) {
            callMessage.textContent = "Invalid participant role.";
            return;
        }

        if (!navigator.mediaDevices ||
            !navigator.mediaDevices.getUserMedia) {
            callMessage.textContent =
                "Camera access is not supported in this browser.";
            return;
        }

        callMessage.textContent =
            "Requesting camera and microphone permission...";

        try {
            localStream = await navigator.mediaDevices.getUserMedia({
                video: true,
                audio: true
            });

            if (callEnded) {
                localStream.getTracks().forEach(track => track.stop());
                return;
            }

            localVideo.srcObject = localStream;

            if (localStatus) {
                localStatus.textContent =
                    "Camera and microphone are ON";
            }

            try {
                await localVideo.play();
            } catch (error) {
                console.log("Local video autoplay:", error);
            }

            // Notify monitoring modules that local media is ready.
            emitInterviewEvent("interview:started", {
                localStream: localStream
            });

            callMessage.textContent =
                "Camera ready. Connecting to interview server...";

            connectSignaling();

        } catch (error) {
            console.error("Camera or microphone error:", error);

            if (localStatus) {
                localStatus.textContent =
                    "Camera/microphone unavailable";
            }

            callMessage.textContent =
                "Camera access failed: " + error.message;
        }
    }

    // ========================================
    // 2. CONNECT WEBSOCKET
    // ========================================

    function connectSignaling() {
        if (callEnded) return;

        try {
            socket = new WebSocket(signalingURL);
        } catch (error) {
            console.error("WebSocket creation failed:", error);
            callMessage.textContent =
                "Could not create signaling connection.";
            return;
        }

        socket.onopen = function () {
            console.log("WebSocket connected.");

            callMessage.textContent =
                "Connected to server. Room: " + roomId;
        };

        socket.onmessage = async function (event) {
            try {
                const message = JSON.parse(event.data);

                console.log("Received signaling message:", message);

                switch (message.type) {
                    case "role_assigned":
                        callMessage.textContent =
                            "Joined as " + message.role +
                            " in room " + message.room;
                        break;

                    case "waiting":
                        callMessage.textContent =
                            "Waiting for the other participant...";
                        break;

                    case "room_ready":
                        callMessage.textContent =
                            "Other participant is in the room.";
                        break;

                    case "user_joined":
                        callMessage.textContent =
                            message.role +
                            " joined. Preparing video call...";

                        if (localStream && !offerSent) {
                            await createOffer();
                        }
                        break;

                    case "offer":
                        if (!localStream) {
                            callMessage.textContent =
                                "Camera is not ready. Cannot answer offer.";
                            break;
                        }

                        await receiveOffer(message.offer);
                        break;

                    case "answer":
                        await receiveAnswer(message.answer);
                        break;

                    case "candidate":
                        await receiveCandidate(message.candidate);
                        break;

                    case "user_left":
                        remoteStatus.textContent =
                            "The other participant left the room.";

                        remoteVideo.srcObject = null;

                        remoteDescriptionReady = false;
                        pendingCandidates = [];
                        offerSent = false;
                        interviewConnected = false;

                        if (peerConnection) {
                            peerConnection.close();
                            peerConnection = null;
                        }

                        emitInterviewEvent("interview:participant-left", {
                            role: message.role
                        });

                        callMessage.textContent =
                            "Other participant disconnected.";
                        break;

                    case "room_full":
                        callMessage.textContent =
                            "Interview room is full.";
                        break;

                    default:
                        console.log(
                            "Unknown signaling message:",
                            message.type
                        );
                }

            } catch (error) {
                console.error("Signaling message error:", error);
                callMessage.textContent =
                    "Signaling error: " + error.message;
            }
        };

        socket.onerror = function (error) {
            console.error("WebSocket error:", error);
            callMessage.textContent =
                "Cannot connect to backend. Check server and port 8000.";
        };

        socket.onclose = function (event) {
            console.log(
                "WebSocket closed:",
                event.code,
                event.reason
            );

            if (!callEnded) {
                callMessage.textContent =
                    "Signaling connection closed. Code: " +
                    event.code +
                    (event.reason ? " - " + event.reason : "");
            }
        };
    }

    // ========================================
    // 3. SEND SIGNALING MESSAGE
    // ========================================

    function sendSignal(data) {
        if (socket && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify(data));
            console.log("Signal sent:", data.type);
        } else {
            console.error(
                "Cannot send signal. WebSocket is not open."
            );
        }
    }

    // ========================================
    // 4. CREATE PEER CONNECTION
    // ========================================

    function createPeerConnection() {
        if (peerConnection) {
            return peerConnection;
        }

        if (!localStream) {
            throw new Error(
                "Camera and microphone are not available."
            );
        }

        peerConnection = new RTCPeerConnection(rtcConfiguration);

        localStream.getTracks().forEach(function (track) {
            peerConnection.addTrack(track, localStream);
        });

        peerConnection.ontrack = async function (event) {
            console.log("Remote track received:", event.track.kind);

            if (event.streams && event.streams[0]) {
                remoteVideo.srcObject = event.streams[0];

                emitInterviewEvent("interview:remote-stream", {
                    remoteStream: event.streams[0]
                });
            }

            remoteStatus.textContent =
                "Remote participant connected";

            try {
                await remoteVideo.play();
            } catch (error) {
                console.log("Remote video autoplay blocked:", error);
            }
        };

        peerConnection.onicecandidate = function (event) {
            if (event.candidate) {
                sendSignal({
                    type: "candidate",
                    candidate: event.candidate
                });
            }
        };

        peerConnection.onconnectionstatechange = function () {
            if (!peerConnection) return;

            const state = peerConnection.connectionState;

            console.log("WebRTC connection state:", state);

            if (state === "connected") {
                callMessage.textContent =
                    "Live video call connected successfully!";

                remoteStatus.textContent =
                    "Remote participant connected";

                if (!interviewConnected) {
                    interviewConnected = true;

                    emitInterviewEvent("interview:connected", {
                        localStream: localStream,
                        remoteStream: remoteVideo.srcObject
                    });
                }

            } else if (state === "failed") {
                callMessage.textContent =
                    "Video connection failed. TURN server may be required.";

            } else if (state === "disconnected") {
                callMessage.textContent =
                    "Video connection temporarily disconnected.";

            } else if (state === "connecting") {
                callMessage.textContent =
                    "Establishing video connection...";
            }
        };

        peerConnection.oniceconnectionstatechange = function () {
            if (peerConnection) {
                console.log(
                    "ICE connection state:",
                    peerConnection.iceConnectionState
                );
            }
        };

        return peerConnection;
    }

    // ========================================
    // 5. CREATE OFFER
    // ========================================

    async function createOffer() {
        if (offerSent) {
            console.log("Offer already sent.");
            return;
        }

        const pc = createPeerConnection();

        try {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);

            sendSignal({
                type: "offer",
                offer: pc.localDescription
            });

            offerSent = true;

            callMessage.textContent =
                "Call offer sent. Waiting for candidate response...";

            console.log("Offer successfully created.");

        } catch (error) {
            console.error("Create offer error:", error);

            callMessage.textContent =
                "Could not create call offer: " + error.message;
        }
    }

    // ========================================
    // 6. RECEIVE OFFER
    // ========================================

    async function receiveOffer(offer) {
        const pc = createPeerConnection();

        try {
            await pc.setRemoteDescription(
                new RTCSessionDescription(offer)
            );

            remoteDescriptionReady = true;

            await flushPendingCandidates(pc);

            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);

            sendSignal({
                type: "answer",
                answer: pc.localDescription
            });

            callMessage.textContent =
                "Call answer sent. Connecting video...";

            console.log("Answer successfully created.");

        } catch (error) {
            console.error("Receive offer error:", error);

            callMessage.textContent =
                "Could not answer call: " + error.message;
        }
    }

    // ========================================
    // 7. RECEIVE ANSWER
    // ========================================

    async function receiveAnswer(answer) {
        if (!peerConnection) {
            console.error("Peer connection does not exist.");
            return;
        }

        try {
            await peerConnection.setRemoteDescription(
                new RTCSessionDescription(answer)
            );

            remoteDescriptionReady = true;

            await flushPendingCandidates(peerConnection);

            console.log("Remote answer successfully applied.");

        } catch (error) {
            console.error("Receive answer error:", error);

            callMessage.textContent =
                "Could not process call answer: " + error.message;
        }
    }

    // ========================================
    // 8. RECEIVE ICE CANDIDATES
    // ========================================

    async function receiveCandidate(candidate) {
        if (!peerConnection || !remoteDescriptionReady) {
            pendingCandidates.push(candidate);
            console.log("ICE candidate stored temporarily.");
            return;
        }

        try {
            await peerConnection.addIceCandidate(
                new RTCIceCandidate(candidate)
            );

            console.log("ICE candidate added.");

        } catch (error) {
            console.error("ICE candidate error:", error);
        }
    }

    // ========================================
    // 9. PROCESS PENDING ICE CANDIDATES
    // ========================================

    async function flushPendingCandidates(pc) {
        for (const candidate of pendingCandidates) {
            try {
                await pc.addIceCandidate(
                    new RTCIceCandidate(candidate)
                );
            } catch (error) {
                console.error(
                    "Pending ICE candidate error:",
                    error
                );
            }
        }

        pendingCandidates = [];
    }

    // ========================================
    // 10. CAMERA ON / OFF
    // ========================================

    cameraBtn.addEventListener("click", function () {
        if (!localStream) return;

        const tracks = localStream.getVideoTracks();

        tracks.forEach(function (track) {
            track.enabled = !track.enabled;
        });

        const cameraOn = tracks.some(track => track.enabled);

        cameraBtn.textContent = cameraOn
            ? "Turn Camera Off"
            : "Turn Camera On";

        if (localStatus) {
            localStatus.textContent = cameraOn
                ? "Camera is ON"
                : "Camera is OFF";
        }
    });

    // ========================================
    // 11. MICROPHONE MUTE / UNMUTE
    // ========================================

    micBtn.addEventListener("click", function () {
        if (!localStream) return;

        const tracks = localStream.getAudioTracks();

        tracks.forEach(function (track) {
            track.enabled = !track.enabled;
        });

        const micOn = tracks.some(track => track.enabled);

        micBtn.textContent = micOn
            ? "Mute Microphone"
            : "Unmute Microphone";
    });

    // ========================================
    // 12. END INTERVIEW
    // ========================================

    function endInterview() {
        if (callEnded) return;

        callEnded = true;

        // Notify transcription and analysis modules first.
        emitInterviewEvent("interview:ended");

        if (localStream) {
            localStream.getTracks().forEach(function (track) {
                track.stop();
            });

            localStream = null;
        }

        if (peerConnection) {
            peerConnection.close();
            peerConnection = null;
        }

        if (socket) {
            socket.close();
            socket = null;
        }

        localVideo.srcObject = null;
        remoteVideo.srcObject = null;

        if (localStatus) {
            localStatus.textContent = "Camera stopped";
        }

        remoteStatus.textContent = "Interview ended";
        callMessage.textContent = "Interview session ended.";

        cameraBtn.disabled = true;
        micBtn.disabled = true;
        endCallBtn.disabled = true;

        remoteDescriptionReady = false;
        pendingCandidates = [];
        offerSent = false;
        interviewConnected = false;

        console.log("Interview ended and media resources stopped.");
    }

    endCallBtn.addEventListener("click", endInterview);

    // ========================================
    // 13. START APPLICATION
    // ========================================

    startInterview();

})();
