const axios = require("axios");

const API_KEY = "ak_8e33ac5c736df882985d577ee2b84d7857911034ac7e3303";
const BASE_URL = "https://assessment.ksensetech.com/api";

// Helper: parse BP
function parseBP(bp) {
  if (!bp || bp === null || bp === undefined || bp === '') return null;
  if (typeof bp !== 'string') return null;
  const parts = bp.split("/");
  if (parts.length !== 2) return null;
  const systolic = parseFloat(parts[0]);
  const diastolic = parseFloat(parts[1]);
  if (isNaN(systolic) || isNaN(diastolic) || parts[0].trim() === '' || parts[1].trim() === '') return null;
  return { systolic, diastolic };
}

// Calculate BP Risk
function bpRisk(bp) {
  const parsed = parseBP(bp);
  if (!parsed) return 0;
  const { systolic, diastolic } = parsed;

  if (systolic < 120 && diastolic < 80) return 1;
  if (systolic >= 120 && systolic <= 129 && diastolic < 80) return 2;
  if ((systolic >= 130 && systolic <= 139) || (diastolic >= 80 && diastolic <= 89)) return 3;
  if (systolic >= 140 || diastolic >= 90) return 4;
  return 0;
}

// Calculate Temp Risk
function tempRisk(temp) {
  if (temp === null || temp === undefined || temp === '') return 0;
  const t = parseFloat(temp);
  if (isNaN(t)) return 0;
  if (t <= 99.5) return 0;
  if (t >= 99.6 && t <= 100.9) return 1;
  return 2; // >= 101.0
}

// Calculate Age Risk
function ageRisk(age) {
  const a = parseInt(age);
  if (isNaN(a) || age === null || age === undefined || age === '') return 0;
  if (a < 40) return 1;
  if (a >= 40 && a <= 65) return 1;
  return 2; // Over 65
}

// Fetch all patients (with pagination)
async function fetchAllPatients() {
  let patients = [];
  let page = 1;
  let hasNext = true;
  
  while (hasNext) {
    try {
      const res = await axios.get(`${BASE_URL}/patients`, {
        headers: { "x-api-key": API_KEY },
        params: { page, limit: 20 },
      });
      const data = res.data.data || [];
      patients = patients.concat(data);
      
      // Check if there's a next page
      if (res.data.pagination && res.data.pagination.hasNext) {
        page++;
        // Add delay to avoid rate limiting
        await new Promise(r => setTimeout(r, 500));
      } else {
        hasNext = false;
      }
    } catch (err) {
      console.error("Error fetching page", page, err.message);
      // Retry after 1s if server error
      if (err.response && [500, 503, 429].includes(err.response.status)) {
        await new Promise(r => setTimeout(r, 1000));
        continue;
      }
      hasNext = false;
    }
  }
  return patients;
}

// Analyze Patients
async function analyzePatients() {
  const patients = await fetchAllPatients();
  console.log(`Total patients fetched: ${patients.length}`);

  const highRisk = [];
  const feverPatients = [];
  const dataIssues = [];

  for (const p of patients) {
    // Check for invalid/missing data
    const hasBPIssue = parseBP(p.blood_pressure) === null;
    const hasTempIssue = (p.temperature === null || p.temperature === undefined || p.temperature === '' || isNaN(parseFloat(p.temperature)));
    const hasAgeIssue = (p.age === null || p.age === undefined || p.age === '' || isNaN(parseInt(p.age)));

    if (hasBPIssue || hasTempIssue || hasAgeIssue) {
      dataIssues.push(p.patient_id);
    }

    // Calculate risk scores (only for patients with valid data)
    const bpScore = bpRisk(p.blood_pressure);
    const tempScore = tempRisk(p.temperature);
    const ageScore = ageRisk(p.age);
    const totalScore = bpScore + tempScore + ageScore;

    // Debug logging for a few patients
    if (patients.indexOf(p) < 5) {
      console.log(`${p.patient_id}: BP=${p.blood_pressure}(${bpScore}), Temp=${p.temperature}(${tempScore}), Age=${p.age}(${ageScore}), Total=${totalScore}`);
    }

    // High risk: total score >= 4
    if (totalScore >= 4) highRisk.push(p.patient_id);
    
    // Fever: temperature >= 99.6
    const temp = parseFloat(p.temperature);
    if (!isNaN(temp) && temp >= 99.6) feverPatients.push(p.patient_id);
  }

  return { highRisk, feverPatients, dataIssues };
}

// Submit Assessment
async function submitAssessment(results) {
  try {
    const res = await axios.post(
      `${BASE_URL}/submit-assessment`,
      {
        high_risk_patients: results.highRisk,
        fever_patients: results.feverPatients,
        data_quality_issues: results.dataIssues,
      },
      { headers: { "x-api-key": API_KEY } }
    );
    console.log("Submission Response:", res.data);
  } catch (err) {
    console.error("Error submitting assessment:", err.response?.data || err.message);
  }
}

// Run
(async () => {
  const results = await analyzePatients();
  console.log("Analysis Results:", results);
  await submitAssessment(results);
})();
