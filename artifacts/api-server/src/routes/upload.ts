import { Router } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";

const router = Router();

const ALLOWED_IMAGE_MIME: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

export const UPLOADS_DIR = path.resolve(
  process.env.UPLOADS_DIR || path.join(process.cwd(), "uploads"),
);
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = ALLOWED_IMAGE_MIME[file.mimetype] || ".bin";
    const name = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
    cb(null, name);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype in ALLOWED_IMAGE_MIME) {
      cb(null, true);
    } else {
      cb(new Error("Faqat PNG, JPG, WEBP yoki GIF rasmlar qabul qilinadi"));
    }
  },
});

router.post("/", upload.single("file"), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "Fayl yuklanmadi" });
  }
  return res.json({ url: `/api/uploads/${req.file.filename}` });
});

export default router;
