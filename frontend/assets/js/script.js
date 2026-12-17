
// ======================================
// InterviewAI - Main JavaScript
// ======================================

console.log("InterviewAI website started!");

// Get saved interviews from browser storage
function getInterviews() {
    try {
        return JSON.parse(localStorage.getItem("interviews") || "[]");
    } catch (error) {
        console.error("Could not read saved interviews:", error);
        return [];
    }
}

// Save interviews to browser storage
function saveInterviews(interviews) {
    localStorage.setItem("interviews", JSON.stringify(interviews));
}


// 1. INTERVIEWER LOGIN

const loginForm = document.getElementById("loginForm");

if (loginForm) {
    loginForm.addEventListener("submit", function(event) {
        event.preventDefault();

        const email = document.getElementById("email").value.trim();
        const password = document.getElementById("password").value;

        if (!email || !password) {
            alert("Please enter email and password.");
            return;
        }

        alert("Demo login successful!");
        window.location.href = "dashboard.html";
    });
}


// 2. CREATE INTERVIEW

const interviewForm = document.getElementById("interviewForm");

if (interviewForm) {
    interviewForm.addEventListener("submit", function(event) {
        event.preventDefault();

        const candidateName =
            document.getElementById("candidateName").value.trim();

        const candidateEmail =
            document.getElementById("candidateEmail").value.trim();

        const interviewDate =
            document.getElementById("interviewDate").value;

        const interviewTime =
            document.getElementById("interviewTime").value;

        const interviewRole =
            document.getElementById("interviewRole").value.trim();

        const questions =
            document.getElementById("questions").value.trim();

        if (
            !candidateName ||
            !candidateEmail ||
            !interviewDate ||
            !interviewTime ||
            !interviewRole
        ) {
            alert("Please fill in all required interview details.");
            return;
        }

        const interview = {
            id: Date.now(),
            candidateName,
            candidateEmail,
            interviewDate,
            interviewTime,
            interviewRole,
            questions,
            status: "Upcoming"
        };

        const interviews = getInterviews();

        interviews.push(interview);

        saveInterviews(interviews);

        alert("Interview details saved successfully!");

        window.location.href = "dashboard.html";
    });
}


// 3. DASHBOARD STATISTICS

const totalCount = document.getElementById("totalCount");
const upcomingCount = document.getElementById("upcomingCount");
const completedCount = document.getElementById("completedCount");

if (totalCount && upcomingCount && completedCount) {
    const interviews = getInterviews();

    totalCount.textContent = interviews.length;

    upcomingCount.textContent =
        interviews.filter(item => item.status === "Upcoming").length;

    completedCount.textContent =
        interviews.filter(item => item.status === "Completed").length;
}


// 4. DISPLAY SAVED INTERVIEWS AS PREMIUM CARDS

const interviewList = document.getElementById("interviewList");

