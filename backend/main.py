
import os
import tempfile
import asyncio
import logging

from fastapi import (
    FastAPI,
    WebSocket,
    WebSocketDisconnect,
    UploadFile,
    File,
    Form,
    HTTPException
)
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool
from faster_whisper import WhisperModel


# ==========================================
# APPLICATION SETUP
# ==========================================

logging.basicConfig(level=logging.INFO)

logger = logging.getLogger(__name__)

app = FastAPI(title="Interview AI Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ==========================================
# WHISPER SPEECH-TO-TEXT MODEL
# ==========================================

whisper_model = None
model_lock = asyncio.Lock()

SUPPORTED_LANGUAGES = {
    "auto",
    "en",
    "te",
    "hi"
}


def load_whisper_model():

    global whisper_model

    if whisper_model is None:

        logger.info("Loading Whisper Base model...")

        whisper_model = WhisperModel(
            "base",
            device="cpu",
            compute_type="int8"
        )

        logger.info("Whisper model loaded successfully.")

    return whisper_model


def process_audio_file(file_path, language):

    logger.info("Starting audio transcription...")

    model = load_whisper_model()

    selected_language = (
        None if language == "auto" else language
    )

    segments, info = model.transcribe(
        file_path,
        language=selected_language,
        beam_size=1,
        vad_filter=False,
        condition_on_previous_text=False
    )

    transcript_parts = []

    for segment in segments:

        text = segment.text.strip()

        if text:
            transcript_parts.append(text)

    transcript = " ".join(transcript_parts)

    logger.info(
        "Transcription completed. Language: %s, Probability: %.4f, Transcript length: %d",
        info.language,
        info.language_probability,
        len(transcript)
    )

    if not transcript:
        logger.warning(
            "Transcription completed but no speech text was detected."
        )

    return {
        "language": info.language,
        "language_probability": round(
            info.language_probability, 4
        ),
        "transcript": transcript
    }


# ==========================================
# HEALTH CHECK
# ==========================================

@app.get("/")
async def home():

    return {
        "message": "Interview AI Backend is running"
    }


@app.get("/health")
async def health():

    return {
        "status": "ok",
        "model": "base",
        "device": "cpu"
    }


# ==========================================
# INTERVIEW ROOM MANAGEMENT
# ==========================================

rooms = {}

rooms_lock = asyncio.Lock()


@app.websocket("/ws/{room_id}")
async def websocket_endpoint(
    websocket: WebSocket,
    room_id: str
):

    requested_role = websocket.query_params.get("role")

    if requested_role not in (
        None,
        "interviewer",
        "candidate"
    ):

        await websocket.close(code=1008)
        return

    await websocket.accept()

    assigned_role = None
    other_role = None
    other_socket = None

    async with rooms_lock:

        if room_id not in rooms:
            rooms[room_id] = {}

        room = rooms[room_id]

        if requested_role:

            if requested_role in room:

                await websocket.close(
                    code=1008,
                    reason="This role is already occupied"
                )

                return

            assigned_role = requested_role

        else:

            if "interviewer" not in room:
                assigned_role = "interviewer"

            elif "candidate" not in room:
                assigned_role = "candidate"

            else:

                await websocket.close(
                    code=1008,
                    reason="Interview room is full"
                )

                return

        if len(room) >= 2:

            await websocket.close(
                code=1008,
                reason="Interview room is full"
            )

            return

        room[assigned_role] = websocket

        other_role = (
            "candidate"
            if assigned_role == "interviewer"
            else "interviewer"
        )

        other_socket = room.get(other_role)

    logger.info(
        "%s joined room %s",
        assigned_role,
        room_id
    )

    try:

        await websocket.send_json({
            "type": "role_assigned",
            "role": assigned_role,
            "room": room_id
        })

        if other_socket is None:

            await websocket.send_json({
                "type": "waiting",
                "message": "Waiting for the other participant"
            })

        else:

            await other_socket.send_json({
                "type": "user_joined",
                "role": assigned_role
            })

            await websocket.send_json({
                "type": "room_ready",
                "role": other_role
            })

        while True:

            message = await websocket.receive_text()

            async with rooms_lock:

                current_room = rooms.get(room_id, {})

                recipient = current_room.get(other_role)

            if recipient is not None:

                try:

                    await recipient.send_text(message)

                except Exception as error:

                    logger.error(
                        "Message forwarding error: %s",
                        error
                    )

    except WebSocketDisconnect:

        logger.info(
            "%s disconnected from room %s",
            assigned_role,
            room_id
        )

    except Exception as error:

        logger.exception(
            "WebSocket error: %s",
            error
        )

    finally:

        async with rooms_lock:

            current_room = rooms.get(room_id, {})

            if current_room.get(assigned_role) is websocket:

                del current_room[assigned_role]

            remaining_socket = current_room.get(other_role)

            if not current_room:

                rooms.pop(room_id, None)

        if remaining_socket is not None:

            try:

                await remaining_socket.send_json({
                    "type": "user_left",
                    "role": assigned_role
                })

            except Exception:

                pass


# ==========================================
# SPEECH-TO-TEXT API
# ==========================================

@app.post("/transcribe")
async def transcribe_audio(
    audio: UploadFile = File(...),
    language: str = Form("auto")
):

    logger.info(
        "Transcription request received. Filename: %s, Content type: %s, Language: %s",
        audio.filename,
        audio.content_type,
        language
    )

    if language not in SUPPORTED_LANGUAGES:

        raise HTTPException(
            status_code=400,
            detail="Unsupported language"
        )

    if not audio.filename:

        raise HTTPException(
            status_code=400,
            detail="Audio file is missing"
        )

    file_path = None

    try:

        audio_data = await audio.read()

        logger.info(
            "Received audio size: %d bytes",
            len(audio_data)
        )

        if not audio_data:

            raise HTTPException(
                status_code=400,
                detail="Uploaded audio is empty"
            )

        with tempfile.NamedTemporaryFile(
            delete=False,
            suffix=".webm"
        ) as temp_file:

            temp_file.write(audio_data)

            file_path = temp_file.name

        logger.info(
            "Audio saved. Waiting for transcription processing..."
        )

        async with model_lock:

            result = await run_in_threadpool(
                process_audio_file,
                file_path,
                language
            )

        logger.info(
            "Sending transcription response to frontend."
        )

        return {
            "status": "success",
            **result
        }

    except HTTPException:

        raise

    except Exception as error:

        logger.exception(
            "Transcription failed"
        )

        raise HTTPException(
            status_code=500,
            detail="Transcription failed: " + str(error)
        )

    finally:

        if file_path and os.path.exists(file_path):

            try:
                os.remove(file_path)

            except OSError:

                logger.warning(
                    "Could not remove temporary audio file."
                )
