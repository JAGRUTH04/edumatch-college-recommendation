const express = require('express');
const fs = require('fs/promises');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'colleges.json');

app.use(express.json());
app.use(express.static('public'));

async function readColleges() {
    try {
        const data = await fs.readFile(DATA_FILE, 'utf8');
        return JSON.parse(data);
    } catch (error) {
        if (error.code === 'ENOENT') {
            console.warn("colleges.json not found. Returning empty array.");
            return [];
        }
        console.error("Error reading colleges.json:", error);
        return []; // Return empty on error to prevent crash
    }
}

// Add simple Haversine formula
function getDistanceFromLatLonInKm(lat1, lon1, lat2, lon2) {
    if (!lat1 || !lon1 || !lat2 || !lon2) return null;
    const R = 6371; // Radius of the earth in km
    const dLat = (lat2 - lat1) * (Math.PI / 180);
    const dLon = (lon2 - lon1) * (Math.PI / 180);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c); // Distance in km
}

app.get('/api/colleges', async (req, res) => {
    try {
        const colleges = await readColleges();
        res.json(colleges);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Failed to retrieve colleges' });
    }
});

app.post('/api/recommend', async (req, res) => {
    try {
        const { course, examType, rank, budget, location, branch, userLat, userLon } = req.body;
        if (!examType || rank === undefined) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        const studentRank = Number(rank);
        const studentLocation = location ? location.toLowerCase() : '';
        const studentCourse = course ? course.toLowerCase() : '';
        const colleges = await readColleges();

        let eligibleOptions = [];

        colleges.forEach(c => {
            // Filter by Course First
            if (studentCourse && c.course && c.course.toLowerCase() !== studentCourse) return;

            let distanceKm = null;
            if (userLat && userLon && c.lat && c.lon) {
                distanceKm = getDistanceFromLatLonInKm(userLat, userLon, c.lat, c.lon);
            } else if (c.lat && c.lon) {
                // If the user didn't provide location, but gave us a string search
                distanceKm = c.location.toLowerCase().includes(studentLocation) ? 'Local' : null;
            }

            if (!c.branches) return;
            c.branches.forEach(b => {
                // Filter by branch loosely
                if (branch && !b.branch_name.toLowerCase().includes(branch.toLowerCase())) return;

                // Core logic: if student rank is loosely near the cutoff (giving up to 5000 rank grace for demo)
                const rankGrace = 5000;

                // If they have the exam type we fall in
                let isExamMatch = c.accepted_exams ? c.accepted_exams.includes(examType) : true;

                if (isExamMatch && studentRank <= (b.cutoff + rankGrace)) {
                    const difference = b.cutoff - studentRank;
                    const probability = 1 / (1 + Math.exp(-difference / 2000));
                    const admissionChance = Math.round(Math.max(10, Math.min(99, probability * 100)));

                    eligibleOptions.push({
                        collegeId: c.id,
                        college: c.name,
                        location: c.location,
                        facilities: c.facilities || {},
                        branch: b.branch_name,
                        predictedSeat: "Merit Seat",
                        annualFees: b.fees,
                        admissionChance,
                        cutoffRank: b.cutoff,
                        average_package: b.placements ? b.placements.average_package : 0,
                        distanceKm: distanceKm
                    });
                }
            });
        });

        // If 0 exact exam matches from grace period, just return top generic recommendations to avoid "No Results"
        if (eligibleOptions.length === 0) {
            colleges.forEach(c => {
                if (studentCourse && c.course && c.course.toLowerCase() !== studentCourse) return;

                const b = c.branches[0];
                if (b) {
                    eligibleOptions.push({
                        collegeId: c.id,
                        college: c.name,
                        location: c.location,
                        facilities: c.facilities || {},
                        branch: b.branch_name,
                        predictedSeat: "Management",
                        annualFees: b.fees * 2,
                        admissionChance: 50,
                        cutoffRank: b.cutoff,
                        average_package: b.placements ? b.placements.average_package : 0,
                        distanceKm: null
                    });
                }
            });
        }

        // Standard Rank Sort (Highest package + Closest)
        const rankedOptions = eligibleOptions.sort((a, b) => b.average_package - a.average_package);
        res.json(rankedOptions);

    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Failed to generate recommendations' });
    }
});

// Add global error handler to prevent crashing
process.on('uncaughtException', (err) => {
    console.error('There was an uncaught error', err);
});
process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

app.listen(PORT, () => {
    console.log(`EduMatch backend running on http://localhost:${PORT}`);
});