if (interviewList) {

    const interviews = getInterviews();

    interviewList.innerHTML = "";

    if (interviews.length === 0) {

        const emptyBox = document.createElement("div");
        emptyBox.className = "empty-interviews";

        const emptyIcon = document.createElement("div");
        emptyIcon.className = "empty-icon";
        emptyIcon.textContent = "▤";

        const emptyHeading = document.createElement("h3");
        emptyHeading.textContent = "No interviews created yet";

        const emptyText = document.createElement("p");
        emptyText.textContent =
            "Your interview sessions will appear here after you create them.";

        const createLink = document.createElement("a");
        createLink.href = "create-interview.html";
        createLink.textContent = "Create your first interview";

        emptyBox.appendChild(emptyIcon);
        emptyBox.appendChild(emptyHeading);
        emptyBox.appendChild(emptyText);
        emptyBox.appendChild(createLink);

        interviewList.appendChild(emptyBox);

    } else {

        // Show newest interviews first
        const sortedInterviews = [...interviews].reverse();

        sortedInterviews.forEach(function(interview) {

            // Main card
            const card = document.createElement("article");
            card.className = "premium-interview-card";

            // Header
            const cardHeader = document.createElement("div");
            cardHeader.className = "interview-card-header";

            const candidateInfo = document.createElement("div");
            candidateInfo.className = "candidate-info";

            // Candidate initials
            const avatar = document.createElement("div");
            avatar.className = "candidate-avatar";

            const name = interview.candidateName || "Candidate";

            const initials = name
                .trim()
                .split(/\s+/)
                .slice(0, 2)
                .map(part => part.charAt(0).toUpperCase())
                .join("");

            avatar.textContent = initials || "C";

            // Candidate name and email
            const identity = document.createElement("div");
            identity.className = "candidate-identity";

            const heading = document.createElement("h3");
            heading.textContent = name;

            const email = document.createElement("p");
            email.textContent = interview.candidateEmail || "No email provided";

            identity.appendChild(heading);
            identity.appendChild(email);

            candidateInfo.appendChild(avatar);
            candidateInfo.appendChild(identity);

            // Status badge
            const status = document.createElement("span");
            const statusValue = interview.status || "Upcoming";

            status.className =
                "interview-status " +
                (statusValue.toLowerCase() === "completed"
                    ? "status-completed"
                    : "status-upcoming");

            status.textContent = statusValue;

            cardHeader.appendChild(candidateInfo);
            cardHeader.appendChild(status);

            // Divider
            const divider = document.createElement("div");
            divider.className = "interview-card-divider";

            // Details grid
            const details = document.createElement("div");
            details.className = "interview-card-details";

            function createDetail(icon, label, value) {
                const detail = document.createElement("div");
                detail.className = "interview-detail";

                const detailIcon = document.createElement("span");
                detailIcon.className = "detail-icon";
                detailIcon.textContent = icon;

                const detailText = document.createElement("div");
                detailText.className = "detail-text";

                const detailLabel = document.createElement("small");
                detailLabel.textContent = label;

                const detailValue = document.createElement("strong");
                detailValue.textContent = value || "Not provided";

                detailText.appendChild(detailLabel);
                detailText.appendChild(detailValue);

                detail.appendChild(detailIcon);
                detail.appendChild(detailText);

                return detail;
            }

            details.appendChild(
                createDetail("▤", "INTERVIEW ROLE", interview.interviewRole)
            );

            details.appendChild(
                createDetail("▦", "DATE", interview.interviewDate)
            );

            details.appendChild(
                createDetail("◷", "TIME", interview.interviewTime)
            );

            // Interview ID footer
            const cardFooter = document.createElement("div");
            cardFooter.className = "interview-card-footer";

            const idText = document.createElement("span");
            idText.textContent = "Interview ID: " + interview.id;

            cardFooter.appendChild(idText);

            // Assemble card
            card.appendChild(cardHeader);
            card.appendChild(divider);
            card.appendChild(details);
            card.appendChild(cardFooter);

            interviewList.appendChild(card);

        });
    }
}


// 5. CANDIDATE JOIN AND CAMERA FUNCTIONALITY

const candidateJoinForm =
    document.getElementById("candidateJoinForm");

if (candidateJoinForm) {

    candidateJoinForm.addEventListener("submit", async function(event) {

        event.preventDefault();

        const name = document.getElementById("joinName").value.trim();
        const email = document.getElementById("joinEmail").value.trim();
        const interviewId = document.getElementById("interviewId").value.trim();

        const consent = document.getElementById("candidateConsent").checked;

        const cameraSection = document.getElementById("cameraSection");
        const cameraMessage = document.getElementById("cameraMessage");
        const video = document.getElementById("localVideo");

        if (!name || !email || !interviewId) {
            alert("Please enter all candidate details.");
            return;
        }

        if (!consent) {
            alert("Please accept the consent notice.");
            return;
        }

        cameraSection.style.display = "block";

        cameraMessage.textContent =
            "Requesting camera and microphone permission...";

        try {

            if (
                !navigator.mediaDevices ||
                !navigator.mediaDevices.getUserMedia
            ) {
                throw new Error(
                    "Camera access is not supported. Open the page using localhost."
                );
            }

            const stream = await navigator.mediaDevices.getUserMedia({
                video: true,
                audio: true
            });

            video.srcObject = stream;

            await video.play();

            cameraMessage.textContent =
                "Camera and microphone enabled successfully!";

            console.log("Candidate:", name);
            console.log("Email:", email);
            console.log("Interview ID:", interviewId);

        } catch (error) {

            console.error("Camera Error:", error);

            cameraMessage.textContent =
                "Camera access failed: " + error.message;
        }
    });
}


// 6. FOOTER YEAR

const footerYear = document.getElementById("footerYear");

if (footerYear) {
    footerYear.textContent = new Date().getFullYear();
}
