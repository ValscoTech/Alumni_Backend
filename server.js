import express from "express";
import nodemailer from "nodemailer";
import bodyParser from "body-parser";
import admin from "firebase-admin";
import dotenv from "dotenv";
import cors from "cors";

dotenv.config();

if (!process.env.FIREBASE_SERVICE_ACCOUNT_BASE64) {
  throw new Error("Missing FIREBASE_SERVICE_ACCOUNT_BASE64 in env");
}

const serviceAccount = JSON.parse(
  Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64, "base64").toString()
);

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
  });
}

const db = admin.firestore();

const app = express();
app.use(bodyParser.json());
app.use(
  cors({
    origin: "*",
  })
);

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

transporter.verify((err) => {
  if (err) console.error("Email server error:", err);
  else console.log("Email server is ready to send messages");
});

// Generate random 6-digit OTP
function generateOtp() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

app.post("/send-otp", async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: "Email required" });
    const otpDoc = await db.collection("emailOtps").doc(email).get();
    if (otpDoc.exists && otpDoc.data().expiry > Date.now()) {
      return res.status(429).json({ error: "OTP already sent. Please wait." });
    }

    const otp = generateOtp();
    const expiry = Date.now() + 5 * 60 * 1000; // 5 min expiry
    await db.collection("emailOtps").doc(email).set({
      otp,
      expiry,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    await transporter.sendMail({
      from: `"Alumni Portal" <${process.env.EMAIL_USER}>`,
      to: email,
      subject: "Your Email OTP",
      text: `
Your One-Time Password (OTP) for completing your verification on VAlumn is: ${otp}

⚠️ Please note:
• This code will expire in 5 minutes.  
• Do not share this code with anyone, including VAlumn staff.  
• If you did not request this code, please ignore this message.

Thank you for using VAlumn.  
Powered by Valsco Technology Pvt. Ltd.
`,
    });

    res.json({ success: true, message: "OTP sent" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to send OTP" });
  }
});

app.post("/verify-otp", async (req, res) => {
  const { email, otp } = req.body;
  if (!email || !otp)
    return res.status(400).json({ error: "Email and OTP required" });

  const otpDoc = await db.collection("emailOtps").doc(email).get();
  if (!otpDoc.exists) return res.status(400).json({ error: "No OTP found" });
  const { otp: storedOtp, expiry } = otpDoc.data();
  if (Date.now() > expiry)
    return res.status(400).json({ error: "OTP expired" });
  if (storedOtp !== otp) return res.status(400).json({ error: "Invalid OTP" });
  await db.collection("emailOtps").doc(email).delete();

  res.json({ success: true, message: "OTP verified" });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
